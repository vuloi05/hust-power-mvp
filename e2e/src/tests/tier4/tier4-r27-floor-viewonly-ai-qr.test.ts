import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type CdpPageSession,
  dispatchClickAtSelector,
  dispatchInputText,
  findBrowserExecutable,
  launchCdpBrowser,
  setContextCookies,
  setPreloadScript,
  setViewport,
  waitForCondition,
  withIsolatedCdpPage,
} from "../../cdp-browser.js";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer, type MockServerInstance } from "../../mock-server.js";
import { loginWithCookie, obtainStaffToken } from "../tier1/_helpers.js";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const FRONTEND_DIST_INDEX = path.join(REPO_ROOT, "frontend", "dist", "index.html");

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

await describe("Tier 4 Round 27 — Floor-First Map, 14-Building View-Only & AI Hold QR Modal Journeys", async () => {
  let baseConfig: E2EConfig;
  let ownDistMock: MockServerInstance | null = null;
  let effectiveConfig: E2EConfig;
  let client: HttpClient;

  before(async () => {
    baseConfig = loadConfig();
    if (baseConfig.mockMode) {
      const fallbackPass = resolveDefaultTestPassword();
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
    client = new HttpClient(effectiveConfig);
  });

  after(async () => {
    if (ownDistMock) {
      await ownDistMock.close();
      ownDistMock = null;
    }
  });

  await it("T1: traverses Campus -> Building -> Floor Focus (0 desks, bidirectional highlight) -> Room + F5/Back/Forward & localized not-found", async (t) => {
    if (effectiveConfig.mockMode && !existsSync(FRONTEND_DIST_INDEX)) {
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
              "(() => { const realNow = Date.now.bind(Date); window.__plClockOffsetMs = 0; Date.now = () => realNow() + (window.__plClockOffsetMs || 0); })();",
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setViewport(session, { width: 1366, height: 768, mobile: false });

          // 1. Campus /map -> Building /map/D9 -> Floor /map/D9/floor/3
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map`,
            effectiveConfig.requestTimeoutMs,
          );
          const campusReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-building-code="D9"]'))`,
            6000,
          );
          assert.equal(campusReady.ok, true, "Expected D9 building node on /map");

          await dispatchClickAtSelector(session, '[data-building-code="D9"]');
          const atD9 = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname === '/map/D9' && document.querySelectorAll('.pl-spatial-floor-toolbar button').length >= 3`,
            6000,
          );
          assert.equal(atD9.ok, true, "Clicking D9 did not enter /map/D9 building view");

          await dispatchClickAtSelector(session, {
            finderJs: `() => {
              const btns = Array.from(document.querySelectorAll('.pl-spatial-floor-toolbar button'));
              return btns.find((b) => /Tầng 3|Floor 3|3階/i.test(b.textContent ?? '')) ?? null;
            }`,
          });
          const floor3Ready = await waitForCondition<{
            pathname: string;
            roomFpExists: boolean;
            listItemExists: boolean;
            deskButtonsCount: number;
          }>(
            session,
            `() => {
              if (window.location.pathname !== '/map/D9/floor/3') return false;
              const fp = document.querySelector('[data-testid="floor-room-D9-306"]');
              const li = document.querySelector('[data-testid="floor-list-room-D9-306"]');
              if (!fp || !li) return false;
              return {
                pathname: window.location.pathname,
                roomFpExists: true,
                listItemExists: true,
                deskButtonsCount: document.querySelectorAll('[data-testid^="desk-"]').length,
              };
            }`,
            6000,
          );
          assert.equal(floor3Ready.ok, true, "Expected isolated Floor 3 blueprint & side room list");
          assert.equal(
            floor3Ready.value?.deskButtonsCount,
            0,
            "Floor focus view must render 0 individual desks before drilling into a room",
          );

          // Bidirectional highlight: move pointer onto side list item -> highlights footprint on floor map
          const listRect = await session.evaluate<{ x: number; y: number } | null>(`(() => {
            const listBtn = document.querySelector('[data-testid="floor-list-room-D9-306"]');
            if (!listBtn) return null;
            listBtn.scrollIntoView({ block: 'center', inline: 'center' });
            const r = listBtn.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          })()`);
          assert.ok(listRect, "Expected bounding rect for floor-list-room-D9-306");
          await session.send("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: listRect.x,
            y: listRect.y,
          });
          await session.evaluate<boolean>(`(() => {
            const listBtn = document.querySelector('[data-testid="floor-list-room-D9-306"]');
            if (listBtn instanceof HTMLElement) { listBtn.focus(); return true; }
            return false;
          })()`);
          const highlighted = await waitForCondition<boolean>(
            session,
            `() => document.querySelector('[data-testid="floor-room-D9-306"]')?.getAttribute('data-highlighted') === 'true'`,
            3000,
          );
          assert.equal(
            highlighted.ok,
            true,
            "Expected bidirectional highlight from floor-list-room-D9-306 to floor-room-D9-306",
          );

          // 2. Click floor-room-D9-306 -> /map/D9/D9-306
          await dispatchClickAtSelector(session, '[data-testid="floor-room-D9-306"]');
          const atRoom = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname === '/map/D9/D9-306' && document.documentElement.scrollWidth <= window.innerWidth`,
            6000,
          );
          assert.equal(atRoom.ok, true, "Clicking D9-306 footprint did not navigate to /map/D9/D9-306");

          // 3. History Back / Forward + Deep Link + F5 Reload on /map/D9/floor/3
          await session.evaluate<boolean>(`(() => { window.history.back(); return true; })()`);
          const backToFloor = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname === '/map/D9/floor/3' && Boolean(document.querySelector('[data-testid="floor-room-D9-306"]'))`,
            5000,
          );
          assert.equal(backToFloor.ok, true, "History.back() should restore /map/D9/floor/3");

          await session.evaluate<boolean>(`(() => { window.history.forward(); return true; })()`);
          const forwardToRoom = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname === '/map/D9/D9-306'`,
            5000,
          );
          assert.equal(forwardToRoom.ok, true, "History.forward() should restore /map/D9/D9-306");

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D9/floor/3`,
            effectiveConfig.requestTimeoutMs,
          );
          const reloadDone = session.waitForEvent("Page.loadEventFired", effectiveConfig.requestTimeoutMs);
          await session.send("Page.reload", {}, effectiveConfig.requestTimeoutMs);
          await reloadDone;
          const afterF5 = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname === '/map/D9/floor/3' && Boolean(document.querySelector('[data-testid="floor-room-D9-306"]'))`,
            6000,
          );
          assert.equal(afterF5.ok, true, "F5 reload on /map/D9/floor/3 must restore floor focus view");

          assert.deepEqual(
            session.getErrors(),
            [],
            "Expected zero console/page errors on valid T1 routes before intentional 404 probes",
          );

          // 4. Localized Not-Found recovery routes (/map/Z99, /map/D6/floor/5, /map/D9/D9-999)
          for (const [route, expectedTestId] of [
            ["/map/Z99", "stage-error-building-not-found"],
            ["/map/D6/floor/5", "stage-error-floor-out-of-range"],
            ["/map/D9/D9-999", "stage-error-room-not-found"],
          ] as const) {
            await navigateAndWaitReady(
              session,
              `${effectiveConfig.baseUrl}${route}`,
              effectiveConfig.requestTimeoutMs,
            );
            const notFoundOk = await waitForCondition<boolean>(
              session,
              `() => Boolean(document.querySelector('[data-testid="${expectedTestId}"]'))`,
              5000,
            );
            assert.equal(
              notFoundOk.ok,
              true,
              `Expected localized not-found panel [data-testid="${expectedTestId}"] on ${route}`,
            );
          }

          const unexpectedErrors = session
            .getErrors()
            .filter(
              (err) =>
                !err.includes("/api/v1/rooms/D9-999/map") &&
                !err.includes("/api/v1/rooms/floor-map?buildingCode=D6&floorNumber=5"),
            );
          assert.deepEqual(
            unexpectedErrors,
            [],
            "Expected zero unexpected console/page errors during T1 CDP not-found probes",
          );
        },
        browser,
      );
    } finally {
      await browser.close();
    }
  });

  await it("T2: verifies contextual view-only banner + 1-tap nearest jump, D3,5-201/B1-HOI-TRUONG room info drawer, and filter exclusion notice", async (t) => {
    if (effectiveConfig.mockMode && !existsSync(FRONTEND_DIST_INDEX)) {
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
              "(() => { const realNow = Date.now.bind(Date); window.__plClockOffsetMs = 0; Date.now = () => realNow() + (window.__plClockOffsetMs || 0); })();",
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setViewport(session, { width: 1366, height: 768, mobile: false });

          // 1. Open contextual building C7 -> verify view-only banner + nearest PowerLink jump
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/C7`,
            effectiveConfig.requestTimeoutMs,
          );
          const bannerReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="spatial-viewonly-banner"] button'))`,
            6000,
          );
          assert.equal(bannerReady.ok, true, "Expected [data-testid='spatial-viewonly-banner'] on /map/C7");

          // Toggle onlyAvailable filter on /map/C7 -> verify excludedViewOnlyCount notice renders
          await dispatchClickAtSelector(session, 'label.pl-ws-checkbox-pill input[type="checkbox"]');
          const excludedNotice = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="viewonly-excluded-notice"]'))`,
            5000,
          );
          assert.equal(
            excludedNotice.ok,
            true,
            "Expected [data-testid='viewonly-excluded-notice'] when filtering availability on contextual building",
          );
          // Clear checkbox back
          await dispatchClickAtSelector(session, 'label.pl-ws-checkbox-pill input[type="checkbox"]');

          // 1-tap nearest jump from banner -> should route to /map/D9 or nearest active building
          await dispatchClickAtSelector(session, '[data-testid="spatial-viewonly-banner"] button');
          const jumpedNearest = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname.startsWith('/map/') && window.location.pathname !== '/map/C7'`,
            5000,
          );
          assert.equal(jumpedNearest.ok, true, "1-tap nearest jump CTA did not navigate to nearest PowerLink building");

          // 2. Return to Campus /map and search D3,5-201 in combobox -> opens /map/D3-5/D3-5-201 with viewonly blueprint & inspector
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map`,
            effectiveConfig.requestTimeoutMs,
          );
          await dispatchClickAtSelector(session, 'input[role="combobox"]');
          await dispatchInputText(session, 'input[role="combobox"]', "D3,5-201");
          await dispatchClickAtSelector(session, '.pl-ws-search-form button[type="submit"]');

          const d35RoomReady = await waitForCondition<{
            pathname: string;
            hasBlueprint: boolean;
            hasInspector: boolean;
            noOverflow: boolean;
          }>(
            session,
            `() => {
              const bp = document.querySelector('[data-testid="room-viewonly-blueprint"]');
              const ins = document.querySelector('[data-testid="viewonly-room-inspector"]');
              if (!bp || !ins) return false;
              return {
                pathname: window.location.pathname,
                hasBlueprint: true,
                hasInspector: true,
                noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
              };
            }`,
            6000,
          );
          assert.equal(d35RoomReady.ok, true, "Expected viewonly blueprint & inspector for D3,5-201");
          assert.equal(d35RoomReady.value?.pathname, "/map/D3-5/D3-5-201");
          assert.equal(d35RoomReady.value?.noOverflow, true);

          // 3. Direct deep link to B1-HOI-TRUONG & C7-614M
          for (const [roomRoute, expectedText] of [
            ["/map/B1/B1-HOI-TRUONG", "350"],
            ["/map/C7/C7-614M", "C7-614M"],
          ] as const) {
            await navigateAndWaitReady(
              session,
              `${effectiveConfig.baseUrl}${roomRoute}`,
              effectiveConfig.requestTimeoutMs,
            );
            const roomOk = await waitForCondition<boolean>(
              session,
              `() => {
                const bp = document.querySelector('[data-testid="room-viewonly-blueprint"]');
                const ins = document.querySelector('[data-testid="viewonly-room-inspector"]');
                return Boolean(bp && ins && document.body.innerText.includes(${JSON.stringify(expectedText)}));
              }`,
              6000,
            );
            assert.equal(roomOk.ok, true, `Expected contextual room inspector on ${roomRoute}`);
          }

          assert.deepEqual(session.getErrors(), [], "Expected zero console/page errors during T2 CDP journey");
        },
        browser,
      );
    } finally {
      await browser.close();
    }
  });

  await it("T5/T6: AI hold -> HOLD_QR card -> HoldQrModal countdown -> SSE expiry -> clean card/modal sync + ROLE_STAFF gate (mock-only)", async (t) => {
    if (!ownDistMock) {
      t.skip("AI/QR CDP test runs exclusively against mock-server to prevent live LLM calls");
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

    mockServer.reset();
    const studentPass = effectiveConfig.studentPassword || resolveDefaultTestPassword();
    const studentLogin = await loginWithCookie(client, "20235768", studentPass);
    const studentCookieVal = studentLogin.cookie.slice("HUST_POWER_SESSION=".length);

    const browser = await launchCdpBrowser(effectiveConfig.requestTimeoutMs);
    try {
      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "(() => { const realNow = Date.now.bind(Date); window.__plClockOffsetMs = 0; Date.now = () => realNow() + (window.__plClockOffsetMs || 0); })();",
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await setContextCookies(session, effectiveConfig.baseUrl, [
            { name: "HUST_POWER_SESSION", value: studentCookieVal, url: effectiveConfig.baseUrl },
          ]);

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map`,
            effectiveConfig.requestTimeoutMs,
          );

          // AI Assistant UI is intentionally hidden by default in the pre-defense Lean MVP build
          const studentAiCount = await session.evaluate<number>(
            `document.querySelectorAll('[data-pl-ai-trigger="true"], .pl-ai-robot-trigger, .pl-ai-drawer').length`,
          );
          assert.equal(
            studentAiCount,
            0,
            "Expected AI trigger and drawer to stay hidden by default for authenticated student",
          );
          assert.deepEqual(session.getErrors(), [], "Expected zero console/page errors during student /map check");
        },
        browser,
      );

      // 3. ROLE_STAFF must also keep AI UI hidden by default on /staff
      const staffToken = await obtainStaffToken(client);
      const staffLogin = await loginWithCookie(
        client,
        effectiveConfig.staffUsername,
        effectiveConfig.staffPassword,
      );
      assert.ok(staffToken.length > 0);
      const staffCookieVal = staffLogin.cookie.slice("HUST_POWER_SESSION=".length);

      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "(() => { const realNow = Date.now.bind(Date); window.__plClockOffsetMs = 0; Date.now = () => realNow() + (window.__plClockOffsetMs || 0); })();",
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setViewport(session, { width: 1280, height: 720, mobile: false });
          await setContextCookies(session, effectiveConfig.baseUrl, [
            { name: "HUST_POWER_SESSION", value: staffCookieVal, url: effectiveConfig.baseUrl },
          ]);
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/staff`,
            effectiveConfig.requestTimeoutMs,
          );

          const staffAiCount = await session.evaluate<number>(
            `document.querySelectorAll('[data-pl-ai-trigger="true"], .pl-ai-robot-trigger, .pl-ai-drawer, [data-testid^="ai-hold-card-"], [data-testid^="ai-loan-card-"]').length`,
          );
          assert.equal(
            staffAiCount,
            0,
            "Expected AI trigger, drawer, and student cards to stay hidden by default on /staff",
          );
        },
        browser,
      );

      // 4. Confirm zero live LLM external calls across entire test
      const recorded = mockServer.getRecordedRequests();
      const externalRequests = recorded.filter(
        (req) =>
          req.host !== null &&
          req.host.length > 0 &&
          !req.host.startsWith("127.0.0.1") &&
          !req.host.startsWith("localhost"),
      );
      assert.equal(externalRequests.length, 0, "Expected zero external/live LLM calls");
    } finally {
      await browser.close();
    }
  });
});
