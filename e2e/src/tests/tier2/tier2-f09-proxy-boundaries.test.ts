import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { extractSessionCookie, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  findCounterByCode,
  obtainSharedStudent,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #09 — Reverse-Proxy Error Forwarding & Payload Validation Boundaries", async () => {
  let config: E2EConfig;
  let client: HttpClient;
  let sharedStudent: { studentCode: string; token: string };

  before(async () => {
    config = loadConfig();
    client = new HttpClient(config);
    sharedStudent = await obtainSharedStudent(client, "RO");
  });

  await it("returns 404 JSON ProblemDetail (not HTML) via baseUrl proxy for nonexistent API paths", async () => {
    const res = await client.request("GET", "/api/v1/rooms/NONEXISTENT-999/map", { target: "base" });
    assertProblemDetailSchema(res, 404, "RESOURCE_NOT_FOUND", "proxy 404 room");
    assert.equal(res.rawText.includes("<!doctype html>"), false);
  });

  await it("forwards truncated JSON body through baseUrl proxy returning 400 ProblemDetail without leaks", async () => {
    const res = await client.request("POST", "/api/v1/holds", {
      target: "base",
      bearerToken: sharedStudent.token,
      studentCode: sharedStudent.studentCode,
      body: "{truncated",
    });
    assertProblemDetailSchema(res, 400, "VALIDATION_ERROR", "proxy truncated JSON");
  });

  await it("rejects wrong JSON field types (string counterId / extendMinutes) with 400 VALIDATION_ERROR", async () => {
    const { studentCode, token } = sharedStudent;
    const [badHold, badExtend] = await Promise.all([
      client.request("POST", "/api/v1/holds", {
        target: "base",
        bearerToken: token,
        studentCode,
        body: { counterId: "abc", studentCode, needExtensionCord: false },
      }),
      client.request("POST", "/api/v1/loans/1/extend", {
        target: "base",
        bearerToken: token,
        studentCode,
        body: { studentCode, extendMinutes: "thirty" },
      }),
    ]);

    assertProblemDetailSchema(badHold, 400, "VALIDATION_ERROR", "string counterId");
    assertProblemDetailSchema(badExtend, 400, "VALIDATION_ERROR", "string extendMinutes");
  });

  await it("rejects empty body or JSON array payload on object POST endpoints with 400", async () => {
    const { studentCode, token } = sharedStudent;
    const [emptySession, arrayHold, arrayCheckIn] = await Promise.all([
      client.request("POST", "/api/v1/auth/student-session", {
        target: "base",
        headers: { "Content-Type": "application/json" },
        body: "",
      }),
      client.request("POST", "/api/v1/holds", {
        target: "base",
        bearerToken: token,
        studentCode,
        body: [],
      }),
      client.request("POST", "/api/v1/desks/1/check-in", {
        target: "base",
        bearerToken: token,
        studentCode,
        body: [],
      }),
    ]);

    assertProblemDetailSchema(emptySession, 400, "VALIDATION_ERROR", "empty student-session");
    assertProblemDetailSchema(arrayHold, 400, "VALIDATION_ERROR", "array holds");
    assertProblemDetailSchema(arrayCheckIn, 400, "VALIDATION_ERROR", "array check-in");
  });

  await it("forwards Auth cookie/Bearer and Admin API responses cleanly through baseUrl proxy", async () => {
    const login = await client.login(
      { username: config.adminUsername, password: config.adminPassword },
      { target: "base" },
    );
    assert.equal(login.status, 200);
    const cookie = extractSessionCookie(login.headers);
    assert.ok(cookie);

    const adminOverview = await client.adminGetOverview("", { target: "base", cookie });
    assert.equal(adminOverview.status, 200);
    assert.equal(adminOverview.json?.totalBuildings, 14);
  });

  await it("preserves X-Student-Code, Accept-Language, and 409 suggestedAlternatives across baseUrl proxy", async () => {
    const tqbT4 = await findCounterByCode(client, "TQB-T4");
    const { studentCode, token } = sharedStudent;

    for (const locale of ["vi", "en", "ja"] as const) {
      const res = await client.createHold(
        { counterId: tqbT4.id, studentCode, needExtensionCord: false },
        { target: "base", bearerToken: token, locale },
      );
      const problem = assertProblemDetailSchema(res, 409, "OUT_OF_STOCK", `proxy 409 ${locale}`);
      assert.ok(Array.isArray(problem.suggestedAlternatives) && problem.suggestedAlternatives.length >= 1);
      assert.equal(problem.suggestedAlternatives[0]?.counterCode, "TQB-T3");
    }
  });
});
