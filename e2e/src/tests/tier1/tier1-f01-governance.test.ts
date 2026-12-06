import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertNoEmoji,
  assertProblemDetailSchema,
  assertSecurityHeaders,
  obtainReadOnlyStudentToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #01 — Rules, Skills & Governance Upgrade", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("enforces zero emoji policy across API JSON payloads and HTML shell", async () => {
    const [buildings, shifts, counters, spa] = await Promise.all([
      client.getBuildings(),
      client.getCurrentShift(),
      client.getCounters(),
      client.getText("/", { target: "base" }),
    ]);

    assert.equal(buildings.status, 200);
    assert.equal(shifts.status, 200);
    assert.equal(counters.status, 200);
    assert.equal(spa.status, 200);

    assertNoEmoji(buildings.rawText, "GET /api/v1/topology/buildings");
    assertNoEmoji(shifts.rawText, "GET /api/v1/shifts/current");
    assertNoEmoji(counters.rawText, "GET /api/v1/counters");
    assertNoEmoji(spa.rawText, "GET /");
  });

  await it("returns RFC 9457 ProblemDetail schema with stable machine code on 404 resource", async () => {
    const res = await client.getRoomMap("NONEXISTENT-999");
    assertProblemDetailSchema(
      res,
      404,
      "RESOURCE_NOT_FOUND",
      "GET /api/v1/rooms/NONEXISTENT-999/map",
    );
  });

  await it("returns RFC 9457 ProblemDetail with violations array on validation error and rejects removed student-session", async () => {
    const [res, removedRes] = await Promise.all([
      client.login({ username: "", password: "" }),
      client.request("POST", "/api/v1/auth/student-session", {
        body: { studentCode: "20235768" },
      }),
    ]);
    const problem = assertProblemDetailSchema(
      res,
      400,
      "VALIDATION_ERROR",
      "POST /api/v1/auth/login",
    );
    assert.ok(Array.isArray(problem.violations), "Expected ProblemDetail.violations array");
    assert.ok(problem.violations.length >= 1, "Expected at least one validation violation");
    const first = problem.violations[0];
    assert.ok(first && first.field.length > 0 && first.message.length > 0);
    assertProblemDetailSchema(
      removedRes,
      404,
      "RESOURCE_NOT_FOUND",
      "POST /api/v1/auth/student-session removed",
    );
  });

  await it("returns RFC 9457 ProblemDetail on /auth/login 401 and /admin/** 401/403 RBAC errors", async () => {
    const studentToken = await obtainReadOnlyStudentToken(client);
    const [badLogin, unauthAdmin, forbiddenAdmin] = await Promise.all([
      client.login({ username: config.adminUsername, password: "wrong-password-e2e" }),
      client.adminGetOverview(""),
      client.adminGetOverview(studentToken),
    ]);

    assertProblemDetailSchema(badLogin, 401, "INVALID_CREDENTIALS", "POST /api/v1/auth/login");
    assertProblemDetailSchema(unauthAdmin, 401, "UNAUTHORIZED_STAFF", "GET /api/v1/admin/overview unauth");
    assertProblemDetailSchema(forbiddenAdmin, 403, "FORBIDDEN_STUDENT_SCOPE", "GET /api/v1/admin/overview student");
  });

  await it("preserves standard OWASP security headers across API responses", async () => {
    const healthBase = await client.getHealth("base");
    assert.equal(healthBase.status, 200);
    assertSecurityHeaders(healthBase.headers, "GET /api/health (base)");

    const buildingsApi = await client.getBuildings();
    assert.equal(buildingsApi.status, 200);
    assertSecurityHeaders(buildingsApi.headers, "GET /api/v1/topology/buildings (api)");
  });

  await it("maintains consistent UTF-8 JSON content-type across all public API endpoints", async () => {
    const responses = await Promise.all([
      client.getHealth("api"),
      client.getCurrentShift(),
      client.getCounters(),
      client.getRooms({ buildingCode: "D9" }),
    ]);

    for (const res of responses) {
      assert.equal(res.status, 200);
      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      assert.ok(
        contentType.includes("application/json"),
        `Expected application/json content-type, got "${contentType}"`,
      );
      assert.ok(res.json !== null, "Expected non-null parsed JSON body");
    }
  });
});
