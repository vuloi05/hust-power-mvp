import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { extractRooms, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { assertNoStackTraceLeak, assertValidCueKeys, obtainAdminToken } from "./_helpers.js";

await describe("Tier 1 Feature #12 — Final Gate Readiness & Traceability", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("verifies non-negative inventory invariants across all 5 counters and 4 active buildings", async () => {
    const [countersRes, buildingsRes] = await Promise.all([
      client.getCounters(),
      client.getBuildings(),
    ]);

    assert.equal(countersRes.status, 200);
    assert.equal(buildingsRes.status, 200);

    for (const counter of countersRes.json ?? []) {
      assert.ok(counter.availableBatteries >= 0);
      assert.ok(counter.availableBatteries <= counter.totalBatteries);
      assert.ok(counter.availableExtensionCords >= 0);
      assert.ok(counter.availableExtensionCords <= counter.totalExtensionCords);
    }

    for (const building of buildingsRes.json ?? []) {
      assert.ok(building.totalDesks >= 0);
      assert.ok(building.availablePortsCount >= 0);
      assertValidCueKeys(building.architecturalCueKeys, building.code);
    }
  });

  await it("verifies at least 17 seeded HUST rooms across all 4 active buildings resolve without missing references", async () => {
    const roomsRes = await client.getRooms();
    assert.equal(roomsRes.status, 200);
    assert.ok(roomsRes.json);
    const rooms = extractRooms(roomsRes.json);
    const activeRooms = rooms.filter((r) => r.viewOnly !== true);
    assert.ok(
      activeRooms.length >= 17,
      `Expected >= 17 seeded PowerLink rooms in Round R4, got ${activeRooms.length}`,
    );

    const expectedCoreRooms = [
      "D9-302",
      "D9-306",
      "D9-401",
      "D9-501",
      "D4-302",
      "TC-204",
      "TQB-301",
      "TQB-303",
      "TQB-401",
      "TQB-402",
      "TQB-501",
      "D4-201",
      "D4-402",
      "TC-301",
      "TC-402",
      "D9-201",
      "TQB-302",
    ];
    const codes = new Set(activeRooms.map((r) => r.code));
    for (const expectedCode of expectedCoreRooms) {
      assert.ok(codes.has(expectedCode), `Expected core seeded room ${expectedCode}`);
    }

    const countsByBuilding = new Map<string, number>();
    for (const room of activeRooms) {
      assert.ok(["D9", "TC", "D4", "TQB"].includes(room.buildingCode));
      countsByBuilding.set(room.buildingCode, (countsByBuilding.get(room.buildingCode) ?? 0) + 1);
      assert.ok((room.totalDesks ?? 0) >= 3);
      assert.ok((room.freePorts ?? 0) >= 0);
    }

    for (const buildingCode of ["D9", "TC", "D4", "TQB"]) {
      assert.ok(
        (countsByBuilding.get(buildingCode) ?? 0) >= 2,
        `Expected >= 2 seeded rooms in active building ${buildingCode}`,
      );
    }
  });

  await it("verifies desk port counts sum consistently with room summary metrics", async () => {
    const [roomsRes, mapRes] = await Promise.all([
      client.getRooms({ buildingCode: "D9" }),
      client.getRoomMap("D9-306"),
    ]);

    assert.equal(roomsRes.status, 200);
    assert.equal(mapRes.status, 200);
    assert.ok(roomsRes.json);
    assert.ok(mapRes.json);

    const summary = extractRooms(roomsRes.json).find((r) => r.code === "D9-306");
    assert.ok(summary);

    const desks = mapRes.json.desks;
    const sumFreePorts = desks.reduce((acc, desk) => acc + desk.freePorts, 0);
    const countAvailableDesks = desks.filter(
      (desk) => desk.freePorts > 0 && desk.status !== "MAINTENANCE",
    ).length;

    assert.equal(summary.freePorts, sumFreePorts);
    assert.equal(summary.availableDesks, countAvailableDesks);

    for (const desk of desks) {
      if (desk.hasOutlet && desk.status !== "MAINTENANCE") {
        const availablePortCount = desk.ports.filter((p) => p.status === "AVAILABLE").length;
        assert.equal(availablePortCount, desk.freePorts);
      }
    }
  });

  await it("verifies repeated idempotent reads produce identical structural invariants", async () => {
    const [b1, b2, c1, c2] = await Promise.all([
      client.getBuildings(),
      client.getBuildings(),
      client.getCounters(),
      client.getCounters(),
    ]);

    assert.equal(b1.status, 200);
    assert.equal(b2.status, 200);
    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);

    assert.deepEqual(
      b1.json?.map((b) => b.code),
      b2.json?.map((b) => b.code),
    );
    assert.deepEqual(
      c1.json?.map((c) => `${c.code}:${c.spec.wattage}`),
      c2.json?.map((c) => `${c.code}:${c.spec.wattage}`),
    );
  });

  await it("verifies zero sensitive secrets or stack traces appear in public API or SPA responses", async () => {
    const [spa, health, counters, buildings] = await Promise.all([
      client.getText("/", { target: "base" }),
      client.getHealth("api"),
      client.getCounters(),
      client.getBuildings(),
    ]);

    assertNoStackTraceLeak(spa.rawText, "GET /");
    assertNoStackTraceLeak(health.rawText, "GET /api/health");
    assertNoStackTraceLeak(counters.rawText, "GET /api/v1/counters");
    assertNoStackTraceLeak(buildings.rawText, "GET /api/v1/topology/buildings");
  });

  await it("verifies 5-counter staff coverage in /admin/users and clean active state + seeded history on primary student", async () => {
    const adminToken = await obtainAdminToken(client);
    const usersRes = await client.adminGetUsers(adminToken);
    assert.equal(usersRes.status, 200);
    const users = usersRes.json?.users ?? [];
    const staffCounters = new Set(
      users.filter((u) => u.role === "STAFF" && u.enabled && u.counterCode).map((u) => u.counterCode),
    );
    for (const expectedCounter of ["D9-T1", "TC-T1", "D4-T1", "TQB-T3", "TQB-T4"]) {
      assert.ok(
        staffCounters.has(expectedCounter),
        `Expected enabled STAFF account assigned to counter ${expectedCounter}`,
      );
    }

    const loginRes = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.json?.token ?? "";
    const [activeDesk, lendingStatus] = await Promise.all([
      client.getStudentActiveDesk({ bearerToken: token }),
      client.getStudentLendingStatus({ bearerToken: token }),
    ]);
    assert.equal(activeDesk.status, 204);
    assert.equal(lendingStatus.status, 200);
    assert.equal(lendingStatus.json?.activeHold, null);
    assert.equal(lendingStatus.json?.activeLoan, null);
    assert.ok(
      (lendingStatus.json?.history.length ?? 0) >= 1 &&
        lendingStatus.json?.history.every((item) => item.status === "RETURNED"),
      "Expected seeded RETURNED history without active blocking loans on primary student",
    );
  });
});
