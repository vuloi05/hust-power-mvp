import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { extractRooms, HttpClient, normalizeRoomsResponse } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { assertValidCueKeys } from "./_helpers.js";

await describe("Tier 1 Feature #03 — Campus Topology & Shift-Aware Scheduling", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("returns exactly 14 HUST buildings with 4 active PowerLink halls and 10 landmarks", async () => {
    const res = await client.getBuildings();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.length, 14);

    const activeCodes = res.json
      .filter((b) => b.powerLinkEnabled)
      .map((b) => b.code)
      .sort();
    const landmarkCodes = res.json
      .filter((b) => !b.powerLinkEnabled)
      .map((b) => b.code)
      .sort();

    assert.deepEqual(activeCodes, ["D4", "D9", "TC", "TQB"]);
    assert.deepEqual(landmarkCodes, ["B1", "C1", "C2", "C7", "D3", "D3-5", "D5", "D6", "D7", "D8"]);
  });

  await it("provides valid 3D spatial geometry, silhouettes, cue keys, and port counts on buildings", async () => {
    const res = await client.getBuildings();
    assert.equal(res.status, 200);
    assert.ok(res.json);

    let totalFloorMeta = 0;
    for (const building of res.json) {
      assert.ok(building.floors > 0);
      assert.ok(building.footprintW > 0);
      assert.ok(building.footprintD > 0);
      assert.ok(building.height > 0);
      assert.ok(Number.isFinite(building.mapX));
      assert.ok(Number.isFinite(building.mapZ));
      assert.ok(building.silhouetteType.trim().length > 0);
      assert.ok(building.architecturalCues.trim().length > 0);
      assertValidCueKeys(building.architecturalCueKeys, building.code);
      assert.equal(building.viewOnly, !building.powerLinkEnabled);
      if (building.floorFunctions) {
        assert.equal(building.floorFunctions.length, building.floors);
        totalFloorMeta += building.floorFunctions.length;
      }

      if (building.powerLinkEnabled) {
        assert.ok(building.totalDesks > 0, `Expected totalDesks > 0 on ${building.code}`);
        assert.ok(building.nearbyCountersCount >= 1, `Expected nearbyCountersCount >= 1 on ${building.code}`);
      } else {
        assert.equal(building.nearbyCountersCount, 0);
      }
    }
    const d6 = res.json.find((b) => b.code === "D6");
    assert.equal(d6?.floors, 4);
    assert.equal(totalFloorMeta, 86);
  });

  await it("returns viewOnly rooms + D9 contextual guidance for buildingCode=C7 and clears guidance on buildingCode=D9", async () => {
    const c7Rooms = await client.getRooms({ buildingCode: "C7" });
    assert.equal(c7Rooms.status, 200);
    assert.ok(c7Rooms.json);
    const c7Norm = normalizeRoomsResponse(c7Rooms.json);
    assert.equal(c7Norm.contextualGuidance?.landmarkBuildingCode, "C7");
    assert.equal(c7Norm.contextualGuidance?.buildingCode, "C7");
    assert.equal(c7Norm.contextualGuidance?.nearestActiveBuildingCode, "D9");
    assert.ok(c7Norm.rooms.length >= 1);
    assert.ok(c7Norm.rooms.every((r) => r.buildingCode === "C7" && r.viewOnly === true));

    const c7Available = await client.getRooms({ buildingCode: "C7", onlyAvailable: true });
    assert.equal(c7Available.status, 200);
    const c7AvailNorm = normalizeRoomsResponse(c7Available.json ?? []);
    assert.equal(c7AvailNorm.rooms.length, 0);
    assert.ok((c7AvailNorm.excludedViewOnlyCount ?? 0) >= 6);

    const d9Rooms = await client.getRooms({ buildingCode: "D9" });
    assert.equal(d9Rooms.status, 200);
    assert.ok(d9Rooms.json);
    const d9Norm = normalizeRoomsResponse(d9Rooms.json);
    assert.equal(d9Norm.contextualGuidance ?? null, null);
    assert.ok(d9Norm.rooms.every((r) => r.buildingCode === "D9" && r.viewOnly !== true));
  });

  await it("returns all 5 HUST shifts CA_1..CA_4 and SELF_STUDY in shifts/current", async () => {
    const res = await client.getCurrentShift();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.allShifts.length, 5);

    const codes = res.json.allShifts.map((s) => s.code);
    assert.deepEqual(codes, ["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"]);

    for (const shift of res.json.allShifts) {
      assert.match(shift.startTime, /^\d{2}:\d{2}$/);
      assert.match(shift.endTime, /^\d{2}:\d{2}$/);
    }

    const activeCount = res.json.allShifts.filter((s) => s.active).length;
    assert.ok(activeCount <= 1, `Expected at most 1 active shift, got ${activeCount}`);
  });

  await it("resolves currentShift consistently and handles BETWEEN_SHIFTS window", async () => {
    if (config.mockMode) {
      const res = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": "09:17" } });
      assert.equal(res.status, 200);
      assert.ok(res.json);
      assert.equal(res.json.currentShift.code, "BETWEEN_SHIFTS");
      assert.equal(res.json.currentShift.id, 0);
      assert.equal(res.json.currentShift.active, false);
      assert.equal(res.json.currentShift.startTime, "09:15");
      assert.equal(res.json.currentShift.endTime, "09:20");
      assert.equal(res.json.currentShift.nextShiftCode, "CA_2");
      return;
    }

    const res = await client.getCurrentShift();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    const current = res.json.currentShift;
    assert.ok(
      ["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY", "BETWEEN_SHIFTS"].includes(current.code),
    );
    assert.match(current.startTime, /^\d{2}:\d{2}$/);
    assert.match(current.endTime, /^\d{2}:\d{2}$/);
    if (current.code === "BETWEEN_SHIFTS") {
      assert.equal(current.id, 0);
      assert.equal(current.active, false);
      assert.ok(current.nextShiftCode);
    } else {
      assert.ok(current.id >= 1);
      assert.equal(current.active, true);
    }
  });

  await it("resolves rooms for explicit shiftCode CA_3 and supports ETag on shifts", async () => {
    const shiftRes = await client.getCurrentShift();
    assert.equal(shiftRes.status, 200);
    const etag = shiftRes.headers.get("etag");
    assert.ok(etag && etag.length > 0);

    const notModified = await client.getCurrentShift({ ifNoneMatch: etag });
    assert.equal(notModified.status, 304);

    const roomsRes = await client.getRooms({ buildingCode: "D9", shiftCode: "CA_3" });
    assert.equal(roomsRes.status, 200);
    assert.ok(roomsRes.json);
    const rooms = extractRooms(roomsRes.json);
    const normalized = normalizeRoomsResponse(roomsRes.json);
    assert.ok(rooms.length >= 1);
    assert.equal(normalized.resolvedShiftCode, "CA_3");
    assert.equal(normalized.previewNextShift, false);
  });
});
