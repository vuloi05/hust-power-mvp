import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { runCdpRound7UiAudit } from "../../cdp-browser.js";
import type { HttpClient } from "../../client.js";
import type { E2EConfig } from "../../config.js";
import { loginWithCookie } from "../tier1/_helpers.js";
import {
  assertCleanTrackerCleanup,
  assertPresent,
  createTargetSession,
  findCounterByCode,
  findFreeDesk,
  getRoomMapOrThrow,
  requireStaffToken,
  type TargetSession,
} from "../tier3/tier3-helpers.js";

await describe("Tier 4 Round 7 — Brand Intro Splash, 3D Robot AI Popup & Responsive Icon-Only/Text UI", async () => {
  let session: TargetSession;
  let client: HttpClient;
  let config: E2EConfig;
  let staffToken: string;

  before(async () => {
    session = await createTargetSession();
    client = session.client;
    config = session.config;
    staffToken = await requireStaffToken(client);
  });

  after(async () => {
    await session.close();
  });

  await it("T4-17: verifies Brand Intro Splash, 3D Robot AI Trigger + compact bottom-right popup, WebGL fallback, and 4-viewport Icon-Only/Icon+Text symmetry", async () => {
    const tracker = new TestTracker();
    const [studentSession, staffSession, adminSession] = await Promise.all([
      loginWithCookie(client, config.studentUsername, config.studentPassword),
      loginWithCookie(client, config.staffUsername, config.staffPassword),
      loginWithCookie(client, config.adminUsername, config.adminPassword),
    ]);

    const studentCode = studentSession.user.studentCode ?? config.studentUsername;
    const studentToken = studentSession.token;

    try {
      // Ensure student has an active desk session and an active 100W hold so PinnedActiveBar
      // renders on 375x812 mobile and tests AI Robot Trigger clearance above both bottom bars.
      const existingDesk = await client.getStudentActiveDesk({ bearerToken: studentToken });
      if (existingDesk.status !== 200) {
        const roomMap = await getRoomMapOrThrow(client, "D9-306");
        const desk = findFreeDesk(roomMap);
        const checkInRes = await client.studentCheckInDesk(
          desk.id,
          { studentCode },
          { bearerToken: studentToken },
        );
        assert.equal(
          checkInRes.status,
          201,
          `T4-17 desk check-in failed (${checkInRes.status}): ${checkInRes.rawText}`,
        );
        const checkedIn = assertPresent(checkInRes.json, "T4-17 desk check-in response");
        tracker.trackDeskSession({
          deskId: checkedIn.deskId,
          studentCode,
          sessionId: checkedIn.sessionId,
          bearerToken: studentToken,
        });
      }

      const existingLending = await client.getStudentLendingStatus({ bearerToken: studentToken });
      assert.equal(existingLending.status, 200);
      if (!existingLending.json?.activeHold && !existingLending.json?.activeLoan) {
        const counter = await findCounterByCode(client, "D9-T1");
        const holdRes = await client.studentCreateHold(
          {
            counterId: counter.id,
            studentCode,
            needExtensionCord: false,
          },
          { bearerToken: studentToken },
        );
        assert.equal(
          holdRes.status,
          201,
          `T4-17 hold creation failed (${holdRes.status}): ${holdRes.rawText}`,
        );
        const createdHold = assertPresent(holdRes.json, "T4-17 created hold");
        tracker.trackHold({
          holdId: createdHold.holdId,
          studentCode,
          bearerToken: studentToken,
        });
      }

      const report = await runCdpRound7UiAudit({
        baseUrl: config.baseUrl,
        timeoutMs: config.requestTimeoutMs,
        aiReplyTimeoutMs: config.mockMode
          ? Math.max(config.requestTimeoutMs, 15_000)
          : Math.max(config.requestTimeoutMs, 60_000),
        allowAiPromptDispatch: config.mockMode,
        studentCookie: studentSession.cookie.slice("HUST_POWER_SESSION=".length),
        staffCookie: staffSession.cookie.slice("HUST_POWER_SESSION=".length),
        adminCookie: adminSession.cookie.slice("HUST_POWER_SESSION=".length),
      });

      assert.equal(report.consoleErrorsObserved, 0, "Expected 0 console/page errors across Round 7 CDP audit");
      assert.ok(
        report.splashElapsedByViewport["1280x720"] !== undefined &&
          report.splashElapsedByViewport["375x812"] !== undefined,
        "Expected BrandIntroSplash auto-dismiss measurements on desktop and mobile",
      );
      for (const [vp, elapsed] of Object.entries(report.splashElapsedByViewport)) {
        assert.ok(
          elapsed >= 2200 && elapsed <= 3800,
          `BrandIntroSplash auto-dismiss on ${vp} took ${elapsed}ms (expected [2200, 3800]ms)`,
        );
      }
      assert.ok(
        report.splashDismissedBySkipMs >= 0 && report.splashDismissedBySkipMs < 1500,
        `Skip dismissal took ${report.splashDismissedBySkipMs}ms`,
      );
      assert.ok(
        report.splashDismissedByEscapeMs >= 0 && report.splashDismissedByEscapeMs < 1500,
        `Escape dismissal took ${report.splashDismissedByEscapeMs}ms`,
      );
      assert.equal(report.splashAntiCaroVerified, true, "Expected BrandIntroSplash anti-caro and no-progress-bar verification");
      assert.ok(
        report.authRoutesAiHiddenChecked >= 4,
        `Expected >= 4 unauthenticated auth route AI-hidden checks, got ${report.authRoutesAiHiddenChecked}`,
      );
      assert.ok(report.robotRoutesChecked >= 12, `Expected >= 12 authenticated route/viewport checks, got ${report.robotRoutesChecked}`);
      assert.equal(report.mobileClearanceChecked, true, "Expected mobile PinnedActiveBar + MobileBottomNav clearance check");
      assert.equal(report.footerOverlapChecked, true, "Expected desktop/1920x1080 footer overlap check across workspace routes");
      assert.equal(report.headerControlsChecked, true, "Expected ThemeToggle + LanguageSwitcher responsiveness check while AI drawer is open");
      assert.equal(report.webglFallbackChecked, true, "Expected WebGL fallback SVG check");
      assert.equal(
        report.aiChatRoundTripChecked,
        config.mockMode,
        config.mockMode
          ? "Expected full AI mock chat round-trip in --mock mode"
          : "Expected live AI chat submission to be skipped under anti-spam policy",
      );
      assert.ok(
        report.popupBoundsDesktop.width >= 320 && report.popupBoundsDesktop.width <= 460,
        `Desktop popup width ${report.popupBoundsDesktop.width}px outside [320, 460]`,
      );
      assert.ok(
        report.popupBoundsDesktop.height < report.popupBoundsDesktop.innerHeight * 0.88,
        `Desktop popup height ${report.popupBoundsDesktop.height}px >= 88% of ${report.popupBoundsDesktop.innerHeight}px`,
      );
      assert.ok(
        report.popupHeaderHeightPx > 0 && report.popupHeaderHeightPx <= 56,
        `AI popup header height ${report.popupHeaderHeightPx}px outside (0, 56]`,
      );
      assert.ok(
        report.popupMessagesRatio >= 0.70,
        `AI popup messages viewport ratio ${report.popupMessagesRatio} < 0.70`,
      );
      assert.equal(
        report.composerGrammarlyDisabled,
        true,
        "Expected AI composer pill with Grammarly-disabled textarea attributes",
      );
      assert.ok(
        report.responsiveChecksCount >= 10,
        `Expected >= 10 responsive button checks, got ${report.responsiveChecksCount}`,
      );
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });
});
