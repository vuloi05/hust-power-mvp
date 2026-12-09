import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type CdpPageSession,
  dispatchClickAtSelector,
  dispatchEscapeKey,
  dispatchInputText,
  findBrowserExecutable,
  launchCdpBrowser,
  setContextCookies,
  setPreloadScript,
  setViewport,
  verifyCdpNoMaxAgeRevalidation,
  waitForCondition,
  withIsolatedCdpPage,
} from "../../cdp-browser.js";
import { TestTracker } from "../../cleanup.js";
import { generateSyntheticStudentCode, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer, type MockServerInstance } from "../../mock-server.js";
import {
  obtainAdminToken,
  obtainStaffToken,
  registerAndVerifyStudent,
} from "../tier1/_helpers.js";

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

await describe("Tier 4 Round 19 — Public /map & /lending, Column Removal, Sheet, Online Status, Profile & Change Password UI", async () => {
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

  await it("verifies guest / -> /map, public /lending popup + locked TQB-T4, /map sheet & legend removal, and zero AI leak", async (t) => {
    if (effectiveConfig.mockMode && !existsSync(FRONTEND_DIST_INDEX)) {
      t.skip("frontend/dist/index.html is not built; skipping real-SPA CDP verification");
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
            { width: 768, height: 1024, mobile: false },
            { width: 1366, height: 768, mobile: false },
            { width: 1920, height: 1080, mobile: false },
          ] as const) {
            await setViewport(session, vp);
            await navigateAndWaitReady(
              session,
              `${effectiveConfig.baseUrl}/`,
              effectiveConfig.requestTimeoutMs,
            );
            const mapState = await waitForCondition<{
              pathname: string;
              hasLeftRail: boolean;
              hasCampusStrip: boolean;
              hasFooterHint: boolean;
              hasAiTrigger: boolean;
              hasAiDrawer: boolean;
              overflowX: boolean;
            }>(
              session,
              `() => {
                if (window.location.pathname !== '/map') return false;
                return {
                  pathname: window.location.pathname,
                  hasLeftRail: Boolean(document.querySelector('.pl-ws-rooms-rail')),
                  hasCampusStrip: Boolean(document.querySelector('.pl-spatial-campus-strip')),
                  hasFooterHint: Boolean(document.querySelector('.pl-spatial-footer-hint')),
                  hasAiTrigger: Boolean(document.querySelector('[data-pl-ai-trigger="true"], .pl-ai-robot-trigger')),
                  hasAiDrawer: Boolean(document.querySelector('.pl-ai-drawer')),
                  overflowX: document.documentElement.scrollWidth > window.innerWidth,
                };
              }`,
              5000,
            );
            assert.equal(mapState.ok, true, `Guest / did not redirect to /map @ ${vp.width}x${vp.height}`);
            assert.equal(mapState.value?.hasLeftRail, false, ".pl-ws-rooms-rail must be removed");
            assert.equal(mapState.value?.hasCampusStrip, false, ".pl-spatial-campus-strip must be removed");
            assert.equal(mapState.value?.hasFooterHint, false, ".pl-spatial-footer-hint must be removed");
            assert.equal(mapState.value?.hasAiTrigger, false, "Guest /map must hide AI trigger");
            assert.equal(mapState.value?.hasAiDrawer, false, "Guest /map must hide AI drawer");
            assert.equal(mapState.value?.overflowX, false, `Overflow on guest /map @ ${vp.width}x${vp.height}`);
          }

          // Check U1/U2 4-level stage drill-down (campus -> building -> /map/D9/floor/3 -> back) and OutletFilterBar autocomplete
          await setViewport(session, { width: 1366, height: 768, mobile: false });
          const d9TriggerReady = await waitForCondition<boolean>(
            session,
            `() => !document.querySelector('.pl-spatial-breadcrumbs .pl-chip-loading') && Boolean(
              document.querySelector('[data-building-code="D9"], [data-testid="spatial-3d-canvas"], .pl-bp-campus-viewport')
            )`,
            6000,
          );
          assert.equal(d9TriggerReady.ok, true, "Expected spatial campus stage on /map");
          await session.evaluate<boolean>(
            `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
          );
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D9`,
            effectiveConfig.requestTimeoutMs,
          );
          const floorToolbarReady = await waitForCondition<boolean>(
            session,
            `() => document.querySelectorAll('.pl-spatial-floor-toolbar button').length >= 3`,
            6000,
          );
          assert.equal(floorToolbarReady.ok, true, "Expected .pl-spatial-floor-toolbar floor buttons on /map/D9");
          await dispatchClickAtSelector(session, {
            finderJs: `() => {
              const btns = Array.from(document.querySelectorAll('.pl-spatial-floor-toolbar button'));
              return btns.find((b) => /Tầng 3|Floor 3|3階/i.test(b.textContent ?? '')) ?? btns[2] ?? null;
            }`,
          });
          const floorSynced = await waitForCondition<boolean>(
            session,
            `() => window.location.pathname === '/map/D9/floor/3' && document.documentElement.scrollWidth <= window.innerWidth`,
            6000,
          );
          assert.equal(floorSynced.ok, true, "Expected 4-level drill-down to sync /map/D9/floor/3 without overflow");
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map`,
            effectiveConfig.requestTimeoutMs,
          );

          await dispatchClickAtSelector(session, 'input[role="combobox"]');
          await dispatchInputText(session, 'input[role="combobox"]', 'D9');
          const listboxOpen = await waitForCondition<boolean>(
            session,
            `() => document.querySelectorAll('[role="listbox"] [role="option"]').length > 0`,
            3000,
          );
          assert.equal(listboxOpen.ok, true, "Expected OutletFilterBar room/desk suggestions listbox");

          // Navigate unauthenticated to /lending: verify no side QuickHoldPanel, locked TQB-T4, popup-then-login on D9-T1
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/lending`,
            effectiveConfig.requestTimeoutMs,
          );
          const lendingState = await waitForCondition<{
            pathname: string;
            hasHoldPanel: boolean;
            hasAiTrigger: boolean;
            tqbT4Locked: boolean;
          }>(
            session,
            `() => {
              if (window.location.pathname !== '/lending') return false;
              const cards = Array.from(document.querySelectorAll('.pl-ws-counter-card, button.pl-ws-counter-select-btn'));
              if (cards.length === 0) return false;
              const tqbCardBtn = Array.from(document.querySelectorAll('button')).find((b) =>
                (b.textContent ?? '').includes('TQB-T4'),
              );
              const tqbLocked = Boolean(
                tqbCardBtn &&
                  (tqbCardBtn.hasAttribute('disabled') || tqbCardBtn.getAttribute('aria-disabled') === 'true'),
              );
              return {
                pathname: window.location.pathname,
                hasHoldPanel: Boolean(document.querySelector('.pl-ws-hold-panel')),
                hasAiTrigger: Boolean(document.querySelector('[data-pl-ai-trigger="true"], .pl-ai-robot-trigger')),
                tqbT4Locked: tqbLocked,
              };
            }`,
            5000,
          );
          assert.equal(lendingState.ok, true, "Guest /lending did not render counters");
          assert.equal(lendingState.value?.hasHoldPanel, false, "Right-hand .pl-ws-hold-panel must be removed");
          assert.equal(lendingState.value?.hasAiTrigger, false, "Guest /lending must hide AI trigger");
          assert.equal(lendingState.value?.tqbT4Locked, true, "Out-of-stock TQB-T4 must be disabled/aria-disabled");

          // Clicking locked TQB-T4 must not open any dialog
          await session.evaluate<boolean>(`(() => {
            const btn = Array.from(document.querySelectorAll('button')).find((b) =>
              (b.textContent ?? '').includes('TQB-T4'),
            );
            if (btn) btn.click();
            return true;
          })()`);
          const dialogAfterLockedClick = await session.evaluate<boolean>(
            `Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))`,
          );
          assert.equal(dialogAfterLockedClick, false, "Clicking locked TQB-T4 must not open a dialog");

          // Clicking ready D9-T1 opens QuickHoldModal with inline sign-in prompt
          const d9Opened = await session.evaluate<boolean>(`(() => {
            const btn = Array.from(document.querySelectorAll('button')).find((b) =>
              (b.textContent ?? '').includes('D9-T1'),
            );
            if (!btn) return false;
            btn.click();
            return true;
          })()`);
          assert.equal(d9Opened, true, "Expected ready D9-T1 button on /lending");
          const loginPromptInModal = await waitForCondition<boolean>(
            session,
            `() => {
              const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
              if (!dialog) return false;
              const hasLoginLink = Boolean(dialog.querySelector('a[href*="/login"], button'));
              return (dialog.textContent ?? '').includes('D9-T1') && hasLoginLink;
            }`,
            4000,
          );
          assert.equal(loginPromptInModal.ok, true, "Expected QuickHoldModal with login prompt for guest");

          const revalidation = await verifyCdpNoMaxAgeRevalidation(
            session,
            "/api/v1/counters",
            effectiveConfig.requestTimeoutMs,
          );
          assert.equal(revalidation.servedFromCacheCount, 0);
          assert.equal(revalidation.firstCacheControl.toLowerCase().includes("no-cache"), true);
          assert.equal(revalidation.firstCacheControl.toLowerCase().includes("max-age=15"), false);

          assert.equal(
            session.getErrors().length,
            0,
            `Unexpected console/page/HTTP errors in guest /map + /lending audit: ${session.getErrors().join(" | ")}`,
          );
          assert.equal(
            session.getHttpErrors().length,
            0,
            `Unexpected >=400 HTTP responses in guest /map + /lending audit: ${session.getHttpErrors().join(" | ")}`,
          );
        },
        browser,
      );
    } finally {
      await browser.close();
    }
  });

  await it("verifies authenticated OnlineStatusBadge, ARIA AccountMenu, Profile edit, Change Password & Duration Picker in browser", async (t) => {
    if (effectiveConfig.mockMode && !existsSync(FRONTEND_DIST_INDEX)) {
      t.skip("frontend/dist/index.html is not built; skipping real-SPA CDP verification");
      return;
    }
    if (!findBrowserExecutable()) {
      t.skip("No headless Chrome/Edge executable available for CDP verification");
      return;
    }

    const tracker = new TestTracker();
    const adminToken = await obtainAdminToken(client);
    const staffToken = await obtainStaffToken(client);
    const studentCode = generateSyntheticStudentCode("R19UI");
    const oldPass = "R19UiOldPass!2026";
    const newPass = "R19UiNewPass!2026";

    const { user, sessionCookie: studentCookieFull } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "R19 Browser Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: oldPass,
    });
    const userId = user.id ?? 0;
    const sessionCookieVal = studentCookieFull.slice("HUST_POWER_SESSION=".length);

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
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setViewport(session, { width: 1366, height: 768, mobile: false });
          await setContextCookies(session, effectiveConfig.baseUrl, [
            { name: "HUST_POWER_SESSION", value: sessionCookieVal, url: effectiveConfig.baseUrl },
          ]);

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/lending`,
            effectiveConfig.requestTimeoutMs,
          );

          // Open Account Menu and verify OnlineStatusBadge replaces legacy health copy + ARIA menu semantics
          const accountTriggerClicked = await session.evaluate<boolean>(`(() => {
            const btn = document.querySelector('header button[aria-haspopup="menu"]');
            if (!(btn instanceof HTMLElement)) return false;
            btn.click();
            return true;
          })()`);
          assert.equal(accountTriggerClicked, true, "Expected header account menu trigger with aria-haspopup='menu'");

          const menuCheck = await waitForCondition<{
            hasRoleMenu: boolean;
            hasLegacyHealthCopy: boolean;
            hasOnlineStatusCopy: boolean;
          }>(
            session,
            `() => {
              const menu = document.querySelector('[role="menu"]');
              if (!menu) return false;
              const txt = menu.textContent ?? '';
              return {
                hasRoleMenu: menu.querySelectorAll('[role="menuitem"]').length >= 3,
                hasLegacyHealthCopy: /Máy chủ sẵn sàng|Trạng thái hệ thống/i.test(txt),
                hasOnlineStatusCopy: /Trực tuyến|Online|オンライン/i.test(txt),
              };
            }`,
            4000,
          );
          assert.equal(menuCheck.ok, true, "Expected ARIA role='menu' account dropdown");
          assert.equal(menuCheck.value?.hasRoleMenu, true);
          assert.equal(menuCheck.value?.hasLegacyHealthCopy, false, "Legacy 'Máy chủ sẵn sàng' must be removed");
          assert.equal(menuCheck.value?.hasOnlineStatusCopy, true, "Expected user-facing OnlineStatusBadge");

          // Open Profile Modal from menu item, verify read-only email, update displayName
          const openedProfile = await session.evaluate<boolean>(`(() => {
            const items = Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"]'));
            const prof = items.find((el) => /Hồ sơ cá nhân|Thông tin cá nhân|Profile|プロフィール/i.test(el.textContent ?? ''));
            if (!(prof instanceof HTMLElement)) return false;
            prof.click();
            return true;
          })()`);
          assert.equal(openedProfile, true, "Expected Profile menu item");
          const profDialogReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[role="dialog"][aria-modal="true"] input[type="text"]:not([readonly])'))`,
            4000,
          );
          assert.equal(profDialogReady.ok, true, "Expected ProfileModal dialog");

          await dispatchInputText(
            session,
            '[role="dialog"][aria-modal="true"] input[type="text"]:not([readonly])',
            "R19 Updated Name",
          );
          await dispatchClickAtSelector(
            session,
            '[role="dialog"][aria-modal="true"] button[type="submit"]',
          );
          const headerUpdated = await waitForCondition<boolean>(
            session,
            `() => (document.querySelector('header')?.textContent ?? '').includes('R19 Updated Name')`,
            5000,
          );
          assert.equal(headerUpdated.ok, true, "Header must refresh displayName without reload");
          await dispatchEscapeKey(session);
          await waitForCondition<boolean>(
            session,
            `() => !document.querySelector('[role="dialog"][aria-modal="true"]')`,
            3000,
          );

          // Open Change Password Modal, submit valid change, verify login with new password works
          await session.evaluate<boolean>(`(() => {
            const btn = document.querySelector('header button[aria-haspopup="menu"]');
            if (!(btn instanceof HTMLElement)) return false;
            btn.click();
            return true;
          })()`);
          const openedPwd = await waitForCondition<boolean>(
            session,
            `() => {
              const items = Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"]'));
              const item = items.find((el) => /Đổi mật khẩu|Change password|パスワード変更/i.test(el.textContent ?? ''));
              if (!(item instanceof HTMLElement)) return false;
              item.click();
              return true;
            }`,
            3000,
          );
          assert.equal(openedPwd.ok, true, "Expected Change Password menu item");
          const pwdInputsReady = await waitForCondition<boolean>(
            session,
            `() => document.querySelectorAll('[role="dialog"][aria-modal="true"] input[autocomplete="current-password"], [role="dialog"][aria-modal="true"] input[autocomplete="new-password"]').length >= 3`,
            4000,
          );
          assert.equal(pwdInputsReady.ok, true, "Expected current/new/confirm password inputs with autocomplete");

          await dispatchInputText(
            session,
            '[role="dialog"][aria-modal="true"] input[autocomplete="current-password"]',
            oldPass,
          );
          const newInputsCount = await session.evaluate<number>(
            `document.querySelectorAll('[role="dialog"][aria-modal="true"] input[autocomplete="new-password"]').length`,
          );
          assert.ok(newInputsCount >= 2);
          await session.evaluate<boolean>(`(() => {
            const inputs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"] input[autocomplete="new-password"]'));
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            for (const inp of inputs) {
              if (inp instanceof HTMLInputElement && setter) {
                setter.call(inp, ${JSON.stringify(newPass)});
                inp.dispatchEvent(new Event('input', { bubbles: true }));
              }
            }
            return true;
          })()`);
          await dispatchClickAtSelector(
            session,
            '[role="dialog"][aria-modal="true"] button[type="submit"]',
          );
          const pwdSuccessBanner = await waitForCondition<{ hasSuccess: boolean; fieldsCleared: boolean }>(
            session,
            `() => {
              const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
              if (!dialog) return false;
              const banner = dialog.querySelector('.is-success[role="status"]');
              if (!banner) return false;
              const inputs = Array.from(dialog.querySelectorAll('input[autocomplete="current-password"], input[autocomplete="new-password"]'));
              const fieldsCleared = inputs.every((inp) => inp instanceof HTMLInputElement && inp.value === '');
              return { hasSuccess: true, fieldsCleared };
            }`,
            6000,
          );
          assert.equal(pwdSuccessBanner.ok, true, "ChangePasswordModal should render success banner");
          assert.equal(pwdSuccessBanner.value?.fieldsCleared, true, "ChangePasswordModal must clear sensitive fields after success");
          await dispatchEscapeKey(session);
          const pwdModalClosed = await waitForCondition<boolean>(
            session,
            `() => !document.querySelector('[role="dialog"][aria-modal="true"]')`,
            3000,
          );
          assert.equal(pwdModalClosed.ok, true, "ChangePasswordModal should close on Escape");

          const newLoginRes = await client.login({ username: studentCode, password: newPass });
          assert.equal(newLoginRes.status, 200, "New password should authenticate via API");
          const oldLoginRes = await client.login({ username: studentCode, password: oldPass });
          assert.equal(oldLoginRes.status, 401, "Old password must be rejected after UI change");

          // Verify QuickHoldModal duration picker on /lending as authenticated student
          const d9Ready = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="counter-card-D9-T1"]'))`,
            4000,
          );
          assert.equal(d9Ready.ok, true, "Expected [data-testid='counter-card-D9-T1'] on /lending");
          await dispatchClickAtSelector(session, '[data-testid="counter-card-D9-T1"]');
          const durationReady = await waitForCondition<{
            has30: boolean;
            has60: boolean;
            has90: boolean;
            has120: boolean;
            has180: boolean;
            has240: boolean;
          }>(
            session,
            `() => {
              const submit = document.querySelector('[data-testid="quick-hold-modal-submit"]');
              const p60 = document.querySelector('[data-testid="hold-duration-60"]');
              if (!submit || !p60) return false;
              return {
                has30: Boolean(document.querySelector('[data-testid="hold-duration-30"]')),
                has60: Boolean(p60),
                has90: Boolean(document.querySelector('[data-testid="hold-duration-90"]')),
                has120: Boolean(document.querySelector('[data-testid="hold-duration-120"]')),
                has180: Boolean(document.querySelector('[data-testid="hold-duration-180"]')),
                has240: Boolean(document.querySelector('[data-testid="hold-duration-240"]')),
              };
            }`,
            4000,
          );
          assert.equal(durationReady.ok, true, "Expected QuickHoldModal duration pills & submit button");
          assert.deepEqual(durationReady.value, {
            has30: true,
            has60: true,
            has90: true,
            has120: true,
            has180: false,
            has240: false,
          });
          await dispatchClickAtSelector(session, '[data-testid="hold-duration-60"]');
          await dispatchClickAtSelector(session, '[data-testid="quick-hold-modal-submit"]');
          const holdRendered = await waitForCondition<string>(
            session,
            `() => {
              const card = document.querySelector('.pl-ws-active-hold-card');
              if (!card) return false;
              return card.textContent ?? '';
            }`,
            6000,
          );
          assert.equal(holdRendered.ok, true, "Expected active hold card after QuickHoldModal submit");
          assert.ok(holdRendered.value?.includes("60"), "Expected requestedLoanMinutes=60 badge on active hold card");
          const activeToken = newLoginRes.json?.token ?? "";
          const stStatus = await client.getStudentLendingStatus({ bearerToken: activeToken });
          if (stStatus.json?.activeHold) {
            tracker.trackHold({
              holdId: stStatus.json.activeHold.holdId,
              studentCode,
              bearerToken: activeToken,
            });
          }

          assert.equal(
            session.getErrors().length,
            0,
            `Unexpected console/page errors in R19 UI journey: ${session.getErrors().join(" | ")}`,
          );
        },
        browser,
      );
    } finally {
      await browser.close();
      await tracker.cleanupAll(client, staffToken);
      if (userId > 0) {
        await client.adminPatchUser(adminToken, userId, { enabled: false });
      }
    }
  });
});
