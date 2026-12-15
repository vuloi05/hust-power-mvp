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
  obtainSharedStudent,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #04 — Outlet Map Filter Boundaries, Conflicts & IDOR", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("validates minFreePorts and outletType boundary values on /api/v1/rooms", async () => {
    const [zeroPorts, negPorts, alphaPorts, badOutlet, highPorts, fourPorts] = await Promise.all([
      client.getRooms({ minFreePorts: 0 }),
      client.getRooms({ minFreePorts: -1 }),
      client.request("GET", "/api/v1/rooms?minFreePorts=abc"),
      client.getRooms({ outletType: "FOUR_PIN" }),
      client.getRooms({ minFreePorts: 99 }),
      client.getRooms({ minFreePorts: 4 }),
    ]);

    assertProblemDetailSchema(zeroPorts, 400, "VALIDATION_ERROR", "minFreePorts=0");
    assertProblemDetailSchema(negPorts, 400, "VALIDATION_ERROR", "minFreePorts=-1");
    assertProblemDetailSchema(alphaPorts, 400, "VALIDATION_ERROR", "minFreePorts=abc");
    assertProblemDetailSchema(badOutlet, 400, "VALIDATION_ERROR", "outletType=FOUR_PIN");

    assert.equal(highPorts.status, 200);
    assert.equal(extractRooms(highPorts.json ?? []).length, 0);

    assert.equal(fourPorts.status, 200);
    assert.ok(extractRooms(fourPorts.json ?? []).some((r) => r.code === "TQB-501"));
  });

  await it("returns contextual guidance + viewOnly maps for verified landmark rooms and 404 for unverified/unknown rooms", async () => {
    const [d35, c7, b1, tqbNorm, unknownMap, d35Map, unverifiedC7Map] = await Promise.all([
      client.getRooms({ query: "D3,5-201" }),
      client.getRooms({ query: "C7-E301" }),
      client.getRooms({ query: "B1-301a" }),
      client.getRoomMap("TQB-P301"),
      client.getRoomMap("D9-999"),
      client.getRoomMap("D3,5-201"),
      client.getRoomMap("C7-E301"),
    ]);

    assert.equal(d35.status, 200);
    const d35Norm = normalizeRoomsResponse(d35.json ?? []);
    assert.equal(d35Norm.contextualGuidance?.landmarkBuildingCode, "D3-5");
    assert.equal(d35Norm.rooms[0]?.code, "D3-5-201");
    assert.equal(d35Norm.rooms[0]?.viewOnly, true);
    assert.equal(c7.status, 200);
    assert.equal(normalizeRoomsResponse(c7.json ?? []).contextualGuidance?.landmarkBuildingCode, "C7");
    assert.equal(b1.status, 200);
    const b1Norm = normalizeRoomsResponse(b1.json ?? []);
    assert.equal(b1Norm.contextualGuidance?.landmarkBuildingCode, "B1");
    assert.equal(b1Norm.rooms[0]?.code, "B1-301a");

    assert.equal(tqbNorm.status, 200);
    assert.equal(tqbNorm.json?.room.code, "TQB-301");

    assert.equal(d35Map.status, 200);
    assert.equal(d35Map.json?.room.code, "D3-5-201");
    assert.equal(d35Map.json?.viewOnly, true);
    assert.equal(d35Map.json?.desks.length, 0);
    assert.equal(d35Map.json?.contextualGuidance?.nearestActiveBuildingCode, "D9");
    assert.ok((d35Map.json?.nearbyAvailableRooms.length ?? 0) >= 1);

    assertProblemDetailSchema(unknownMap, 404, "RESOURCE_NOT_FOUND", "D9-999/map");
    assertProblemDetailSchema(unverifiedC7Map, 404, "RESOURCE_NOT_FOUND", "C7-E301/map");
  });

  await it("rejects check-in on NO_OUTLET and MAINTENANCE desks (409) and invalid portCount (400)", async () => {
    const { studentCode, token } = await obtainSharedStudent(client, "RO");
    const [d9306, d9501] = await Promise.all([
      client.getRoomMap("D9-306"),
      client.getRoomMap("D9-501"),
    ]);
    assert.equal(d9306.status, 200);
    assert.equal(d9501.status, 200);

    const noOutletDesk = d9306.json?.desks.find((d) => d.status === "NO_OUTLET");
    const maintDesk = d9501.json?.desks.find((d) => d.status === "MAINTENANCE");
    const availDesk = d9306.json?.desks.find((d) => d.status === "AVAILABLE" && d.freePorts >= 1);
    assert.ok(noOutletDesk && maintDesk && availDesk);

    const [noOutletRes, maintRes, zeroPortRes, negPortRes] = await Promise.all([
      client.checkInDesk(noOutletDesk.id, { studentCode, portCount: 1 }, { bearerToken: token }),
      client.checkInDesk(maintDesk.id, { studentCode, portCount: 1 }, { bearerToken: token }),
      client.checkInDesk(availDesk.id, { studentCode, portCount: 0 }, { bearerToken: token }),
      client.checkInDesk(availDesk.id, { studentCode, portCount: -1 }, { bearerToken: token }),
    ]);

    assertProblemDetailSchema(noOutletRes, 409, "NO_FREE_PORTS", "NO_OUTLET desk check-in");
    assertProblemDetailSchema(maintRes, 409, "NO_FREE_PORTS", "MAINTENANCE desk check-in");
    assertProblemDetailSchema(zeroPortRes, 400, "VALIDATION_ERROR", "portCount=0");
    assertProblemDetailSchema(negPortRes, 400, "VALIDATION_ERROR", "portCount=-1");
  });

  await it("enforces single active desk limit (409 ACTIVE_LIMIT_REACHED) and rejects portCount exceeding capacity", async () => {
    const tracker = new TestTracker();
    const [studentA, studentB] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
    ]);
    const { desk } = await findAvailableDesk(client, "D9-306");

    try {
      const first = await client.checkInDesk(
        desk.id,
        { studentCode: studentA.studentCode, portCount: 1 },
        { bearerToken: studentA.token },
      );
      assert.equal(first.status, 201);
      assert.ok(first.json);
      tracker.trackDeskSession({
        deskId: first.json.deskId,
        studentCode: studentA.studentCode,
        sessionId: first.json.sessionId,
        bearerToken: studentA.token,
      });

      const second = await client.checkInDesk(
        desk.id,
        { studentCode: studentA.studentCode, portCount: 1 },
        { bearerToken: studentA.token },
      );
      assertProblemDetailSchema(second, 409, "ACTIVE_LIMIT_REACHED", "second active desk check-in");

      const excessPortCount = Math.min(20, desk.freePorts + 1);
      assert.ok(
        excessPortCount > desk.freePorts,
        `Expected desk ${desk.deskCode} freePorts (${desk.freePorts}) < 20 to test 409 NO_FREE_PORTS`,
      );
      const excessPorts = await client.checkInDesk(
        desk.id,
        { studentCode: studentB.studentCode, portCount: excessPortCount },
        { bearerToken: studentB.token },
      );
      assertProblemDetailSchema(
        excessPorts,
        409,
        "NO_FREE_PORTS",
        `portCount=${excessPortCount}`,
      );

      const overMaxPorts = await client.checkInDesk(
        desk.id,
        { studentCode: studentB.studentCode, portCount: 99 },
        { bearerToken: studentB.token },
      );
      assertProblemDetailSchema(overMaxPorts, 400, "VALIDATION_ERROR", "portCount=99");
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("rejects duplicate leaveDesk (409) and nonexistent deskId 999999 (404)", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const { desk } = await findAvailableDesk(client, "D9-306");

    try {
      const firstLeave = await client.leaveDesk(
        desk.id,
        { studentCode },
        { bearerToken: token },
      );
      assertProblemDetailSchema(firstLeave, 409, "INVALID_STATE_TRANSITION", "leave without session");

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

      const validLeave = await client.leaveDesk(
        desk.id,
        { studentCode },
        { bearerToken: token },
      );
      assert.equal(validLeave.status, 200);

      const doubleLeave = await client.leaveDesk(
        desk.id,
        { studentCode },
        { bearerToken: token },
      );
      assertProblemDetailSchema(doubleLeave, 409, "INVALID_STATE_TRANSITION", "double leaveDesk");

      const unknownCheckIn = await client.checkInDesk(
        999999,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assertProblemDetailSchema(unknownCheckIn, 404, "RESOURCE_NOT_FOUND", "unknown deskId check-in");
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("blocks cross-student IDOR access on active-desk, check-in, and leaveDesk with 403", async () => {
    const [studentA, studentB] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
    ]);
    const { desk } = await findAvailableDesk(client, "D9-306");

    const [activeDeskIdor, checkInIdor, leaveIdor] = await Promise.all([
      client.getActiveDesk(studentB.studentCode, {
        bearerToken: studentA.token,
        studentCode: studentA.studentCode,
      }),
      client.checkInDesk(
        desk.id,
        { studentCode: studentB.studentCode, portCount: 1 },
        { bearerToken: studentA.token, studentCode: studentA.studentCode },
      ),
      client.leaveDesk(
        desk.id,
        { studentCode: studentB.studentCode },
        { bearerToken: studentA.token, studentCode: studentA.studentCode },
      ),
    ]);

    assertProblemDetailSchema(activeDeskIdor, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR active-desk");
    assertProblemDetailSchema(checkInIdor, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR check-in");
    assertProblemDetailSchema(leaveIdor, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR leaveDesk");
  });
});
