import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { generateSyntheticStudentCode, hasCacheDirective, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  createAuthenticatedStudent,
  findCounterByCode,
  obtainAdminToken,
  obtainReadOnlyStudentToken,
  obtainSharedStudent,
  obtainStaffToken,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #06 — Security, Input Boundaries, RBAC & Rate Limit", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(loadConfig());
  });

  await it("enforces X-Student-Code regex and length boundaries (5, 6, 20, 21 chars and MSSV)", async () => {
    const adminToken = await obtainAdminToken(client);
    const [len5Num, len5Alpha, len21, len6, len20, mssv] = await Promise.all([
      client.getActiveDesk("12345", { bearerToken: adminToken }),
      client.getActiveDesk("abcde", { bearerToken: adminToken }),
      client.getActiveDesk("S".repeat(21), { bearerToken: adminToken }),
      client.getActiveDesk("AB_123", { bearerToken: adminToken }),
      client.getActiveDesk("S".repeat(20), { bearerToken: adminToken }),
      client.getActiveDesk("20225678", { bearerToken: adminToken }),
    ]);

    assertProblemDetailSchema(len5Num, 400, "VALIDATION_ERROR", "5-char numeric studentCode");
    assertProblemDetailSchema(len5Alpha, 400, "VALIDATION_ERROR", "5-char alpha studentCode");
    assertProblemDetailSchema(len21, 400, "VALIDATION_ERROR", "21-char studentCode");

    assert.ok([200, 204].includes(len6.status), `Expected 200/204 for 6-char AB_123, got ${len6.status}`);
    assert.ok([200, 204].includes(len20.status), `Expected 200/204 for 20-char ID, got ${len20.status}`);
    assert.ok([200, 204].includes(mssv.status), `Expected 200/204 for MSSV 20225678, got ${mssv.status}`);
  });

  await it("validates auth endpoints and blocks privileged accounts on legacy student-session/staff-login", async () => {
    const [
      badStudent,
      blankStaff,
      wrongStaff,
      blankLogin,
      wrongLogin,
      removedSessionOnAdmin,
      removedSessionOnStaff,
      staffLoginOnAdmin,
      adminToken,
    ] = await Promise.all([
      client.request("POST", "/api/v1/auth/student-session", { body: { studentCode: "12345" } }),
      client.staffLogin({ username: "", password: "" }),
      client.staffLogin({ username: "counter_staff", password: "wrong-password-tier2" }),
      client.login({ username: "", password: "" }),
      client.login({ username: config.adminUsername, password: "wrong-password-tier2" }),
      client.request("POST", "/api/v1/auth/student-session", {
        body: { studentCode: config.adminUsername },
      }),
      client.request("POST", "/api/v1/auth/student-session", {
        body: { studentCode: config.staffUsername },
      }),
      client.staffLogin({ username: config.adminUsername, password: config.adminPassword }),
      obtainAdminToken(client),
    ]);

    assertProblemDetailSchema(badStudent, 404, "RESOURCE_NOT_FOUND", "removed student-session unauth");
    const pBlank = assertProblemDetailSchema(blankStaff, 400, "VALIDATION_ERROR", "blank staff-login");
    assert.ok((pBlank.violations?.length ?? 0) >= 2);
    assertProblemDetailSchema(wrongStaff, 401, "UNAUTHORIZED_STAFF", "wrong staff password");
    assert.equal(hasCacheDirective(wrongStaff.headers.get("cache-control"), "no-store"), true);

    assertProblemDetailSchema(blankLogin, 400, "VALIDATION_ERROR", "blank /auth/login");
    assertProblemDetailSchema(wrongLogin, 401, "INVALID_CREDENTIALS", "wrong /auth/login");
    assertProblemDetailSchema(removedSessionOnAdmin, 404, "RESOURCE_NOT_FOUND", "removed student-session unauth");
    assertProblemDetailSchema(removedSessionOnStaff, 404, "RESOURCE_NOT_FOUND", "removed student-session unauth");
    const removedWithAuth = await client.request("POST", "/api/v1/auth/student-session", {
      bearerToken: adminToken,
      body: { studentCode: config.studentUsername },
    });
    assertProblemDetailSchema(removedWithAuth, 404, "RESOURCE_NOT_FOUND", "removed student-session with auth");
    assertProblemDetailSchema(staffLoginOnAdmin, 401, "UNAUTHORIZED_STAFF", "staff-login on admin");
  });

  await it("enforces strict RBAC matrix across unauthenticated (401), STUDENT, STAFF, and ADMIN (403/200)", async () => {
    const [roStudentToken, staffToken, adminToken, d9] = await Promise.all([
      obtainReadOnlyStudentToken(client),
      obtainStaffToken(client),
      obtainAdminToken(client),
      findCounterByCode(client, "D9-T1"),
    ]);
    const student = {
      studentCode: generateSyntheticStudentCode("T2RBAC"),
      token: roStudentToken,
    };

    const [
      unauthMe,
      unauthStudent,
      unauthStaff,
      unauthAdmin,
      invalidBearer,
      studentOnLoans,
      studentOnCheckout,
      studentOnRestock,
      studentOnAdmin,
      staffOnStudent,
      staffOnAdmin,
      adminOnAdmin,
      adminOnStaff,
    ] = await Promise.all([
      client.getMe(),
      client.getStudentActiveDesk(),
      client.request("GET", "/api/v1/staff/loans"),
      client.adminGetOverview(""),
      client.getStaffLoans("invalid-token-value"),
      client.getStaffLoans(student.token),
      client.staffCheckout(student.token, { studentCodeOrQr: student.studentCode, counterId: d9.id }),
      client.staffRestock(student.token, d9.id, { addedBatteries: 0, addedExtensionCords: 0 }),
      client.adminGetUsers(student.token),
      client.getStudentActiveDesk({ bearerToken: staffToken }),
      client.adminGetUsers(staffToken),
      client.adminGetOverview(adminToken),
      client.getStaffLoans(adminToken),
    ]);

    assertProblemDetailSchema(unauthMe, 401, "UNAUTHORIZED_STAFF", "unauth /auth/me");
    assertProblemDetailSchema(unauthStudent, 401, "UNAUTHORIZED_STAFF", "unauth /student/active-desk");
    assertProblemDetailSchema(unauthStaff, 401, "UNAUTHORIZED_STAFF", "unauth /staff/loans");
    assert.equal(hasCacheDirective(unauthStaff.headers.get("cache-control"), "no-store"), true);
    assertProblemDetailSchema(unauthAdmin, 401, "UNAUTHORIZED_STAFF", "unauth /admin/overview");
    assertProblemDetailSchema(invalidBearer, 401, "UNAUTHORIZED_STAFF", "invalid Bearer");

    assertProblemDetailSchema(studentOnLoans, 403, "FORBIDDEN_STUDENT_SCOPE", "student on staff/loans");
    assertProblemDetailSchema(studentOnCheckout, 403, "FORBIDDEN_STUDENT_SCOPE", "student on checkout");
    assertProblemDetailSchema(studentOnRestock, 403, "FORBIDDEN_STUDENT_SCOPE", "student on restock");
    assertProblemDetailSchema(studentOnAdmin, 403, "FORBIDDEN_STUDENT_SCOPE", "student on admin/users");
    assertProblemDetailSchema(staffOnStudent, 403, "FORBIDDEN_STUDENT_SCOPE", "staff on student/active-desk");
    assertProblemDetailSchema(staffOnAdmin, 403, "FORBIDDEN_STUDENT_SCOPE", "staff on admin/users");

    assert.equal(adminOnAdmin.status, 200);
    assert.equal(adminOnStaff.status, 200);
  });

  await it("enforces Admin self-lockout / 0-admin 409 guard and instant token revocation on user disable", async () => {
    const adminToken = await obtainAdminToken(client);
    const usersRes = await client.adminGetUsers(adminToken);
    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.rawText.includes("passwordHash"), false);
    const currentAdmin = usersRes.json?.users.find((u) => u.username === config.adminUsername);
    assert.ok(currentAdmin);

    const [selfDisable, selfDemote] = await Promise.all([
      client.adminPatchUser(adminToken, currentAdmin.id, { enabled: false }),
      client.adminPatchUser(adminToken, currentAdmin.id, { role: "STAFF" }),
    ]);
    assertProblemDetailSchema(selfDisable, 409, "INVALID_STATE_TRANSITION", "admin self-disable");
    assertProblemDetailSchema(selfDemote, 409, "INVALID_STATE_TRANSITION", "admin self-demote");

    const dupCreate = await client.adminCreateUser(adminToken, {
      username: config.adminUsername,
      password: "ValidPassword123",
      role: "ADMIN",
      displayName: "Duplicate Admin",
    });
    assertProblemDetailSchema(dupCreate, 409, "DUPLICATE_USER", "duplicate username");

    const suffix = Date.now().toString(36).slice(-6);
    const tempUsername = `t2_staff_${suffix}`;
    const tempPassword = "TempStaffPass!2026";
    const created = await client.adminCreateUser(adminToken, {
      username: tempUsername,
      password: tempPassword,
      role: "STAFF",
      displayName: "Temp E2E Staff",
      counterCode: "D9-T1",
    });
    assert.equal(created.status, 201);
    assert.equal(created.rawText.includes("passwordHash"), false);
    assert.equal(created.rawText.includes("$2a$"), false);
    const createdUser = created.json;
    assert.ok(createdUser);

    try {
      const tempLogin = await client.login({ username: tempUsername, password: tempPassword });
      assert.equal(tempLogin.status, 200);
      const tempToken = tempLogin.json?.token ?? "";
      assert.equal((await client.getMe({ bearerToken: tempToken })).status, 200);

      const disabled = await client.adminPatchUser(adminToken, createdUser.id, { enabled: false });
      assert.equal(disabled.status, 200);
      assert.equal(disabled.rawText.includes("passwordHash"), false);
      assert.equal(disabled.rawText.includes("$2a$"), false);
      assert.equal(disabled.json?.enabled, false);

      // Token issued before disable must fail immediately on /auth/me and protected endpoints.
      const postDisableMe = await client.getMe({ bearerToken: tempToken });
      assert.equal(postDisableMe.status, 401);
    } finally {
      await client.adminPatchUser(adminToken, createdUser.id, { enabled: false });
    }
  });

  await it("blocks cross-student IDOR via both X-Student-Code and ROLE_STUDENT Bearer token", async () => {
    const tracker = new TestTracker();
    const [studentA, studentB, staffToken, d9] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
      obtainStaffToken(client),
      findCounterByCode(client, "D9-T1"),
    ]);

    try {
      const loanB = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentB.studentCode,
        counterId: d9.id,
        needExtensionCord: false,
      });
      assert.equal(loanB.status, 201);
      assert.ok(loanB.json);
      tracker.trackLoan({ loanId: loanB.json.loanId, counterId: d9.id });

      const [statusViaHeader, statusViaBearer, extendViaBearer] = await Promise.all([
        client.getLendingStatus(studentB.studentCode, {
          bearerToken: studentA.token,
          studentCode: studentA.studentCode,
        }),
        client.request(
          "GET",
          `/api/v1/students/${encodeURIComponent(studentB.studentCode)}/lending-status`,
          { bearerToken: studentA.token },
        ),
        client.request("POST", `/api/v1/loans/${loanB.json.loanId}/extend`, {
          bearerToken: studentA.token,
          body: { studentCode: studentA.studentCode, extendMinutes: 30 },
        }),
      ]);

      assertProblemDetailSchema(statusViaHeader, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR lending-status header");
      assertProblemDetailSchema(statusViaBearer, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR lending-status bearer");
      assertProblemDetailSchema(extendViaBearer, 403, "FORBIDDEN_STUDENT_SCOPE", "IDOR extendLoan bearer");
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("decrements X-RateLimit-Remaining monotonically per authenticated student write bucket", async () => {
    const student = await createAuthenticatedStudent(client, "RLMON");
    const remainingValues: number[] = [];

    for (let i = 0; i < 3; i += 1) {
      const res = await client.extendLoan(
        999999,
        { studentCode: student.studentCode, extendMinutes: 30 },
        { bearerToken: student.token },
      );
      assert.equal(res.status, 404);
      const rawRemaining = res.headers.get("x-ratelimit-remaining");
      assert.ok(rawRemaining !== null, "Expected X-RateLimit-Remaining header");
      const parsed = Number.parseInt(rawRemaining, 10);
      assert.ok(Number.isInteger(parsed) && parsed >= 0);
      remainingValues.push(parsed);
    }

    assert.ok((remainingValues[1] ?? 0) < (remainingValues[0] ?? 0));
    assert.ok((remainingValues[2] ?? 0) < (remainingValues[1] ?? 0));
  });

  await it("triggers isolated 429 RATE_LIMIT_EXCEEDED with Retry-After without blocking other students", async () => {
    const [burstStudent, cleanStudent] = await Promise.all([
      createAuthenticatedStudent(client, "RLBRST"),
      obtainSharedStudent(client, "A2"),
    ]);
    let rateLimitedResult = null;

    for (let attempt = 1; attempt <= 150; attempt += 1) {
      const res = await client.extendLoan(
        999999,
        {
          studentCode: burstStudent.studentCode,
          extendMinutes: 30,
        },
        { bearerToken: burstStudent.token },
      );
      if (res.status === 429) {
        rateLimitedResult = res;
        break;
      }
      assert.equal(res.status, 404, `Unexpected status ${res.status} before 429 on attempt ${attempt}`);
    }

    assert.ok(rateLimitedResult !== null, "Expected 429 RATE_LIMIT_EXCEEDED within 150 requests");
    assertProblemDetailSchema(rateLimitedResult, 429, "RATE_LIMIT_EXCEEDED", "isolated burst 429");
    const retryAfter = Number.parseInt(rateLimitedResult.headers.get("retry-after") ?? "", 10);
    assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1);
    assert.equal(rateLimitedResult.headers.get("x-ratelimit-remaining"), "0");

    // Verify an unauthenticated 401 probe hits WRITE_IP rather than poisoning cleanStudent's WRITE bucket.
    const unauthProbe = await client.extendLoan(999999, {
      studentCode: cleanStudent.studentCode,
      extendMinutes: 30,
    });
    assert.equal(unauthProbe.status, 401);

    const cleanRes = await client.extendLoan(
      999999,
      {
        studentCode: cleanStudent.studentCode,
        extendMinutes: 30,
      },
      { bearerToken: cleanStudent.token },
    );
    assert.equal(cleanRes.status, 404);
  });
});
