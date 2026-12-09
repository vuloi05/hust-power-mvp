import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { generateSyntheticStudentCode, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  findCounterByCode,
  obtainAdminToken,
  obtainSharedStudent,
  obtainStaffToken,
  obtainStaffTokenForCounter,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #05 — 100W Power Bank Lending Boundaries & State Transitions", async () => {
  let config: E2EConfig;
  let client: HttpClient;
  let staffToken: string;

  before(async () => {
    config = loadConfig();
    client = new HttpClient(config);
    staffToken = await obtainStaffToken(client);
  });

  await it("returns 409 OUT_OF_STOCK with nearest TQB-T3 alternative on TQB-T4 and validates battery/counterId bounds", async () => {
    const [student, tqbT4, d9] = await Promise.all([
      obtainSharedStudent(client, "RO"),
      findCounterByCode(client, "TQB-T4"),
      findCounterByCode(client, "D9-T1"),
    ]);

    const [oosRes, oosCordRes, negBatt, overBatt, zeroCounter, negCounter] = await Promise.all([
      client.createHold(
        { counterId: tqbT4.id, studentCode: student.studentCode, needExtensionCord: false },
        { bearerToken: student.token },
      ),
      client.createHold(
        { counterId: tqbT4.id, studentCode: student.studentCode, needExtensionCord: true },
        { bearerToken: student.token },
      ),
      client.createHold(
        {
          counterId: d9.id,
          studentCode: student.studentCode,
          needExtensionCord: false,
          laptopBatteryPercent: -1,
        },
        { bearerToken: student.token },
      ),
      client.createHold(
        {
          counterId: d9.id,
          studentCode: student.studentCode,
          needExtensionCord: false,
          laptopBatteryPercent: 101,
        },
        { bearerToken: student.token },
      ),
      client.createHold(
        { counterId: 0, studentCode: student.studentCode, needExtensionCord: false },
        { bearerToken: student.token },
      ),
      client.createHold(
        { counterId: -5, studentCode: student.studentCode, needExtensionCord: false },
        { bearerToken: student.token },
      ),
    ]);

    const pOos = assertProblemDetailSchema(oosRes, 409, "OUT_OF_STOCK", "TQB-T4 hold");
    assert.ok(Array.isArray(pOos.suggestedAlternatives) && pOos.suggestedAlternatives.length >= 1);
    assert.equal(pOos.suggestedAlternatives[0]?.counterCode, "TQB-T3");

    const pOosCord = assertProblemDetailSchema(oosCordRes, 409, "OUT_OF_STOCK", "TQB-T4 cord hold");
    assert.ok(
      Array.isArray(pOosCord.suggestedAlternatives) && pOosCord.suggestedAlternatives.length >= 1,
    );
    assert.ok(
      pOosCord.suggestedAlternatives.every((alt) => alt.availableExtensionCords > 0),
      "Cord alternative suggestions must have availableExtensionCords > 0",
    );

    assertProblemDetailSchema(negBatt, 400, "VALIDATION_ERROR", "laptopBatteryPercent=-1");
    assertProblemDetailSchema(overBatt, 400, "VALIDATION_ERROR", "laptopBatteryPercent=101");
    assertProblemDetailSchema(zeroCounter, 400, "VALIDATION_ERROR", "counterId=0");
    assertProblemDetailSchema(negCounter, 400, "VALIDATION_ERROR", "counterId=-5");
  });

  await it("enforces 1 active hold or loan per student with 409 ACTIVE_LIMIT_REACHED", async () => {
    const tracker = new TestTracker();
    const [student, d9] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      findCounterByCode(client, "D9-T1"),
    ]);

    try {
      const hold1 = await client.createHold(
        {
          counterId: d9.id,
          studentCode: student.studentCode,
          needExtensionCord: false,
        },
        { bearerToken: student.token },
      );
      assert.equal(hold1.status, 201);
      assert.ok(hold1.json);
      tracker.trackHold({
        holdId: hold1.json.holdId,
        studentCode: student.studentCode,
        bearerToken: student.token,
      });

      const hold2 = await client.createHold(
        {
          counterId: d9.id,
          studentCode: student.studentCode,
          needExtensionCord: false,
        },
        { bearerToken: student.token },
      );
      assertProblemDetailSchema(hold2, 409, "ACTIVE_LIMIT_REACHED", "second hold while HELD");

      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: student.studentCode,
        counterId: d9.id,
        holdId: hold1.json.holdId,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9.id });

      const holdWhileLoaned = await client.createHold(
        {
          counterId: d9.id,
          studentCode: student.studentCode,
          needExtensionCord: false,
        },
        { bearerToken: student.token },
      );
      assertProblemDetailSchema(holdWhileLoaned, 409, "ACTIVE_LIMIT_REACHED", "hold while ACTIVE loan");
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("rejects double cancel (409), IDOR cancel (403), missing hold (404), and checkout of cancelled hold (409)", async () => {
    const tracker = new TestTracker();
    const [studentA, studentB, d9] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
      findCounterByCode(client, "D9-T1"),
    ]);

    try {
      const hold = await client.createHold(
        {
          counterId: d9.id,
          studentCode: studentA.studentCode,
          needExtensionCord: false,
        },
        { bearerToken: studentA.token },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({
        holdId: hold.json.holdId,
        studentCode: studentA.studentCode,
        bearerToken: studentA.token,
      });

      const idorCancel = await client.cancelHold(hold.json.holdId, studentA.studentCode, {
        bearerToken: studentA.token,
        studentCode: studentB.studentCode,
      });
      assertProblemDetailSchema(idorCancel, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR cancelHold");

      const missingCancel = await client.cancelHold(999999, studentA.studentCode, {
        bearerToken: studentA.token,
      });
      assertProblemDetailSchema(missingCancel, 404, "RESOURCE_NOT_FOUND", "missing hold cancel");

      const validCancel = await client.cancelHold(hold.json.holdId, studentA.studentCode, {
        bearerToken: studentA.token,
      });
      assert.equal(validCancel.status, 200);

      const doubleCancel = await client.cancelHold(hold.json.holdId, studentA.studentCode, {
        bearerToken: studentA.token,
      });
      assertProblemDetailSchema(doubleCancel, 409, "INVALID_STATE_TRANSITION", "double cancelHold");

      const checkoutCancelled = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentA.studentCode,
        counterId: d9.id,
        holdId: hold.json.holdId,
      });
      assertProblemDetailSchema(
        checkoutCancelled,
        409,
        "INVALID_STATE_TRANSITION",
        "checkout cancelled hold",
      );
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("rejects cross-counter staff checkout when explicit holdId belongs to a different counter and enforces counter scope", async () => {
    const tracker = new TestTracker();
    const [student, d9, tc, tcStaffToken] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      findCounterByCode(client, "D9-T1"),
      findCounterByCode(client, "TC-T1"),
      obtainStaffTokenForCounter(client, "TC-T1"),
    ]);

    try {
      const hold = await client.createHold(
        {
          counterId: d9.id,
          studentCode: student.studentCode,
          needExtensionCord: false,
        },
        { bearerToken: student.token },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({
        holdId: hold.json.holdId,
        studentCode: student.studentCode,
        bearerToken: student.token,
      });

      const scopedOut = await client.staffCheckout(staffToken, {
        studentCodeOrQr: student.studentCode,
        counterId: tc.id,
        holdId: hold.json.holdId,
      });
      assertProblemDetailSchema(
        scopedOut,
        403,
        "FORBIDDEN_COUNTER_SCOPE",
        "staff_d9 checking out at TC-T1",
      );

      const crossCheckout = await client.staffCheckout(tcStaffToken, {
        studentCodeOrQr: student.studentCode,
        counterId: tc.id,
        holdId: hold.json.holdId,
      });
      assertProblemDetailSchema(
        crossCheckout,
        409,
        "CONFLICT_WRONG_COUNTER",
        "cross-counter checkout with explicit holdId",
      );

      const crossCheckoutQrNoHoldId = await client.staffCheckout(tcStaffToken, {
        studentCodeOrQr: hold.json.qrPayload,
        counterId: tc.id,
      });
      assertProblemDetailSchema(
        crossCheckoutQrNoHoldId,
        409,
        "CONFLICT_WRONG_COUNTER",
        "cross-counter checkout via qrPayload without holdId",
      );

      const crossCheckoutStudentNoHoldId = await client.staffCheckout(tcStaffToken, {
        studentCodeOrQr: student.studentCode,
        counterId: tc.id,
      });
      assertProblemDetailSchema(
        crossCheckoutStudentNoHoldId,
        409,
        "CONFLICT_WRONG_COUNTER",
        "cross-counter checkout via studentCode without holdId",
      );
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("enforces extendLoan minutes bounds (400), maxExtensions limit (409), and 0-stock rejection (409)", async () => {
    const tracker = new TestTracker();
    const [borrower, d4Initial, d4StaffToken] = await Promise.all([
      obtainSharedStudent(client, "B1"),
      findCounterByCode(client, "D4-T1"),
      obtainStaffTokenForCounter(client, "D4-T1"),
    ]);

    try {
      const checkout = await client.staffCheckout(d4StaffToken, {
        studentCodeOrQr: borrower.studentCode,
        counterId: d4Initial.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d4Initial.id });

      for (const badMinutes of [15, 45, 90, -30, 0]) {
        const badExt = await client.extendLoan(
          checkout.json.loanId,
          {
            studentCode: borrower.studentCode,
            extendMinutes: badMinutes,
          },
          { bearerToken: borrower.token },
        );
        assertProblemDetailSchema(badExt, 400, "VALIDATION_ERROR", `extendMinutes=${badMinutes}`);
      }

      // Drain remaining batteries at D4-T1 via tracked holds using admin proxy so spare stock reaches 0.
      const adminToken = await obtainAdminToken(client);
      const drainTracker = new TestTracker();
      try {
        const d4BeforeDrain = await findCounterByCode(client, "D4-T1");
        for (let i = 0; i < d4BeforeDrain.availableBatteries; i += 1) {
          const drainerCode = generateSyntheticStudentCode("DRN");
          const holdRes = await client.createHold(
            {
              counterId: d4Initial.id,
              studentCode: drainerCode,
              needExtensionCord: false,
            },
            { bearerToken: adminToken },
          );
          assert.equal(holdRes.status, 201);
          assert.ok(holdRes.json);
          drainTracker.trackHold({
            holdId: holdRes.json.holdId,
            studentCode: drainerCode,
            bearerToken: adminToken,
          });
        }

        const earlyExtend = await client.extendLoan(
          checkout.json.loanId,
          {
            studentCode: borrower.studentCode,
            extendMinutes: 30,
          },
          { bearerToken: borrower.token },
        );
        assertProblemDetailSchema(
          earlyExtend,
          409,
          "EXTENSION_WINDOW_NOT_OPEN",
          "extend outside 5-minute window",
        );

        if (config.mockMode) {
          const boundary5m01s = await client.extendLoan(
            checkout.json.loanId,
            {
              studentCode: borrower.studentCode,
              extendMinutes: 30,
            },
            {
              bearerToken: borrower.token,
              headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000 - 1000) },
            },
          );
          assertProblemDetailSchema(
            boundary5m01s,
            409,
            "EXTENSION_WINDOW_NOT_OPEN",
            "extend at 5:01 remaining",
          );

          const zeroStockExtend = await client.extendLoan(
            checkout.json.loanId,
            {
              studentCode: borrower.studentCode,
              extendMinutes: 30,
            },
            {
              bearerToken: borrower.token,
              headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
            },
          );
          const pZero = assertProblemDetailSchema(
            zeroStockExtend,
            409,
            "OUT_OF_STOCK",
            "extend at 0 counter stock",
          );
          assert.ok(
            Array.isArray(pZero.suggestedAlternatives) && pZero.suggestedAlternatives.length >= 1,
          );
        }
      } finally {
        // Release drained holds before verifying maxExtensions cap.
        const partialCleanup = await drainTracker.cleanupAll(client);
        assert.equal(partialCleanup.errors.length, 0);
      }

      if (config.mockMode) {
        const ext1 = await client.extendLoan(
          checkout.json.loanId,
          {
            studentCode: borrower.studentCode,
            extendMinutes: 30,
          },
          {
            bearerToken: borrower.token,
            headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
          },
        );
        assert.equal(ext1.status, 200);
        const ext2 = await client.extendLoan(
          checkout.json.loanId,
          {
            studentCode: borrower.studentCode,
            extendMinutes: 30,
          },
          {
            bearerToken: borrower.token,
            headers: { "X-Mock-Now-Offset-Ms": String(145 * 60_000) },
          },
        );
        assert.equal(ext2.status, 200);
        const ext3 = await client.extendLoan(
          checkout.json.loanId,
          {
            studentCode: borrower.studentCode,
            extendMinutes: 30,
          },
          {
            bearerToken: borrower.token,
            headers: { "X-Mock-Now-Offset-Ms": String(175 * 60_000) },
          },
        );
        assertProblemDetailSchema(ext3, 409, "INVALID_STATE_TRANSITION", "3rd loan extension");
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client, d4StaffToken);
      assert.equal(cleanup.errors.length, 0);
    }

    const d4Restored = await findCounterByCode(client, "D4-T1");
    assert.equal(d4Restored.availableBatteries, d4Initial.availableBatteries);
  });

  await it("enforces staff return/swap state errors, 0-stock swap rejection, and negative restock validation", async () => {
    const tracker = new TestTracker();
    const [{ studentCode }, d9, tqbT4, tqbT4StaffToken] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      findCounterByCode(client, "D9-T1"),
      findCounterByCode(client, "TQB-T4"),
      obtainStaffTokenForCounter(client, "TQB-T4"),
    ]);

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9.id });

      const forbiddenSwap = await client.staffSwap(staffToken, checkout.json.loanId, {
        counterId: tqbT4.id,
      });
      assertProblemDetailSchema(
        forbiddenSwap,
        403,
        "FORBIDDEN_COUNTER_SCOPE",
        "staff_d9 swap at TQB-T4",
      );

      const swapOos = await client.staffSwap(tqbT4StaffToken, checkout.json.loanId, {
        counterId: tqbT4.id,
      });
      assertProblemDetailSchema(swapOos, 409, "OUT_OF_STOCK", "swap at 0-stock TQB-T4");

      const ret1 = await client.staffReturn(staffToken, checkout.json.loanId, {
        counterId: d9.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(ret1.status, 200);
      tracker.untrackLoan(checkout.json.loanId);

      const ret2 = await client.staffReturn(staffToken, checkout.json.loanId, { counterId: d9.id });
      assertProblemDetailSchema(ret2, 409, "INVALID_STATE_TRANSITION", "double staffReturn");

      const swapReturned = await client.staffSwap(staffToken, checkout.json.loanId, {
        counterId: d9.id,
      });
      assertProblemDetailSchema(swapReturned, 409, "INVALID_STATE_TRANSITION", "swap RETURNED loan");

      const badRestock = await client.staffRestock(staffToken, d9.id, {
        addedBatteries: -1,
        addedExtensionCords: -2,
      });
      const pRestock = assertProblemDetailSchema(
        badRestock,
        400,
        "VALIDATION_ERROR",
        "negative restock quantities",
      );
      assert.ok((pRestock.violations?.length ?? 0) >= 2);
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("rejects unknown PL-9999 pickup code with 400 (never walk-in loan), supports legacy QR & rejects mismatched studentCode", async () => {
    const tracker = new TestTracker();
    const [studentA, studentB, d9] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
      findCounterByCode(client, "D9-T1"),
    ]);

    try {
      const unknownPickup = await client.staffCheckout(staffToken, {
        studentCodeOrQr: "PL-9999",
        counterId: d9.id,
      });
      assertProblemDetailSchema(
        unknownPickup,
        400,
        "VALIDATION_ERROR",
        "unknown PL-9999 pickup code must be rejected with 400",
      );

      const phantomLoans = await client.getStaffLoans(staffToken, {
        studentCode: "PL-9999",
      });
      assert.equal(phantomLoans.status, 200);
      assert.equal(
        phantomLoans.json?.length ?? 0,
        0,
        "PL-9999 must never create a walk-in loan",
      );

      const hold = await client.createHold(
        {
          counterId: d9.id,
          studentCode: studentA.studentCode,
          needExtensionCord: false,
        },
        { bearerToken: studentA.token },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      assert.equal(
        hold.json.qrPayload,
        `powerlink://hold/${hold.json.pickupCode}/${studentA.studentCode}`,
      );
      tracker.trackHold({
        holdId: hold.json.holdId,
        studentCode: studentA.studentCode,
        bearerToken: studentA.token,
      });

      const mismatchedUriCheckout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: `powerlink://hold/${hold.json.pickupCode}/${studentB.studentCode}`,
        counterId: d9.id,
      });
      assertProblemDetailSchema(
        mismatchedUriCheckout,
        409,
        "INVALID_STATE_TRANSITION",
        "Hold URI with mismatched studentCode must be rejected",
      );

      const legacyUriCheckout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: `POWERLINK:HOLD:${hold.json.holdId}:${hold.json.pickupCode}`,
        counterId: d9.id,
      });
      assert.equal(legacyUriCheckout.status, 201);
      assert.ok(legacyUriCheckout.json);
      assert.equal(legacyUriCheckout.json.studentCode, studentA.studentCode);
      tracker.trackLoan({ loanId: legacyUriCheckout.json.loanId, counterId: d9.id });
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });
});
