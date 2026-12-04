import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import {
  extractRooms,
  generateSyntheticStudentCode,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  findAvailableDesk,
  findCounterByCode,
  loginWithCookie,
} from "./_helpers.js";

await describe("Tier 1 Feature #09 — Full MVP Phase 2 Frontend Journeys & Trilingual i18n", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("proxies public read endpoints cleanly through same-origin E2E_BASE_URL /api/*", async () => {
    const [health, shifts, buildings, rooms, counters] = await Promise.all([
      client.getHealth("base"),
      client.getCurrentShift({ target: "base" }),
      client.getBuildings({ target: "base" }),
      client.getRooms({ buildingCode: "D9" }, { target: "base" }),
      client.getCounters(undefined, { target: "base" }),
    ]);

    assert.equal(health.status, 200);
    assert.equal(shifts.status, 200);
    assert.equal(buildings.status, 200);
    assert.equal(rooms.status, 200);
    assert.equal(counters.status, 200);
    assert.ok(extractRooms(rooms.json ?? []).length >= 1);
  });

  await it("completes student session + desk check-in + leave journey through baseUrl proxy", async () => {
    const tracker = new TestTracker();
    const studentCode = generateSyntheticStudentCode("T1PRX");
    const { desk } = await findAvailableDesk(client, "D9-306");
    let token = "";

    try {
      const session = await client.createStudentSession(studentCode, { target: "base" });
      assert.equal(session.status, 200);
      token = session.json?.token ?? "";
      assert.ok(token.length > 0);

      const checkIn = await client.checkInDesk(
        desk.id,
        { studentCode, portCount: 1 },
        { target: "base", bearerToken: token },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      tracker.trackDeskSession({
        deskId: checkIn.json.deskId,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: token,
      });

      const leave = await client.leaveDesk(
        desk.id,
        { studentCode, sessionId: checkIn.json.sessionId },
        { target: "base", bearerToken: token },
      );
      assert.equal(leave.status, 200);
      assert.equal(leave.json?.status, "LEFT");
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("completes browser cookie login -> /auth/me hydration -> /student/active-desk -> logout", async () => {
    const { cookie, user } = await loginWithCookie(
      client,
      config.studentUsername,
      config.studentPassword,
    );
    assert.equal(user.role, "STUDENT");

    const meRes = await client.getMe({ target: "base", cookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json?.user.username, config.studentUsername);

    const activeDeskRes = await client.getStudentActiveDesk({ target: "base", cookie });
    assert.ok([200, 204].includes(activeDeskRes.status));

    const logoutRes = await client.logout({ target: "base", cookie });
    assert.equal(logoutRes.status, 204);
  });

  await it("completes staff login + restock non-TQB-T4 counter + staff loans via baseUrl proxy cleanly", async () => {
    const login = await client.staffLogin(undefined, { target: "base" });
    assert.equal(login.status, 200);
    const token = login.json?.token ?? "";
    assert.ok(token.length > 0);

    const tcCounter = await findCounterByCode(client, "TC-T1");
    const restockZero = await client.staffRestock(
      token,
      tcCounter.id,
      { addedBatteries: 0, addedExtensionCords: 0 },
      { target: "base" },
    );
    assert.equal(restockZero.status, 200);
    assert.equal(hasCacheDirective(restockZero.headers.get("cache-control"), "no-store"), true);
    assert.equal(restockZero.json?.availableBatteries, tcCounter.availableBatteries);

    const staffLoans = await client.getStaffLoans(token, {}, { target: "base" });
    assert.equal(staffLoans.status, 200);
    assert.ok(Array.isArray(staffLoans.json));
  });

  await it("preserves Vietnamese UTF-8 diacritics across proxy JSON responses", async () => {
    const [buildings, counters] = await Promise.all([
      client.getBuildings({ target: "base" }),
      client.getCounters(undefined, { target: "base" }),
    ]);

    assert.equal(buildings.status, 200);
    assert.equal(counters.status, 200);
    assert.ok(buildings.rawText.includes("Thư viện Tạ Quang Bửu"));
    assert.ok(buildings.rawText.includes("Giảng đường D9"));
    assert.equal(counters.rawText.includes("\uFFFD"), false);
  });

  await it("verifies nearestAvailableRooms in RoomMapDetail supports student journey fallback", async () => {
    const mapRes = await client.getRoomMap("D9-401", undefined, { target: "base" });
    assert.equal(mapRes.status, 200);
    assert.ok(mapRes.json);
    assert.ok(mapRes.json.nearbyAvailableRooms.length >= 1);

    for (const neighbor of mapRes.json.nearbyAvailableRooms) {
      assert.equal(neighbor.buildingCode, "D9");
      assert.notEqual(neighbor.code, "D9-401");
      assert.ok((neighbor.freePorts ?? 0) > 0);
    }
  });
});
