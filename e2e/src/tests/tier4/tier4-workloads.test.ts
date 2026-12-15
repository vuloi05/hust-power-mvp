import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import {
  runCdpRoutesAudit,
  verifyCdpNoMaxAgeRevalidation,
  withIsolatedCdpPage,
} from "../../cdp-browser.js";
import {
  extractRefreshCookie,
  extractRooms,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  normalizeRoomsResponse,
  type HttpClient,
} from "../../client.js";
import type { E2EConfig } from "../../config.js";
import type { AiChatResponse, AiPendingAction } from "../../types.js";
import {
  assertEnvExampleParity,
  assertNoCotOrToolLeak,
  assertSseStreamSequence,
  assertValidJwt,
  buildLegacyPasswords,
  createAuthenticatedStudent,
  loginWithCookie,
  registerAndVerifyStudent,
  resolveEnvExamplePath,
  updateSharedAdminToken,
} from "../tier1/_helpers.js";
import {
  JAPANESE_CHAR_PATTERN,
  VIETNAMESE_CHAR_PATTERN,
  assertCleanTrackerCleanup,
  assertImmutableAssetHeaders,
  assertNoEmoji,
  assertOwaspHeaders,
  assertPresent,
  assertProblemHeader,
  createTargetSession,
  drainCounterToRemaining,
  extractAssetsFromHtml,
  extractWoff2PathsFromCss,
  findBuildingByCode,
  findCounterByCode,
  findFreeDesk,
  findLowestStockedCounter,
  getRoomMapOrThrow,
  obtainSharedStudent,
  obtainStaffTokenForCounter,
  requireAdminToken,
  requireStaffToken,
  updateTier3SharedAdminToken,
  type TargetSession,
} from "../tier3/tier3-helpers.js";

