import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import {
  extractRooms,
  HttpClient,
  normalizeRoomsResponse,
} from "../../client.js";
import { loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  findAvailableDesk,
  obtainAdminToken,
  obtainSharedStudent,
} from "./_helpers.js";

await describe("Tier 1 Feature #04 — Outlet Map API, Filtering & Anti-Phantom-Occupancy", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("filters rooms by buildingCode, onlyAvailable, minFreePorts >= 3, and outletType", async () => {
    const res = await client.getRooms({
      buildingCode: "TQB",
      minFreePorts: 3,
      outletType: "THREE_PIN",
      onlyAvailable: true,
    });
    assert.equal(res.status, 200);
    assert.ok(res.json);
    const rooms = extractRooms(res.json);
    assert.ok(rooms.length >= 1);
    assert.ok(rooms.some((r) => r.code === "TQB-501"));
    for (const room of rooms) {
      assert.equal(room.buildingCode, "TQB");
      assert.ok((room.freePorts ?? 0) >= 3);
      assert.ok(room.outletTypes?.includes("THREE_PIN"));
    }
  });

  await it("returns complete RoomMapDetail across D9-306, D9-401, D9-501, D4-302, TC-204, TQB-301, and TQB-501", async () => {
    const expectedProfiles: Record<string, string> = {
      "D9-306": "LECTURE_TIERED",
      "D9-401": "LECTURE_TIERED",
      "D9-501": "LECTURE_TIERED",
      "D4-302": "CLASSROOM_COMPACT",
      "TC-204": "LECTURE_TIERED",
      "TQB-301": "LIBRARY_STUDY",
      "TQB-501": "LIBRARY_GROUP",
    };

    for (const [roomCode, expectedProfile] of Object.entries(expectedProfiles)) {
      const res = await client.getRoomMap(roomCode);
      assert.equal(res.status, 200, `Expected 200 on ${roomCode}`);
      assert.ok(res.json);
      assert.equal(res.json.room.code, roomCode);
      assert.equal(res.json.room.roomProfile, expectedProfile);
      assert.ok(res.json.desks.length >= 3);
      assert.ok(Array.isArray(res.json.nearbyAvailableRooms));
      for (const desk of res.json.desks) {
        assert.ok(["WALL_OUTLET", "WINDOW_OUTLET", "CENTER_NO_OUTLET"].includes(desk.zone));
        assert.ok(["AVAILABLE", "IN_USE", "NO_OUTLET", "MAINTENANCE"].includes(desk.status));
        assert.ok(Array.isArray(desk.ports));
      }
    }
  });

  await it("normalizes TQB-P301 and returns contextual guidance for landmark rooms like D3,5-201", async () => {
    const normalizedMap = await client.getRoomMap("TQB-P301");
    assert.equal(normalizedMap.status, 200);
    assert.equal(normalizedMap.json?.room.code, "TQB-301");

    const guidanceRes = await client.getRooms({ query: "D3,5-201" }, { locale: "en" });
    assert.equal(guidanceRes.status, 200);
    assert.ok(guidanceRes.json);
    const normalized = normalizeRoomsResponse(guidanceRes.json);
    assert.equal(normalized.contextualGuidance?.landmarkBuildingCode, "D3-5");
    assert.equal(normalized.contextualGuidance?.nearestActiveBuildingCode, "D9");
    assert.ok(normalized.rooms.length >= 1);
  });

  await it("executes atomic desk check-in via /api/v1/student/desks, updates freePorts, and reflects in active-desk", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const { desk, initialFreePorts } = await findAvailableDesk(client, "D9-306");

    try {
      const checkIn = await client.studentCheckInDesk(
        desk.id,
        { portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      assert.equal(checkIn.json.status, "ACTIVE");
      assert.equal(checkIn.json.deskId, desk.id);
      assert.ok(Date.parse(checkIn.json.autoResetAt) > Date.parse(checkIn.json.checkedInAt));
      tracker.trackDeskSession({
        deskId: checkIn.json.deskId,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: token,
      });

      const active = await client.getStudentActiveDesk({ bearerToken: token });
      assert.equal(active.status, 200);
      assert.equal(active.json?.sessionId, checkIn.json.sessionId);

      const updatedMap = await client.getRoomMap("D9-306");
      const updatedDesk = updatedMap.json?.desks.find((d) => d.id === desk.id);
      assert.ok(updatedDesk);
      assert.equal(updatedDesk.freePorts, initialFreePorts - 1);
      assert.ok(updatedDesk.activeHolderMasked && updatedDesk.activeHolderMasked.length > 0);
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("executes 1-tap leave desk, restores freePorts, and clears active-desk to 204", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const { desk, initialFreePorts } = await findAvailableDesk(client, "D9-306");

    try {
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

      const leave = await client.studentLeaveDesk(
        desk.id,
        { sessionId: checkIn.json.sessionId },
        { bearerToken: token },
      );
      assert.equal(leave.status, 200);
      assert.equal(leave.json?.status, "LEFT");
      assert.ok(leave.json?.endedAt && leave.json.endedAt.length > 0);

      const activeAfterLeave = await client.getActiveDesk(studentCode, { bearerToken: token });
      assert.equal(activeAfterLeave.status, 204);

      const restoredMap = await client.getRoomMap("D9-306");
      const restoredDesk = restoredMap.json?.desks.find((d) => d.id === desk.id);
      assert.equal(restoredDesk?.freePorts, initialFreePorts);
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("requires 2 distinct student consensus to flip desk status and enforces 1 open report per student (B3)", async () => {
    const [{ studentCode, token }, reporter2, adminToken, { desk }] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
      obtainAdminToken(client),
      findAvailableDesk(client, "D9-501"),
    ]);

    try {
      // 1st student report stays OPEN without mutating live AVAILABLE desk status.
      const firstMaint = await client.reportDesk(
        desk.id,
        {
          studentCode,
          reportedStatus: "MAINTENANCE",
          note: "First loose socket observation",
        },
        { bearerToken: token },
      );
      assert.equal(firstMaint.status, 200);
      assert.equal(firstMaint.json?.status, "AVAILABLE");

      // Same student submitting another OPEN report on the same desk gets 409 deduplication.
      const dupReport = await client.reportDesk(
        desk.id,
        {
          studentCode,
          reportedStatus: "MAINTENANCE",
          note: "Duplicate click from same student",
        },
        { bearerToken: token },
      );
      assertProblemDetailSchema(
        dupReport,
        409,
        "INVALID_STATE_TRANSITION",
        "duplicate OPEN report from same student",
      );

      // 2nd distinct student triggers 2-reporter consensus -> MAINTENANCE.
      const secondMaint = await client.reportDesk(
        desk.id,
        {
          studentCode: reporter2.studentCode,
          reportedStatus: "MAINTENANCE",
          note: "Second distinct reporter confirmation",
        },
        { bearerToken: reporter2.token },
      );
      assert.equal(secondMaint.status, 200);
      assert.equal(secondMaint.json?.status, "MAINTENANCE");
      assert.equal(secondMaint.json?.freePorts, 0);
      assert.ok(secondMaint.json?.lastVerifiedAt);
    } finally {
      const openReports = await client.adminGetReports(adminToken, "OPEN");
      assert.equal(openReports.status, 200);
      const matching = (openReports.json?.reports ?? []).filter((r) => r.deskId === desk.id);
      for (const report of matching) {
        const triage = await client.adminTriageReport(adminToken, report.id, {
          status: "RESOLVED",
          deskStatusAction: "SET_AVAILABLE",
          resolutionNote: "Restored after tier1-f04 consensus verification",
        });
        assert.equal(triage.status, 200);
      }
      const restored = await client.getRoomMap("D9-501");
      assert.equal(restored.status, 200);
      const refreshedDesk = restored.json?.desks.find((d) => d.id === desk.id);
      assert.equal(refreshedDesk?.status, "AVAILABLE");
    }
  });
});
