import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { hasCacheDirective, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  findCounterByCode,
  obtainAdminToken,
  obtainSharedStudent,
  obtainStaffToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #05 — 100W Power Bank & Extension Cord Lending Engine", async () => {
  let config: E2EConfig;
  let client: HttpClient;
  let staffToken: string;

  before(async () => {
    config = loadConfig();
    client = new HttpClient(config);
    staffToken = await obtainStaffToken(client);
  });

  await it("lists all 5 HUST counters with 100W PD spec, 180W gaming advisory, and TQB-T4 fallback", async () => {
    const res = await client.getCounters();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.length, 5);

    const codes = res.json.map((c) => c.code).sort();
    assert.deepEqual(codes, ["D4-T1", "D9-T1", "TC-T1", "TQB-T3", "TQB-T4"]);

    for (const counter of res.json) {
      assert.equal(counter.spec.wattage, 100);
      assert.ok(counter.spec.ports.includes("USB-C PD"));
      assert.equal(counter.spec.roundPinAdapterAvailable, true);
      assert.ok(counter.spec.gaming180wAdvisory.includes("180W"));
    }

    const tqbRes = await client.getCounters("TQB");
    assert.equal(tqbRes.status, 200);
    assert.equal(tqbRes.json?.length, 2);
    const tqbT4 = tqbRes.json?.find((c) => c.code === "TQB-T4");
    assert.equal(tqbT4?.availableBatteries, 0);
    assert.equal(tqbT4?.nearestAvailableCounter?.counterCode, "TQB-T3");
  });

  await it("creates 5-minute Quick Hold via /api/v1/student/holds and cancels atomically", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const d9Before = await findCounterByCode(client, "D9-T1");

    try {
      const holdRes = await client.studentCreateHold(
        {
          counterId: d9Before.id,
          needExtensionCord: true,
          laptopBatteryPercent: 14,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      assert.ok(holdRes.json);
      assert.equal(holdRes.json.status, "HELD");
      assert.ok(holdRes.json.pickupCode.length > 0);
      assert.match(holdRes.json.pickupCode, /^PL-\d+$/);
      assert.equal(
        holdRes.json.qrPayload,
        `powerlink://hold/${holdRes.json.pickupCode}/${studentCode}`,
      );
      const ttlMs = Date.parse(holdRes.json.expiresAt) - Date.parse(holdRes.json.heldAt);
      assert.ok(Math.abs(ttlMs - 5 * 60_000) <= 2000);
      tracker.trackHold({ holdId: holdRes.json.holdId, studentCode, bearerToken: token });

      const d9During = await findCounterByCode(client, "D9-T1");
      assert.equal(d9During.availableBatteries, d9Before.availableBatteries - 1);
      assert.equal(d9During.availableExtensionCords, d9Before.availableExtensionCords - 1);

      const cancelRes = await client.studentCancelHold(holdRes.json.holdId, {
        bearerToken: token,
      });
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.json?.status, "CANCELLED");
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }

    const d9After = await findCounterByCode(client, "D9-T1");
    assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
    assert.equal(d9After.availableExtensionCords, d9Before.availableExtensionCords);
  });

  await it("performs 10-second staff checkout from Quick Hold into 2-hour ACTIVE loan and lists in staff/loans", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "B1");
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const holdRes = await client.createHold(
        {
          counterId: d9.id,
          studentCode,
          needExtensionCord: false,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      assert.ok(holdRes.json);
      tracker.trackHold({ holdId: holdRes.json.holdId, studentCode, bearerToken: token });

      const checkoutRes = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        holdId: holdRes.json.holdId,
      });
      assert.equal(checkoutRes.status, 201);
      assert.ok(checkoutRes.json);
      assert.equal(hasCacheDirective(checkoutRes.headers.get("cache-control"), "no-store"), true);
      assert.equal(checkoutRes.json.status, "ACTIVE");
      assert.ok(checkoutRes.json.batterySerial.length > 0);
      assert.equal(checkoutRes.json.batteryChargePercent, 100);
      assert.equal(checkoutRes.json.extensionCount, 0);
      assert.ok(checkoutRes.json.maxExtensions >= 1);
      const loanTtlMs =
        Date.parse(checkoutRes.json.dueAt) - Date.parse(checkoutRes.json.checkedOutAt);
      assert.ok(Math.abs(loanTtlMs - 120 * 60_000) <= 2000);
      tracker.trackLoan({ loanId: checkoutRes.json.loanId, counterId: d9.id });

      const staffLoans = await client.getStaffLoans(staffToken, {
        counterId: d9.id,
        status: "ACTIVE",
      });
      assert.equal(staffLoans.status, 200);
      assert.ok(staffLoans.json?.some((item) => item.loanId === checkoutRes.json?.loanId));
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("rejects extension outside final 5 minutes (409 EXTENSION_WINDOW_NOT_OPEN) and extends +30m/+60m inside window", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9.id });
      const initialDueMs = Date.parse(checkout.json.dueAt);

      const earlyExt = await client.studentExtendLoan(
        checkout.json.loanId,
        { extendMinutes: 30 },
        { bearerToken: token },
      );
      assertProblemDetailSchema(
        earlyExt,
        409,
        "EXTENSION_WINDOW_NOT_OPEN",
        "extendLoan with >5m remaining",
      );

      if (config.mockMode) {
        const ext30 = await client.studentExtendLoan(
          checkout.json.loanId,
          { extendMinutes: 30 },
          {
            bearerToken: token,
            headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
          },
        );
        assert.equal(ext30.status, 200);
        assert.ok(ext30.json);
        assert.equal(ext30.json.extensionCount, 1);
        assert.ok(Math.abs(Date.parse(ext30.json.dueAt) - (initialDueMs + 30 * 60_000)) <= 2000);

        const ext60 = await client.extendLoan(
          checkout.json.loanId,
          {
            studentCode,
            extendMinutes: 60,
          },
          {
            bearerToken: token,
            headers: { "X-Mock-Now-Offset-Ms": String(145 * 60_000) },
          },
        );
        assert.equal(ext60.status, 200);
        assert.ok(ext60.json);
        assert.equal(ext60.json.extensionCount, 2);
        assert.ok(Math.abs(Date.parse(ext60.json.dueAt) - (initialDueMs + 90 * 60_000)) <= 2000);
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("swaps depleted battery for fresh 100W unit and returns loan restoring counter stock", async () => {
    const tracker = new TestTracker();
    const { studentCode } = await obtainSharedStudent(client, "A1");
    const d9Before = await findCounterByCode(client, "D9-T1");

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9Before.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9Before.id });

      const swapRes = await client.staffSwap(staffToken, checkout.json.loanId, {
        counterId: d9Before.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(swapRes.status, 200);
      assert.ok(swapRes.json);
      assert.equal(hasCacheDirective(swapRes.headers.get("cache-control"), "no-store"), true);
      assert.equal(swapRes.json.status, "ACTIVE");
      assert.equal(swapRes.json.batteryChargePercent, 100);
      assert.notEqual(swapRes.json.batterySerial, checkout.json.batterySerial);

      // Default return (omitting returnedUnitStatus) places unit into CHARGING (B4).
      const returnRes = await client.staffReturn(staffToken, checkout.json.loanId, {
        counterId: d9Before.id,
        conditionNote: "Normal return",
        returnedChargePercent: 40,
      });
      assert.equal(returnRes.status, 200);
      assert.equal(returnRes.json?.status, "RETURNED");
      assert.ok(returnRes.json?.returnedAt);
      tracker.untrackLoan(checkout.json.loanId);

      // Verify Battery Units Inventory shows CHARGING unit and 1-tap patch restores AVAILABLE stock (B4).
      const unitsAfterReturn = await client.getStaffCounterUnits(staffToken, d9Before.id);
      assert.equal(unitsAfterReturn.status, 200);
      const chargingUnits = (unitsAfterReturn.json ?? []).filter((u) => u.status === "CHARGING");
      assert.ok(chargingUnits.length >= 1, "Expected returned battery unit to default to CHARGING");
      for (const unit of chargingUnits) {
        const patched = await client.patchStaffCounterUnit(staffToken, d9Before.id, unit.id, {
          status: "AVAILABLE",
        });
        assert.equal(patched.status, 200);
        assert.equal(patched.json?.status, "AVAILABLE");
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }

    const d9After = await findCounterByCode(client, "D9-T1");
    assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
  });

  await it("reflects active hold, active loan, and returned history in student lending-status", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "B1");
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const emptyStatus = await client.getStudentLendingStatus({ bearerToken: token });
      assert.equal(emptyStatus.status, 200);
      assert.equal(emptyStatus.json?.activeHold, null);
      assert.equal(emptyStatus.json?.activeLoan, null);

      const holdRes = await client.createHold(
        {
          counterId: d9.id,
          studentCode,
          needExtensionCord: false,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      assert.ok(holdRes.json);
      tracker.trackHold({ holdId: holdRes.json.holdId, studentCode, bearerToken: token });

      const duringHold = await client.getLendingStatus(studentCode, { bearerToken: token });
      assert.equal(duringHold.status, 200);
      assert.equal(duringHold.json?.activeHold?.holdId, holdRes.json.holdId);
      assert.equal(duringHold.json?.activeHold?.status, "HELD");

      const staffHoldsRes = await client.getStaffHolds(staffToken, {
        counterId: d9.id,
        status: "HELD",
      });
      assert.equal(staffHoldsRes.status, 200);
      assert.ok(
        staffHoldsRes.json?.some((h) => h.holdId === holdRes.json?.holdId && h.studentCode === studentCode),
        "Expected B5 /api/v1/staff/holds to list held item",
      );

      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        holdId: holdRes.json.holdId,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9.id });

      const duringLoan = await client.getLendingStatus(studentCode, { bearerToken: token });
      assert.equal(duringLoan.status, 200);
      assert.equal(duringLoan.json?.activeHold, null);
      assert.equal(duringLoan.json?.activeLoan?.loanId, checkout.json.loanId);
      assert.equal(duringLoan.json?.activeLoan?.status, "ACTIVE");

      const returnRes = await client.staffReturn(staffToken, checkout.json.loanId, {
        counterId: d9.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(returnRes.status, 200);
      tracker.untrackLoan(checkout.json.loanId);

      const afterReturn = await client.getStudentLendingStatus({ bearerToken: token });
      assert.equal(afterReturn.status, 200);
      assert.equal(afterReturn.json?.activeLoan, null);
      assert.ok(
        afterReturn.json?.history.some(
          (item) => item.loanId === checkout.json?.loanId && item.status === "RETURNED",
        ),
      );
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("enforces A4 staff counter scoping, walk-in checkout setting, and maxRestockDelta cap", async () => {
    const [adminToken, d9, tc] = await Promise.all([
      obtainAdminToken(client),
      findCounterByCode(client, "D9-T1"),
      findCounterByCode(client, "TC-T1"),
    ]);

    const scopedUnitsForbidden = await client.getStaffCounterUnits(staffToken, tc.id);
    assertProblemDetailSchema(
      scopedUnitsForbidden,
      403,
      "FORBIDDEN_COUNTER_SCOPE",
      "staff_d9 accessing TC-T1 units",
    );

    const scopedRestockForbidden = await client.staffRestock(staffToken, tc.id, {
      addedBatteries: 1,
      addedExtensionCords: 0,
    });
    assertProblemDetailSchema(
      scopedRestockForbidden,
      403,
      "FORBIDDEN_COUNTER_SCOPE",
      "staff_d9 restocking TC-T1",
    );

    const overCapRestock = await client.staffRestock(staffToken, d9.id, {
      addedBatteries: 51,
      addedExtensionCords: 0,
    });
    assertProblemDetailSchema(
      overCapRestock,
      400,
      "VALIDATION_ERROR",
      "restock exceeding maxRestockDelta",
    );

    const staffSettings = await client.getStaffLendingSettings(staffToken);
    assert.equal(staffSettings.status, 200);
    assert.equal(typeof staffSettings.json?.allowWalkInUnregisteredCheckout, "boolean");
    assert.ok((staffSettings.json?.maxRestockDelta ?? 0) >= 1);

    const adminSettings = await client.adminGetLendingSettings(adminToken);
    assert.equal(adminSettings.status, 200);
    const originalWalkIn = adminSettings.json?.allowWalkInUnregisteredCheckout ?? false;
    try {
      const toggled = await client.adminPatchLendingSettings(adminToken, {
        allowWalkInUnregisteredCheckout: !originalWalkIn,
      });
      assert.equal(toggled.status, 200);
      assert.equal(toggled.json?.allowWalkInUnregisteredCheckout, !originalWalkIn);
    } finally {
      await client.adminPatchLendingSettings(adminToken, {
        allowWalkInUnregisteredCheckout: originalWalkIn,
      });
    }
  });
});
