import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type CdpPageSession,
  dispatchClickAtSelector,
  findBrowserExecutable,
  launchCdpBrowser,
  setPreloadScript,
  setViewport,
  waitForCondition,
  withIsolatedCdpPage,
} from "../../cdp-browser.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer, type MockServerInstance } from "../../mock-server.js";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const FRONTEND_DIST_INDEX = path.join(REPO_ROOT, "frontend", "dist", "index.html");

type SupportedLang = "vi" | "en" | "ja";

interface LocaleExpectation {
  readonly lang: SupportedLang;
  readonly optionLabelPattern: string;
  readonly summaryPrefix: string;
  readonly capacityEstimateToken: string;
}

const LOCALE_EXPECTATIONS: readonly LocaleExpectation[] = [
  {
    lang: "vi",
    optionLabelPattern: "Tiếng Việt",
    summaryPrefix: "Nguồn: Tài liệu công khai HUST",
    capacityEstimateToken: "sức chứa ước tính",
  },
  {
    lang: "en",
    optionLabelPattern: "English",
    summaryPrefix: "Source: HUST public documents",
    capacityEstimateToken: "capacity estimated",
  },
  {
    lang: "ja",
    optionLabelPattern: "日本語",
    summaryPrefix: "出典: HUST公開資料",
    capacityEstimateToken: "収容人数は推定",
  },
];

async function navigateAndWaitReady(
  session: CdpPageSession,
  url: string,
  timeoutMs: number,
): Promise<void> {
  const loadPromise = session.waitForEvent("Page.loadEventFired", timeoutMs);
  const nav = await session.send("Page.navigate", { url }, timeoutMs);
  const navError = typeof nav["errorText"] === "string" ? nav["errorText"] : "";
  if (navError.length > 0) {
    void loadPromise.catch(() => undefined);
    throw new Error(`CDP navigation error on ${url}: ${navError}`);
  }
  await loadPromise;

  const ready = await waitForCondition<boolean>(
    session,
    `() => {
      const root = document.getElementById('root');
      if (!root || root.childElementCount === 0) return false;
      if (root.querySelector('[aria-busy="true"], .pl-loading, .pl-route-loading')) return false;
      return root.querySelectorAll('main, header, section, button, svg').length > 0;
    }`,
    timeoutMs,
  );
  assert.equal(ready.ok, true, `App did not finish loading on ${url}`);
}

async function switchLanguageInUi(session: CdpPageSession, target: LocaleExpectation): Promise<void> {
  const alreadyLoaded = await session.evaluate<boolean>(
    `document.documentElement.lang === ${JSON.stringify(target.lang)} && (document.querySelector('.pl-ws-lang-code')?.textContent || '').trim() === ${JSON.stringify(target.lang.toUpperCase())}`,
  );
  if (alreadyLoaded) {
    return;
  }

  await dispatchClickAtSelector(session, ".pl-ws-lang-trigger");
  const menuReady = await waitForCondition<boolean>(
    session,
    `() => Boolean(document.querySelector('.pl-ws-lang-menu [role="option"]'))`,
    4000,
  );
  assert.equal(menuReady.ok, true, `Language menu did not open before switching to ${target.lang}`);

  await dispatchClickAtSelector(session, {
    finderJs: `() => {
      const opts = Array.from(document.querySelectorAll('.pl-ws-lang-menu [role="option"]'));
      return opts.find((el) => (el.textContent || '').includes(${JSON.stringify(target.optionLabelPattern)})) ?? null;
    }`,
  });

  const switched = await waitForCondition<boolean>(
    session,
    `() => document.documentElement.lang === ${JSON.stringify(target.lang)} && (document.querySelector('.pl-ws-lang-code')?.textContent || '').trim() === ${JSON.stringify(target.lang.toUpperCase())}`,
    6000,
  );
  assert.equal(switched.ok, true, `Failed switching UI language to ${target.lang}`);
}

interface DataSourceSnapshot {
  readonly summaryText: string;
  readonly anchorCount: number;
  readonly toggleWidth: number;
  readonly toggleHeight: number;
  readonly expandedBefore: string | null;
}

