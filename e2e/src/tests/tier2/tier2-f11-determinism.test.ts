import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { generateSyntheticStudentCode, HttpClient } from "../../client.js";
import { loadConfig } from "../../config.js";
import { hasButtonNoUnderlineRule, hasDesktopHiddenSelectorRule } from "../../css-parser.js";
import {
  createAuthenticatedStudent,
  findAvailableDesk,
  findCounterByCode,
  obtainSharedStudent,
  obtainStaffToken,
  STUDENT_CODE_REGEX,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #11 — E2E Harness Determinism & Cleanup Resilience", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("TestTracker.cleanupAll tolerates already-cancelled holds and already-left desks without throwing", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const d9 = await findCounterByCode(client, "D9-T1");
    const { desk } = await findAvailableDesk(client, "D9-306");

    const checkIn = await client.checkInDesk(
      desk.id,
      { studentCode, portCount: 1 },
      { bearerToken: token },
    );
    assert.equal(checkIn.status, 201);
    assert.ok(checkIn.json);
    tracker.trackDeskSession({
      deskId: checkIn.json.deskId,
      studentCode,
      sessionId: checkIn.json.sessionId,
      bearerToken: token,
    });

    const hold = await client.createHold(
      {
        counterId: d9.id,
        studentCode,
        needExtensionCord: false,
      },
      { bearerToken: token },
    );
    assert.equal(hold.status, 201);
    assert.ok(hold.json);
    tracker.trackHold({ holdId: hold.json.holdId, studentCode, bearerToken: token });

    // Clean resources manually before calling TestTracker.cleanupAll.
    const leaveRes = await client.leaveDesk(desk.id, { studentCode }, { bearerToken: token });
    assert.equal(leaveRes.status, 200);
    const cancelRes = await client.cancelHold(hold.json.holdId, studentCode, {
      bearerToken: token,
    });
    assert.equal(cancelRes.status, 200);

    const summary = await tracker.cleanupAll(client);
    assert.equal(summary.errors.length, 0);
    assert.equal(summary.cancelledHolds, 0);
    assert.equal(summary.leftDesks, 0);
  });

  await it("TestTracker retains tracked loans across tokenless cleanup until staffToken is supplied", async () => {
    const tracker = new TestTracker();
    const { studentCode: student } = await createAuthenticatedStudent(client, "T2RET");
    const staffToken = await obtainStaffToken(client);
    const d9Before = await findCounterByCode(client, "D9-T1");

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: student,
        counterId: d9Before.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9Before.id });

      const withoutToken = await tracker.cleanupAll(client);
      assert.equal(withoutToken.returnedLoans, 0);
      assert.equal(withoutToken.errors.length, 1);
      assert.equal(withoutToken.errors[0]?.kind, "loan");
      assert.equal(withoutToken.errors[0]?.id, checkout.json.loanId);

      const withToken = await tracker.cleanupAll(client, staffToken);
      assert.equal(withToken.returnedLoans, 1);
      assert.equal(withToken.errors.length, 0);
    } finally {
      await tracker.cleanupAll(client, staffToken);
    }

    const d9After = await findCounterByCode(client, "D9-T1");
    assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
  });

  await it("TestTracker.cleanupAll is idempotent across repeated consecutive calls", async () => {
    const tracker = new TestTracker();
    const { studentCode: student } = await createAuthenticatedStudent(client, "T2IDM");
    const staffToken = await obtainStaffToken(client);
    const d9Before = await findCounterByCode(client, "D9-T1");

    const checkout = await client.staffCheckout(staffToken, {
      studentCodeOrQr: student,
      counterId: d9Before.id,
      needExtensionCord: false,
    });
    assert.equal(checkout.status, 201);
    assert.ok(checkout.json);
    tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9Before.id });

    const first = await tracker.cleanupAll(client, staffToken);
    assert.equal(first.returnedLoans, 1);
    assert.equal(first.errors.length, 0);

    const second = await tracker.cleanupAll(client, staffToken);
    assert.equal(second.returnedLoans, 0);
    assert.equal(second.cancelledHolds, 0);
    assert.equal(second.leftDesks, 0);
    assert.equal(second.errors.length, 0);

    const d9After = await findCounterByCode(client, "D9-T1");
    assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
  });

  await it("generateSyntheticStudentCode handles long, special-character, and empty prefixes across 100 calls", () => {
    const inputs = ["", "   ", "LONG_PREFIX_12345", "bad!@#$%prefix", "T2"];
    const allCodes: string[] = [];

    for (let i = 0; i < 100; i += 1) {
      const prefix = inputs[i % inputs.length] ?? "E2E";
      const code = generateSyntheticStudentCode(prefix);
      assert.match(code, STUDENT_CODE_REGEX);
      assert.ok(code.length >= 6 && code.length <= 20);
      allCodes.push(code);
    }

    assert.equal(new Set(allCodes).size, 100);
  });

  await it("loadConfig normalizes trailing slashes, fallback URLs, negative timeouts, and mock flags safely", () => {
    const edge = loadConfig({
      E2E_BASE_URL: "http://localhost:3000///",
      E2E_DIRECT_BACKEND_URL: "http://localhost:8081//",
      E2E_AI_URL: "http://localhost:8000///",
      E2E_REQUEST_TIMEOUT_MS: "-500",
      E2E_MOCK_MODE: "TRUE",
    });

    assert.equal(edge.baseUrl, "http://localhost:3000");
    assert.equal(edge.apiUrl, "http://localhost:8081");
    assert.equal(edge.aiUrl, "http://localhost:8000");
    assert.equal(edge.requestTimeoutMs, 10_000);
    assert.equal(edge.mockMode, true);
    assert.ok(edge.staffPassword.length > 0);
    assert.ok(edge.adminPassword.length > 0);
    assert.ok(edge.studentPassword.length > 0);

    const nonNumeric = loadConfig({ E2E_REQUEST_TIMEOUT_MS: "abc", E2E_MOCK_MODE: "0" });
    assert.equal(nonNumeric.requestTimeoutMs, 10_000);
    assert.equal(nonNumeric.mockMode, false);
    assert.equal(nonNumeric.staffPassword, "");
    assert.equal(nonNumeric.adminPassword, "");
    assert.equal(nonNumeric.studentPassword, "");

    const withHustFallback = loadConfig({
      HUST_POWER_STAFF_PASSWORD: "StaffEnvPass!1",
      E2E_USE_DEFAULT_TEST_PASSWORD: "1",
    });
    assert.equal(withHustFallback.staffPassword, "StaffEnvPass!1");
    assert.ok(withHustFallback.adminPassword.length > 0);
    assert.ok(withHustFallback.studentPassword.length > 0);
  });

  await it("css-parser matches classic and LightningCSS Level 4 desktop media rules while rejecting tablet-only bounds", () => {
    const validDesktopCases = [
      "@media (min-width: 768px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (min-width: 1024px) { .a, .pl-ws-mobile-controls { display: none; } }",
      "@media (width>=768px){.a,.pl-ws-mobile-controls{display:none}}",
      "@media (width >= 768px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (768px <= width) { .pl-ws-mobile-controls { display: none; } }",
      "@media (width > 767px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (width >= 1024px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (width>=1024px){.pl-ws-mobile-controls{display:none}}",
      "@media (min-width: 768px), (width >= 1024px) { .pl-ws-mobile-controls { display: none; } }",
    ];
    for (const css of validDesktopCases) {
      assert.equal(
        hasDesktopHiddenSelectorRule(css, "pl-ws-mobile-controls"),
        true,
        `Expected true for desktop CSS: ${css}`,
      );
    }

    const rejectedNonDesktopCases = [
      "@media (min-width: 768px) and (max-width: 1023px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (min-width: 768px) and (max-device-width: 1023px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (width>=768px) and (width<=1023px){.pl-ws-mobile-controls{display:none}}",
      "@media (768px <= width <= 1023px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (width >= 768px) and (width < 1024px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (1023px >= width) { .pl-ws-mobile-controls { display: none; } }",
      "@media not all and (min-width: 768px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (min-width: 480px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (min-width: 768px), (min-width: 400px) { .pl-ws-mobile-controls { display: none; } }",
      "@media (max-width: 767px), (min-width: 768px) { .pl-ws-mobile-controls { display: none; } }",
      "@media print, (min-width: 768px) { .pl-ws-mobile-controls { display: none; } }",
    ];
    for (const css of rejectedNonDesktopCases) {
      assert.equal(
        hasDesktopHiddenSelectorRule(css, "pl-ws-mobile-controls"),
        false,
        `Expected false for non-desktop/bounded CSS: ${css}`,
      );
    }

    assert.equal(hasButtonNoUnderlineRule(".pl-btn,a.pl-btn{text-decoration:none}"), true);
    assert.equal(hasButtonNoUnderlineRule(".pl-btn-ghost{text-decoration:none}"), false);
  });
});
