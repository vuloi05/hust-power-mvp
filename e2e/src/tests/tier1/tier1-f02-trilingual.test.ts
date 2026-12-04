import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient, normalizeRoomsResponse } from "../../client.js";
import { loadConfig } from "../../config.js";
import { assertProblemDetailSchema, assertValidCueKeys } from "./_helpers.js";

await describe("Tier 1 Feature #02 — Trilingual Project Documentation & UI i18n Parity", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("exposes non-empty vi, en, and ja labels on all 5 selectable shifts", async () => {
    const res = await client.getCurrentShift();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.allShifts.length, 5);

    for (const shift of res.json.allShifts) {
      assert.ok(shift.nameVi.trim().length > 0);
      assert.ok(shift.nameEn.trim().length > 0);
      assert.ok(shift.nameJa.trim().length > 0);
      assert.equal(shift.nameVi.includes("\uFFFD"), false);
      assert.equal(shift.nameJa.includes("\uFFFD"), false);
    }
  });

  await it("exposes non-empty vi, en, ja names and architecturalCueKeys across all 14 HUST buildings", async () => {
    const res = await client.getBuildings();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.length, 14);

    for (const building of res.json) {
      assert.ok(building.nameVi.trim().length > 0);
      assert.ok(building.nameEn.trim().length > 0);
      assert.ok(building.nameJa.trim().length > 0);
      assert.equal(building.nameVi.includes("\uFFFD"), false);
      assertValidCueKeys(building.architecturalCueKeys, building.code);
    }

    const tqb = res.json.find((b) => b.code === "TQB");
    assert.ok(tqb);
    assert.ok(tqb.nameVi.includes("Tạ Quang Bửu"));
  });

  await it("exposes trilingual location notes across all 5 lending counters", async () => {
    const res = await client.getCounters();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.length, 5);

    for (const counter of res.json) {
      assert.ok(counter.locationNoteVi.trim().length > 0);
      assert.ok(counter.locationNoteEn.trim().length > 0);
      assert.ok(counter.locationNoteJa.trim().length > 0);
      assert.equal(counter.locationNoteVi.includes("\uFFFD"), false);
    }

    const d9Counter = res.json.find((c) => c.code === "D9-T1");
    assert.ok(d9Counter);
    assert.ok(/[àáạảãăằắặẳẵâầấậẩẫđèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹ]/i.test(d9Counter.locationNoteVi));
  });

  await it("preserves Vietnamese UTF-8 diacritics on room names and contextual guidance", async () => {
    const roomsRes = await client.getRooms({ buildingCode: "D9" }, { locale: "vi" });
    assert.equal(roomsRes.status, 200);
    assert.ok(roomsRes.json);
    const normalized = normalizeRoomsResponse(roomsRes.json);
    assert.ok(normalized.rooms.length >= 1);
    for (const room of normalized.rooms) {
      assert.ok(room.nameVi.trim().length > 0);
      assert.ok(room.nameEn.trim().length > 0);
      assert.ok(room.nameJa.trim().length > 0);
      assert.equal(room.nameVi.includes("\uFFFD"), false);
    }

    const guidanceRes = await client.getRooms({ query: "D3,5-201" }, { locale: "vi" });
    assert.equal(guidanceRes.status, 200);
    assert.ok(guidanceRes.json);
    const guidance = normalizeRoomsResponse(guidanceRes.json).contextualGuidance;
    assert.ok(guidance);
    assert.ok(guidance.guidanceVi.trim().length > 0);
    assert.ok(guidance.guidanceEn.trim().length > 0);
    assert.ok(guidance.guidanceJa.trim().length > 0);
    assert.ok(guidance.messageVi.trim().length > 0);
    assert.ok(guidance.messageEn.trim().length > 0);
    assert.ok(guidance.messageJa.trim().length > 0);
  });

  await it("localizes ProblemDetail detail across Accept-Language vi, en, ja on /staff-login and /login", async () => {
    const badCreds = { username: "counter_staff", password: "wrong-password-e2e" };
    const [viRes, enRes, jaRes, loginVi, loginEn, loginJa] = await Promise.all([
      client.staffLogin(badCreds, { locale: "vi" }),
      client.staffLogin(badCreds, { locale: "en" }),
      client.staffLogin(badCreds, { locale: "ja" }),
      client.login(badCreds, { locale: "vi" }),
      client.login(badCreds, { locale: "en" }),
      client.login(badCreds, { locale: "ja" }),
    ]);

    const viProblem = assertProblemDetailSchema(viRes, 401, "UNAUTHORIZED_STAFF", "staff-login vi");
    const enProblem = assertProblemDetailSchema(enRes, 401, "UNAUTHORIZED_STAFF", "staff-login en");
    const jaProblem = assertProblemDetailSchema(jaRes, 401, "UNAUTHORIZED_STAFF", "staff-login ja");

    assert.equal(viProblem.code, enProblem.code);
    assert.equal(enProblem.code, jaProblem.code);
    const distinctDetails = new Set([viProblem.detail, enProblem.detail, jaProblem.detail]);
    assert.equal(distinctDetails.size, 3, "Expected 3 distinct localized error details across vi/en/ja");

    const loginViProblem = assertProblemDetailSchema(loginVi, 401, "INVALID_CREDENTIALS", "login vi");
    const loginEnProblem = assertProblemDetailSchema(loginEn, 401, "INVALID_CREDENTIALS", "login en");
    const loginJaProblem = assertProblemDetailSchema(loginJa, 401, "INVALID_CREDENTIALS", "login ja");
    const loginDetails = new Set([loginViProblem.detail, loginEnProblem.detail, loginJaProblem.detail]);
    assert.equal(loginDetails.size, 3, "Expected 3 distinct localized /auth/login details across vi/en/ja");
  });
});
