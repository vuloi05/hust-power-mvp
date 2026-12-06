import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  extractAllSetCookies,
  extractRefreshCookie,
  extractSessionCookie,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  assertValidJwt,
  createAuthenticatedStudent,
  findAvailableDesk,
  obtainAdminToken,
  obtainReadOnlyStudentToken,
  obtainSharedStudent,
  obtainStaffToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #06 — Backend High-Load, Security, Auth/RBAC & Admin API", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("verifies /api/health and /actuator/health report UP with PostgreSQL engine", async () => {
    const [health, actuator] = await Promise.all([
      client.getHealth("api"),
      client.getActuatorHealth(),
    ]);

    assert.equal(health.status, 200);
    assert.equal(health.json?.status, "UP");
    assert.equal(health.json?.database.status, "UP");
    assert.equal(health.json?.database.engine, "PostgreSQL");
    assert.ok(Number.isFinite(Date.parse(health.json?.timestamp ?? "")));

    assert.equal(actuator.status, 200);
    assert.equal(actuator.json?.status, "UP");
  });

  await it("supports ETag generation and 304 Not Modified on GET endpoints", async () => {
    const buildingsFirst = await client.getBuildings();
    assert.equal(buildingsFirst.status, 200);
    const buildingsEtag = buildingsFirst.headers.get("etag");
    assert.ok(buildingsEtag && buildingsEtag.length > 0);
    const buildings304 = await client.getBuildings({ ifNoneMatch: buildingsEtag });
    assert.equal(buildings304.status, 304);
    assert.equal(buildings304.rawText.length, 0);

    const countersFirst = await client.getCounters();
    assert.equal(countersFirst.status, 200);
    const countersEtag = countersFirst.headers.get("etag");
    assert.ok(countersEtag && countersEtag.length > 0);
    const counters304 = await client.getCounters(undefined, { ifNoneMatch: countersEtag });
    assert.equal(counters304.status, 304);

    const roomsFirst = await client.getRooms({ buildingCode: "D9" });
    assert.equal(roomsFirst.status, 200);
    const roomsEtag = roomsFirst.headers.get("etag");
    assert.ok(roomsEtag && roomsEtag.length > 0);
    const rooms304 = await client.getRooms({ buildingCode: "D9" }, { ifNoneMatch: roomsEtag });
    assert.equal(rooms304.status, 304);
  });

  await it("supports gzip response compression and emits X-RateLimit-Remaining on mutations", async () => {
    const [buildings, student, { desk }, adminToken] = await Promise.all([
      client.getBuildings({ acceptGzip: true }),
      obtainSharedStudent(client, "A2"),
      findAvailableDesk(client, "D9-306"),
      obtainAdminToken(client),
    ]);
    assert.equal(buildings.status, 200);
    assert.equal(buildings.headers.get("content-encoding"), "gzip");

    const existingReportsRes = await client.adminGetReports(adminToken, "OPEN");
    const existingReportIds = new Set(
      (existingReportsRes.json?.reports ?? []).map((item) => item.id),
    );

    try {
      const report = await client.reportDesk(
        desk.id,
        { studentCode: student.studentCode, reportedStatus: "AVAILABLE" },
        { bearerToken: student.token },
      );
      assert.equal(report.status, 200);
      const remainingRaw = report.headers.get("x-ratelimit-remaining");
      assert.ok(remainingRaw !== null);
      const remaining = Number.parseInt(remainingRaw, 10);
      assert.ok(Number.isInteger(remaining) && remaining >= 0);
    } finally {
      const afterReportsRes = await client.adminGetReports(adminToken, "OPEN");
      const createdReports = (afterReportsRes.json?.reports ?? []).filter(
        (item) =>
          !existingReportIds.has(item.id) &&
          item.deskId === desk.id &&
          item.studentCode === student.studentCode,
      );
      for (const created of createdReports) {
        const triageRes = await client.adminTriageReport(adminToken, created.id, {
          status: "RESOLVED",
          deskStatusAction: "KEEP",
          resolutionNote: "E2E automated report cleanup",
        });
        assert.equal(triageRes.status, 200);
      }
    }
  });

  await it("issues JWT Bearer token via student registration and rejects removed student-session endpoint", async () => {
    const [{ studentCode, token }, removedUnauth, adminToken] = await Promise.all([
      createAuthenticatedStudent(client, "T1STD"),
      client.request("POST", "/api/v1/auth/student-session", {
        body: { studentCode: "20235768" },
      }),
      obtainAdminToken(client),
    ]);
    assert.equal(studentCode.length >= 6, true);
    assertValidJwt(token, "access", "ROLE_STUDENT");
    assertProblemDetailSchema(
      removedUnauth,
      404,
      "RESOURCE_NOT_FOUND",
      "removed student-session unauth",
    );

    const removedAuth = await client.request("POST", "/api/v1/auth/student-session", {
      bearerToken: adminToken,
      body: { studentCode: "20235768" },
    });
    assertProblemDetailSchema(
      removedAuth,
      404,
      "RESOURCE_NOT_FOUND",
      "removed student-session authenticated",
    );

    const statusRes = await client.getStudentLendingStatus({ bearerToken: token });
    assert.equal(statusRes.status, 200);
  });

  await it("issues ROLE_STAFF Bearer token with no-store cache header and allows staff endpoints", async () => {
    const login = await client.staffLogin();
    assert.equal(login.status, 200);
    assert.equal(hasCacheDirective(login.headers.get("cache-control"), "no-store"), true);
    assert.equal(login.json?.role, "ROLE_STAFF");

    const token = login.json?.token || (await obtainStaffToken(client));
    const staffLoans = await client.getStaffLoans(token);
    assert.equal(staffLoans.status, 200);
    assert.equal(hasCacheDirective(staffLoans.headers.get("cache-control"), "no-store"), true);
    assert.ok(Array.isArray(staffLoans.json));
  });

  await it("supports unified /auth/login cookie + Bearer session, /auth/me, and /auth/logout revocation", async () => {
    const loginRes = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(loginRes.status, 200);
    assert.equal(hasCacheDirective(loginRes.headers.get("cache-control"), "no-store"), true);
    assert.equal(loginRes.json?.user.role, "STUDENT");
    assert.equal(loginRes.json?.user.studentCode, config.studentUsername);
    assertValidJwt(loginRes.json?.token ?? "", "access", "ROLE_STUDENT");
    const cookie = extractSessionCookie(loginRes.headers);
    assert.ok(cookie && cookie.startsWith("HUST_POWER_SESSION="));
    const refreshCookie = extractRefreshCookie(loginRes.headers);
    assert.ok(refreshCookie && refreshCookie.startsWith("HUST_POWER_REFRESH="));
    const setCookieAll = extractAllSetCookies(loginRes.headers).join("\n").toLowerCase();
    assert.ok(setCookieAll.includes("httponly"));
    assert.ok(setCookieAll.includes("samesite=lax"));
    assert.ok(setCookieAll.includes("path=/api/v1/auth"));

    const [meViaCookie, meViaBearer] = await Promise.all([
      client.getMe({ cookie }),
      client.getMe({ bearerToken: loginRes.json?.token ?? "" }),
    ]);
    assert.equal(meViaCookie.status, 200);
    assert.equal(meViaBearer.status, 200);
    assert.equal(meViaCookie.json?.user.username, config.studentUsername);

    const logoutRes = await client.logout({ cookie });
    assert.equal(logoutRes.status, 204);
    assert.equal(hasCacheDirective(logoutRes.headers.get("cache-control"), "no-store"), true);

    const postLogoutMe = await client.getMe({ bearerToken: loginRes.json?.token ?? "" });
    assert.equal(postLogoutMe.status, 401);
  });

  await it("exposes Admin Console read endpoints (/overview, /buildings, /users, /reports) to ROLE_ADMIN only", async () => {
    const [adminToken, staffToken, studentToken] = await Promise.all([
      obtainAdminToken(client),
      obtainStaffToken(client),
      obtainReadOnlyStudentToken(client),
    ]);

    const [overview, buildings, users, reports] = await Promise.all([
      client.adminGetOverview(adminToken),
      client.adminGetBuildings(adminToken),
      client.adminGetUsers(adminToken),
      client.adminGetReports(adminToken),
    ]);

    assert.equal(overview.status, 200);
    assert.equal(overview.json?.totalBuildings, 14);
    assert.equal(overview.json?.counters.length, 5);

    assert.equal(buildings.status, 200);
    assert.equal(buildings.json?.buildings.length, 14);

    assert.equal(users.status, 200);
    assert.ok((users.json?.users.length ?? 0) >= 4);
    assert.equal(users.rawText.includes("passwordHash"), false);

    assert.equal(reports.status, 200);
    assert.ok(Array.isArray(reports.json?.reports));

    const [staffDenied, studentDenied] = await Promise.all([
      client.adminGetOverview(staffToken),
      client.adminGetOverview(studentToken),
    ]);
    assert.equal(staffDenied.status, 403);
    assert.equal(studentDenied.status, 403);
  });
});
