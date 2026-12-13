import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import {
  extractRefreshCookie,
  extractRooms,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  normalizeRoomsResponse,
  type HttpClient,
  type HttpResult,
} from "../../client.js";
import type { E2EConfig } from "../../config.js";
import {
  assertEnvExampleParity,
  assertNoCotOrToolLeak,
  assertProblemDetailSchema,
  assertSseStreamSequence,
  assertValidJwt,
  registerAndVerifyStudent,
  resolveEnvExamplePath,
} from "../tier1/_helpers.js";
import type {
  DeskNode,
  DeskSessionResponse,
  HoldResponse,
  LendingStatusResponse,
  ShiftCode,
  SupportedLocale,
} from "../../types.js";
import {
  JAPANESE_CHAR_PATTERN,
  VIETNAMESE_CHAR_PATTERN,
  assertCleanTrackerCleanup,
  assertImmutableAssetHeaders,
  assertNoEmoji,
  assertNoInternalLeak,
  assertOwaspHeaders,
  assertPresent,
  assertProblemHeader,
  createAuthenticatedStudent,
  createTargetSession,
  drainCounterToRemaining,
  extractAssetsFromHtml,
  findCounterByCode,
  findFreeDesk,
  getRoomMapOrThrow,
  obtainSharedStudent,
  obtainStaffTokenForCounter,
  requireAdminToken,
  requireStaffToken,
  type TargetSession,
} from "./tier3-helpers.js";