interface DataSourceDetailsSnapshot {
  readonly expandedAfter: string | null;
  readonly detailsText: string;
  readonly detailsAnchorCount: number;
  readonly hasFallbackNotice: boolean;
  readonly itemYears: readonly string[];
}

async function inspectAndExpandDataSourceNote(
  session: CdpPageSession,
  prefix: string,
): Promise<{ readonly before: DataSourceSnapshot; readonly after: DataSourceDetailsSnapshot }> {
  // Flush two animation frames so React useEffect transitions (e.g. .is-floor-entering) attach before checking settled layout.
  await session.evaluate<boolean>(
    `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
  );
  const ready = await waitForCondition<boolean>(
    session,
    `() => {
      const stage = document.querySelector('.pl-spatial-stage');
      if (stage && stage.classList.contains('is-floor-entering')) return false;
      const layout = document.querySelector('.pl-spatial-floor-layout');
      if (layout) {
        if (typeof layout.getAnimations === 'function' && layout.getAnimations().some((a) => a.playState === 'running')) {
          return false;
        }
        if (getComputedStyle(layout).transform !== 'none') return false;
      }
      return Boolean(
        document.querySelector('[data-testid="${prefix}-summary"]') &&
        document.querySelector('[data-testid="${prefix}-toggle"]')
      );
    }`,
    6000,
  );
  assert.equal(ready.ok, true, `Expected DataSourceNote [data-testid="${prefix}"] to render`);

  const before = await session.evaluate<DataSourceSnapshot>(`(() => {
    const root = document.querySelector('[data-testid="${prefix}"]');
    const summary = document.querySelector('[data-testid="${prefix}-summary"]');
    const toggle = document.querySelector('[data-testid="${prefix}-toggle"]');
    if (!root || !summary || !toggle) {
      throw new Error('Missing DataSourceNote elements for ${prefix}');
    }
    toggle.scrollIntoView({ block: 'center', inline: 'center' });
    const rect = toggle.getBoundingClientRect();
    return {
      summaryText: (summary.textContent || '').trim(),
      anchorCount: root.querySelectorAll('a').length,
      toggleWidth: Math.round(rect.width * 100) / 100,
      toggleHeight: Math.round(rect.height * 100) / 100,
      expandedBefore: toggle.getAttribute('aria-expanded'),
    };
  })()`);

  assert.equal(before.anchorCount, 0, `${prefix} must remain completely link-free (0 <a> elements)`);
  assert.equal(before.expandedBefore, "false", `${prefix} toggle should start collapsed`);
  assert.ok(
    before.toggleWidth >= 44 && before.toggleHeight >= 44,
    `${prefix} disclosure target must be >= 44x44px, got ${before.toggleWidth}x${before.toggleHeight}`,
  );

  await dispatchClickAtSelector(session, `[data-testid="${prefix}-toggle"]`);
  const expandedReady = await waitForCondition<boolean>(
    session,
    `() => Boolean(document.querySelector('[data-testid="${prefix}-details"]'))`,
    4000,
  );
  assert.equal(expandedReady.ok, true, `Clicking ${prefix}-toggle did not expand source details`);

  const after = await session.evaluate<DataSourceDetailsSnapshot>(`(() => {
    const root = document.querySelector('[data-testid="${prefix}"]');
    const toggle = document.querySelector('[data-testid="${prefix}-toggle"]');
    const details = document.querySelector('[data-testid="${prefix}-details"]');
    if (!root || !toggle || !details) {
      throw new Error('Missing expanded DataSourceNote elements for ${prefix}');
    }
    const years = Array.from(details.querySelectorAll('.pl-source-note-year')).map((el) =>
      (el.textContent || '').trim(),
    );
    return {
      expandedAfter: toggle.getAttribute('aria-expanded'),
      detailsText: (details.textContent || '').trim(),
      detailsAnchorCount: root.querySelectorAll('a').length,
      hasFallbackNotice: Boolean(document.querySelector('[data-testid="${prefix}-fallback-notice"]')),
      itemYears: years,
    };
  })()`);

  assert.equal(after.expandedAfter, "true", `${prefix} toggle must set aria-expanded="true"`);
  assert.equal(after.detailsAnchorCount, 0, `${prefix} expanded details must contain 0 <a> links`);
  assert.ok(after.itemYears.length > 0, `${prefix} expanded details must list publication years`);

  return { before, after };
}

await describe("Tier 4 Round 27b — 3D/2D Label Legibility & Localized View-Only DataSourceNote (Mock)", async () => {
  let baseConfig: E2EConfig;
  let ownDistMock: MockServerInstance | null = null;
  let effectiveConfig: E2EConfig;

  before(async () => {
    baseConfig = loadConfig();
    const fallbackPass = resolveDefaultTestPassword();
    if (baseConfig.mockMode) {
      ownDistMock = await createMockServer({
        staffPassword: baseConfig.staffPassword || fallbackPass,
        adminPassword: baseConfig.adminPassword || fallbackPass,
        studentPassword: baseConfig.studentPassword || fallbackPass,
        serveFrontendDist: existsSync(FRONTEND_DIST_INDEX),
      });
      effectiveConfig = {
        ...baseConfig,
        baseUrl: ownDistMock.url,
        apiUrl: ownDistMock.url,
        aiUrl: ownDistMock.url,
        staffPassword: baseConfig.staffPassword || fallbackPass,
        adminPassword: baseConfig.adminPassword || fallbackPass,
        studentPassword: baseConfig.studentPassword || fallbackPass,
      };
    } else {
      effectiveConfig = baseConfig;
    }
  });

  after(async () => {
    if (ownDistMock) {
      await ownDistMock.close();
      ownDistMock = null;
    }
  });

  await it("T1: /map/D9/floor/3 & /map/D8 cutaway render cleanly across 375x812 & 1280x720 with 2D .pl-bp-stair-core >= 11px", async (t) => {
    if (!effectiveConfig.mockMode) {
      t.skip("Round 27b E2E test runs strictly in mock mode");
      return;
    }
    if (!existsSync(FRONTEND_DIST_INDEX)) {
      t.skip("frontend/dist/index.html is not built; skipping SPA CDP verification");
      return;
    }
    if (!findBrowserExecutable()) {
      t.skip("No headless Chrome/Edge executable available for CDP verification");
      return;
    }

    const browser = await launchCdpBrowser(effectiveConfig.requestTimeoutMs);
    try {
      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );

          for (const vp of [
            { width: 375, height: 812, mobile: true },
            { width: 1280, height: 720, mobile: false },
          ] as const) {
            await setViewport(session, vp);

            // 1. /map/D9/floor/3 (Floor Focus 2D fallback / floor blueprint)
            await navigateAndWaitReady(
              session,
              `${effectiveConfig.baseUrl}/map/D9/floor/3`,
              effectiveConfig.requestTimeoutMs,
            );
            const floorReady = await waitForCondition<{
              overflowX: boolean;
              roomCodeFontPx: number;
              roomMetaFontPx: number;
            }>(
              session,
              `() => {
                const room = document.querySelector('[data-testid="floor-room-D9-306"]');
                const codeEl = document.querySelector('.pl-bp-floor-room-code');
                const metaEl = document.querySelector('.pl-bp-floor-room-meta');
                if (!room || !codeEl || !metaEl) return false;
                return {
                  overflowX: document.documentElement.scrollWidth > window.innerWidth,
                  roomCodeFontPx: Number.parseFloat(getComputedStyle(codeEl).fontSize),
                  roomMetaFontPx: Number.parseFloat(getComputedStyle(metaEl).fontSize),
                };
              }`,
              6000,
            );
            assert.equal(floorReady.ok, true, `Expected /map/D9/floor/3 ready at ${vp.width}x${vp.height}`);
            assert.equal(floorReady.value?.overflowX, false, `Horizontal overflow on /map/D9/floor/3 at ${vp.width}x${vp.height}`);
            assert.ok(
              (floorReady.value?.roomCodeFontPx ?? 0) >= 12,
              `Expected FloorBlueprint2D room code >= 12px at ${vp.width}x${vp.height}, got ${floorReady.value?.roomCodeFontPx}`,
            );
            assert.ok(
              (floorReady.value?.roomMetaFontPx ?? 0) >= 11,
              `Expected FloorBlueprint2D room meta >= 11px at ${vp.width}x${vp.height}, got ${floorReady.value?.roomMetaFontPx}`,
            );

            // 2. /map/D8 cutaway (11F)
            await navigateAndWaitReady(
              session,
              `${effectiveConfig.baseUrl}/map/D8`,
              effectiveConfig.requestTimeoutMs,
            );
            const cutawayReady = await waitForCondition<{
              overflowX: boolean;
              stairCoreExists: boolean;
              stairCoreDisplay: string;
              stairCoreFontPx: number;
              floorKindFontPx: number;
            }>(
              session,
              `() => {
                const stair = document.querySelector('.pl-bp-stair-core');
                const kind = document.querySelector('.pl-bp-floor-kind');
                if (!stair || !kind) return false;
                const stairStyle = getComputedStyle(stair);
                const kindStyle = getComputedStyle(kind);
                return {
                  overflowX: document.documentElement.scrollWidth > window.innerWidth,
                  stairCoreExists: true,
                  stairCoreDisplay: stairStyle.display,
                  stairCoreFontPx: Number.parseFloat(stairStyle.fontSize),
                  floorKindFontPx: Number.parseFloat(kindStyle.fontSize),
                };
              }`,
              6000,
            );
            assert.equal(cutawayReady.ok, true, `Expected /map/D8 cutaway ready at ${vp.width}x${vp.height}`);
            assert.equal(cutawayReady.value?.overflowX, false, `Horizontal overflow on /map/D8 at ${vp.width}x${vp.height}`);
            assert.ok(
              (cutawayReady.value?.floorKindFontPx ?? 0) >= 11,
              `Expected .pl-bp-floor-kind >= 11px at ${vp.width}x${vp.height}, got ${cutawayReady.value?.floorKindFontPx}`,
            );
            if (vp.width >= 768) {
              assert.notEqual(cutawayReady.value?.stairCoreDisplay, "none");
              assert.ok(
                (cutawayReady.value?.stairCoreFontPx ?? 0) >= 11,
                `Expected .pl-bp-stair-core >= 11px at ${vp.width}x${vp.height}, got ${cutawayReady.value?.stairCoreFontPx}`,
              );
            }
          }

          // 3. Also verify 3D-preference auto-fallback when GPU is disabled in headless CDP
          await session.evaluate<boolean>(
            `(() => { localStorage.setItem('powerlink.spatial.viewMode','3d'); return true; })()`,
          );
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D9/floor/3`,
            effectiveConfig.requestTimeoutMs,
          );
          const fallbackReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="floor-room-D9-306"]') || document.querySelector('canvas')) && document.documentElement.scrollWidth <= window.innerWidth`,
            6000,
          );
          assert.equal(fallbackReady.ok, true, "Expected graceful 3D/2D fallback on /map/D9/floor/3");

          assert.deepEqual(session.getErrors(), [], "Expected zero console/page/HTTP errors during T1 CDP checks");
        },
        browser,
      );
    } finally {
      await browser.close();
    }
  });

  await it("T3: localized DataSourceNote on view-only floor side panel, empty floor, OFFICE_LAB & capacity room across vi/en/ja", async (t) => {
    if (!effectiveConfig.mockMode || !ownDistMock) {
      t.skip("Round 27b E2E test runs strictly in mock mode");
      return;
    }
    const mockServer = ownDistMock;
    if (!existsSync(FRONTEND_DIST_INDEX)) {
      t.skip("frontend/dist/index.html is not built; skipping SPA CDP verification");
      return;
    }
    if (!findBrowserExecutable()) {
      t.skip("No headless Chrome/Edge executable available for CDP verification");
      return;
    }

    const browser = await launchCdpBrowser(effectiveConfig.requestTimeoutMs);
    try {
      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );

          // 1. Desktop (1280x720) trilingual checks on /map/C7/floor/6 (view-only floor side panel, OFFICE_LAB capacitySeats: null)
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/C7/floor/6`,
            effectiveConfig.requestTimeoutMs,
          );

          for (const locale of LOCALE_EXPECTATIONS) {
            await switchLanguageInUi(session, locale);
            const c7Floor = await inspectAndExpandDataSourceNote(session, "floor-side-source");
            assert.ok(
              c7Floor.before.summaryText.includes(locale.summaryPrefix),
              `Expected ${locale.lang} DataSourceNote prefix on /map/C7/floor/6, got: ${c7Floor.before.summaryText}`,
            );
            assert.ok(
              c7Floor.before.summaryText.includes("2024\u20132026"),
              `Expected 2024–2026 range on /map/C7/floor/6 (${locale.lang}), got: ${c7Floor.before.summaryText}`,
            );
            assert.equal(
              c7Floor.before.summaryText.includes(locale.capacityEstimateToken),
              false,
              `OFFICE_LAB floor C7 F6 with capacitySeats: null must NOT show capacity estimated (${locale.lang})`,
            );
            assert.equal(
              /\bS[1-9]\d?\b/.test(c7Floor.before.summaryText) || /\bS[1-9]\d?\b/.test(c7Floor.after.detailsText),
              false,
              `Raw sourceRef codes (e.g. S6,S9) must never leak into DataSourceNote (${locale.lang})`,
            );
            assert.deepEqual(c7Floor.after.itemYears, ["2026", "2024\u20132026"]);
            // Collapse again before next language switch so initial-collapsed assertion holds
            await dispatchClickAtSelector(session, `[data-testid="floor-side-source-toggle"]`);
          }

          // 2. Empty floor fallback (/map/D5/floor/3 -> 0 rooms, BUILDING_VERIFIED_SOURCES.D5 = ['S1'] -> 2019)
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D5/floor/3`,
            effectiveConfig.requestTimeoutMs,
          );
          const emptyFloorReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="floor-empty-unverified-notice"]'))`,
            6000,
          );
          assert.equal(emptyFloorReady.ok, true, "Expected empty floor unverified notice on /map/D5/floor/3");
          const d5Empty = await inspectAndExpandDataSourceNote(session, "floor-side-source");
          assert.ok(
            d5Empty.before.summaryText.includes("2019"),
            `Expected S1 year 2019 fallback on /map/D5/floor/3, got: ${d5Empty.before.summaryText}`,
          );
          assert.equal(
            d5Empty.after.hasFallbackNotice,
            true,
            "Expected emptyBuildingFallbackNotice on /map/D5/floor/3",
          );
          assert.deepEqual(d5Empty.after.itemYears, ["2019"]);

          // 3. View-only OFFICE_LAB room (/map/C7/C7-614M, capacitySeats: null, sourceRef: S6,S9) at 375x812 & 1280x720 across vi/en/ja
          for (const vp of [
            { width: 375, height: 812, mobile: true },
            { width: 1280, height: 720, mobile: false },
          ] as const) {
            await setViewport(session, vp);
            await navigateAndWaitReady(
              session,
              `${effectiveConfig.baseUrl}/map/C7/C7-614M`,
              effectiveConfig.requestTimeoutMs,
            );
            for (const locale of LOCALE_EXPECTATIONS) {
              await switchLanguageInUi(session, locale);

              const inspectorNote = await inspectAndExpandDataSourceNote(session, "viewonly-room-source");
              assert.ok(inspectorNote.before.summaryText.includes(locale.summaryPrefix));
              assert.ok(inspectorNote.before.summaryText.includes("2024\u20132026"));
              assert.equal(
                inspectorNote.before.summaryText.includes(locale.capacityEstimateToken),
                false,
                `C7-614M (OFFICE_LAB, capacitySeats: null) must not render capacity estimated (${locale.lang})`,
              );
              assert.equal(/\bS[1-9]\d?\b/.test(inspectorNote.after.detailsText), false);
              assert.deepEqual(inspectorNote.after.itemYears, ["2026", "2024\u20132026"]);
              await dispatchClickAtSelector(session, `[data-testid="viewonly-room-source-toggle"]`);

              const bpNote = await inspectAndExpandDataSourceNote(session, "room-blueprint-source");
              assert.ok(bpNote.before.summaryText.includes(locale.summaryPrefix));
              assert.ok(bpNote.before.summaryText.includes("2024\u20132026"));
              assert.equal(bpNote.before.summaryText.includes(locale.capacityEstimateToken), false);
              assert.deepEqual(bpNote.after.itemYears, ["2026", "2024\u20132026"]);
              await dispatchClickAtSelector(session, `[data-testid="room-blueprint-source-toggle"]`);

              const overflowX = await session.evaluate<boolean>(
                `document.documentElement.scrollWidth > window.innerWidth`,
              );
              assert.equal(
                overflowX,
                false,
                `Horizontal overflow on /map/C7/C7-614M (${locale.lang}) at ${vp.width}x${vp.height}`,
              );
            }
          }

          // 4. View-only hall with capacitySeats !== null (/map/D3-5/D3-5-201, sourceRef: S1,S2 -> 2016–2019, capacity estimated)
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D3-5/D3-5-201`,
            effectiveConfig.requestTimeoutMs,
          );
          for (const locale of LOCALE_EXPECTATIONS) {
            await switchLanguageInUi(session, locale);
            const hallNote = await inspectAndExpandDataSourceNote(session, "viewonly-room-source");
            assert.ok(
              hallNote.before.summaryText.includes(locale.summaryPrefix),
              `Missing prefix on D3-5-201 (${locale.lang})`,
            );
            assert.ok(
              hallNote.before.summaryText.includes("2016\u20132019"),
              `Expected 2016–2019 range on D3-5-201 (${locale.lang}), got: ${hallNote.before.summaryText}`,
            );
            assert.ok(
              hallNote.before.summaryText.includes(locale.capacityEstimateToken),
              `Expected capacity estimated note on D3-5-201 (${locale.lang}), got: ${hallNote.before.summaryText}`,
            );
            assert.deepEqual(hallNote.after.itemYears, ["2019", "2016"]);
            await dispatchClickAtSelector(session, `[data-testid="viewonly-room-source-toggle"]`);
          }

          // 5. View-only OFFICE_LAB floor /map/C1/floor/1 in English (S3,S4 -> 2026, general summary without capacity estimated)
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/C1/floor/1`,
            effectiveConfig.requestTimeoutMs,
          );
          await switchLanguageInUi(session, LOCALE_EXPECTATIONS[1]);
          const c1Floor = await inspectAndExpandDataSourceNote(session, "floor-side-source");
          assert.ok(c1Floor.before.summaryText.includes("Source: HUST public documents (2026)"));
          assert.equal(c1Floor.before.summaryText.includes("capacity estimated"), false);
          assert.deepEqual(c1Floor.after.itemYears, ["2026", "2026"]);

          // 6. 1-row 3-room floor /map/B1/floor/3 with B1-HOI-TRUONG (13-char code, S1 -> 2019, capacity estimated)
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/B1/floor/3`,
            effectiveConfig.requestTimeoutMs,
          );
          await switchLanguageInUi(session, LOCALE_EXPECTATIONS[0]);
          const b1Ready = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="floor-room-B1-HOI-TRUONG"]')) && document.documentElement.scrollWidth <= window.innerWidth`,
            6000,
          );
          assert.equal(b1Ready.ok, true, "Expected B1-HOI-TRUONG footprint on /map/B1/floor/3 without overflow");
          const b1Floor = await inspectAndExpandDataSourceNote(session, "floor-side-source");
          assert.ok(b1Floor.before.summaryText.includes("Nguồn: Tài liệu công khai HUST (2019)"));
          assert.ok(b1Floor.before.summaryText.includes("sức chứa ước tính"));
          assert.deepEqual(b1Floor.after.itemYears, ["2019"]);

          assert.deepEqual(session.getErrors(), [], "Expected zero console/page/HTTP errors during T3 CDP checks");

          const recorded = mockServer.getRecordedRequests();
          const aiChatHits = recorded.filter((req) => req.pathname.includes("/api/v1/ai/chat"));
          assert.equal(aiChatHits.length, 0, "Test must NEVER call /api/v1/ai/chat");
          const externalHits = recorded.filter(
            (req) =>
              req.host !== null &&
              req.host.length > 0 &&
              !req.host.startsWith("127.0.0.1") &&
              !req.host.startsWith("localhost"),
          );
          assert.equal(externalHits.length, 0, "Test must make zero external LLM/network calls");
        },
        browser,
      );
    } finally {
      await browser.close();
    }
  });
});
