import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient } from "../../client.js";
import { loadConfig } from "../../config.js";
import {
  assertNoStackTraceLeak,
  assertProblemDetailSchema,
  assertSecurityHeaders,
  findCounterByCode,
  obtainAdminToken,
  obtainReadOnlyStudentToken,
  obtainSharedStudent,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #01 — Governance & Security Error Boundaries", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("rejects malformed JSON bodies on student-session and holds with 400 ProblemDetail and no stack trace", async () => {
    const { studentCode, token } = await obtainSharedStudent(client, "RO");
    const [sessionRes, holdRes] = await Promise.all([
      client.request("POST", "/api/v1/auth/student-session", {
        body: "{bad-json",
      }),
      client.request("POST", "/api/v1/holds", {
        bearerToken: token,
        studentCode,
        body: "{bad-json",
      }),
    ]);

    assertProblemDetailSchema(sessionRes, 400, "VALIDATION_ERROR", "malformed student-session");
    assertProblemDetailSchema(holdRes, 400, "VALIDATION_ERROR", "malformed holds");
  });

  await it("rejects XSS and SQL injection strings in X-Student-Code and body without reflection or 500", async () => {
    const [roToken, d9] = await Promise.all([
      obtainReadOnlyStudentToken(client),
      findCounterByCode(client, "D9-T1"),
    ]);
    const xssPayload = "<script>alert(1)</script>";
    const sqliPayload = "20225678' OR '1'='1";

    const [activeDeskXss, holdSqli] = await Promise.all([
      client.getActiveDesk(xssPayload, {
        bearerToken: roToken,
        headers: { "X-Student-Code": xssPayload },
      }),
      client.createHold(
        { counterId: d9.id, studentCode: sqliPayload, needExtensionCord: false },
        { bearerToken: roToken, studentCode: sqliPayload },
      ),
    ]);

    const p1 = assertProblemDetailSchema(activeDeskXss, 400, "VALIDATION_ERROR", "XSS active-desk");
    assert.equal((p1.detail ?? "").includes("<script>"), false);

    const p2 = assertProblemDetailSchema(holdSqli, 400, "VALIDATION_ERROR", "SQLi hold");
    assert.ok(Array.isArray(p2.violations) && p2.violations.length >= 1);
    assert.equal((p2.detail ?? "").includes("OR '1'='1"), false);
  });

  await it("emits complete RFC 9457 ProblemDetail fields across 400, 401, 403, 404, and 409 responses", async () => {
    const [studentA, studentB, tqbT4] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
      findCounterByCode(client, "TQB-T4"),
    ]);

    const [r400, r401, r403, r404, r409] = await Promise.all([
      client.createStudentSession("x"),
      client.request("GET", "/api/v1/staff/loans"),
      client.getLendingStatus(studentB.studentCode, {
        bearerToken: studentA.token,
        studentCode: studentA.studentCode,
      }),
      client.getRoomMap("NONEXISTENT-999"),
      client.createHold(
        { counterId: tqbT4.id, studentCode: studentA.studentCode, needExtensionCord: false },
        { bearerToken: studentA.token },
      ),
    ]);

    assertProblemDetailSchema(r400, 400, "VALIDATION_ERROR", "RFC9457 400");
    assertProblemDetailSchema(r401, 401, "UNAUTHORIZED_STAFF", "RFC9457 401");
    assertProblemDetailSchema(r403, 403, "FORBIDDEN_STUDENT_SCOPE", "RFC9457 403");
    assertProblemDetailSchema(r404, 404, "RESOURCE_NOT_FOUND", "RFC9457 404");
    assertProblemDetailSchema(r409, 409, "OUT_OF_STOCK", "RFC9457 409");
  });

  await it("emits RFC 9457 ProblemDetail across Admin API 400, 401, 403, 404, and 409 boundaries", async () => {
    const [adminToken, studentToken] = await Promise.all([
      obtainAdminToken(client),
      obtainReadOnlyStudentToken(client),
    ]);

    const [unauth, forbidden, emptyPatch, missingBuilding, missingReport, openStatusTriage] =
      await Promise.all([
        client.adminGetBuildings(""),
        client.adminGetBuildings(studentToken),
        client.adminPatchBuilding(adminToken, "D9", {}),
        client.adminPatchBuilding(adminToken, "UNKNOWN99", { powerLinkEnabled: false }),
        client.adminTriageReport(adminToken, 999999, { status: "RESOLVED" }),
        client.adminTriageReport(adminToken, 1, { status: "OPEN" }),
      ]);

    assertProblemDetailSchema(unauth, 401, "UNAUTHORIZED_STAFF", "admin unauth");
    assertProblemDetailSchema(forbidden, 403, "FORBIDDEN_STUDENT_SCOPE", "admin forbidden");
    assertProblemDetailSchema(emptyPatch, 400, "VALIDATION_ERROR", "admin empty building patch");
    assertProblemDetailSchema(missingBuilding, 404, "RESOURCE_NOT_FOUND", "admin missing building");
    assertProblemDetailSchema(missingReport, 404, "RESOURCE_NOT_FOUND", "admin missing report");
    assertProblemDetailSchema(openStatusTriage, 400, "VALIDATION_ERROR", "admin triage OPEN");
  });

  await it("returns JSON error without HTML SPA fallback or 500 on nonexistent /api/v1 routes and traversal", async () => {
    const [notFoundApi, traversalApi] = await Promise.all([
      client.request("GET", "/api/v1/nonexistent", { target: "base" }),
      client.request("GET", "/api/v1/rooms/..%2F..%2Fetc/map", { target: "base" }),
    ]);

    assertProblemDetailSchema(notFoundApi, 404, "RESOURCE_NOT_FOUND", "nonexistent /api/v1 route");
    assert.equal(notFoundApi.rawText.includes("<!doctype html>"), false);

    assert.ok(
      [400, 404].includes(traversalApi.status),
      `Expected 400 or 404 on traversal, got ${traversalApi.status}`,
    );
    assert.equal(traversalApi.rawText.includes("<!doctype html>"), false);
    assertNoStackTraceLeak(traversalApi.rawText, "traversal /api/v1");
  });

  await it("preserves OWASP security headers on HTTP 401 and 404 error responses", async () => {
    const [err401, err404] = await Promise.all([
      client.request("GET", "/api/v1/staff/loans", { target: "base" }),
      client.request("GET", "/api/v1/nonexistent", { target: "base" }),
    ]);

    assert.equal(err401.status, 401);
    assertSecurityHeaders(err401.headers, "401 /api/v1/staff/loans");

    assert.equal(err404.status, 404);
    assertSecurityHeaders(err404.headers, "404 /api/v1/nonexistent");
  });
});
