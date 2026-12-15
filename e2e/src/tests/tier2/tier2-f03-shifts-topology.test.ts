import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { extractRooms, HttpClient, normalizeRoomsResponse } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { assertProblemDetailSchema, assertValidCueKeys } from "../tier1/_helpers.js";

await describe("Tier 2 Feature #03 — Shift Time Boundaries & Campus Topology Edge Cases", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("handles morning shift transition boundaries (06:44, 06:45, 09:14, 09:15, 09:20)", async () => {
    if (config.mockMode) {
      const checks: Array<{ time: string; code: string; active: boolean; nextShift?: string }> = [
        { time: "06:44", code: "BETWEEN_SHIFTS", active: false, nextShift: "CA_1" },
        { time: "06:45", code: "CA_1", active: true },
        { time: "09:14", code: "CA_1", active: true },
        { time: "09:15", code: "BETWEEN_SHIFTS", active: false, nextShift: "CA_2" },
        { time: "09:20", code: "CA_2", active: true },
      ];

      for (const item of checks) {
        const res = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": item.time } });
        assert.equal(res.status, 200);
        assert.equal(res.json?.currentShift.code, item.code, `Mismatch at ${item.time}`);
        assert.equal(res.json?.currentShift.active, item.active, `Active mismatch at ${item.time}`);
        if (item.nextShift) {
          assert.equal(res.json?.currentShift.nextShiftCode, item.nextShift);
          assert.equal(res.json?.currentShift.id, 0);
        }
      }
      return;
    }

    const liveRes = await client.getCurrentShift();
    assert.equal(liveRes.status, 200);
    assert.ok(liveRes.json);
    assert.equal(liveRes.json.allShifts.length, 5);
    const current = liveRes.json.currentShift;
    assert.equal(current.active, current.code !== "BETWEEN_SHIFTS");
  });

  await it("handles midday, afternoon, and evening shift boundaries (11:50, 15:00, 17:35, 21:30)", async () => {
    if (config.mockMode) {
      const checks: Array<{ time: string; code: string; active: boolean; nextShift: string }> = [
        { time: "11:50", code: "SELF_STUDY", active: true, nextShift: "CA_3" },
        { time: "15:00", code: "BETWEEN_SHIFTS", active: false, nextShift: "CA_4" },
        { time: "17:35", code: "BETWEEN_SHIFTS", active: false, nextShift: "SELF_STUDY" },
        { time: "21:30", code: "BETWEEN_SHIFTS", active: false, nextShift: "CA_1" },
      ];

      for (const item of checks) {
        const res = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": item.time } });
        assert.equal(res.status, 200);
        assert.equal(res.json?.currentShift.code, item.code, `Mismatch at ${item.time}`);
        assert.equal(res.json?.currentShift.active, item.active);
        assert.equal(res.json?.currentShift.nextShiftCode, item.nextShift);
      }
      return;
    }

    const liveRes = await client.getCurrentShift();
    assert.equal(liveRes.status, 200);
    assert.ok(liveRes.json);
    assert.equal(
      liveRes.json.allShifts.some((s) => s.code === "BETWEEN_SHIFTS"),
      false,
    );
  });

  await it("previews nextShiftCode during BETWEEN_SHIFTS on /rooms unless explicit shiftCode is given", async () => {
    const mockHeaders = config.mockMode ? { "X-Mock-Time-ICT": "22:00" } : undefined;
    const shiftRes = await client.getCurrentShift(mockHeaders ? { headers: mockHeaders } : {});
    assert.equal(shiftRes.status, 200);
    assert.ok(shiftRes.json);

    const autoRooms = await client.getRooms(
      { buildingCode: "D9" },
      mockHeaders ? { headers: mockHeaders } : {},
    );
    assert.equal(autoRooms.status, 200);
    assert.ok(autoRooms.json);
    const autoNorm = normalizeRoomsResponse(autoRooms.json);
    if (shiftRes.json.currentShift.code === "BETWEEN_SHIFTS") {
      assert.equal(autoNorm.previewNextShift, true);
      assert.equal(autoNorm.resolvedShiftCode, shiftRes.json.currentShift.nextShiftCode);
    } else {
      assert.equal(autoNorm.previewNextShift, false);
      assert.equal(autoNorm.resolvedShiftCode, shiftRes.json.currentShift.code);
    }

    const forcedRooms = await client.getRooms(
      { buildingCode: "D9", shiftCode: "CA_3" },
      mockHeaders ? { headers: mockHeaders } : {},
    );
    assert.equal(forcedRooms.status, 200);
    assert.ok(forcedRooms.json);
    const forcedNorm = normalizeRoomsResponse(forcedRooms.json);
    assert.equal(forcedNorm.previewNextShift, false);
    assert.equal(forcedNorm.resolvedShiftCode, "CA_3");
  });

  await it("distinguishes If-None-Match mismatch (200) vs exact ETag match (304) on topology and shifts", async () => {
    const staleBuildings = await client.getBuildings({ ifNoneMatch: '"stale-etag-000"' });
    assert.equal(staleBuildings.status, 200);
    const freshEtag = staleBuildings.headers.get("etag");
    assert.ok(freshEtag && freshEtag.length > 0);
    const cachedBuildings = await client.getBuildings({ ifNoneMatch: freshEtag });
    assert.equal(cachedBuildings.status, 304);

    const staleShifts = await client.getCurrentShift({ ifNoneMatch: '"stale-shift-etag"' });
    assert.equal(staleShifts.status, 200);
    const shiftEtag = staleShifts.headers.get("etag");
    assert.ok(shiftEtag && shiftEtag.length > 0);
    const cachedShifts = await client.getCurrentShift({ ifNoneMatch: shiftEtag });
    assert.equal(cachedShifts.status, 304);
  });

  await it("rejects invalid shiftCode query parameters BETWEEN_SHIFTS and CA_99 on /api/v1/rooms", async () => {
    const [betweenRes, unknownRes] = await Promise.all([
      client.getRooms({ shiftCode: "BETWEEN_SHIFTS" }),
      client.getRooms({ shiftCode: "CA_99" }),
    ]);

    const p1 = assertProblemDetailSchema(betweenRes, 400, "VALIDATION_ERROR", "shiftCode=BETWEEN_SHIFTS");
    assert.ok(p1.violations?.some((v) => v.field === "shiftCode"));

    const p2 = assertProblemDetailSchema(unknownRes, 400, "VALIDATION_ERROR", "shiftCode=CA_99");
    assert.ok(p2.violations?.some((v) => v.field === "shiftCode"));
  });

  await it("enforces C7 view-only rooms + D9 landmark guidance consistency across buildingCode and query combinations", async () => {
    const [c7ByCode, c7ByQuery, d9WithStaleC7Query, d9Clean] = await Promise.all([
      client.getRooms({ buildingCode: "C7" }),
      client.getRooms({ query: "C7-E301" }),
      client.getRooms({ buildingCode: "D9", query: "C7-E301" }),
      client.getRooms({ buildingCode: "D9" }),
    ]);

    assert.equal(c7ByCode.status, 200);
    const normByCode = normalizeRoomsResponse(c7ByCode.json ?? []);
    assert.equal(normByCode.contextualGuidance?.landmarkBuildingCode, "C7");
    assert.equal(normByCode.contextualGuidance?.nearestActiveBuildingCode, "D9");
    assert.ok(normByCode.rooms.length >= 1);
    assert.ok(normByCode.rooms.every((r) => r.buildingCode === "C7" && r.viewOnly === true));

    assert.equal(c7ByQuery.status, 200);
    const normByQuery = normalizeRoomsResponse(c7ByQuery.json ?? []);
    assert.equal(normByQuery.contextualGuidance?.landmarkBuildingCode, "C7");
    assert.equal(normByQuery.contextualGuidance?.nearestActiveBuildingCode, "D9");
    assert.equal(normByQuery.rooms.length, 0);

    assert.equal(d9WithStaleC7Query.status, 200);
    const normMismatch = normalizeRoomsResponse(d9WithStaleC7Query.json ?? []);
    assert.equal(normMismatch.contextualGuidance ?? null, null);
    assert.equal(normMismatch.rooms.length, 0);

    assert.equal(d9Clean.status, 200);
    const normD9 = normalizeRoomsResponse(d9Clean.json ?? []);
    assert.equal(normD9.contextualGuidance ?? null, null);
    assert.ok(normD9.rooms.length >= 1);
    assert.ok(normD9.rooms.every((r) => r.buildingCode === "D9" && r.viewOnly !== true));
  });

  await it("keeps 10 contextual landmarks at zero inventory with architecturalCueKeys and returns empty for Z99", async () => {
    const [buildingsRes, z99Res] = await Promise.all([
      client.getBuildings(),
      client.getRooms({ buildingCode: "Z99" }),
    ]);

    assert.equal(buildingsRes.status, 200);
    const landmarks = (buildingsRes.json ?? []).filter((b) => !b.powerLinkEnabled);
    assert.equal(landmarks.length, 10);
    for (const landmark of landmarks) {
      assert.equal(landmark.totalDesks, 0);
      assert.equal(landmark.availablePortsCount, 0);
      assert.equal(landmark.nearbyCountersCount, 0);
      assertValidCueKeys(landmark.architecturalCueKeys, landmark.code);
    }

    assert.equal(z99Res.status, 200);
    assert.ok(z99Res.json);
    assert.equal(extractRooms(z99Res.json).length, 0);
  });
});
