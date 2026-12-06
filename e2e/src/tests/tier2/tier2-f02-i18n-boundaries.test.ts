import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { generateSyntheticStudentCode, HttpClient } from "../../client.js";
import { loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  findCounterByCode,
  obtainSharedStudent,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #02 — Trilingual i18n Boundary & Fallback Cases", async () => {
  let client: HttpClient;
  let sharedStudent: { studentCode: string; token: string };

  before(async () => {
    client = new HttpClient(loadConfig());
    sharedStudent = await obtainSharedStudent(client, "RO");
  });

  await it("falls back safely when Accept-Language specifies unsupported locales fr-FR or zz-ZZ", async () => {
    const tqbT4 = await findCounterByCode(client, "TQB-T4");

    const [shiftsFr, holdZz] = await Promise.all([
      client.getCurrentShift({ locale: "fr-FR" }),
      client.createHold(
        { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
        { bearerToken: sharedStudent.token, locale: "zz-ZZ" },
      ),
    ]);

    assert.equal(shiftsFr.status, 200);
    assert.equal(shiftsFr.json?.allShifts.length, 5);
    const problem = assertProblemDetailSchema(holdZz, 409, "OUT_OF_STOCK", "unsupported locale zz-ZZ");
    assert.ok(problem.detail && problem.detail.trim().length > 0);
  });

  await it("uses stable default locale when Accept-Language header is omitted", async () => {
    const tqbT4 = await findCounterByCode(client, "TQB-T4");

    const [badSession, outOfStock] = await Promise.all([
      client.login({ username: "", password: "" }),
      client.createHold(
        { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
        { bearerToken: sharedStudent.token },
      ),
    ]);

    const p400 = assertProblemDetailSchema(badSession, 400, "VALIDATION_ERROR", "default locale 400");
    assert.ok(p400.detail && p400.detail.length > 0);
    const p409 = assertProblemDetailSchema(outOfStock, 409, "OUT_OF_STOCK", "default locale 409");
    assert.ok(p409.detail && p409.detail.length > 0);
  });

  await it("accepts weighted Accept-Language headers and preserves ProblemDetail schema", async () => {
    const tqbT4 = await findCounterByCode(client, "TQB-T4");

    const [jaWeighted, enWeighted] = await Promise.all([
      client.createHold(
        { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
        { bearerToken: sharedStudent.token, locale: "ja-JP,ja;q=0.9,en;q=0.8" },
      ),
      client.createHold(
        { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
        { bearerToken: sharedStudent.token, locale: "en-US,en;q=0.9" },
      ),
    ]);

    const pJa = assertProblemDetailSchema(jaWeighted, 409, "OUT_OF_STOCK", "weighted ja");
    const pEn = assertProblemDetailSchema(enWeighted, 409, "OUT_OF_STOCK", "weighted en");
    assert.ok(Array.isArray(pJa.suggestedAlternatives) && pJa.suggestedAlternatives.length >= 1);
    assert.ok(Array.isArray(pEn.suggestedAlternatives) && pEn.suggestedAlternatives.length >= 1);
  });

  await it("keeps ProblemDetail.code strictly invariant across vi, en, and ja for 400, 401, 403, and 409", async () => {
    const tqbT4 = await findCounterByCode(client, "TQB-T4");
    const otherStudentCode = generateSyntheticStudentCode("T2INV_B");
    const locales = ["vi", "en", "ja"] as const;

    for (const locale of locales) {
      const [r400, r401, r403, r409] = await Promise.all([
        client.getActiveDesk("bad!", {
          bearerToken: sharedStudent.token,
          headers: { "X-Student-Code": "bad!" },
          locale,
        }),
        client.request("GET", "/api/v1/staff/loans", { locale }),
        client.getLendingStatus(otherStudentCode, {
          bearerToken: sharedStudent.token,
          studentCode: sharedStudent.studentCode,
          locale,
        }),
        client.createHold(
          { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
          { bearerToken: sharedStudent.token, locale },
        ),
      ]);

      assertProblemDetailSchema(r400, 400, "VALIDATION_ERROR", `400 ${locale}`);
      assertProblemDetailSchema(r401, 401, "UNAUTHORIZED_STAFF", `401 ${locale}`);
      assertProblemDetailSchema(r403, 403, "FORBIDDEN_STUDENT_SCOPE", `403 ${locale}`);
      assertProblemDetailSchema(r409, 409, "OUT_OF_STOCK", `409 ${locale}`);
    }
  });

  await it("preserves UTF-8 Vietnamese diacritics and Japanese scripts without replacement characters", async () => {
    const tqbT4 = await findCounterByCode(client, "TQB-T4");

    const [buildings, counters, viErr, jaErr] = await Promise.all([
      client.getBuildings(),
      client.getCounters(),
      client.createHold(
        { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
        { bearerToken: sharedStudent.token, locale: "vi" },
      ),
      client.createHold(
        { counterId: tqbT4.id, studentCode: sharedStudent.studentCode, needExtensionCord: false },
        { bearerToken: sharedStudent.token, locale: "ja" },
      ),
    ]);

    assert.equal(buildings.status, 200);
    assert.equal(counters.status, 200);
    assert.equal(buildings.rawText.includes("\uFFFD"), false);
    assert.equal(counters.rawText.includes("\uFFFD"), false);
    assert.equal(viErr.rawText.includes("\uFFFD"), false);
    assert.equal(jaErr.rawText.includes("\uFFFD"), false);
    assert.ok(buildings.rawText.includes("Thư viện Tạ Quang Bửu"));
    assert.ok(buildings.rawText.includes("講義棟") || buildings.rawText.includes("図書館"));
  });
});