await describe("Tier 3 — Pairwise Cross-Feature Interaction Tests", async () => {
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

  await it("T3-01: desk check-in + Quick Hold + checkout + 30m extend + 1-tap leave + return", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A2");

    const beforeMap = await getRoomMapOrThrow(client, "D9-306");
    const targetDesk = findFreeDesk(beforeMap, 1);
    const beforeFreePorts = targetDesk.freePorts;

    const beforeCounter = await findCounterByCode(client, "D9-T1");
    assert.ok(
      beforeCounter.availableBatteries >= 2,
      `D9-T1 requires >= 2 batteries for checkout + extend, found ${beforeCounter.availableBatteries}`,
    );
    const beforeBatteries = beforeCounter.availableBatteries;

    try {
      const checkInRes = await client.checkInDesk(
        targetDesk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkInRes.status, 201);
      const deskSession = assertPresent(checkInRes.json, "DeskSessionResponse missing");
      assert.equal(deskSession.status, "ACTIVE");
      tracker.trackDeskSession({
        deskId: deskSession.deskId,
        studentCode,
        sessionId: deskSession.sessionId,
        bearerToken: token,
      });

      const afterCheckInMap = await getRoomMapOrThrow(client, "D9-306");
      const occupiedDesk = assertPresent(
        afterCheckInMap.desks.find((d) => d.id === targetDesk.id),
        "Checked-in desk missing from room map",
      );
      assert.equal(occupiedDesk.freePorts, beforeFreePorts - 1);

      const activeDeskRes = await client.getActiveDesk(studentCode, { bearerToken: token });
      assert.equal(activeDeskRes.status, 200);
      assert.equal(activeDeskRes.json?.sessionId, deskSession.sessionId);
      assert.equal(activeDeskRes.json?.deskId, targetDesk.id);

      const holdRes = await client.createHold(
        {
          counterId: beforeCounter.id,
          studentCode,
          needExtensionCord: false,
          laptopBatteryPercent: 25,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      const hold = assertPresent(holdRes.json, "HoldResponse missing");
      tracker.trackHold({ holdId: hold.holdId, studentCode, bearerToken: token });
      assert.ok(Math.abs(Date.parse(hold.expiresAt) - Date.parse(hold.heldAt) - 300_000) <= 2000);

      const checkoutRes = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: beforeCounter.id,
        holdId: hold.holdId,
      });
      assert.equal(checkoutRes.status, 201);
      const loan = assertPresent(checkoutRes.json, "LoanResponse missing");
      tracker.trackLoan({ loanId: loan.loanId, counterId: beforeCounter.id });
      assert.ok(Math.abs(Date.parse(loan.dueAt) - Date.parse(loan.checkedOutAt) - 7_200_000) <= 2000);

      const earlyExtendRes = await client.extendLoan(
        loan.loanId,
        { studentCode, extendMinutes: 30 },
        { bearerToken: token },
      );
      assert.equal(earlyExtendRes.status, 409);
      assert.equal(earlyExtendRes.problem?.code, "EXTENSION_WINDOW_NOT_OPEN");

      if (config.mockMode) {
        const extendRes = await client.extendLoan(
          loan.loanId,
          { studentCode, extendMinutes: 30 },
          {
            bearerToken: token,
            headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
          },
        );
        assert.equal(extendRes.status, 200);
        const extended = assertPresent(extendRes.json, "Extended LoanResponse missing");
        assert.equal(extended.extensionCount, 1);
        assert.ok(Math.abs(Date.parse(extended.dueAt) - Date.parse(loan.dueAt) - 1_800_000) <= 2000);
      }

      const leaveRes = await client.leaveDesk(
        targetDesk.id,
        { studentCode, sessionId: deskSession.sessionId },
        { bearerToken: token },
      );
      assert.equal(leaveRes.status, 200);
      assert.equal(leaveRes.json?.status, "LEFT");
      assert.ok(leaveRes.json?.endedAt, "Leave response must include endedAt");

      const postLeaveDeskRes = await client.getActiveDesk(studentCode, { bearerToken: token });
      assert.equal(postLeaveDeskRes.status, 204);

      const lendingStatusRes = await client.getLendingStatus(studentCode, { bearerToken: token });
      assert.equal(lendingStatusRes.status, 200);
      assert.equal(lendingStatusRes.json?.activeHold, null);
      assert.equal(lendingStatusRes.json?.activeLoan?.loanId, loan.loanId);

      const returnRes = await client.staffReturn(staffToken, loan.loanId, {
        counterId: beforeCounter.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(returnRes.status, 200);
      assert.equal(returnRes.json?.status, "RETURNED");
      tracker.untrackLoan(loan.loanId);

      const restoredCounter = await findCounterByCode(client, "D9-T1");
      assert.equal(restoredCounter.availableBatteries, beforeBatteries);

      const restoredMap = await getRoomMapOrThrow(client, "D9-306");
      const restoredDesk = assertPresent(
        restoredMap.desks.find((d) => d.id === targetDesk.id),
        "Restored desk missing",
      );
      assert.equal(restoredDesk.freePorts, beforeFreePorts);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-02: group filter minFreePorts>=3 + TQB-501 check-in + crowd reports (IN_USE/MAINTENANCE/AVAILABLE)", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "B2");

    const roomsRes = await client.getRooms({ buildingCode: "TQB", minFreePorts: 3 });
    assert.equal(roomsRes.status, 200);
    const rooms = extractRooms(assertPresent(roomsRes.json, "Rooms payload missing"));
    const tqb501 = assertPresent(
      rooms.find((r) => r.code === "TQB-501"),
      "TQB-501 missing from minFreePorts=3 filter",
    );
    assert.equal(tqb501.roomProfile, "LIBRARY_GROUP");
    assert.ok((tqb501.freePorts ?? 0) >= 3);

    const map = await getRoomMapOrThrow(client, "TQB-501");
    const desk = findFreeDesk(map, 3);
    const initialFreePorts = desk.freePorts;
    let markedMaintenance = false;

    try {
      const checkInRes = await client.checkInDesk(
        desk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkInRes.status, 201);
      const sessionObj = assertPresent(checkInRes.json, "Check-in JSON missing");
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: sessionObj.sessionId,
        bearerToken: token,
      });

      const afterInMap = await getRoomMapOrThrow(client, "TQB-501");
      const afterInDesk = assertPresent(
        afterInMap.desks.find((d) => d.id === desk.id),
        "Desk missing after check-in",
      );
      assert.equal(afterInDesk.freePorts, initialFreePorts - 1);

      const leaveRes = await client.leaveDesk(
        desk.id,
        { studentCode, sessionId: sessionObj.sessionId },
        { bearerToken: token },
      );
      assert.equal(leaveRes.status, 200);

      const [rUse1, rUse2, rMaint1, rMaint2, adminToken] = await Promise.all([
        createAuthenticatedStudent(client, "T302U1"),
        createAuthenticatedStudent(client, "T302U2"),
        createAuthenticatedStudent(client, "T302M1"),
        createAuthenticatedStudent(client, "T302M2"),
        requireAdminToken(client, config),
      ]);

      const firstInUse = await client.reportDesk(
        desk.id,
        { studentCode: rUse1.studentCode, reportedStatus: "IN_USE", note: "Pairwise crowd #1" },
        { bearerToken: rUse1.token },
      );
      assert.equal(firstInUse.status, 200);
      assert.equal(firstInUse.json?.status, "AVAILABLE");

      const inUseReport = await client.reportDesk(
        desk.id,
        { studentCode: rUse2.studentCode, reportedStatus: "IN_USE", note: "Pairwise crowd #2" },
        { bearerToken: rUse2.token },
      );
      assert.equal(inUseReport.status, 200);
      assert.equal(inUseReport.json?.status, "IN_USE");
      assert.ok(inUseReport.json?.lastVerifiedAt);

      markedMaintenance = true;
      const firstMaint = await client.reportDesk(
        desk.id,
        { studentCode: rMaint1.studentCode, reportedStatus: "MAINTENANCE", note: "Breaker #1" },
        { bearerToken: rMaint1.token },
      );
      assert.equal(firstMaint.status, 200);
      assert.equal(firstMaint.json?.status, "IN_USE");

      const maintReport = await client.reportDesk(
        desk.id,
        { studentCode: rMaint2.studentCode, reportedStatus: "MAINTENANCE", note: "Breaker #2" },
        { bearerToken: rMaint2.token },
      );
      assert.equal(maintReport.status, 200);
      assert.equal(maintReport.json?.status, "MAINTENANCE");
      assert.equal(maintReport.json?.freePorts, 0);
      assert.ok(maintReport.json?.ports.every((p) => p.status === "MAINTENANCE"));

      const blockedCheckIn = await client.checkInDesk(
        desk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(blockedCheckIn.status, 409);
      assert.equal(blockedCheckIn.problem?.code, "NO_FREE_PORTS");

      const openReports = await client.adminGetReports(adminToken, "OPEN");
      assert.equal(openReports.status, 200);
      const deskReports = (openReports.json?.reports ?? []).filter((r) => r.deskId === desk.id);
      if (deskReports.length > 0) {
        const [first, ...rest] = deskReports;
        if (first) {
          const resolved = await client.adminTriageReport(adminToken, first.id, {
            status: "RESOLVED",
            deskStatusAction: "SET_AVAILABLE",
            resolutionNote: "T3-02 restored AVAILABLE",
          });
          assert.equal(resolved.status, 200);
        }
        for (const extra of rest) {
          await client.adminTriageReport(adminToken, extra.id, {
            status: "DISMISSED",
            resolutionNote: "T3-02 cleanup",
          });
        }
      }
      markedMaintenance = false;
      const postRestoreMap = await getRoomMapOrThrow(client, "TQB-501");
      const restoredDesk = assertPresent(
        postRestoreMap.desks.find((d) => d.id === desk.id),
        "T3-02 restored desk missing",
      );
      assert.equal(restoredDesk.status, "AVAILABLE");
      assert.ok(restoredDesk.freePorts >= 3);

      const reCheckIn = await client.checkInDesk(
        desk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(reCheckIn.status, 201);
      const reSession = assertPresent(reCheckIn.json, "Re-check-in JSON missing");
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: reSession.sessionId,
        bearerToken: token,
      });

      const reLeave = await client.leaveDesk(
        desk.id,
        { studentCode, sessionId: reSession.sessionId },
        { bearerToken: token },
      );
      assert.equal(reLeave.status, 200);
    } finally {
      if (markedMaintenance) {
        const adminToken = await requireAdminToken(client, config);
        const openReports = await client.adminGetReports(adminToken, "OPEN");
        for (const r of (openReports.json?.reports ?? []).filter((item) => item.deskId === desk.id)) {
          await client.adminTriageReport(adminToken, r.id, {
            status: "RESOLVED",
            deskStatusAction: "SET_AVAILABLE",
            resolutionNote: "T3-02 finally restore",
          });
        }
      }
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-03: 0/10 counter fallback -> alt hold -> cross-counter mismatch 409 -> checkout + staff loans + swap + return", async () => {
    const tracker = new TestTracker();
    const [{ studentCode, token }, tqbT3StaffToken] = await Promise.all([
      obtainSharedStudent(client, "A2"),
      obtainStaffTokenForCounter(client, "TQB-T3"),
    ]);

    const tqbT4 = await findCounterByCode(client, "TQB-T4");
    assert.equal(tqbT4.availableBatteries, 0, "TQB-T4 baseline must be 0/10");
    assert.equal(tqbT4.nearestAvailableCounter?.counterCode, "TQB-T3");

    const tqbT3Before = await findCounterByCode(client, "TQB-T3");
    assert.ok(tqbT3Before.availableBatteries >= 2);
    const d9T1 = await findCounterByCode(client, "D9-T1");

    try {
      const emptyHoldRes = await client.createHold(
        {
          counterId: tqbT4.id,
          studentCode,
          needExtensionCord: false,
          laptopBatteryPercent: 14,
        },
        { bearerToken: token },
      );
      assert.equal(emptyHoldRes.status, 409);
      assert.equal(emptyHoldRes.problem?.code, "OUT_OF_STOCK");
      const alternatives = assertPresent(
        emptyHoldRes.problem?.suggestedAlternatives,
        "suggestedAlternatives missing on 0/10 OUT_OF_STOCK",
      );
      assert.ok(alternatives.length >= 1);
      assert.equal(alternatives[0]?.counterCode, "TQB-T3");

      const altHoldRes = await client.createHold(
        {
          counterId: alternatives[0].counterId,
          studentCode,
          needExtensionCord: false,
          laptopBatteryPercent: 14,
        },
        { bearerToken: token },
      );
      assert.equal(altHoldRes.status, 201);
      const altHold = assertPresent(altHoldRes.json, "Alternative hold JSON missing");
      tracker.trackHold({ holdId: altHold.holdId, studentCode, bearerToken: token });

      const tqbT3AfterHold = await findCounterByCode(client, "TQB-T3");
      assert.equal(tqbT3AfterHold.availableBatteries, tqbT3Before.availableBatteries - 1);

      const mismatchCheckout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9T1.id,
        holdId: altHold.holdId,
      });
      assert.equal(mismatchCheckout.status, 409);
      assert.equal(mismatchCheckout.problem?.code, "CONFLICT_WRONG_COUNTER");

      const checkoutRes = await client.staffCheckout(tqbT3StaffToken, {
        studentCodeOrQr: altHold.qrPayload,
        counterId: tqbT3Before.id,
        holdId: altHold.holdId,
      });
      assert.equal(checkoutRes.status, 201);
      const loan = assertPresent(checkoutRes.json, "Checkout loan JSON missing");
      tracker.trackLoan({ loanId: loan.loanId, counterId: tqbT3Before.id });

      const activeLoansRes = await client.getStaffLoans(tqbT3StaffToken, {
        counterId: tqbT3Before.id,
        status: "ACTIVE",
      });
      assert.equal(activeLoansRes.status, 200);
      assert.equal(hasCacheDirective(activeLoansRes.headers.get("cache-control"), "no-store"), true);
      const activeLoans = assertPresent(activeLoansRes.json, "Staff active loans missing");
      assert.ok(
        activeLoans.some(
          (l) =>
            l.loanId === loan.loanId &&
            l.studentCode === studentCode &&
            l.batterySerial === loan.batterySerial,
        ),
      );

      const swapRes = await client.staffSwap(tqbT3StaffToken, loan.loanId, {
        counterId: tqbT3Before.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(swapRes.status, 200);
      assert.equal(hasCacheDirective(swapRes.headers.get("cache-control"), "no-store"), true);
      const swapped = assertPresent(swapRes.json, "Swapped loan missing");
      assert.notEqual(swapped.batterySerial, loan.batterySerial);
      assert.equal(swapped.batteryChargePercent, 100);

      const returnRes = await client.staffReturn(tqbT3StaffToken, loan.loanId, {
        counterId: tqbT3Before.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(returnRes.status, 200);
      assert.equal(returnRes.json?.status, "RETURNED");
      tracker.untrackLoan(loan.loanId);

      const postReturnActive = await client.getStaffLoans(tqbT3StaffToken, {
        counterId: tqbT3Before.id,
        status: "ACTIVE",
      });
      assert.equal(postReturnActive.status, 200);
      assert.equal(
        postReturnActive.json?.some((l) => l.loanId === loan.loanId),
        false,
      );

      const postReturnHistory = await client.getStaffLoans(tqbT3StaffToken, {
        counterId: tqbT3Before.id,
        status: "RETURNED",
      });
      assert.equal(postReturnHistory.status, 200);
      assert.ok(postReturnHistory.json?.some((l) => l.loanId === loan.loanId));

      const tqbT3Final = await findCounterByCode(client, "TQB-T3");
      assert.equal(tqbT3Final.availableBatteries, tqbT3Before.availableBatteries);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, tqbT3StaffToken);
    }
  });

  await it("T3-04: ETag / If-None-Match 304 -> state mutation -> invalidated ETag 200", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "B2");

    const mapRes1 = await client.getRoomMap("D9-306");
    assert.equal(mapRes1.status, 200);
    const etagMap1 = assertPresent(mapRes1.headers.get("etag"), "Room map ETag missing");
    const map1 = assertPresent(mapRes1.json, "Room map JSON missing");
    const desk = findFreeDesk(map1, 1);
    const beforeFreePorts = desk.freePorts;

    const mapPoll304 = await client.getRoomMap("D9-306", undefined, { ifNoneMatch: etagMap1 });
    assert.equal(mapPoll304.status, 304);

    const cntRes1 = await client.getCounters("D9");
    assert.equal(cntRes1.status, 200);
    const etagCnt1 = assertPresent(cntRes1.headers.get("etag"), "Counters ETag missing");
    const d9Counter = assertPresent(
      cntRes1.json?.find((c) => c.code === "D9-T1"),
      "D9-T1 counter missing",
    );
    const beforeBatteries = d9Counter.availableBatteries;

    const cntPoll304 = await client.getCounters("D9", { ifNoneMatch: etagCnt1 });
    assert.equal(cntPoll304.status, 304);

    try {
      const checkInRes = await client.checkInDesk(
        desk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkInRes.status, 201);
      if (checkInRes.json) {
        tracker.trackDeskSession({
          deskId: desk.id,
          studentCode,
          sessionId: checkInRes.json.sessionId,
          bearerToken: token,
        });
      }

      const mapRes2 = await client.getRoomMap("D9-306", undefined, { ifNoneMatch: etagMap1 });
      assert.equal(mapRes2.status, 200);
      const etagMap2 = assertPresent(mapRes2.headers.get("etag"), "Invalidated map ETag missing");
      assert.notEqual(etagMap2, etagMap1);
      const updatedDesk = assertPresent(
        mapRes2.json?.desks.find((d) => d.id === desk.id),
        "Updated desk missing",
      );
      assert.equal(updatedDesk.freePorts, beforeFreePorts - 1);

      const holdRes = await client.createHold(
        {
          counterId: d9Counter.id,
          studentCode,
          needExtensionCord: false,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      if (holdRes.json) {
        tracker.trackHold({ holdId: holdRes.json.holdId, studentCode, bearerToken: token });
      }

      const cntRes2 = await client.getCounters("D9", { ifNoneMatch: etagCnt1 });
      assert.equal(cntRes2.status, 200);
      const etagCnt2 = assertPresent(
        cntRes2.headers.get("etag"),
        "Invalidated counter ETag missing",
      );
      assert.notEqual(etagCnt2, etagCnt1);
      const updatedCounter = assertPresent(
        cntRes2.json?.find((c) => c.code === "D9-T1"),
        "Updated D9-T1 missing",
      );
      assert.equal(updatedCounter.availableBatteries, beforeBatteries - 1);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }

    const restoredMap = await getRoomMapOrThrow(client, "D9-306");
    assert.equal(
      restoredMap.desks.find((d) => d.id === desk.id)?.freePorts,
      beforeFreePorts,
    );
    const restoredCounter = await findCounterByCode(client, "D9-T1");
    assert.equal(restoredCounter.availableBatteries, beforeBatteries);
  });

  await it("T3-05: BETWEEN_SHIFTS x RoomSearchResponse resolvedShiftCode/previewNextShift fallback", async () => {
    if (config.mockMode) {
      const breakWindows: ReadonlyArray<{ hhmm: string; expectedNext: ShiftCode }> = [
        { hhmm: "09:17", expectedNext: "CA_2" },
        { hhmm: "15:02", expectedNext: "CA_4" },
        { hhmm: "17:40", expectedNext: "SELF_STUDY" },
        { hhmm: "22:00", expectedNext: "CA_1" },
      ];

      for (const win of breakWindows) {
        const shiftRes = await client.getCurrentShift({
          headers: { "X-Mock-Time-ICT": win.hhmm },
        });
        assert.equal(shiftRes.status, 200);
        const shiftData = assertPresent(shiftRes.json, "ShiftStatusResponse missing");
        assert.equal(shiftData.currentShift.id, 0);
        assert.equal(shiftData.currentShift.code, "BETWEEN_SHIFTS");
        assert.equal(shiftData.currentShift.active, false);
        assert.equal(shiftData.currentShift.nextShiftCode, win.expectedNext);
        assert.equal(shiftData.allShifts.length, 5);
        assert.equal(
          shiftData.allShifts.some((s) => s.code === "BETWEEN_SHIFTS"),
          false,
        );

        const autoRoomsRes = await client.getRooms(
          { buildingCode: "D9", onlyAvailable: true },
          { headers: { "X-Mock-Time-ICT": win.hhmm } },
        );
        assert.equal(autoRoomsRes.status, 200);
        const normalizedAuto = normalizeRoomsResponse(
          assertPresent(autoRoomsRes.json, "Rooms payload missing"),
        );
        assert.equal(normalizedAuto.previewNextShift, true);
        assert.equal(normalizedAuto.resolvedShiftCode, win.expectedNext);
        assert.ok(normalizedAuto.rooms.length >= 1);

        const explicitRoomsRes = await client.getRooms(
          { buildingCode: "D9", shiftCode: "CA_3" },
          { headers: { "X-Mock-Time-ICT": win.hhmm } },
        );
        assert.equal(explicitRoomsRes.status, 200);
        const normalizedExplicit = normalizeRoomsResponse(
          assertPresent(explicitRoomsRes.json, "Explicit shift rooms missing"),
        );
        assert.equal(normalizedExplicit.resolvedShiftCode, "CA_3");
        assert.equal(normalizedExplicit.previewNextShift, false);
      }
      return;
    }

    const liveShiftRes = await client.getCurrentShift();
    assert.equal(liveShiftRes.status, 200);
    const liveShift = assertPresent(liveShiftRes.json, "Live ShiftStatusResponse missing");
    assert.equal(liveShift.allShifts.length, 5);

    const liveRoomsRes = await client.getRooms({ buildingCode: "D9", onlyAvailable: true });
    assert.equal(liveRoomsRes.status, 200);
    const normalizedLive = normalizeRoomsResponse(
      assertPresent(liveRoomsRes.json, "Live rooms payload missing"),
    );
    assert.ok(normalizedLive.rooms.length >= 1);

    if (liveShift.currentShift.active) {
      assert.ok(liveShift.currentShift.id >= 1 && liveShift.currentShift.id <= 5);
      assert.equal(normalizedLive.resolvedShiftCode, liveShift.currentShift.code);
      assert.notEqual(normalizedLive.previewNextShift, true);
    } else {
      assert.equal(liveShift.currentShift.id, 0);
      assert.equal(liveShift.currentShift.code, "BETWEEN_SHIFTS");
      assert.equal(normalizedLive.previewNextShift, true);
      assert.equal(normalizedLive.resolvedShiftCode, liveShift.currentShift.nextShiftCode);
    }

    const explicitLiveRes = await client.getRooms({ buildingCode: "D9", shiftCode: "CA_3" });
    assert.equal(explicitLiveRes.status, 200);
    const normalizedExplicit = normalizeRoomsResponse(
      assertPresent(explicitLiveRes.json, "Explicit CA_3 rooms missing"),
    );
    assert.equal(normalizedExplicit.resolvedShiftCode, "CA_3");
    assert.equal(normalizedExplicit.previewNextShift, false);
  });

  await it("T3-06: D3,5-201 / C7-E301 / B1-301a landmark guidance x active PowerLink building redirect", async () => {
    const buildingsRes = await client.getBuildings();
    assert.equal(buildingsRes.status, 200);
    const buildings = assertPresent(buildingsRes.json, "Buildings missing");
    assert.equal(buildings.length, 14);
    const enabledCodes = new Set(buildings.filter((b) => b.powerLinkEnabled).map((b) => b.code));
    const disabledCodes = new Set(buildings.filter((b) => !b.powerLinkEnabled).map((b) => b.code));
    assert.equal(enabledCodes.size, 4);
    assert.equal(disabledCodes.size, 10);

    const landmarkCases: ReadonlyArray<{
      query: string;
      expectedNormalized: string;
      expectedBuilding: string;
      expectSeededViewOnly: boolean;
      locale: SupportedLocale;
    }> = [
      { query: "D3,5-201", expectedNormalized: "D3-5-201", expectedBuilding: "D3-5", expectSeededViewOnly: true, locale: "vi" },
      { query: "D3,5-201", expectedNormalized: "D3-5-201", expectedBuilding: "D3-5", expectSeededViewOnly: true, locale: "en" },
      { query: "D3,5-201", expectedNormalized: "D3-5-201", expectedBuilding: "D3-5", expectSeededViewOnly: true, locale: "ja" },
      { query: "C7-E301", expectedNormalized: "C7-E301", expectedBuilding: "C7", expectSeededViewOnly: false, locale: "en" },
      { query: "B1-301a", expectedNormalized: "B1-301A", expectedBuilding: "B1", expectSeededViewOnly: true, locale: "vi" },
    ];

    for (const tc of landmarkCases) {
      const res = await client.getRooms({ query: tc.query }, { locale: tc.locale });
      assert.equal(res.status, 200, `Landmark query ${tc.query} failed with ${res.status}`);
      const normalized = normalizeRoomsResponse(assertPresent(res.json, "Rooms payload missing"));
      const guidance = assertPresent(
        normalized.contextualGuidance,
        `contextualGuidance missing for ${tc.query}`,
      );
      assert.equal(guidance.normalizedCode.toUpperCase(), tc.expectedNormalized);
      assert.equal(guidance.landmarkBuildingCode, tc.expectedBuilding);
      assert.equal(disabledCodes.has(guidance.landmarkBuildingCode), true);
      assert.equal(enabledCodes.has(guidance.nearestActiveBuildingCode), true);
      assert.ok(VIETNAMESE_CHAR_PATTERN.test(guidance.guidanceVi));
      assert.ok(guidance.guidanceEn.trim().length > 0);
      assert.ok(guidance.guidanceJa.trim().length > 0);
      if (tc.expectSeededViewOnly) {
        const firstRoom = normalized.rooms[0];
        assert.ok(firstRoom);
        assert.equal(firstRoom.viewOnly, true);
        const viewOnlyMap = await getRoomMapOrThrow(client, firstRoom.code);
        assert.equal(viewOnlyMap.desks.length, 0);
        assert.ok(viewOnlyMap.nearbyAvailableRooms.length >= 1);
      } else {
        assert.equal(normalized.rooms.length, 0);
      }
    }
  });

  await it("T3-07: Accept-Language (vi/en/ja + unsupported fr) x ProblemDetail localized error x invariant code", async () => {
    const [tqbT4, student] = await Promise.all([
      findCounterByCode(client, "TQB-T4"),
      obtainSharedStudent(client, "RO"),
    ]);
    assert.equal(tqbT4.availableBatteries, 0);

    const detailsByLocale: Partial<Record<SupportedLocale, { badCode: string; outOfStock: string }>> = {};

    for (const locale of ["vi", "en", "ja"] as const) {
      const badStudentRes = await client.getActiveDesk("bad!", {
        bearerToken: student.token,
        locale,
        headers: { "X-Student-Code": "bad!" },
      });
      assert.equal(badStudentRes.status, 400);
      assertProblemHeader(badStudentRes.headers, `400 ${locale}`);
      assert.equal(badStudentRes.problem?.code, "VALIDATION_ERROR");
      assertNoInternalLeak(badStudentRes.problem, `400 ${locale}`);
      const badDetail = assertPresent(badStudentRes.problem?.detail, `400 detail missing (${locale})`);

      const outOfStockRes = await client.createHold(
        { counterId: tqbT4.id, studentCode: student.studentCode, needExtensionCord: false },
        { bearerToken: student.token, locale },
      );
      assert.equal(outOfStockRes.status, 409);
      assertProblemHeader(outOfStockRes.headers, `409 ${locale}`);
      assert.equal(outOfStockRes.problem?.code, "OUT_OF_STOCK");
      assert.ok((outOfStockRes.problem?.suggestedAlternatives?.length ?? 0) >= 1);
      assertNoInternalLeak(outOfStockRes.problem, `409 ${locale}`);
      const stockDetail = assertPresent(outOfStockRes.problem?.detail, `409 detail missing (${locale})`);

      detailsByLocale[locale] = { badCode: badDetail, outOfStock: stockDetail };
    }

    const viInfo = assertPresent(detailsByLocale.vi, "vi details missing");
    const enInfo = assertPresent(detailsByLocale.en, "en details missing");
    const jaInfo = assertPresent(detailsByLocale.ja, "ja details missing");

    assert.notEqual(viInfo.outOfStock, enInfo.outOfStock);
    assert.notEqual(jaInfo.outOfStock, enInfo.outOfStock);
    assert.notEqual(viInfo.outOfStock, jaInfo.outOfStock);
    assert.ok(VIETNAMESE_CHAR_PATTERN.test(viInfo.outOfStock));
    assert.ok(JAPANESE_CHAR_PATTERN.test(jaInfo.outOfStock));
    assert.equal(VIETNAMESE_CHAR_PATTERN.test(enInfo.outOfStock), false);
    assert.equal(JAPANESE_CHAR_PATTERN.test(enInfo.outOfStock), false);

    const unsupportedRes = await client.createHold(
      {
        counterId: tqbT4.id,
        studentCode: student.studentCode,
        needExtensionCord: false,
      },
      { bearerToken: student.token, locale: "fr" },
    );
    assert.equal(unsupportedRes.status, 409);
    assertProblemHeader(unsupportedRes.headers, "409 fr fallback");
    assert.equal(unsupportedRes.problem?.code, "OUT_OF_STOCK");
    assert.ok((unsupportedRes.problem?.detail ?? "").trim().length > 0);
    assertNoInternalLeak(unsupportedRes.problem, "409 fr fallback");
  });

  await it("T3-08: Nginx /api/* proxy x gzip x OWASP security headers x SPA vs API 404", async () => {
    const buildingsProxy = await client.getBuildings({ target: "base", acceptGzip: true });
    assert.equal(buildingsProxy.status, 200);
    assert.equal(buildingsProxy.json?.length, 14);
    assert.equal(buildingsProxy.headers.get("content-encoding"), "gzip");
    assert.ok(buildingsProxy.headers.get("etag"));
    assertOwaspHeaders(buildingsProxy.headers, "/api/v1/topology/buildings via base");

    const countersProxy = await client.getCounters(undefined, { target: "base", acceptGzip: true });
    assert.equal(countersProxy.status, 200);
    assert.equal(countersProxy.json?.length, 5);
    assert.ok(countersProxy.headers.get("etag"));
    assertOwaspHeaders(countersProxy.headers, "/api/v1/counters via base");

    const htmlRes = await client.getText("/", { target: "base", acceptGzip: true });
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.rawText.includes('<div id="root">'));
    const htmlCache = htmlRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(htmlCache, "no-cache"), true);
    assert.equal(hasCacheDirective(htmlCache, "immutable"), false);
    assertOwaspHeaders(htmlRes.headers, "GET /", { requireCspSelfDirectives: true });
    assertNoEmoji(htmlRes.rawText, "GET /");

    const assets = extractAssetsFromHtml(htmlRes.rawText);
    assert.ok(assets.jsPaths.length >= 1, "No /assets/*.js script tag found in GET /");
    assert.ok(assets.cssPaths.length >= 1, "No /assets/*.css link tag found in GET /");

    for (const jsPath of assets.jsPaths) {
      const jsRes = await client.getText(jsPath, { target: "base", acceptGzip: true });
      assertImmutableAssetHeaders(jsRes, jsPath, config.mockMode);
      assertNoEmoji(jsRes.rawText, jsPath);
    }

    for (const cssPath of assets.cssPaths) {
      const cssRes = await client.getText(cssPath, { target: "base", acceptGzip: true });
      assertImmutableAssetHeaders(cssRes, cssPath, config.mockMode);
      assertNoEmoji(cssRes.rawText, cssPath);
    }

    const unknownApiRes = await client.request<unknown>("GET", "/api/v1/unknown-route", {
      target: "base",
    });
    assert.equal(unknownApiRes.status, 404);
    assertProblemHeader(unknownApiRes.headers, "Unknown API route via base proxy");
    assert.equal(unknownApiRes.problem?.code, "RESOURCE_NOT_FOUND");
  });

  await it("T3-09: Student JWT session x IDOR protection x active-desk/lending-status consistency", async () => {
    const tracker = new TestTracker();
    const { studentCode: studentA, token: tokenA } = await createAuthenticatedStudent(client, "T309A");
    const studentB = generateSyntheticStudentCode("T309B");
    const authA = { studentCode: studentA, token: tokenA };
    assert.ok(authA.token.length > 0);

    const map = await getRoomMapOrThrow(client, "D9-306");
    const desk = findFreeDesk(map, 1);
    const d9Counter = await findCounterByCode(client, "D9-T1");

    try {
      const checkInRes = await client.request<DeskSessionResponse>(
        "POST",
        `/api/v1/desks/${desk.id}/check-in`,
        {
          bearerToken: authA.token,
          body: { studentCode: studentA, portCount: 1 },
        },
      );
      assert.equal(checkInRes.status, 201);
      const deskSession = assertPresent(checkInRes.json, "Bearer check-in response missing");
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode: studentA,
        sessionId: deskSession.sessionId,
        bearerToken: authA.token,
      });

      const holdRes = await client.request<HoldResponse>("POST", "/api/v1/holds", {
        bearerToken: authA.token,
        body: { counterId: d9Counter.id, studentCode: studentA, needExtensionCord: false },
      });
      assert.equal(holdRes.status, 201);
      const hold = assertPresent(holdRes.json, "Bearer hold response missing");
      tracker.trackHold({ holdId: hold.holdId, studentCode: studentA, bearerToken: authA.token });

      const activeDeskRes = await client.request<DeskSessionResponse>(
        "GET",
        `/api/v1/students/${encodeURIComponent(studentA)}/active-desk`,
        { bearerToken: authA.token },
      );
      assert.equal(activeDeskRes.status, 200);
      assert.equal(activeDeskRes.json?.sessionId, deskSession.sessionId);

      const lendingStatusRes = await client.request<LendingStatusResponse>(
        "GET",
        `/api/v1/students/${encodeURIComponent(studentA)}/lending-status`,
        { bearerToken: authA.token },
      );
      assert.equal(lendingStatusRes.status, 200);
      assert.equal(lendingStatusRes.json?.activeHold?.holdId, hold.holdId);
      assert.equal(lendingStatusRes.json?.activeHold?.pickupCode, hold.pickupCode);

      // 4 IDOR probes using tokenA targeting studentB resources.
      const idorActiveDesk = await client.request<DeskSessionResponse>(
        "GET",
        `/api/v1/students/${encodeURIComponent(studentB)}/active-desk`,
        { bearerToken: authA.token },
      );
      assert.equal(idorActiveDesk.status, 403);
      assert.equal(idorActiveDesk.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

      const idorLendingStatus = await client.request<LendingStatusResponse>(
        "GET",
        `/api/v1/students/${encodeURIComponent(studentB)}/lending-status`,
        { bearerToken: authA.token },
      );
      assert.equal(idorLendingStatus.status, 403);
      assert.equal(idorLendingStatus.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

      const idorCancelHold = await client.request<HoldResponse>(
        "DELETE",
        `/api/v1/holds/${hold.holdId}?studentCode=${encodeURIComponent(studentB)}`,
        { bearerToken: authA.token },
      );
      assert.equal(idorCancelHold.status, 403);
      assert.equal(idorCancelHold.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

      const idorLeaveDesk = await client.request<DeskSessionResponse>(
        "POST",
        `/api/v1/desks/${desk.id}/leave`,
        {
          bearerToken: authA.token,
          body: { studentCode: studentB, sessionId: deskSession.sessionId },
        },
      );
      assert.equal(idorLeaveDesk.status, 403);
      assert.equal(idorLeaveDesk.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

      const cleanLeave = await client.request<DeskSessionResponse>(
        "POST",
        `/api/v1/desks/${desk.id}/leave`,
        {
          bearerToken: authA.token,
          body: { studentCode: studentA, sessionId: deskSession.sessionId },
        },
      );
      assert.equal(cleanLeave.status, 200);

      const cleanCancel = await client.request<HoldResponse>(
        "DELETE",
        `/api/v1/holds/${hold.holdId}?studentCode=${encodeURIComponent(studentA)}`,
        { bearerToken: authA.token },
      );
      assert.equal(cleanCancel.status, 200);

      const afterActiveDesk = await client.request<DeskSessionResponse>(
        "GET",
        `/api/v1/students/${encodeURIComponent(studentA)}/active-desk`,
        { bearerToken: authA.token },
      );
      assert.equal(afterActiveDesk.status, 204);

      const afterLendingStatus = await client.request<LendingStatusResponse>(
        "GET",
        `/api/v1/students/${encodeURIComponent(studentA)}/lending-status`,
        { bearerToken: authA.token },
      );
      assert.equal(afterLendingStatus.status, 200);
      assert.equal(afterLendingStatus.json?.activeHold, null);
      assert.equal(afterLendingStatus.json?.activeLoan, null);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-10: staff restock x blocked +60m extend (0 spare) -> restock -> +60m extend succeeds", async () => {
    const tracker = new TestTracker();
    const [{ studentCode, token }, d4StaffToken] = await Promise.all([
      obtainSharedStudent(client, "A2"),
      obtainStaffTokenForCounter(client, "D4-T1"),
    ]);

    // Use D4-T1 and never TQB-T4 so TQB-T4 stays at 0/10 for fallback tests.
    const beforeCounter = await findCounterByCode(client, "D4-T1");
    assert.ok(beforeCounter.availableBatteries >= 1);
    const beforeTotal = beforeCounter.totalBatteries;
    const beforeAvail = beforeCounter.availableBatteries;

    try {
      const holdRes = await client.createHold(
        {
          counterId: beforeCounter.id,
          studentCode,
          needExtensionCord: false,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      const hold = assertPresent(holdRes.json, "Hold JSON missing");
      tracker.trackHold({ holdId: hold.holdId, studentCode, bearerToken: token });

      const checkoutRes = await client.staffCheckout(d4StaffToken, {
        studentCodeOrQr: studentCode,
        counterId: beforeCounter.id,
        holdId: hold.holdId,
      });
      assert.equal(checkoutRes.status, 201);
      const loan = assertPresent(checkoutRes.json, "Checkout loan missing");
      tracker.trackLoan({ loanId: loan.loanId, counterId: beforeCounter.id });

      await drainCounterToRemaining(client, tracker, beforeCounter.id, 0, "T310D");
      const emptyCounter = await findCounterByCode(client, "D4-T1");
      assert.equal(emptyCounter.availableBatteries, 0);

      const blockedExtend = await client.extendLoan(
        loan.loanId,
        { studentCode, extendMinutes: 60 },
        {
          bearerToken: token,
          ...(config.mockMode ? { headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) } } : {}),
        },
      );
      assert.equal(blockedExtend.status, 409);
      assert.equal(
        blockedExtend.problem?.code,
        config.mockMode ? "OUT_OF_STOCK" : "EXTENSION_WINDOW_NOT_OPEN",
      );

      const restockRes = await client.staffRestock(d4StaffToken, beforeCounter.id, {
        addedBatteries: 1,
        addedExtensionCords: 0,
      });
      assert.equal(restockRes.status, 200);
      assert.equal(hasCacheDirective(restockRes.headers.get("cache-control"), "no-store"), true);
      assert.equal(restockRes.json?.availableBatteries, 1);
      assert.equal(restockRes.json?.totalBatteries, beforeTotal + 1);

      if (config.mockMode) {
        const allowedExtend = await client.extendLoan(
          loan.loanId,
          { studentCode, extendMinutes: 60 },
          {
            bearerToken: token,
            headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
          },
        );
        assert.equal(allowedExtend.status, 200);
        const extended = assertPresent(allowedExtend.json, "Extended loan missing");
        assert.equal(extended.extensionCount, 1);
        assert.ok(Math.abs(Date.parse(extended.dueAt) - Date.parse(loan.dueAt) - 3_600_000) <= 2000);
      }
    } finally {
      await assertCleanTrackerCleanup(tracker, client, d4StaffToken);
    }

    const afterCleanupCounter = await findCounterByCode(client, "D4-T1");
    assert.equal(afterCleanupCounter.availableBatteries, beforeAvail + 1);
    assert.equal(afterCleanupCounter.totalBatteries, beforeTotal + 1);
  });

  await it("T3-11: rate-limit burst (429 + Retry-After) x independent student bucket isolation", async () => {
    const map = await getRoomMapOrThrow(client, "D9-306");
    const desk = findFreeDesk(map, 1);
    const [burstStudent, otherStudent] = await Promise.all([
      createAuthenticatedStudent(client, "T311B"),
      obtainSharedStudent(client, "A2"),
    ]);

    let hit429: HttpResult<DeskNode> | null = null;
    for (let i = 0; i < 200; i += 1) {
      const res = await client.reportDesk(
        desk.id,
        {
          studentCode: burstStudent.studentCode,
          reportedStatus: "AVAILABLE",
        },
        { bearerToken: burstStudent.token },
      );
      if (res.status === 429) {
        hit429 = res;
        break;
      }
      assert.ok(
        res.status === 200 || res.status === 409,
        `Unexpected status ${res.status} before rate limit at request ${i + 1}: ${res.rawText}`,
      );
    }

    const rateLimited = assertPresent(hit429, "Rate limit 429 was not triggered within 200 requests");
    assert.equal(rateLimited.problem?.code, "RATE_LIMIT_EXCEEDED");
    const retryAfter = Number.parseInt(rateLimited.headers.get("retry-after") ?? "0", 10);
    assert.ok(retryAfter >= 1, `Expected Retry-After >= 1, got ${String(retryAfter)}`);
    assert.equal(rateLimited.headers.get("x-ratelimit-remaining"), "0");
    assert.ok((rateLimited.problem?.detail ?? "").trim().length > 0);

    const otherRes = await client.reportDesk(
      desk.id,
      {
        studentCode: otherStudent.studentCode,
        reportedStatus: "AVAILABLE",
      },
      { bearerToken: otherStudent.token },
    );
    assert.equal(otherRes.status, 200);
    const remainingOther = Number.parseInt(
      otherRes.headers.get("x-ratelimit-remaining") ?? "-1",
      10,
    );
    assert.ok(
      remainingOther > 0,
      `Independent student should have remaining quota > 0, got ${String(remainingOther)}`,
    );
    assert.equal(otherRes.json?.status, "AVAILABLE");
  });

  await it("T3-12: extension cord paired with 100W battery hold -> checkout -> return stock restoration", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "B2");

    const beforeCounter = await findCounterByCode(client, "D9-T1");
    assert.ok(beforeCounter.availableBatteries >= 1);
    assert.ok(beforeCounter.availableExtensionCords >= 1);
    assert.equal(beforeCounter.spec.roundPinAdapterAvailable, true);
    assert.ok(beforeCounter.spec.gaming180wAdvisory.trim().length > 0);

    const beforeBat = beforeCounter.availableBatteries;
    const beforeCord = beforeCounter.availableExtensionCords;

    try {
      const holdRes = await client.createHold(
        {
          counterId: beforeCounter.id,
          studentCode,
          needExtensionCord: true,
          laptopBatteryPercent: 18,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      const hold = assertPresent(holdRes.json, "Hold with extension cord missing");
      tracker.trackHold({ holdId: hold.holdId, studentCode, bearerToken: token });
      assert.equal(hold.needExtensionCord, true);

      const duringHoldCounter = await findCounterByCode(client, "D9-T1");
      assert.equal(duringHoldCounter.availableBatteries, beforeBat - 1);
      assert.equal(duringHoldCounter.availableExtensionCords, beforeCord - 1);

      const checkoutRes = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: beforeCounter.id,
        holdId: hold.holdId,
      });
      assert.equal(checkoutRes.status, 201);
      const loan = assertPresent(checkoutRes.json, "Checkout loan missing");
      tracker.trackLoan({ loanId: loan.loanId, counterId: beforeCounter.id });
      assert.equal(loan.hasExtensionCord, true);

      const statusRes = await client.getLendingStatus(studentCode, { bearerToken: token });
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.json?.activeLoan?.hasExtensionCord, true);

      const returnRes = await client.staffReturn(staffToken, loan.loanId, {
        counterId: beforeCounter.id,
        conditionNote: "Battery and cord returned intact",
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(returnRes.status, 200);
      assert.equal(returnRes.json?.status, "RETURNED");
      tracker.untrackLoan(loan.loanId);

      const afterReturnCounter = await findCounterByCode(client, "D9-T1");
      assert.equal(afterReturnCounter.availableBatteries, beforeBat);
      assert.equal(afterReturnCounter.availableExtensionCords, beforeCord);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-13: Cookie HUST_POWER_SESSION + HUST_POWER_REFRESH login -> /auth/me -> /refresh -> /student check-in -> logout revocation", async () => {
    const tracker = new TestTracker();
    const loginRes = await client.login(
      { username: config.studentUsername, password: config.studentPassword },
      { target: "base" },
    );
    assert.equal(loginRes.status, 200);
    const cookie = assertPresent(
      extractSessionCookie(loginRes.headers),
      "HUST_POWER_SESSION cookie missing on /auth/login",
    );
    assert.ok(cookie.startsWith("HUST_POWER_SESSION="));
    const refreshCookie1 = assertPresent(
      extractRefreshCookie(loginRes.headers),
      "HUST_POWER_REFRESH cookie missing on /auth/login",
    );
    assertValidJwt(loginRes.json?.token ?? "", "access", "ROLE_STUDENT");

    const refreshed = await client.refreshSession(undefined, {
      target: "base",
      cookie: refreshCookie1,
    });
    assert.equal(refreshed.status, 200);
    const activeCookie = assertPresent(
      extractSessionCookie(refreshed.headers),
      "Rotated HUST_POWER_SESSION missing on /auth/refresh",
    );
    const activeRefreshCookie = assertPresent(
      extractRefreshCookie(refreshed.headers),
      "Rotated HUST_POWER_REFRESH missing on /auth/refresh",
    );
    const token = refreshed.json?.token ?? "";
    const studentCode = refreshed.json?.user.studentCode ?? config.studentUsername;

    const meRes = await client.getMe({ target: "base", cookie: activeCookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json?.user.role, "STUDENT");
    assert.equal(meRes.json?.user.studentCode, studentCode);

    const map = await getRoomMapOrThrow(client, "D9-306");
    const desk = findFreeDesk(map, 1);

    try {
      const checkInRes = await client.studentCheckInDesk(
        desk.id,
        { portCount: 1 },
        { target: "base", cookie: activeCookie },
      );
      assert.equal(checkInRes.status, 201);
      const active = assertPresent(checkInRes.json, "Student cookie check-in JSON missing");
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: active.sessionId,
        bearerToken: token,
      });

      const activeDesk = await client.getStudentActiveDesk({ target: "base", cookie: activeCookie });
      assert.equal(activeDesk.status, 200);
      assert.equal(activeDesk.json?.sessionId, active.sessionId);

      const leaveRes = await client.studentLeaveDesk(
        desk.id,
        { sessionId: active.sessionId },
        { target: "base", cookie: activeCookie },
      );
      assert.equal(leaveRes.status, 200);
      tracker.clear();

      const logoutRes = await client.logout({
        target: "base",
        cookie: `${activeCookie}; ${activeRefreshCookie}`,
      });
      assert.equal(logoutRes.status, 204);

      const [postLogoutMe, postLogoutRefresh] = await Promise.all([
        client.getMe({ target: "base", cookie: activeCookie }),
        client.refreshSession(undefined, { target: "base", cookie: activeRefreshCookie }),
      ]);
      assert.equal(postLogoutMe.status, 401);
      assert.equal(postLogoutRefresh.status, 401);

      // Stale cookie must not break public read endpoints.
      const publicBuildings = await client.getBuildings({ target: "base", cookie: activeCookie });
      assert.equal(publicBuildings.status, 200);
    } finally {
      const fallbackAdmin = await requireAdminToken(client, config);
      await assertCleanTrackerCleanup(tracker, client, staffToken, fallbackAdmin);
    }
  });

  await it("T3-14: Admin building toggle cache/ETag invalidation x report triage NO_OUTLET invariant", async () => {
    const adminToken = await requireAdminToken(client, config);
    const initialBuildings = await client.getBuildings();
    assert.equal(initialBuildings.status, 200);
    const initialEtag = assertPresent(initialBuildings.headers.get("etag"), "Buildings ETag missing");

    try {
      const toggleOn = await client.adminPatchBuilding(adminToken, "C7", {
        powerLinkEnabled: true,
      });
      assert.equal(toggleOn.status, 200);
      assert.equal(toggleOn.json?.powerLinkEnabled, true);

      const afterToggle = await client.getBuildings({ ifNoneMatch: initialEtag });
      assert.equal(afterToggle.status, 200);
      assert.notEqual(afterToggle.headers.get("etag"), initialEtag);
      assert.equal(afterToggle.json?.find((b) => b.code === "C7")?.powerLinkEnabled, true);
    } finally {
      const restore = await client.adminPatchBuilding(adminToken, "C7", {
        powerLinkEnabled: false,
      });
      assert.equal(restore.status, 200);
      assert.equal(restore.json?.powerLinkEnabled, false);
    }

    // Create and triage a report against a CENTER_NO_OUTLET desk to verify NO_OUTLET invariant.
    const reporter = await obtainSharedStudent(client, "RO");
    const map = await getRoomMapOrThrow(client, "D9-306");
    const centerDesk = assertPresent(
      map.desks.find((d) => !d.hasOutlet && d.status === "NO_OUTLET"),
      "Expected NO_OUTLET desk in D9-306",
    );

    const uniqueNote = `T3-14 NO_OUTLET probe ${Date.now()}`;
    const reportRes = await client.reportDesk(
      centerDesk.id,
      {
        studentCode: reporter.studentCode,
        reportedStatus: "AVAILABLE",
        note: uniqueNote,
      },
      { bearerToken: reporter.token },
    );
    assert.equal(reportRes.status, 200);
    assert.equal(reportRes.json?.status, "NO_OUTLET");
    assert.equal(reportRes.json?.freePorts, 0);

    const openReports = await client.adminGetReports(adminToken, "OPEN");
    assert.equal(openReports.status, 200);
    const createdReport = assertPresent(
      openReports.json?.reports.find(
        (r) => r.deskId === centerDesk.id && r.note === uniqueNote,
      ),
      "Newly submitted NO_OUTLET report missing from admin/reports?status=OPEN",
    );

    const triaged = await client.adminTriageReport(adminToken, createdReport.id, {
      status: "RESOLVED",
      deskStatusAction: "SET_AVAILABLE",
      resolutionNote: "Center desk confirmed NO_OUTLET",
    });
    assert.equal(triaged.status, 200);
    assert.equal(triaged.json?.status, "RESOLVED");
    assert.equal(triaged.json?.deskHasOutlet, false);
    assert.equal(triaged.json?.currentDeskStatus, "NO_OUTLET");

    const reTriage = await client.adminTriageReport(adminToken, createdReport.id, {
      status: "DISMISSED",
    });
    assert.equal(reTriage.status, 409);
    assert.equal(reTriage.problem?.code, "INVALID_STATE_TRANSITION");
  });

  await it("T3-15: Student Register + Email Verify (201/200) -> JWT -> 17 seeded rooms -> desk check-in x Quick Hold -> leave/cancel", async () => {
    const tracker = new TestTracker();
    const studentCode = generateSyntheticStudentCode("T315R");
    const { token } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Pairwise Registered Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "PairwisePass!2026",
    });
    assertValidJwt(token, "access", "ROLE_STUDENT");

    const roomsRes = await client.getRooms();
    assert.equal(roomsRes.status, 200);
    const rooms = extractRooms(assertPresent(roomsRes.json, "Rooms missing"));
    assert.ok(rooms.length >= 17, `Expected >= 17 rooms, got ${rooms.length}`);

    const map = await getRoomMapOrThrow(client, "D9-306");
    const desk = findFreeDesk(map, 1);
    const d9Counter = await findCounterByCode(client, "D9-T1");

    try {
      const checkIn = await client.studentCheckInDesk(
        desk.id,
        { portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: token,
      });

      const hold = await client.studentCreateHold(
        { counterId: d9Counter.id, needExtensionCord: false },
        { bearerToken: token },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({ holdId: hold.json.holdId, studentCode, bearerToken: token });

      const [leave, cancel] = await Promise.all([
        client.studentLeaveDesk(desk.id, { sessionId: checkIn.json.sessionId }, { bearerToken: token }),
        client.studentCancelHold(hold.json.holdId, { bearerToken: token }),
      ]);
      assert.equal(leave.status, 200);
      assert.equal(cancel.status, 200);
      tracker.clear();
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-16: Verified LOCAL student -> forgot/reset password -> old token 401 -> re-login by studentCode & email", async () => {
    const stuCode = generateSyntheticStudentCode("T316");
    const email = `t316.${stuCode.slice(2)}@sis.hust.edu.vn`;
    const initialPassword = "T316InitialPass!2026";

    const verified = await registerAndVerifyStudent(client, {
      studentCode: stuCode,
      displayName: "T316 Local User",
      email,
      password: initialPassword,
    });
    assert.equal(verified.user.mustSetPassword, false);
    assert.equal(verified.user.authProvider, "LOCAL");
    const oldToken = verified.token;

    const forgotRes = await client.forgotPassword({ identifier: email });
    assert.equal(forgotRes.status, 200);
    if (forgotRes.json?.deliveryMode === "sandbox" && forgotRes.json.sandboxPreviewCode) {
      const newPassword = "T316SetupPass!2026";
      const resetRes = await client.resetPassword({
        identifier: stuCode,
        code: forgotRes.json.sandboxPreviewCode,
        newPassword,
      });
      assert.equal(resetRes.status, 200);

      const oldCheck = await client.getMe({ bearerToken: oldToken });
      assert.equal(oldCheck.status, 401);

      const [codeLogin, emailLogin] = await Promise.all([
        client.login({ username: stuCode, password: newPassword }),
        client.login({ username: email.toUpperCase(), password: newPassword }),
      ]);
      assert.equal(codeLogin.status, 200);
      assert.equal(codeLogin.json?.user.mustSetPassword, false);
      assert.equal(codeLogin.json?.user.authProvider, "LOCAL");
      assert.equal(emailLogin.status, 200);
      assert.equal(emailLogin.json?.user.studentCode, stuCode);
      assert.equal(emailLogin.json?.user.authProvider, "LOCAL");
    }
  });

  await it("T3-17: Multi-counter Staff RBAC across all 5 counters (D9-T1, TC-T1, D4-T1, TQB-T3, TQB-T4) x /staff/loans & checkout/return", async () => {
    const tracker = new TestTracker();
    const countersRes = await client.getCounters();
    assert.equal(countersRes.status, 200);
    const counterByCode = new Map((countersRes.json ?? []).map((c) => [c.code, c]));

    const staffTokens = new Map<string, string>();
    for (const [counterCode, username] of Object.entries(config.counterStaffUsernames)) {
      const login = await client.staffLogin({ username, password: config.staffPassword });
      assert.equal(login.status, 200, `Failed staffLogin for ${counterCode}`);
      const tok = assertPresent(login.json?.token, `Missing token for ${counterCode}`);
      assertValidJwt(tok, "access", "ROLE_STAFF");
      staffTokens.set(counterCode, tok);

      const counter = assertPresent(counterByCode.get(counterCode), `Counter ${counterCode} missing`);
      const loans = await client.getStaffLoans(tok, { counterId: counter.id });
      assert.equal(loans.status, 200);
    }

    const tcCounter = assertPresent(counterByCode.get("TC-T1"), "TC-T1 missing");
    const tcStaffToken = assertPresent(staffTokens.get("TC-T1"), "TC-T1 staff token missing");
    const student = await obtainSharedStudent(client, "B2");
    try {
      const checkout = await client.staffCheckout(tcStaffToken, {
        studentCodeOrQr: student.studentCode,
        counterId: tcCounter.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: tcCounter.id });

      const ret = await client.staffReturn(tcStaffToken, checkout.json.loanId, {
        counterId: tcCounter.id,
        conditionNote: "TC-T1 counter pairwise verified",
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(ret.status, 200);
      assert.equal(ret.json?.status, "RETURNED");
      tracker.untrackLoan(checkout.json.loanId);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, tcStaffToken);
    }
  });

  await it("T3-18: CORS preflight x .env.example HUST_POWER_* parity x CSP 'self' x /auth/providers contract", async () => {
    const [allowedPreflight, deniedPreflight, providersRes, spaRes] = await Promise.all([
      client.preflightCors("/api/v1/auth/login", "http://localhost:3000", "POST"),
      client.preflightCors("/api/v1/auth/login", "https://evil.example.com", "POST"),
      client.getAuthProviders({ target: "base" }),
      client.getText("/", { target: "base" }),
    ]);

    assert.ok(allowedPreflight.status === 200 || allowedPreflight.status === 204);
    assert.equal(allowedPreflight.headers.get("access-control-allow-origin"), "http://localhost:3000");
    assert.equal(deniedPreflight.headers.get("access-control-allow-origin"), null);
    assert.equal(providersRes.status, 200);
    assert.equal(typeof providersRes.json?.registrationEnabled, "boolean");
    assertOwaspHeaders(spaRes.headers, "T3-18 GET /", { requireCspSelfDirectives: true });

    if (!config.mockMode || process.env["E2E_CHECK_ENV_EXAMPLE"] === "1") {
      const envExamplePath = resolveEnvExamplePath();
      assert.equal(existsSync(envExamplePath), true);
      assertEnvExampleParity(readFileSync(envExamplePath, "utf8"), "T3-18 .env.example");
    }
  });

  await it("T3-19: AI Bot Hold (confirm -> stateChanged) x Staff QR Checkout x AI Bot Extend +30m x Staff Return", async (t) => {
    if (!config.mockMode) {
      t.skip("Skipped in live mode per AI free-tier anti-spam policy");
      return;
    }
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "T319AI");
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const holdChat = await client.aiChat(
        { message: "Giu pin 100W o quay D9-T1 giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(holdChat.status, 200);
      const holdAction = assertPresent(holdChat.json?.pendingAction, "T3-19 hold pendingAction");

      const confirmHold = await client.aiConfirmAction(holdAction.actionId, { bearerToken: token });
      assert.equal(confirmHold.status, 200);
      assert.ok(confirmHold.json?.stateChanged.includes("lending"));

      const statusAfterHold = await client.getStudentLendingStatus({ bearerToken: token });
      assert.equal(statusAfterHold.status, 200);
      const activeHold = assertPresent(statusAfterHold.json?.activeHold, "T3-19 activeHold");
      tracker.trackHold({ holdId: activeHold.holdId, studentCode, bearerToken: token });

      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: activeHold.pickupCode,
        counterId: d9.id,
        holdId: activeHold.holdId,
      });
      assert.equal(checkout.status, 201);
      const loan = assertPresent(checkout.json, "T3-19 checkout loan");
      tracker.trackLoan({ loanId: loan.loanId, counterId: d9.id });

      const extendChat = await client.aiChat(
        { message: "Gia han pin them 30 phut", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(extendChat.status, 200);
      const extendAction = assertPresent(extendChat.json?.pendingAction, "T3-19 extend pendingAction");

      const confirmExtend = await client.aiConfirmAction(extendAction.actionId, {
        bearerToken: token,
        headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
      });
      assert.equal(confirmExtend.status, 200);
      assert.ok(confirmExtend.json?.stateChanged.includes("lending"));

      const statusAfterExtend = await client.getStudentLendingStatus({ bearerToken: token });
      assert.equal(statusAfterExtend.json?.activeLoan?.extensionCount, 1);

      const ret = await client.staffReturn(staffToken, loan.loanId, {
        counterId: d9.id,
        conditionNote: "T3-19 pairwise completed",
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(ret.status, 200);
      tracker.untrackLoan(loan.loanId);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-20: AI Bot Desk Check-in x Room Map ETag Invalidation x AI Bot Leave Desk", async (t) => {
    if (!config.mockMode) {
      t.skip("Skipped in live mode per AI free-tier anti-spam policy");
      return;
    }
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "T320DK");

    const beforeMap = await client.getRoomMap("D9-306");
    assert.equal(beforeMap.status, 200);
    const beforeEtag = assertPresent(beforeMap.headers.get("etag"), "T3-20 initial room ETag");
    const beforeFreePorts = (beforeMap.json?.desks ?? []).reduce((acc, d) => acc + d.freePorts, 0);

    try {
      const checkInChat = await client.aiChat(
        { message: "Check-in bat ky ban nao con o cam trong tai D9-306 giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(checkInChat.status, 200);
      const action = assertPresent(checkInChat.json?.pendingAction, "T3-20 check-in pendingAction");

      const confirmCheckIn = await client.aiConfirmAction(action.actionId, { bearerToken: token });
      assert.equal(confirmCheckIn.status, 200);
      assert.ok(confirmCheckIn.json?.stateChanged.includes("desk"));

      const activeDesk = await client.getStudentActiveDesk({ bearerToken: token });
      assert.equal(activeDesk.status, 200);
      tracker.trackDeskSession({
        deskId: activeDesk.json?.deskId ?? 0,
        studentCode,
        sessionId: activeDesk.json?.sessionId ?? 0,
        bearerToken: token,
      });

      const afterMap = await client.getRoomMap("D9-306", undefined, { ifNoneMatch: beforeEtag });
      assert.equal(afterMap.status, 200);
      const afterFreePorts = (afterMap.json?.desks ?? []).reduce((acc, d) => acc + d.freePorts, 0);
      assert.equal(afterFreePorts, beforeFreePorts - 1);

      const leaveChat = await client.aiChat(
        { message: "Roi cho giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(leaveChat.status, 200);
      const leaveAction = assertPresent(leaveChat.json?.pendingAction, "T3-20 leave pendingAction");
      const confirmLeave = await client.aiConfirmAction(leaveAction.actionId, { bearerToken: token });
      assert.equal(confirmLeave.status, 200);
      assert.equal((await client.getStudentActiveDesk({ bearerToken: token })).status, 204);
      tracker.clear();
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-21: Admin AI Config toggles (guestChatEnabled + studentAutoToolsEnabled + customSystemNotes) x Anonymous 401 / Student chat behavior", async () => {
    const tracker = new TestTracker();
    const adminToken = await requireAdminToken(client, config);
    const { studentCode, token: stuToken } = await createAuthenticatedStudent(client, "T321CF");
    const original = await client.adminGetAiConfig(adminToken);
    assert.equal(original.status, 200);

    try {
      const updated = await client.adminUpdateAiConfig(adminToken, {
        guestChatEnabled: false,
        studentAutoToolsEnabled: false,
        customSystemNotes: "HUST TQB quiet reminder",
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.json?.guestChatEnabled, false);
      assert.equal(updated.json?.studentAutoToolsEnabled, false);
      assert.equal(updated.json?.customSystemNotes, "HUST TQB quiet reminder");

      const anonDisabled = await client.aiChat({ message: "Check D9" });
      assertProblemDetailSchema(anonDisabled, 401, "UNAUTHORIZED_STAFF", "T3-21 anonymous disabled");

      if (config.mockMode) {
        const restrictedHold = await client.aiChat(
          { message: "Giu pin 100W o quay D9-T1 giup toi", language: "vi" },
          { bearerToken: stuToken },
        );
        assert.equal(restrictedHold.status, 200);
        assert.equal(restrictedHold.json?.pendingAction, null);
        assert.equal((restrictedHold.json?.stateChanged ?? []).length, 0);
      }

      const restoredFlags = await client.adminUpdateAiConfig(adminToken, {
        guestChatEnabled: true,
        studentAutoToolsEnabled: true,
      });
      assert.equal(restoredFlags.status, 200);

      const anonStillBlocked = await client.aiChat({ message: "Check D9" });
      assertProblemDetailSchema(
        anonStillBlocked,
        401,
        "UNAUTHORIZED_STAFF",
        "T3-21 anonymous blocked even when guestChatEnabled=true",
      );

      if (config.mockMode) {
        const enabledHold = await client.aiChat(
          { message: "Giu pin 100W o quay D9-T1 giup toi", language: "vi" },
          { bearerToken: stuToken },
        );
        assert.equal(enabledHold.status, 200);
        const pending = assertPresent(enabledHold.json?.pendingAction, "T3-21 restored pendingAction");
        const confirmHold = await client.aiConfirmAction(pending.actionId, { bearerToken: stuToken });
        assert.equal(confirmHold.status, 200);
        assert.ok(confirmHold.json?.stateChanged.includes("lending"));

        const statusRes = await client.getStudentLendingStatus({ bearerToken: stuToken });
        assert.ok(statusRes.json?.activeHold);
        tracker.trackHold({
          holdId: statusRes.json.activeHold.holdId,
          studentCode,
          bearerToken: stuToken,
        });
      }
    } finally {
      await client.adminUpdateAiConfig(adminToken, {
        guestChatEnabled: original.json?.guestChatEnabled ?? false,
        studentAutoToolsEnabled: original.json?.studentAutoToolsEnabled ?? true,
        customSystemNotes: original.json?.customSystemNotes ?? null,
      });
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T3-22: Logout / tokenVersion revocation x ai-service JWT rejection (401) x Refresh rotation -> AI Chat 200", async () => {
    const code = generateSyntheticStudentCode("T322RV");
    const password = "PairwisePass!2026";
    const {
      token: tok1,
      refreshCookie: refresh1,
    } = await registerAndVerifyStudent(client, {
      studentCode: code,
      displayName: "T322 Student",
      email: `${code.toLowerCase()}@sis.hust.edu.vn`,
      password,
    });

    const refreshed = await client.refreshSession(undefined, { cookie: refresh1 });
    assert.equal(refreshed.status, 200);
    const tok2 = assertPresent(refreshed.json?.token, "T3-22 rotated token");
    const refresh2 = assertPresent(extractRefreshCookie(refreshed.headers), "T3-22 rotated refresh");

    if (config.mockMode) {
      const okBefore = await client.aiChat({ message: "Check D9" }, { bearerToken: tok2 });
      assert.equal(okBefore.status, 200);
    }

    const logout = await client.logout({ bearerToken: tok2, cookie: refresh2 });
    assert.equal(logout.status, 204);

    const [revoked1, revoked2] = await Promise.all([
      client.aiChat({ message: "Check D9" }, { bearerToken: tok1 }),
      client.aiChat({ message: "Check D9" }, { bearerToken: tok2 }),
    ]);
    assert.equal(revoked1.status, 401);
    assert.equal(revoked2.status, 401);

    const relogin = await client.login({ username: code, password });
    assert.equal(relogin.status, 200);
    const tok3 = assertPresent(relogin.json?.token, "T3-22 relogin token");
    if (config.mockMode) {
      const okAfter = await client.aiChat({ message: "Check D9" }, { bearerToken: tok3 });
      assert.equal(okAfter.status, 200);
    }
  });

  await it("T3-23: AI SSE Streaming (stream=true) x Trilingual (vi/en/ja) x Gateway Proxy Headers", async (t) => {
    if (!config.mockMode) {
      t.skip("Skipped in live mode per AI free-tier anti-spam policy");
      return;
    }
    const { token } = await obtainSharedStudent(client, "RO");
    for (const [lang, msg] of [
      ["vi", "Phong D9 nao con o cam?"],
      ["en", "Which room in D9 has free power outlets?"],
      ["ja", "D9の空きコンセントがある部屋を教えてください"],
    ] as const) {
      const streamRes = await client.aiChatStream(
        { message: msg, language: lang, stream: true },
        { bearerToken: token },
      );
      assert.equal(streamRes.status, 200);
      assert.equal(hasCacheDirective(streamRes.headers.get("cache-control"), "no-cache"), true);
      assertOwaspHeaders(streamRes.headers, `T3-23 SSE ${lang}`);
      assertSseStreamSequence(streamRes.events, `T3-23 SSE ${lang}`);
      assertNoEmoji(streamRes.rawText, `T3-23 SSE ${lang}`);
      assertNoCotOrToolLeak(streamRes.rawText, `T3-23 SSE ${lang}`);
    }
  });

  await it("T3-24: AI Chat traffic generation x Admin /usage?range=24h increment x /router-status telemetry", async () => {
    const adminToken = await requireAdminToken(client, config);
    const { token } = await obtainSharedStudent(client, "RO");
    const beforeUsage = await client.adminGetAiUsage(adminToken, "24h");
    assert.equal(beforeUsage.status, 200);
    const beforeReqs = beforeUsage.json?.summary.totalRequests ?? 0;
    const beforeTokens = beforeUsage.json?.summary.totalTokens ?? 0;

    if (config.mockMode) {
      const chatRes = await client.aiChat(
        {
          message: "Check available 100W power banks at D9-T1 and TQB-T3",
          language: "en",
        },
        { bearerToken: token },
      );
      assert.equal(chatRes.status, 200);
    }

    const [afterUsage, routerStatus] = await Promise.all([
      client.adminGetAiUsage(adminToken, "24h"),
      client.adminGetAiRouterStatus(adminToken),
    ]);
    assert.equal(afterUsage.status, 200);
    assert.equal(routerStatus.status, 200);
    if (config.mockMode) {
      assert.ok((afterUsage.json?.summary.totalRequests ?? 0) >= beforeReqs + 1);
      assert.ok((afterUsage.json?.summary.totalTokens ?? 0) > beforeTokens);
      const totalKeyUsage = (routerStatus.json?.keys ?? []).reduce((acc, k) => acc + k.usageCount, 0);
      assert.ok(totalKeyUsage >= 1);
    } else {
      assert.ok((afterUsage.json?.summary.totalRequests ?? 0) >= beforeReqs);
      assert.ok((afterUsage.json?.summary.totalTokens ?? 0) >= beforeTokens);
    }
  });
});