await describe("Tier 4 — Real-World HUST Workloads & Concurrency Stress", async () => {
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

  await it("T4-01: rush-hour D9 Web Tech lab discovery, center no-outlet block, wall check-in, and 1-tap leave", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A2");

    const shiftRes = await client.getCurrentShift();
    assert.equal(shiftRes.status, 200);
    assert.equal(shiftRes.json?.allShifts.length, 5);

    const d9Before = await findBuildingByCode(client, "D9");
    assert.equal(d9Before.powerLinkEnabled, true);
    assert.equal(d9Before.floors, 5);
    assert.equal(d9Before.silhouetteType, "LECTURE_SLAB_HIGHLIGHT");
    const baselineD9Ports = d9Before.availablePortsCount;

    const roomsRes = await client.getRooms({
      buildingCode: "D9",
      onlyAvailable: true,
      minFreePorts: 2,
    });
    assert.equal(roomsRes.status, 200);
    const rooms = extractRooms(assertPresent(roomsRes.json, "D9 rooms payload missing"));
    const targetRoomSummary = assertPresent(
      rooms.find((r) => r.code === "D9-306" || r.code === "D9-401"),
      "Expected D9-306 or D9-401 in D9 minFreePorts=2 filter",
    );
    assert.equal(targetRoomSummary.roomProfile, "LECTURE_TIERED");
    assert.ok((targetRoomSummary.freePorts ?? 0) >= 2);

    const roomMap = await getRoomMapOrThrow(client, targetRoomSummary.code);
    const centerDesk = assertPresent(
      roomMap.desks.find((d) => d.zone === "CENTER_NO_OUTLET" && !d.hasOutlet),
      `Expected CENTER_NO_OUTLET desk in ${targetRoomSummary.code}`,
    );
    const outletDesk = assertPresent(
      roomMap.desks.find(
        (d) =>
          (d.zone === "WALL_OUTLET" || d.zone === "WINDOW_OUTLET") &&
          d.hasOutlet &&
          d.status === "AVAILABLE" &&
          d.freePorts >= 2,
      ),
      `Expected WALL_OUTLET/WINDOW_OUTLET desk with >= 2 free ports in ${targetRoomSummary.code}`,
    );
    const beforeDeskPorts = outletDesk.freePorts;

    try {
      const centerAttempt = await client.checkInDesk(
        centerDesk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(centerAttempt.status, 409);
      assert.equal(centerAttempt.problem?.code, "NO_FREE_PORTS");

      const checkInRes = await client.checkInDesk(
        outletDesk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkInRes.status, 201);
      const deskSession = assertPresent(checkInRes.json, "Desk session missing");
      assert.equal(deskSession.status, "ACTIVE");
      tracker.trackDeskSession({
        deskId: outletDesk.id,
        studentCode,
        sessionId: deskSession.sessionId,
        bearerToken: token,
      });

      const activeDeskRes = await client.getActiveDesk(studentCode, { bearerToken: token });
      assert.equal(activeDeskRes.status, 200);
      assert.equal(activeDeskRes.json?.sessionId, deskSession.sessionId);

      const d9During = await findBuildingByCode(client, "D9");
      assert.equal(d9During.availablePortsCount, baselineD9Ports - 1);

      const leaveRes = await client.leaveDesk(
        outletDesk.id,
        { studentCode, sessionId: deskSession.sessionId },
        { bearerToken: token },
      );
      assert.equal(leaveRes.status, 200);
      assert.equal(leaveRes.json?.status, "LEFT");

      const postLeaveActive = await client.getActiveDesk(studentCode, { bearerToken: token });
      assert.equal(postLeaveActive.status, 204);

      const afterMap = await getRoomMapOrThrow(client, targetRoomSummary.code);
      const restoredDesk = assertPresent(
        afterMap.desks.find((d) => d.id === outletDesk.id),
        "Restored desk missing",
      );
      assert.equal(restoredDesk.freePorts, beforeDeskPorts);

      const d9After = await findBuildingByCode(client, "D9");
      assert.equal(d9After.availablePortsCount, baselineD9Ports);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T4-02: <15% battery emergency (TQB-T4 0/10 -> TQB-T3 hold -> <10s QR checkout -> staff loans -> +30m -> swap -> return)", async () => {
    const tracker = new TestTracker();
    const [{ studentCode, token }, tqbT3StaffToken] = await Promise.all([
      obtainSharedStudent(client, "B2"),
      obtainStaffTokenForCounter(client, "TQB-T3"),
    ]);

    const tqbCountersRes = await client.getCounters("TQB");
    assert.equal(tqbCountersRes.status, 200);
    const tqbCounters = assertPresent(tqbCountersRes.json, "TQB counters missing");
    const tqbT4 = assertPresent(
      tqbCounters.find((c) => c.code === "TQB-T4"),
      "TQB-T4 missing",
    );
    assert.equal(tqbT4.availableBatteries, 0);
    assert.equal(tqbT4.spec.wattage, 100);
    assert.ok(tqbT4.spec.gaming180wAdvisory.trim().length > 0);
    assert.equal(tqbT4.nearestAvailableCounter?.counterCode, "TQB-T3");

    const tqbT3Before = assertPresent(
      tqbCounters.find((c) => c.code === "TQB-T3"),
      "TQB-T3 missing",
    );
    assert.ok(tqbT3Before.availableBatteries >= 2);
    assert.ok(tqbT3Before.availableExtensionCords >= 1);
    const beforeBat = tqbT3Before.availableBatteries;
    const beforeCord = tqbT3Before.availableExtensionCords;

    try {
      const emptyHold = await client.createHold(
        {
          counterId: tqbT4.id,
          studentCode,
          needExtensionCord: true,
          laptopBatteryPercent: 12,
        },
        { bearerToken: token },
      );
      assert.equal(emptyHold.status, 409);
      assert.equal(emptyHold.problem?.code, "OUT_OF_STOCK");
      const altId = assertPresent(
        emptyHold.problem?.suggestedAlternatives?.[0]?.counterId,
        "Suggested alternative counterId missing",
      );
      assert.equal(altId, tqbT3Before.id);

      const holdRes = await client.createHold(
        {
          counterId: altId,
          studentCode,
          needExtensionCord: true,
          laptopBatteryPercent: 12,
        },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      const hold = assertPresent(holdRes.json, "TQB-T3 hold JSON missing");
      tracker.trackHold({ holdId: hold.holdId, studentCode, bearerToken: token });
      assert.ok(Math.abs(Date.parse(hold.expiresAt) - Date.parse(hold.heldAt) - 300_000) <= 2000);

      const tqbT3DuringHold = await findCounterByCode(client, "TQB-T3");
      assert.equal(tqbT3DuringHold.availableBatteries, beforeBat - 1);
      assert.equal(tqbT3DuringHold.availableExtensionCords, beforeCord - 1);

      const statusDuringHold = await client.getLendingStatus(studentCode, { bearerToken: token });
      assert.equal(statusDuringHold.status, 200);
      assert.equal(statusDuringHold.json?.activeHold?.holdId, hold.holdId);

      const checkoutStartedMs = Date.now();
      const checkoutRes = await client.staffCheckout(tqbT3StaffToken, {
        studentCodeOrQr: hold.qrPayload,
        counterId: tqbT3Before.id,
        holdId: hold.holdId,
      });
      const checkoutElapsedMs = Date.now() - checkoutStartedMs;
      assert.equal(checkoutRes.status, 201);
      assert.ok(
        checkoutElapsedMs < 10_000,
        `10-second QR checkout SLA exceeded: ${checkoutElapsedMs}ms`,
      );
      const loan = assertPresent(checkoutRes.json, "Checkout loan missing");
      tracker.trackLoan({ loanId: loan.loanId, counterId: tqbT3Before.id });
      assert.ok(Math.abs(Date.parse(loan.dueAt) - Date.parse(loan.checkedOutAt) - 7_200_000) <= 2000);
      assert.equal(loan.hasExtensionCord, true);

      const staffLoansRes = await client.getStaffLoans(tqbT3StaffToken, {
        counterId: tqbT3Before.id,
        status: "ACTIVE",
      });
      assert.equal(staffLoansRes.status, 200);
      assert.ok(staffLoansRes.json?.some((l) => l.loanId === loan.loanId));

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
        const extended = assertPresent(extendRes.json, "Extended loan missing");
        assert.equal(extended.extensionCount, 1);
        assert.ok(Math.abs(Date.parse(extended.dueAt) - Date.parse(loan.dueAt) - 1_800_000) <= 2000);
      }

      const swapRes = await client.staffSwap(tqbT3StaffToken, loan.loanId, {
        counterId: tqbT3Before.id,
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(swapRes.status, 200);
      const swapped = assertPresent(swapRes.json, "Swapped loan missing");
      assert.notEqual(swapped.batterySerial, loan.batterySerial);
      assert.equal(swapped.batteryChargePercent, 100);

      const returnRes = await client.staffReturn(tqbT3StaffToken, loan.loanId, {
        counterId: tqbT3Before.id,
        conditionNote: "Returned after emergency lab",
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(returnRes.status, 200);
      assert.equal(returnRes.json?.status, "RETURNED");
      tracker.untrackLoan(loan.loanId);

      const postReturnStatus = await client.getLendingStatus(studentCode, { bearerToken: token });
      assert.equal(postReturnStatus.status, 200);
      assert.equal(postReturnStatus.json?.activeLoan, null);
      assert.ok(postReturnStatus.json?.history.some((h) => h.loanId === loan.loanId));

      const tqbT3Restored = await findCounterByCode(client, "TQB-T3");
      assert.equal(tqbT3Restored.availableBatteries, beforeBat);
      assert.equal(tqbT3Restored.availableExtensionCords, beforeCord);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, tqbT3StaffToken);
    }
  });

  await it("T4-03: 50 concurrent parallel POST /api/v1/holds contention race on last 100W battery", async () => {
    const tracker = new TestTracker();
    const adminToken = await requireAdminToken(client, config);
    const targetCounter = await findLowestStockedCounter(client, ["TQB-T4"]);
    const baselineBat = targetCounter.availableBatteries;
    const baselineCord = targetCounter.availableExtensionCords;

    try {
      await drainCounterToRemaining(client, tracker, targetCounter.id, 1, "T403D", adminToken);
      const preRaceCounter = await findCounterByCode(client, targetCounter.code);
      assert.equal(preRaceCounter.availableBatteries, 1);

      const contenderCodes = Array.from({ length: 50 }, () =>
        generateSyntheticStudentCode("T4R"),
      );
      const results = await Promise.all(
        contenderCodes.map((studentCode) =>
          client.createHold(
            {
              counterId: targetCounter.id,
              studentCode,
              needExtensionCord: false,
            },
            { bearerToken: adminToken },
          ),
        ),
      );

      for (let i = 0; i < results.length; i += 1) {
        const res = results[i];
        const code = contenderCodes[i];
        if (res && res.status === 201 && res.json && code) {
          tracker.trackHold({
            holdId: res.json.holdId,
            studentCode: code,
            bearerToken: adminToken,
          });
        }
      }

      const winners = results.filter((r) => r.status === 201);
      const conflicts = results.filter((r) => r.status === 409);
      assert.equal(
        winners.length,
        1,
        `Expected strictly 1 winner in 50-way race, got ${winners.length}`,
      );
      assert.equal(
        conflicts.length,
        49,
        `Expected strictly 49 conflicts in 50-way race, got ${conflicts.length}`,
      );
      assert.ok(
        results.every((r) => r.status === 201 || r.status === 409),
        "Unexpected status code in 50-way race",
      );

      for (const conflict of conflicts) {
        assert.equal(conflict.problem?.code, "OUT_OF_STOCK");
        assert.ok((conflict.problem?.suggestedAlternatives?.length ?? 0) >= 1);
      }

      const postRaceCounter = await findCounterByCode(client, targetCounter.code);
      assert.equal(postRaceCounter.availableBatteries, 0);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }

    const restoredCounter = await findCounterByCode(client, targetCounter.code);
    assert.equal(restoredCounter.availableBatteries, baselineBat);
    assert.equal(restoredCounter.availableExtensionCords, baselineCord);
  });

  await it("T4-04: shift transition, C7 -> D9 contextual jump, & anti-phantom-occupancy crowd-report recovery", async () => {
    if (config.mockMode) {
      const ca1Shift = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": "09:14" } });
      assert.equal(ca1Shift.status, 200);
      assert.equal(ca1Shift.json?.currentShift.code, "CA_1");
      assert.equal(ca1Shift.json?.currentShift.active, true);

      const breakShift = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": "09:17" } });
      assert.equal(breakShift.status, 200);
      assert.equal(breakShift.json?.currentShift.code, "BETWEEN_SHIFTS");
      assert.equal(breakShift.json?.currentShift.nextShiftCode, "CA_2");

      const breakRooms = await client.getRooms(
        { buildingCode: "D9", onlyAvailable: true },
        { headers: { "X-Mock-Time-ICT": "09:17" } },
      );
      assert.equal(breakRooms.status, 200);
      const normBreak = normalizeRoomsResponse(
        assertPresent(breakRooms.json, "Break rooms payload missing"),
      );
      assert.equal(normBreak.previewNextShift, true);
      assert.equal(normBreak.resolvedShiftCode, "CA_2");

      const nightShift = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": "22:00" } });
      assert.equal(nightShift.status, 200);
      assert.equal(nightShift.json?.currentShift.code, "BETWEEN_SHIFTS");
      assert.equal(nightShift.json?.currentShift.nextShiftCode, "CA_1");
    } else {
      const liveShift = await client.getCurrentShift();
      assert.equal(liveShift.status, 200);
      const shiftData = assertPresent(liveShift.json, "Live shift payload missing");
      assert.equal(shiftData.allShifts.length, 5);

      const liveRooms = await client.getRooms({ buildingCode: "D9", onlyAvailable: true });
      assert.equal(liveRooms.status, 200);
      const normLive = normalizeRoomsResponse(
        assertPresent(liveRooms.json, "Live rooms payload missing"),
      );
      if (shiftData.currentShift.active) {
        assert.equal(normLive.resolvedShiftCode, shiftData.currentShift.code);
      } else {
        assert.equal(normLive.previewNextShift, true);
        assert.equal(normLive.resolvedShiftCode, shiftData.currentShift.nextShiftCode);
      }
    }

    // Bug #3 workload check: C7 -> D9 contextual jump clears stale landmark guidance.
    const c7Rooms = await client.getRooms({ buildingCode: "C7" });
    assert.equal(c7Rooms.status, 200);
    const c7Norm = normalizeRoomsResponse(assertPresent(c7Rooms.json, "C7 rooms missing"));
    assert.equal(c7Norm.contextualGuidance?.nearestActiveBuildingCode, "D9");
    const d9Jump = await client.getRooms({ buildingCode: "D9", minFreePorts: 2 });
    assert.equal(d9Jump.status, 200);
    const d9Norm = normalizeRoomsResponse(assertPresent(d9Jump.json, "D9 jump rooms missing"));
    assert.equal(d9Norm.contextualGuidance ?? null, null);
    assert.ok(d9Norm.rooms.every((r) => r.buildingCode === "D9"));

    const tracker = new TestTracker();
    const [studentA, studentB, studentC, m1, m2, adminToken] = await Promise.all([
      createAuthenticatedStudent(client, "T404U1"),
      createAuthenticatedStudent(client, "T404U2"),
      obtainSharedStudent(client, "RO"),
      createAuthenticatedStudent(client, "T404M1"),
      createAuthenticatedStudent(client, "T404M2"),
      requireAdminToken(client, config),
    ]);

    const d9501Map = await getRoomMapOrThrow(client, "D9-501");
    assert.ok(d9501Map.nearbyAvailableRooms.length >= 1);
    assert.ok(
      d9501Map.nearbyAvailableRooms.every(
        (r) => r.buildingCode === "D9" && (r.freePorts ?? 0) > 0,
      ),
    );

    const targetDesk = findFreeDesk(d9501Map, 1);
    const initialFreePorts = targetDesk.freePorts;
    let markedMaintenance = false;

    try {
      const firstInUse = await client.reportDesk(
        targetDesk.id,
        {
          studentCode: studentA.studentCode,
          reportedStatus: "IN_USE",
          note: "Student left bag on seat #1",
        },
        { bearerToken: studentA.token },
      );
      assert.equal(firstInUse.status, 200);
      assert.equal(firstInUse.json?.status, "AVAILABLE");

      const reportInUse = await client.reportDesk(
        targetDesk.id,
        {
          studentCode: studentB.studentCode,
          reportedStatus: "IN_USE",
          note: "Student left bag on seat #2",
        },
        { bearerToken: studentB.token },
      );
      assert.equal(reportInUse.status, 200);
      assert.equal(reportInUse.json?.status, "IN_USE");
      assert.ok(reportInUse.json?.lastVerifiedAt);

      markedMaintenance = true;
      const firstMaint = await client.reportDesk(
        targetDesk.id,
        {
          studentCode: m1.studentCode,
          reportedStatus: "MAINTENANCE",
          note: "Socket spark observed #1",
        },
        { bearerToken: m1.token },
      );
      assert.equal(firstMaint.status, 200);
      assert.equal(firstMaint.json?.status, "IN_USE");

      const reportMaint = await client.reportDesk(
        targetDesk.id,
        {
          studentCode: m2.studentCode,
          reportedStatus: "MAINTENANCE",
          note: "Socket spark observed #2",
        },
        { bearerToken: m2.token },
      );
      assert.equal(reportMaint.status, 200);
      assert.equal(reportMaint.json?.status, "MAINTENANCE");
      assert.equal(reportMaint.json?.freePorts, 0);

      const blockedCheckIn = await client.checkInDesk(
        targetDesk.id,
        { studentCode: studentC.studentCode, portCount: 1 },
        { bearerToken: studentC.token },
      );
      assert.equal(blockedCheckIn.status, 409);
      assert.equal(blockedCheckIn.problem?.code, "NO_FREE_PORTS");

      const fallbackRoom = assertPresent(
        d9501Map.nearbyAvailableRooms[0],
        "Nearby fallback room missing",
      );
      const fallbackMap = await getRoomMapOrThrow(client, fallbackRoom.code);
      const fallbackDesk = findFreeDesk(fallbackMap, 1);
      const fallbackCheckIn = await client.checkInDesk(
        fallbackDesk.id,
        { studentCode: studentC.studentCode, portCount: 1 },
        { bearerToken: studentC.token },
      );
      assert.equal(fallbackCheckIn.status, 201);
      const fallbackSession = assertPresent(fallbackCheckIn.json, "Fallback session missing");
      tracker.trackDeskSession({
        deskId: fallbackDesk.id,
        studentCode: studentC.studentCode,
        sessionId: fallbackSession.sessionId,
        bearerToken: studentC.token,
      });

      const fallbackLeave = await client.leaveDesk(
        fallbackDesk.id,
        { studentCode: studentC.studentCode, sessionId: fallbackSession.sessionId },
        { bearerToken: studentC.token },
      );
      assert.equal(fallbackLeave.status, 200);

      const openBeforeRestore = await client.adminGetReports(adminToken, "OPEN");
      assert.equal(openBeforeRestore.status, 200);
      const matchingOpen = (openBeforeRestore.json?.reports ?? []).filter(
        (r) => r.deskId === targetDesk.id,
      );
      assert.ok(matchingOpen.length >= 1);
      const [firstOpen, ...restOpen] = matchingOpen;
      if (firstOpen) {
        const triaged = await client.adminTriageReport(adminToken, firstOpen.id, {
          status: "RESOLVED",
          deskStatusAction: "SET_AVAILABLE",
          resolutionNote: "Breaker reset by technician",
        });
        assert.equal(triaged.status, 200);
        assert.equal(triaged.json?.currentDeskStatus, "AVAILABLE");
      }
      for (const extra of restOpen) {
        await client.adminTriageReport(adminToken, extra.id, {
          status: "DISMISSED",
          resolutionNote: "T4-04 consensus report cleanup",
        });
      }
      markedMaintenance = false;
      const restoredMap = await getRoomMapOrThrow(client, "D9-501");
      const restoredDesk = assertPresent(
        restoredMap.desks.find((d) => d.id === targetDesk.id),
        "T4-04 restored desk missing",
      );
      assert.equal(restoredDesk.status, "AVAILABLE");
      const restoredFreePorts = restoredDesk.freePorts;
      assert.ok(restoredFreePorts >= 1 && restoredFreePorts >= initialFreePorts);

      const recoverCheckIn = await client.checkInDesk(
        targetDesk.id,
        { studentCode: studentC.studentCode, portCount: 1 },
        { bearerToken: studentC.token },
      );
      assert.equal(recoverCheckIn.status, 201);
      const recoverSession = assertPresent(recoverCheckIn.json, "Recovery session missing");
      tracker.trackDeskSession({
        deskId: targetDesk.id,
        studentCode: studentC.studentCode,
        sessionId: recoverSession.sessionId,
        bearerToken: studentC.token,
      });

      const recoverLeave = await client.leaveDesk(
        targetDesk.id,
        { studentCode: studentC.studentCode, sessionId: recoverSession.sessionId },
        { bearerToken: studentC.token },
      );
      assert.equal(recoverLeave.status, 200);

      const finalMap = await getRoomMapOrThrow(client, "D9-501");
      assert.equal(
        finalMap.desks.find((d) => d.id === targetDesk.id)?.freePorts,
        restoredFreePorts,
      );
    } finally {
      if (markedMaintenance) {
        const openCleanup = await client.adminGetReports(adminToken, "OPEN");
        for (const r of (openCleanup.json?.reports ?? []).filter((item) => item.deskId === targetDesk.id)) {
          await client.adminTriageReport(adminToken, r.id, {
            status: "RESOLVED",
            deskStatusAction: "SET_AVAILABLE",
            resolutionNote: "T4-04 finally restore",
          });
        }
      }
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T4-05: group project TQB-501 (minFreePorts>=3, THREE_PIN) + 12-concurrent port contention race", async () => {
    const tracker = new TestTracker();
    const adminToken = await requireAdminToken(client, config);

    const roomsRes = await client.getRooms({
      buildingCode: "TQB",
      minFreePorts: 3,
      outletType: "THREE_PIN",
    });
    assert.equal(roomsRes.status, 200);
    const rooms = extractRooms(assertPresent(roomsRes.json, "TQB group rooms missing"));
    const tqb501 = assertPresent(
      rooms.find((r) => r.code === "TQB-501"),
      "TQB-501 missing from group THREE_PIN filter",
    );
    assert.equal(tqb501.roomProfile, "LIBRARY_GROUP");

    const map = await getRoomMapOrThrow(client, "TQB-501");
    const hubDesk = findFreeDesk(map, 3, "THREE_PIN");
    const initialFreePorts = hubDesk.freePorts;

    try {
      for (let i = 0; i < initialFreePorts - 1; i += 1) {
        const memberCode = generateSyntheticStudentCode("T4G");
        const checkIn = await client.checkInDesk(
          hubDesk.id,
          { studentCode: memberCode, portCount: 1 },
          { bearerToken: adminToken },
        );
        assert.equal(checkIn.status, 201);
        const s = assertPresent(checkIn.json, "Group member session missing");
        tracker.trackDeskSession({
          deskId: hubDesk.id,
          studentCode: memberCode,
          sessionId: s.sessionId,
          bearerToken: adminToken,
        });
      }

      const preRaceMap = await getRoomMapOrThrow(client, "TQB-501");
      const preRaceDesk = assertPresent(
        preRaceMap.desks.find((d) => d.id === hubDesk.id),
        "Hub desk missing before race",
      );
      assert.equal(preRaceDesk.freePorts, 1);

      const contenderCodes = Array.from({ length: 12 }, () =>
        generateSyntheticStudentCode("T4C"),
      );
      const raceResults = await Promise.all(
        contenderCodes.map((studentCode) =>
          client.checkInDesk(
            hubDesk.id,
            { studentCode, portCount: 1 },
            { bearerToken: adminToken },
          ),
        ),
      );

      for (let i = 0; i < raceResults.length; i += 1) {
        const res = raceResults[i];
        const code = contenderCodes[i];
        if (res && res.status === 201 && res.json && code) {
          tracker.trackDeskSession({
            deskId: hubDesk.id,
            studentCode: code,
            sessionId: res.json.sessionId,
            bearerToken: adminToken,
          });
        }
      }

      const winners = raceResults.filter((r) => r.status === 201);
      const conflicts = raceResults.filter((r) => r.status === 409);
      assert.equal(winners.length, 1, `Expected 1 winner on final port, got ${winners.length}`);
      assert.equal(conflicts.length, 11, `Expected 11 conflicts, got ${conflicts.length}`);
      assert.equal(winners[0]?.json?.status, "ACTIVE");
      assert.ok(conflicts.every((c) => c.problem?.code === "NO_FREE_PORTS"));

      const postRaceMap = await getRoomMapOrThrow(client, "TQB-501");
      const postRaceDesk = assertPresent(
        postRaceMap.desks.find((d) => d.id === hubDesk.id),
        "Hub desk missing post-race",
      );
      assert.equal(postRaceDesk.freePorts, 0);
      assert.equal(postRaceDesk.status, "IN_USE");
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }

    const restoredMap = await getRoomMapOrThrow(client, "TQB-501");
    const restoredDesk = assertPresent(
      restoredMap.desks.find((d) => d.id === hubDesk.id),
      "Hub desk missing post-cleanup",
    );
    assert.equal(restoredDesk.freePorts, initialFreePorts);
    assert.equal(restoredDesk.status, "AVAILABLE");
  });

  await it("T4-06: trilingual (vi/en/ja) + Nginx proxy + OWASP + self-hosted @fontsource + repeated idempotency", async () => {
    const htmlRes = await client.getText("/", { target: "base", acceptGzip: true });
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.rawText.includes('<div id="root">'));
    assert.match(htmlRes.rawText, /<title>[^<]*Hust Power[^<]*<\/title>/i);
    assert.equal(htmlRes.rawText.includes("Round 1 Foundation"), false);
    assert.equal(htmlRes.rawText.includes("fonts.googleapis.com"), false);
    assert.equal(htmlRes.rawText.includes("fonts.gstatic.com"), false);
    const htmlCache = htmlRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(htmlCache, "no-cache"), true);
    assert.equal(hasCacheDirective(htmlCache, "immutable"), false);
    assertOwaspHeaders(htmlRes.headers, "T4-06 GET /", { requireCspSelfDirectives: true });
    assertNoEmoji(htmlRes.rawText, "T4-06 GET /");

    const assets = extractAssetsFromHtml(htmlRes.rawText);
    assert.ok(assets.jsPaths.length >= 1, "No JS assets in HTML");
    assert.ok(assets.cssPaths.length >= 1, "No CSS assets in HTML");

    for (const jsPath of assets.jsPaths) {
      const jsRes = await client.getText(jsPath, { target: "base", acceptGzip: true });
      assertImmutableAssetHeaders(jsRes, jsPath, config.mockMode);
      assertNoEmoji(jsRes.rawText, jsPath);
    }

    const discoveredFonts = new Set<string>();
    for (const cssPath of assets.cssPaths) {
      const cssRes = await client.getText(cssPath, { target: "base", acceptGzip: true });
      assertImmutableAssetHeaders(cssRes, cssPath, config.mockMode);
      assertNoEmoji(cssRes.rawText, cssPath);
      assert.equal(/data:(?:font|application\/font)/i.test(cssRes.rawText), false);
      for (const fontPath of extractWoff2PathsFromCss(cssRes.rawText)) {
        discoveredFonts.add(fontPath);
      }
    }

    assert.ok(discoveredFonts.size >= 1, "No self-hosted .woff2 font URL discovered");

    for (const fontPath of discoveredFonts) {
      const fontRes = await client.getText(fontPath, { target: "base" });
      assert.equal(fontRes.status, 200, `Self-hosted font ${fontPath} returned ${fontRes.status}`);
      const fontCache = fontRes.headers.get("cache-control");
      assert.equal(
        hasCacheDirective(fontCache, "immutable") &&
          hasCacheDirective(fontCache, "max-age=31536000"),
        true,
        `Font ${fontPath} missing immutable cache-control: ${fontCache ?? ""}`,
      );
      assert.ok(fontRes.rawText.length > 0, `Font ${fontPath} returned empty body`);
    }

    const shiftsRes = await client.getCurrentShift({ target: "base" });
    assert.equal(shiftsRes.status, 200);
    assertNoEmoji(shiftsRes.rawText, "shifts/current JSON");
    const shifts = assertPresent(shiftsRes.json?.allShifts, "allShifts missing");
    for (const shift of shifts) {
      assert.ok(shift.nameVi.trim().length > 0);
      assert.ok(shift.nameEn.trim().length > 0);
      assert.ok(shift.nameJa.trim().length > 0);
    }

    const buildingsRes = await client.getBuildings({ target: "base", acceptGzip: true });
    assert.equal(buildingsRes.status, 200);
    assertNoEmoji(buildingsRes.rawText, "buildings JSON");
    const buildings = assertPresent(buildingsRes.json, "buildings JSON missing");
    assert.equal(buildings.length, 14);
    for (const b of buildings) {
      assert.ok(b.nameVi.trim().length > 0);
      assert.ok(b.nameEn.trim().length > 0);
      assert.ok(b.nameJa.trim().length > 0);
      assert.ok(b.architecturalCueKeys.length >= 2);
    }

    const countersRes = await client.getCounters(undefined, { target: "base" });
    assert.equal(countersRes.status, 200);
    assertNoEmoji(countersRes.rawText, "counters JSON");
    const counters = assertPresent(countersRes.json, "counters JSON missing");
    assert.equal(counters.length, 5);
    for (const c of counters) {
      assert.ok(c.locationNoteVi.trim().length > 0);
      assert.ok(c.locationNoteEn.trim().length > 0);
      assert.ok(c.locationNoteJa.trim().length > 0);
    }

    const [tqbT4, errStudent] = await Promise.all([
      Promise.resolve(
        assertPresent(
          counters.find((c) => c.code === "TQB-T4"),
          "TQB-T4 missing",
        ),
      ),
      obtainSharedStudent(client, "RO"),
    ]);
    const localizedErrors: Record<string, string> = {};
    for (const locale of ["vi", "en", "ja"] as const) {
      const errRes = await client.createHold(
        {
          counterId: tqbT4.id,
          studentCode: errStudent.studentCode,
          needExtensionCord: false,
        },
        { target: "base", bearerToken: errStudent.token, locale },
      );
      assert.equal(errRes.status, 409);
      assertProblemHeader(errRes.headers, `T4-06 proxy 409 ${locale}`);
      assert.equal(errRes.problem?.code, "OUT_OF_STOCK");
      localizedErrors[locale] = assertPresent(errRes.problem?.detail, `detail missing (${locale})`);
    }
    assert.ok(VIETNAMESE_CHAR_PATTERN.test(localizedErrors["vi"] ?? ""));
    assert.ok(JAPANESE_CHAR_PATTERN.test(localizedErrors["ja"] ?? ""));
    assert.notEqual(localizedErrors["vi"], localizedErrors["en"]);
    assert.notEqual(localizedErrors["ja"], localizedErrors["en"]);

    const captureSnapshot = async () => {
      const b = await findBuildingByCode(client, "D9");
      const m = await getRoomMapOrThrow(client, "D9-306");
      const desk = findFreeDesk(m, 1);
      const cnt = await findCounterByCode(client, "D9-T1");
      return {
        d9Ports: b.availablePortsCount,
        deskId: desk.id,
        deskFreePorts: desk.freePorts,
        d9Bat: cnt.availableBatteries,
        d9Cord: cnt.availableExtensionCords,
      };
    };

    const baselineSnap = await captureSnapshot();
    for (let cycle = 1; cycle <= 2; cycle += 1) {
      const tracker = new TestTracker();
      const cycleStudent = await obtainSharedStudent(client, cycle === 1 ? "A2" : "B2");
      try {
        const checkIn = await client.checkInDesk(
          baselineSnap.deskId,
          { studentCode: cycleStudent.studentCode, portCount: 1 },
          { bearerToken: cycleStudent.token },
        );
        assert.equal(checkIn.status, 201);
        const s = assertPresent(checkIn.json, `Cycle ${cycle} session missing`);
        tracker.trackDeskSession({
          deskId: baselineSnap.deskId,
          studentCode: cycleStudent.studentCode,
          sessionId: s.sessionId,
          bearerToken: cycleStudent.token,
        });

        const hold = await client.createHold(
          {
            counterId: (await findCounterByCode(client, "D9-T1")).id,
            studentCode: cycleStudent.studentCode,
            needExtensionCord: true,
          },
          { bearerToken: cycleStudent.token },
        );
        assert.equal(hold.status, 201);
        const h = assertPresent(hold.json, `Cycle ${cycle} hold missing`);
        tracker.trackHold({
          holdId: h.holdId,
          studentCode: cycleStudent.studentCode,
          bearerToken: cycleStudent.token,
        });

        const activeDesk = await client.getActiveDesk(cycleStudent.studentCode, {
          bearerToken: cycleStudent.token,
        });
        assert.equal(activeDesk.status, 200);
        const lending = await client.getLendingStatus(cycleStudent.studentCode, {
          bearerToken: cycleStudent.token,
        });
        assert.equal(lending.status, 200);
        assert.equal(lending.json?.activeHold?.holdId, h.holdId);
      } finally {
        await assertCleanTrackerCleanup(tracker, client, staffToken);
      }

      const cycleSnap = await captureSnapshot();
      assert.deepEqual(
        cycleSnap,
        baselineSnap,
        `Snapshot mismatch after cycle ${cycle}: ${JSON.stringify(cycleSnap)} !== ${JSON.stringify(baselineSnap)}`,
      );
    }
  });

  await it("T4-07: Admin Console full lifecycle (overview -> building toggle -> user CRUD/revocation -> 0-admin 409 -> report triage)", async () => {
    const adminToken = await requireAdminToken(client, config);
    const overview = await client.adminGetOverview(adminToken);
    assert.equal(overview.status, 200);
    assert.equal(overview.json?.totalBuildings, 14);
    assert.equal(overview.json?.counters.length, 5);

    // 1. Toggle building D4 off -> verify /rooms hides D4 & ?buildingCode=D4 returns guidance -> restore in finally.
    try {
      const disableD4 = await client.adminPatchBuilding(adminToken, "D4", {
        powerLinkEnabled: false,
      });
      assert.equal(disableD4.status, 200);
      assert.equal(disableD4.json?.powerLinkEnabled, false);

      const allRooms = await client.getRooms({ onlyAvailable: true });
      assert.equal(allRooms.status, 200);
      const roomList = extractRooms(assertPresent(allRooms.json, "All rooms missing"));
      assert.equal(roomList.some((r) => r.buildingCode === "D4"), false);

      const d4Rooms = await client.getRooms({ buildingCode: "D4" });
      assert.equal(d4Rooms.status, 200);
      const d4Norm = normalizeRoomsResponse(assertPresent(d4Rooms.json, "D4 fallback missing"));
      assert.equal(d4Norm.contextualGuidance?.buildingCode, "D4");
      assert.ok(
        d4Norm.contextualGuidance?.nearestActiveBuildingCode &&
          d4Norm.contextualGuidance.nearestActiveBuildingCode !== "D4",
      );
    } finally {
      const restoreD4 = await client.adminPatchBuilding(adminToken, "D4", {
        powerLinkEnabled: true,
      });
      assert.equal(restoreD4.status, 200);
      assert.equal(restoreD4.json?.powerLinkEnabled, true);
    }

    // 2. Staff user CRUD, counter reassignment token invalidation, and disable revocation.
    const suffix = Date.now().toString(36).slice(-6);
    const staffUsername = `t4_staff_${suffix}`;
    const staffPass = "StaffPass!2026";
    const createdStaff = await client.adminCreateUser(adminToken, {
      username: staffUsername,
      password: staffPass,
      role: "STAFF",
      displayName: "T4 Synthetic Staff",
      counterCode: "D9-T1",
    });
    assert.equal(createdStaff.status, 201);
    const staffUser = assertPresent(createdStaff.json, "Created staff user missing");
    assert.equal(createdStaff.rawText.includes("passwordHash"), false);
    assert.equal(createdStaff.rawText.includes("$2a$"), false);

    try {
      const staffLogin = await client.login({ username: staffUsername, password: staffPass });
      assert.equal(staffLogin.status, 200);
      const staffSessionToken = staffLogin.json?.token ?? "";
      assert.equal((await client.getMe({ bearerToken: staffSessionToken })).status, 200);

      // Reassign counter -> old token immediately rejected with 401.
      const patchedCounter = await client.adminPatchUser(adminToken, staffUser.id, {
        counterCode: "TC-T1",
      });
      assert.equal(patchedCounter.status, 200);
      assert.equal(patchedCounter.rawText.includes("passwordHash"), false);
      assert.equal(patchedCounter.rawText.includes("$2a$"), false);
      assert.equal(patchedCounter.json?.counterCode, "TC-T1");
      assert.equal((await client.getMe({ bearerToken: staffSessionToken })).status, 401);

      const reLogin = await client.login({ username: staffUsername, password: staffPass });
      assert.equal(reLogin.status, 200);
      assert.equal(reLogin.json?.user.counterCode, "TC-T1");
    } finally {
      const disabledStaff = await client.adminPatchUser(adminToken, staffUser.id, { enabled: false });
      assert.equal(disabledStaff.status, 200);
      assert.equal(disabledStaff.rawText.includes("passwordHash"), false);
      assert.equal(disabledStaff.rawText.includes("$2a$"), false);
    }

    // 3. 0-admin lockout guard (409) using a temporary second ADMIN, safely restored in finally.
    const usersBefore = await client.adminGetUsers(adminToken);
    assert.equal(usersBefore.status, 200);
    const primaryAdmin = assertPresent(
      usersBefore.json?.users.find((u) => u.username === config.adminUsername),
      "Primary admin missing",
    );
    const otherActiveAdmins = (usersBefore.json?.users ?? []).filter(
      (u) => u.role === "ADMIN" && u.enabled && u.id !== primaryAdmin.id,
    );

    const tempAdminUsername = `t4_admin_${suffix}`;
    const tempAdminPass = "AdminTemp!2026";
    const createdTempAdmin = await client.adminCreateUser(adminToken, {
      username: tempAdminUsername,
      password: tempAdminPass,
      role: "ADMIN",
      displayName: "T4 Temp Admin",
    });
    assert.equal(createdTempAdmin.status, 201);
    const tempAdmin = assertPresent(createdTempAdmin.json, "Temp admin missing");

    const tempAdminLogin = await client.login({
      username: tempAdminUsername,
      password: tempAdminPass,
    });
    assert.equal(tempAdminLogin.status, 200);
    const tempAdminToken = tempAdminLogin.json?.token ?? "";

    let activeAdminToken = adminToken;
    try {
      // Only perform cross-disable 0-admin check when no extra uncleaned admins exist.
      if (otherActiveAdmins.length === 0) {
        const disabledPrimary = await client.adminPatchUser(tempAdminToken, primaryAdmin.id, {
          enabled: false,
        });
        assert.equal(disabledPrimary.status, 200);
        assert.equal(disabledPrimary.rawText.includes("passwordHash"), false);
        assert.equal(disabledPrimary.rawText.includes("$2a$"), false);
        assert.equal(disabledPrimary.json?.enabled, false);

        const lastAdminSelfDisable = await client.adminPatchUser(tempAdminToken, tempAdmin.id, {
          enabled: false,
        });
        assert.equal(lastAdminSelfDisable.status, 409);
        assert.equal(lastAdminSelfDisable.rawText.includes("passwordHash"), false);
        assert.equal(lastAdminSelfDisable.rawText.includes("$2a$"), false);
        assert.equal(lastAdminSelfDisable.problem?.code, "INVALID_STATE_TRANSITION");
      }
    } finally {
      const restoredPrimary = await client.adminPatchUser(tempAdminToken, primaryAdmin.id, {
        enabled: true,
      });
      assert.equal(restoredPrimary.rawText.includes("passwordHash"), false);
      assert.equal(restoredPrimary.rawText.includes("$2a$"), false);
      const freshAdminLogin = await client.login({
        username: config.adminUsername,
        password: config.adminPassword,
      });
      assert.equal(freshAdminLogin.status, 200);
      const freshPrimaryToken = freshAdminLogin.json?.token ?? "";
      assert.ok(freshPrimaryToken.length > 0);
      activeAdminToken = freshPrimaryToken;
      updateSharedAdminToken(client.apiUrl, freshPrimaryToken);
      updateTier3SharedAdminToken(client.apiUrl, freshPrimaryToken, config);
      const disabledTempAdmin = await client.adminPatchUser(freshPrimaryToken, tempAdmin.id, {
        enabled: false,
      });
      assert.equal(disabledTempAdmin.rawText.includes("passwordHash"), false);
      assert.equal(disabledTempAdmin.rawText.includes("$2a$"), false);
    }

    // 4. Student 2-reporter consensus -> Admin triage RESOLVED + SET_AVAILABLE -> restore cleanly.
    assert.ok(activeAdminToken.length > 0);
    const [reporter1, reporter2] = await Promise.all([
      createAuthenticatedStudent(client, "T407A"),
      createAuthenticatedStudent(client, "T407B"),
    ]);
    const map = await getRoomMapOrThrow(client, "D9-306");
    const targetDesk = findFreeDesk(map, 1);
    const reportNote = `T4-07 Admin triage ${suffix}`;

    try {
      const firstReport = await client.reportDesk(
        targetDesk.id,
        {
          studentCode: reporter1.studentCode,
          reportedStatus: "MAINTENANCE",
          note: reportNote,
        },
        { bearerToken: reporter1.token },
      );
      assert.equal(firstReport.status, 200);
      assert.equal(firstReport.json?.status, "AVAILABLE");

      const submitReport = await client.reportDesk(
        targetDesk.id,
        {
          studentCode: reporter2.studentCode,
          reportedStatus: "MAINTENANCE",
          note: `${reportNote} #2`,
        },
        { bearerToken: reporter2.token },
      );
      assert.equal(submitReport.status, 200);
      assert.equal(submitReport.json?.status, "MAINTENANCE");

      const openReports = await client.adminGetReports(activeAdminToken, "OPEN");
      assert.equal(openReports.status, 200);
      const submitted = assertPresent(
        openReports.json?.reports.find(
          (r) => r.deskId === targetDesk.id && r.note === reportNote,
        ),
        "T4-07 report missing from OPEN list",
      );

      const resolved = await client.adminTriageReport(activeAdminToken, submitted.id, {
        status: "RESOLVED",
        deskStatusAction: "SET_AVAILABLE",
        resolutionNote: "Verified and restored in T4-07",
      });
      assert.equal(resolved.status, 200);
      assert.equal(resolved.json?.status, "RESOLVED");
      assert.equal(resolved.json?.currentDeskStatus, "AVAILABLE");
    } finally {
      const openCleanup = await client.adminGetReports(activeAdminToken, "OPEN");
      for (const r of (openCleanup.json?.reports ?? []).filter((item) => item.deskId === targetDesk.id)) {
        await client.adminTriageReport(activeAdminToken, r.id, {
          status: "DISMISSED",
          resolutionNote: "T4-07 cleanup",
        });
      }
    }

    assert.equal(generateSyntheticStudentCode("T4Z").length >= 6, true);
  });

  await it("T4-08: Fresh HUST student Register + Email Verify -> JWT -> 17-room discovery -> check-in -> hold -> checkout -> extend -> refresh -> return", async () => {
    const tracker = new TestTracker();
    const studentCode = generateSyntheticStudentCode("T408R");
    const { token: token1, refreshCookie: refreshCookie1 } = await registerAndVerifyStudent(
      client,
      {
        studentCode,
        displayName: "T408 Fresh Student",
        email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "WorkloadPass!2026",
      },
    );
    assertValidJwt(token1, "access", "ROLE_STUDENT");
    assert.ok(refreshCookie1.length > 0, "T4-08 register/login refresh cookie missing");

    const roomsRes = await client.getRooms();
    assert.equal(roomsRes.status, 200);
    const allRooms = extractRooms(assertPresent(roomsRes.json, "T4-08 rooms missing"));
    assert.ok(allRooms.length >= 17);

    const map = await getRoomMapOrThrow(client, "D9-306");
    const desk = findFreeDesk(map, 1);
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const checkIn = await client.studentCheckInDesk(
        desk.id,
        { portCount: 1 },
        { bearerToken: token1 },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: token1,
      });

      const hold = await client.studentCreateHold(
        { counterId: d9.id, needExtensionCord: true, laptopBatteryPercent: 18 },
        { bearerToken: token1 },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({ holdId: hold.json.holdId, studentCode, bearerToken: token1 });

      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: hold.json.pickupCode,
        counterId: d9.id,
        holdId: hold.json.holdId,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9.id });

      const refreshRes = await client.refreshSession(undefined, { cookie: refreshCookie1 });
      assert.equal(refreshRes.status, 200);
      const token2 = assertPresent(refreshRes.json?.token, "T4-08 rotated JWT missing");
      assertValidJwt(token2, "access", "ROLE_STUDENT");

      const earlyExtend = await client.studentExtendLoan(
        checkout.json.loanId,
        { extendMinutes: 30 },
        { bearerToken: token2 },
      );
      assert.equal(earlyExtend.status, 409);
      assert.equal(earlyExtend.problem?.code, "EXTENSION_WINDOW_NOT_OPEN");

      if (config.mockMode) {
        const extend = await client.studentExtendLoan(
          checkout.json.loanId,
          { extendMinutes: 30 },
          {
            bearerToken: token2,
            headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
          },
        );
        assert.equal(extend.status, 200);
        assert.equal(extend.json?.extensionCount, 1);
      }
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T4-09: LOCAL register + verify-email -> forgot/reset password -> logout revocation -> re-login", async () => {
    const stuCode = generateSyntheticStudentCode("T409");
    const email = `t409.local.${stuCode.slice(2)}@sis.hust.edu.vn`;
    const initialPassword = "T409InitialPass!2026";

    const verified = await registerAndVerifyStudent(client, {
      studentCode: stuCode,
      displayName: "T409 Local Student",
      email,
      password: initialPassword,
    });
    assert.equal(verified.user.mustSetPassword, false);
    assert.equal(verified.user.authProvider, "LOCAL");
    assertPresent(verified.token, "T4-09 LOCAL JWT missing");

    const forgotRes = await client.forgotPassword({ identifier: email });
    assert.equal(forgotRes.status, 200);
    if (forgotRes.json?.deliveryMode === "sandbox" && forgotRes.json.sandboxPreviewCode) {
      const newPassword = "T409Password!2026";
      const resetRes = await client.resetPassword({
        identifier: stuCode,
        code: forgotRes.json.sandboxPreviewCode,
        newPassword,
      });
      assert.equal(resetRes.status, 200);

      const rotatedLogin = await client.login({
        username: stuCode,
        password: newPassword,
      });
      assert.equal(rotatedLogin.status, 200);
      assert.equal(rotatedLogin.json?.user.mustSetPassword, false);
      assert.equal(rotatedLogin.json?.user.authProvider, "LOCAL");

      const rotatedSessionCookie = assertPresent(
        extractSessionCookie(rotatedLogin.headers),
        "T4-09 rotated session cookie missing",
      );
      const rotatedRefreshCookie = assertPresent(
        extractRefreshCookie(rotatedLogin.headers),
        "T4-09 rotated refresh cookie missing",
      );

      const logoutRes = await client.logout({
        cookie: `${rotatedSessionCookie}; ${rotatedRefreshCookie}`,
      });
      assert.equal(logoutRes.status, 204);

      assert.equal((await client.getMe({ cookie: rotatedSessionCookie })).status, 401);
      assert.equal((await client.refreshSession(undefined, { cookie: rotatedRefreshCookie })).status, 401);

      const relogin = await client.login({
        username: stuCode,
        password: newPassword,
      });
      assert.equal(relogin.status, 200);
      assert.equal(relogin.json?.user.mustSetPassword, false);
      assertValidJwt(relogin.json?.token ?? "", "access", "ROLE_STUDENT");
    }
  });

  await it("T4-10: 5-counter staff operations + VPS CORS/.env.example/OWASP readiness + primary student seeded history", async () => {
    const countersRes = await client.getCounters();
    assert.equal(countersRes.status, 200);
    const counters = assertPresent(countersRes.json, "T4-10 counters missing");
    assert.equal(counters.length, 5);

    for (const [counterCode, username] of Object.entries(config.counterStaffUsernames)) {
      const login = await client.staffLogin({ username, password: config.staffPassword });
      assert.equal(login.status, 200, `T4-10 staffLogin failed for ${counterCode}`);
      const tok = assertPresent(login.json?.token, `T4-10 token missing for ${counterCode}`);
      const counter = assertPresent(
        counters.find((c) => c.code === counterCode),
        `Counter ${counterCode} missing`,
      );
      const staffLoans = await client.getStaffLoans(tok, { counterId: counter.id });
      assert.equal(staffLoans.status, 200);
    }

    const [corsOk, corsDenied, spaRes, primaryLogin] = await Promise.all([
      client.preflightCors("/api/v1/auth/register", "http://localhost:3000", "POST"),
      client.preflightCors("/api/v1/auth/register", "https://rogue.attacker.invalid", "POST"),
      client.getText("/", { target: "base" }),
      client.login({ username: config.studentUsername, password: config.studentPassword }),
    ]);

    assert.ok(corsOk.status === 200 || corsOk.status === 204);
    assert.equal(corsOk.headers.get("access-control-allow-origin"), "http://localhost:3000");
    assert.equal(corsDenied.headers.get("access-control-allow-origin"), null);
    assertOwaspHeaders(spaRes.headers, "T4-10 GET /", { requireCspSelfDirectives: true });

    assert.equal(primaryLogin.status, 200);
    const primaryStatus = await client.getStudentLendingStatus({
      bearerToken: primaryLogin.json?.token ?? "",
    });
    assert.equal(primaryStatus.status, 200);
    assert.equal(primaryStatus.json?.activeHold, null);
    assert.equal(primaryStatus.json?.activeLoan, null);
    assert.ok((primaryStatus.json?.history.length ?? 0) >= 1);

    if (!config.mockMode || process.env["E2E_CHECK_ENV_EXAMPLE"] === "1") {
      const envExamplePath = resolveEnvExamplePath();
      assert.equal(existsSync(envExamplePath), true);
      assertEnvExampleParity(readFileSync(envExamplePath, "utf8"), "T4-10 .env.example");
    }
  });

  await it("T4-11: HUST Student End-to-End Autonomous AI Journey via SSE (search -> hold confirm -> checkout -> extend -> check-in -> leave -> return)", async (t) => {
    if (!config.mockMode) {
      t.skip("Skipped in live mode per AI free-tier anti-spam policy");
      return;
    }
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "T411AI");
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      // 1. Search quiet room with outlets via SSE stream.
      const searchStream = await client.aiChatStream(
        { message: "Tim phong yen tinh o TQB con o cam", language: "vi", stream: true },
        { bearerToken: token },
      );
      assert.equal(searchStream.status, 200);
      assertSseStreamSequence(searchStream.events, "T4-11 search SSE");
      assertNoCotOrToolLeak(searchStream.rawText, "T4-11 search SSE");
      const searchDone = searchStream.events.find((e) => e.event === "done")?.data as AiChatResponse | undefined;
      assert.ok(searchDone && searchDone.links.length >= 1);

      // 2. Ask bot to hold 100W battery + extension cord at D9-T1 via SSE stream.
      const holdStream = await client.aiChatStream(
        { message: "Giu pin 100W va day noi dai o quay D9-T1 giup toi", language: "vi", stream: true },
        { bearerToken: token },
      );
      assert.equal(holdStream.status, 200);
      assertSseStreamSequence(holdStream.events, "T4-11 hold SSE", { requireAction: true });
      const holdAction = holdStream.events.find((e) => e.event === "action")?.data as AiPendingAction | undefined;
      assert.ok(
        holdAction && holdAction.actionId.trim().length > 0 && holdAction.tool.trim().length > 0,
        "Expected non-empty SSE pendingAction for hold",
      );

      const confirmHold = await client.aiConfirmAction(holdAction.actionId, { bearerToken: token });
      assert.equal(confirmHold.status, 200);
      assert.ok(confirmHold.json?.stateChanged.includes("lending"));

      const lendingAfterHold = await client.getStudentLendingStatus({ bearerToken: token });
      const activeHold = assertPresent(lendingAfterHold.json?.activeHold, "T4-11 activeHold");
      tracker.trackHold({ holdId: activeHold.holdId, studentCode, bearerToken: token });

      // 3. Staff checks out the hold -> ACTIVE loan.
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: activeHold.pickupCode,
        counterId: d9.id,
        holdId: activeHold.holdId,
      });
      assert.equal(checkout.status, 201);
      const loan = assertPresent(checkout.json, "T4-11 checkout loan");
      tracker.trackLoan({ loanId: loan.loanId, counterId: d9.id });

      // 4. Ask bot to extend +30m and confirm.
      const extendChat = await client.aiChat(
        { message: "Gia han pin them 30 phut", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(extendChat.status, 200);
      const extendAction = assertPresent(extendChat.json?.pendingAction, "T4-11 extend pendingAction");
      const confirmExtend = await client.aiConfirmAction(extendAction.actionId, {
        bearerToken: token,
        headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
      });
      assert.equal(confirmExtend.status, 200);
      assert.ok(confirmExtend.json?.stateChanged.includes("lending"));

      // 5. Ask bot to check in desk at D9-306, verify active-desk, then leave desk via bot.
      const checkInChat = await client.aiChat(
        { message: "Check-in bat ky ban nao con o cam trong tai D9-306 giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(checkInChat.status, 200);
      const checkInAction = assertPresent(checkInChat.json?.pendingAction, "T4-11 check-in action");
      const confirmCheckIn = await client.aiConfirmAction(checkInAction.actionId, { bearerToken: token });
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

      const leaveChat = await client.aiChat(
        { message: "Roi cho giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(leaveChat.status, 200);
      const leaveAction = assertPresent(leaveChat.json?.pendingAction, "T4-11 leave action");
      const confirmLeave = await client.aiConfirmAction(leaveAction.actionId, { bearerToken: token });
      assert.equal(confirmLeave.status, 200);
      assert.equal((await client.getStudentActiveDesk({ bearerToken: token })).status, 204);

      // 6. Staff returns loan -> stock restored.
      const ret = await client.staffReturn(staffToken, loan.loanId, {
        counterId: d9.id,
        conditionNote: "T4-11 AI journey completed cleanly",
        returnedUnitStatus: "AVAILABLE",
      });
      assert.equal(ret.status, 200);
      tracker.untrackLoan(loan.loanId);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T4-12: Concurrent AI Action Confirm Race (10 parallel confirms -> exactly 1 success, 9 blocked 409, stock >= 0)", async (t) => {
    if (!config.mockMode) {
      t.skip("Skipped in live mode per AI free-tier anti-spam policy");
      return;
    }
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "T412RC");
    const d9Before = await findCounterByCode(client, "D9-T1");

    try {
      const holdChat = await client.aiChat(
        { message: "Giu pin 100W o quay D9-T1 giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(holdChat.status, 200);
      const pending = assertPresent(holdChat.json?.pendingAction, "T4-12 pendingAction");

      const raceResults = await Promise.all(
        Array.from({ length: 10 }, () =>
          client.aiConfirmAction(pending.actionId, { bearerToken: token }),
        ),
      );
      const successes = raceResults.filter((r) => r.status === 200);
      const conflicts = raceResults.filter((r) => r.status === 409);
      assert.equal(successes.length, 1, `Expected exactly 1 confirm winner, got ${successes.length}`);
      assert.equal(conflicts.length, 9, `Expected 9 confirm conflicts, got ${conflicts.length}`);

      const statusRes = await client.getStudentLendingStatus({ bearerToken: token });
      if (statusRes.json?.activeHold) {
        tracker.trackHold({
          holdId: statusRes.json.activeHold.holdId,
          studentCode,
          bearerToken: token,
        });
      }

      const d9After = await findCounterByCode(client, "D9-T1");
      assert.equal(d9After.availableBatteries, d9Before.availableBatteries - 1);
      assert.ok(d9After.availableBatteries >= 0);
    } finally {
      await assertCleanTrackerCleanup(tracker, client, staffToken);
    }
  });

  await it("T4-13: Admin AI Operations & Token Usage Analytics Lifecycle", async () => {
    const adminToken = await requireAdminToken(client, config);
    const adminAiShell = await client.getText("/admin/ai", { target: "base" });
    assert.equal(adminAiShell.status, 200);
    assert.ok(adminAiShell.rawText.includes('<div id="root">'));

    const [cfgBefore, routerBefore, usageBefore] = await Promise.all([
      client.adminGetAiConfig(adminToken),
      client.adminGetAiRouterStatus(adminToken),
      client.adminGetAiUsage(adminToken, "24h"),
    ]);
    assert.equal(cfgBefore.status, 200);
    assert.equal(routerBefore.status, 200);
    assert.equal(usageBefore.status, 200);

    const original = assertPresent(cfgBefore.json, "T4-13 initial AI config");
    const reqsBefore = usageBefore.json?.summary.totalRequests ?? 0;
    const tokensBefore = usageBefore.json?.summary.totalTokens ?? 0;

    try {
      const updated = await client.adminUpdateAiConfig(adminToken, {
        temperature: 0.25,
        customSystemNotes: "Workload T4-13 verification prompt",
      });
      assert.equal(updated.status, 200);

      if (config.mockMode) {
        const chat = await client.aiChat(
          {
            message: "Check quiet study rooms in TQB",
            language: "en",
          },
          { bearerToken: adminToken },
        );
        assert.equal(chat.status, 200);
      }

      const [usage24, usage7d, usage30d] = await Promise.all([
        client.adminGetAiUsage(adminToken, "24h"),
        client.adminGetAiUsage(adminToken, "7d"),
        client.adminGetAiUsage(adminToken, "30d"),
      ]);
      assert.equal(usage24.status, 200);
      assert.equal(usage7d.status, 200);
      assert.equal(usage30d.status, 200);
      if (config.mockMode) {
        assert.ok((usage24.json?.summary.totalRequests ?? 0) >= reqsBefore + 1);
        assert.ok((usage24.json?.summary.totalTokens ?? 0) > tokensBefore);
      } else {
        assert.ok((usage24.json?.summary.totalRequests ?? 0) >= reqsBefore);
        assert.ok((usage24.json?.summary.totalTokens ?? 0) >= tokensBefore);
      }
    } finally {
      await client.adminUpdateAiConfig(adminToken, {
        temperature: original.temperature,
        customSystemNotes: original.customSystemNotes,
      });
    }
  });

  await it("T4-14: Multi-Role AI RBAC Security Matrix (ANONYMOUS, STUDENT A/B IDOR, STAFF, ADMIN)", async () => {
    const [stuA, stuB, adminToken] = await Promise.all([
      createAuthenticatedStudent(client, "T414A"),
      createAuthenticatedStudent(client, "T414B"),
      requireAdminToken(client, config),
    ]);

    const [anonChat, anonHistory, anonAdmin, stuAdmin, staffAdmin, adminCfg] =
      await Promise.all([
        client.aiChat({ message: "Check D9" }),
        client.aiHistory(),
        client.adminGetAiConfig(""),
        client.adminGetAiConfig(stuA.token),
        client.adminGetAiUsage(staffToken, "24h"),
        client.adminGetAiConfig(adminToken),
      ]);

    assert.equal(anonChat.status, 401);
    assert.equal(anonHistory.status, 401);
    assert.equal(anonAdmin.status, 401);
    assert.equal(stuAdmin.status, 403);
    assert.equal(staffAdmin.status, 403);
    assert.equal(adminCfg.status, 200);

    if (config.mockMode) {
      const chatB = await client.aiChat(
        { message: "Giu pin 100W o quay D9-T1", conversationId: `t414_${Date.now()}` },
        { bearerToken: stuB.token },
      );
      assert.equal(chatB.status, 200);
      const actionB = assertPresent(chatB.json?.pendingAction, "T4-14 actionB");

      const [idorConfirm, adminCrossConfirm, staffHold] = await Promise.all([
        client.aiConfirmAction(actionB.actionId, { bearerToken: stuA.token }),
        client.aiConfirmAction(actionB.actionId, { bearerToken: adminToken }),
        client.aiChat({ message: "Giu pin 100W o quay D9-T1" }, { bearerToken: staffToken }),
      ]);
      assert.equal(idorConfirm.status, 403);
      assert.equal(adminCrossConfirm.status, 403);
      assert.equal(staffHold.status, 200);
      assert.equal(staffHold.json?.pendingAction, null);
    }
  });

  await it("T4-15: Gateway Microservice Resilience & Multi-Viewport UI Symmetry Geometry Audit", async () => {
    const [aiHealth, spa] = await Promise.all([
      client.getAiHealth("base"),
      client.getText("/", { target: "base" }),
    ]);
    assert.equal(aiHealth.status, 200);
    assert.equal(aiHealth.json?.status, "UP");
    assertOwaspHeaders(spa.headers, "T4-15 GET /", { requireCspSelfDirectives: true });

    const adminSession = await loginWithCookie(client, config.adminUsername, config.adminPassword);
    const cookieValue = adminSession.cookie.slice("HUST_POWER_SESSION=".length);
    const cdpMetrics = await runCdpRoutesAudit(
      config.baseUrl,
      ["/", "/map", "/lending", "/staff", "/admin/ai", "/403"],
      [
        { width: 375, height: 812, mobile: true },
        { width: 768, height: 1024, mobile: false },
        { width: 1280, height: 720, mobile: false },
        { width: 1920, height: 1080, mobile: false },
      ],
      config.requestTimeoutMs,
      {
        cookies: [{ name: "HUST_POWER_SESSION", value: cookieValue, url: config.baseUrl }],
      },
    );
    assert.equal(cdpMetrics.length, 24);
    for (const m of cdpMetrics) {
      assert.equal(m.consoleErrorCount, 0, `Console/page errors on ${m.route} @ ${m.viewport}`);
      assert.equal(m.overflowX, false, `Overflow on ${m.route} @ ${m.viewport}`);
      assert.equal(m.linkButtonsUnderlined, 0, `Underlined .pl-btn on ${m.route} @ ${m.viewport}`);
      if (m.innerWidth >= 768) {
        assert.equal(m.mobileControlsVisible, false, `Mobile chevron leaked on ${m.viewport}`);
      }
      assert.ok(m.adjacentControlHeightDiffPx <= 2);
      if (m.route === "/map") {
        assert.equal(m.aiTriggerVisible, true, `Expected AI trigger visible on /map @ ${m.viewport}`);
        assert.equal(m.aiTriggerOverlapNav, false, `AI trigger overlapped nav on /map @ ${m.viewport}`);
        assert.equal(m.aiTriggerOverlapFooter, false, `AI trigger overlapped footer on /map @ ${m.viewport}`);
        if (m.innerWidth < 768) {
          assert.equal(m.searchSubmitHasAriaLabel, true, `Search submit missing aria-label on /map @ ${m.viewport}`);
          assert.equal(m.searchSubmitTextVisible, false, `Search submit text leaked on mobile /map @ ${m.viewport}`);
          assert.ok((m.searchSubmitWidthPx ?? 0) >= 44 && (m.searchSubmitHeightPx ?? 0) >= 44);
          assert.ok(
            m.minSegmentedButtonHeightPx !== null && m.minSegmentedButtonHeightPx >= 44,
            `Segmented button height ${String(m.minSegmentedButtonHeightPx)}px < 44px on mobile /map @ ${m.viewport}`,
          );
        } else {
          assert.equal(m.searchSubmitTextVisible, true, `Search submit text hidden on desktop /map @ ${m.viewport}`);
          assert.equal(m.searchSubmitLineCount, 1, `Search submit wrapped on /map @ ${m.viewport}`);
          if (m.desktopCompactControlsActive) {
            assert.ok(
              (m.searchSubmitHeightPx ?? 0) >= 34 && (m.searchSubmitHeightPx ?? 0) <= 42,
              `Expected compact desktop search submit height [34, 42]px on /map @ ${m.viewport}, got ${String(m.searchSubmitHeightPx)}px`,
            );
            assert.ok(
              m.minSegmentedButtonHeightPx !== null &&
                m.minSegmentedButtonHeightPx >= 34 &&
                m.minSegmentedButtonHeightPx <= 42,
              `Expected compact desktop segmented height [34, 42]px on /map @ ${m.viewport}, got ${String(m.minSegmentedButtonHeightPx)}px`,
            );
          } else {
            assert.ok((m.searchSubmitHeightPx ?? 0) >= 44 && (m.searchSubmitHeightPx ?? 0) <= 48);
          }
        }
      }
      if (m.route === "/lending" || m.route === "/staff" || m.route === "/admin/ai") {
        assert.equal(
          m.resolvedPathname,
          m.route,
          `Authenticated route ${m.route} redirected to ${m.resolvedPathname}`,
        );
        assert.equal(m.aiTriggerVisible, true, `Expected AI trigger visible on ${m.route} @ ${m.viewport}`);
        assert.equal(m.aiTriggerOverlapNav, false, `AI trigger overlapped nav on ${m.route} @ ${m.viewport}`);
        assert.equal(
          m.aiTriggerOverlapFooter,
          false,
          `AI trigger overlapped footer on ${m.route} @ ${m.viewport}`,
        );
      }
      if (m.route === "/admin/ai") {
        assert.equal(m.hasSvgChart, true, `Expected Admin AI SVG chart on /admin/ai @ ${m.viewport}`);
      }
    }

    // Verify unauthenticated /login and /forgot-password hide AI Robot Trigger across all 4 viewports.
    const guestAuthMetrics = await runCdpRoutesAudit(
      config.baseUrl,
      ["/login", "/forgot-password"],
      [
        { width: 375, height: 812, mobile: true },
        { width: 768, height: 1024, mobile: false },
        { width: 1280, height: 720, mobile: false },
        { width: 1920, height: 1080, mobile: false },
      ],
      config.requestTimeoutMs,
      { skipIntroSplash: true },
    );
    assert.equal(guestAuthMetrics.length, 8);
    for (const gm of guestAuthMetrics) {
      assert.equal(gm.resolvedPathname, gm.route, `Guest ${gm.route} redirected to ${gm.resolvedPathname} @ ${gm.viewport}`);
      assert.equal(gm.consoleErrorCount, 0, `Console/page errors on guest ${gm.route} @ ${gm.viewport}`);
      assert.equal(gm.overflowX, false, `Overflow on guest ${gm.route} @ ${gm.viewport}`);
      assert.equal(gm.linkButtonsUnderlined, 0, `Underlined .pl-btn on guest ${gm.route} @ ${gm.viewport}`);
      assert.equal(gm.aiTriggerVisible, false, `Expected AI trigger hidden on unauthenticated ${gm.route} @ ${gm.viewport}`);
      assert.ok(gm.adjacentControlHeightDiffPx <= 2);
      assert.ok(
        gm.minAuthControlHeightPx !== null && gm.minAuthControlHeightPx >= 44,
        `Expected .pl-auth-shell controls >= 44px on ${gm.route} @ ${gm.viewport}, got ${String(gm.minAuthControlHeightPx)}px`,
      );
    }

    // Verify guest /map and /lending produce 0 console/HTTP errors and consecutive GET /api/v1/counters revalidates with origin (no max-age=15 cache hit).
    await withIsolatedCdpPage(config.requestTimeoutMs, async ({ session }) => {
      await session.send("Page.addScriptToEvaluateOnNewDocument", {
        source:
          "sessionStorage.setItem('hust_power.intro_splash.seen','1');localStorage.setItem('powerlink.onboarding.dismissed','1');",
      });
      const loadLending = session.waitForEvent("Page.loadEventFired", config.requestTimeoutMs);
      await session.send("Page.navigate", { url: `${config.baseUrl}/lending` }, config.requestTimeoutMs);
      await loadLending;
      const reval = await verifyCdpNoMaxAgeRevalidation(
        session,
        "/api/v1/counters",
        config.requestTimeoutMs,
      );
      assert.equal(reval.servedFromCacheCount, 0);
      assert.equal(reval.firstCacheControl.toLowerCase().includes("no-cache"), true);
      assert.equal(reval.firstCacheControl.toLowerCase().includes("max-age=15"), false);
      assert.equal(
        session.getErrors().length,
        0,
        `Guest /lending CDP errors: ${session.getErrors().join(" | ")}`,
      );
    });
  });

  await it("T4-16: Unified Password Login & Legacy Decommission Audit across Student, 5 Staff, Admin & AI", async () => {
    const [legacyStu, legacyStaff, legacyAdmin] = buildLegacyPasswords();
    assert.ok(legacyStu && legacyStaff && legacyAdmin);

    const stuLogin = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(stuLogin.status, 200);
    const stuToken = assertPresent(stuLogin.json?.token, "T4-16 student token");

    if (config.mockMode) {
      const aiViaUnifiedToken = await client.aiChat(
        { message: "Check D9-306 outlets" },
        { bearerToken: stuToken },
      );
      assert.equal(aiViaUnifiedToken.status, 200);
      assert.equal(aiViaUnifiedToken.json?.role, "ROLE_STUDENT");
    }

    for (const username of Object.values(config.counterStaffUsernames)) {
      const sRes = await client.staffLogin({ username, password: config.staffPassword });
      assert.equal(sRes.status, 200);
    }
    const adminRes = await client.login({
      username: config.adminUsername,
      password: config.adminPassword,
    });
    assert.equal(adminRes.status, 200);

    if (config.studentPassword !== legacyStu) {
      assert.equal(
        (await client.login({ username: config.studentUsername, password: legacyStu })).status,
        401,
      );
    }
    if (config.staffPassword !== legacyStaff) {
      assert.equal(
        (await client.staffLogin({ username: config.staffUsername, password: legacyStaff })).status,
        401,
      );
    }
    if (config.adminPassword !== legacyAdmin) {
      assert.equal(
        (await client.login({ username: config.adminUsername, password: legacyAdmin })).status,
        401,
      );
    }
  });
});
