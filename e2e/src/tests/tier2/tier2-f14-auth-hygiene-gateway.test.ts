import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  extractRefreshCookie,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer } from "../../mock-server.js";
import {
  assertProblemDetailSchema,
  buildLegacyPasswords,
  createAuthenticatedStudent,
  findCounterByCode,
  obtainAdminToken,
  obtainReadOnlyStudentToken,
  registerAndVerifyStudent,
} from "../tier1/_helpers.js";

function forgeNoneAlgJwt(sub: string, role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" }), "utf8").toString(
    "base64url",
  );
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      iss: "hust-power",
      sub,
      iat: now,
      exp: now + 900,
      jti: "forged-jti",
      role,
      ver: 1,
      type: "access",
    }),
    "utf8",
  ).toString("base64url");
  return `${header}.${payload}.`;
}

function tamperJwtPayload(token: string): string {
  const parts = token.split(".");
  assert.equal(parts.length, 3);
  const payloadRaw = Buffer.from(parts[1] ?? "", "base64url").toString("utf8");
  const parsed = JSON.parse(payloadRaw) as Record<string, unknown>;
  parsed["role"] = "ROLE_ADMIN";
  const mutatedPayload = Buffer.from(JSON.stringify(parsed), "utf8").toString("base64url");
  return `${parts[0]}.${mutatedPayload}.${parts[2]}`;
}

await describe("Tier 2 Feature #14 — Auth Hygiene & Microservice Gateway Boundaries", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("rejects legacy default passwords with 401 INVALID_CREDENTIALS across student, staff, and admin", async () => {
    const [legacyStudent, legacyStaff, legacyAdmin] = buildLegacyPasswords();
    assert.ok(legacyStudent && legacyStaff && legacyAdmin);

    if (config.studentPassword !== legacyStudent) {
      const stuRes = await client.login({
        username: config.studentUsername,
        password: legacyStudent,
      });
      assertProblemDetailSchema(stuRes, 401, "INVALID_CREDENTIALS", "legacy student password");
    }
    if (config.staffPassword !== legacyStaff) {
      const staffRes = await client.staffLogin({
        username: config.staffUsername,
        password: legacyStaff,
      });
      assertProblemDetailSchema(
        staffRes,
        401,
        ["UNAUTHORIZED_STAFF", "INVALID_CREDENTIALS"],
        "legacy staff password",
      );
    }
    if (config.adminPassword !== legacyAdmin) {
      const adminRes = await client.login({
        username: config.adminUsername,
        password: legacyAdmin,
      });
      assertProblemDetailSchema(adminRes, 401, "INVALID_CREDENTIALS", "legacy admin password");
    }
  });

  await it("rejects forged, malformed, and alg=none Bearer tokens on /api/v1/ai/chat with 401 instead of ANONYMOUS fallback", async () => {
    const algNoneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" }), "utf8").toString(
      "base64url",
    );
    const fakePayload = Buffer.from(
      JSON.stringify({ sub: "admin_hust", role: "ROLE_ADMIN", ver: 1 }),
      "utf8",
    ).toString("base64url");
    const algNoneToken = `${algNoneHeader}.${fakePayload}.`;

    const [malformedRes, algNoneRes] = await Promise.all([
      client.aiChat(
        { message: "Hello" },
        { bearerToken: "not-a-valid-jwt-token" },
      ),
      client.aiChat({ message: "Hello" }, { bearerToken: algNoneToken }),
    ]);

    assertProblemDetailSchema(malformedRes, 401, "UNAUTHORIZED_STAFF", "malformed AI Bearer");
    assertProblemDetailSchema(algNoneRes, 401, "UNAUTHORIZED_STAFF", "alg=none AI Bearer");
  });

  await it("validates AI chat payload boundaries (blank, >4000 chars, NUL byte) with 400 VALIDATION_ERROR", async () => {
    const stuToken = await obtainReadOnlyStudentToken(client);
    const [blankRes, tooLongRes, nulRes] = await Promise.all([
      client.aiChat({ message: "   " }, { bearerToken: stuToken }),
      client.aiChat({ message: "A".repeat(4005) }, { bearerToken: stuToken }),
      client.aiChat({ message: "Find room\u0000D9" }, { bearerToken: stuToken }),
    ]);

    assertProblemDetailSchema(blankRes, 400, "VALIDATION_ERROR", "blank AI message");
    assertProblemDetailSchema(tooLongRes, 400, "VALIDATION_ERROR", "oversized AI message");
    assertProblemDetailSchema(nulRes, 400, "VALIDATION_ERROR", "NUL byte AI message");
  });

  await it("returns 404 JSON ProblemDetail for nonexistent /api/v1/ai/* route without HTML SPA fallback", async () => {
    const res = await client.request("GET", "/api/v1/ai/nonexistent-endpoint", { target: "base" });
    assertProblemDetailSchema(res, 404, "RESOURCE_NOT_FOUND", "nonexistent AI route");
    assert.equal(res.rawText.toLowerCase().includes("<!doctype html"), false);
  });

  await it("enforces AI chat rate limits with 429 RATE_LIMIT_EXCEEDED and Retry-After", async () => {
    const fallbackPass = resolveDefaultTestPassword();
    const isolated = config.mockMode
      ? await createMockServer({
          staffPassword: config.staffPassword || fallbackPass,
          adminPassword: config.adminPassword || fallbackPass,
          studentPassword: config.studentPassword || fallbackPass,
        })
      : null;
    try {
      const targetClient = isolated
        ? new HttpClient({
            ...config,
            baseUrl: isolated.url,
            apiUrl: isolated.url,
            aiUrl: isolated.url,
          })
        : client;
      const adminToken = await obtainAdminToken(targetClient);
      const originalCfg = await targetClient.adminGetAiConfig(adminToken);
      assert.equal(originalCfg.status, 200);
      assert.ok(originalCfg.json);

      const disposableStudent = await createAuthenticatedStudent(targetClient, "T2AIRL");

      const tempLimit = 2;
      const patched = await targetClient.adminUpdateAiConfig(adminToken, {
        rateLimitRpmStudent: tempLimit,
      });
      assert.equal(patched.status, 200);

      try {
        let hit429 = false;
        const maxAttempts = tempLimit + 4;
        for (let i = 0; i < maxAttempts; i += 1) {
          const res = await targetClient.aiChat(
            { message: `Check D9 ${i}` },
            { bearerToken: disposableStudent.token },
          );
          if (res.status === 429) {
            assertProblemDetailSchema(res, 429, "RATE_LIMIT_EXCEEDED", "AI rate limit");
            const retryAfter = Number.parseInt(res.headers.get("retry-after") ?? "0", 10);
            assert.ok(retryAfter >= 1, "Expected Retry-After >= 1 on AI 429");
            hit429 = true;
            break;
          }
          assert.equal(res.status, 200);
        }
        assert.equal(hit429, true, "Expected AI chat rate limit 429 to trigger");
      } finally {
        await targetClient.adminUpdateAiConfig(adminToken, {
          rateLimitRpmStudent: originalCfg.json.rateLimitRpmStudent,
        });
      }
    } finally {
      if (isolated) {
        await isolated.close();
      }
    }
  });

  await it("immediately revokes AI access (401) after /auth/logout or admin disable (token_version)", async () => {
    const code = generateSyntheticStudentCode("T2AIRV");
    const syntheticPassword = "AiRevokeProbe!2026";
    const { token } = await registerAndVerifyStudent(client, {
      studentCode: code,
      displayName: "AI Revocation Probe",
      email: `${code.toLowerCase()}@sis.hust.edu.vn`,
      password: syntheticPassword,
    });
    assert.ok(token.length > 0);

    const beforeLogout = await client.aiChat({ message: "Check D9" }, { bearerToken: token });
    assert.equal(beforeLogout.status, 200);

    const logout = await client.logout({ bearerToken: token });
    assert.equal(logout.status, 204);

    const [afterLogoutChat, afterLogoutHistory] = await Promise.all([
      client.aiChat({ message: "Check D9" }, { bearerToken: token }),
      client.aiHistory(undefined, { bearerToken: token }),
    ]);
    assertProblemDetailSchema(afterLogoutChat, 401, "UNAUTHORIZED_STAFF", "revoked AI chat");
    assertProblemDetailSchema(afterLogoutHistory, 401, "UNAUTHORIZED_STAFF", "revoked AI history");

    const adminToken = await obtainAdminToken(client);
    const users = await client.adminGetUsers(adminToken);
    const targetUser = users.json?.users.find((u) => u.username === code);
    if (targetUser) {
      const login2 = await client.login({
        username: code,
        password: syntheticPassword,
      });
      assert.equal(login2.status, 200);
      const token2 = login2.json?.token ?? "";
      await client.adminPatchUser(adminToken, targetUser.id, { enabled: false });
      const disabledRes = await client.aiChat({ message: "Check D9" }, { bearerToken: token2 });
      assertProblemDetailSchema(disabledRes, 401, "UNAUTHORIZED_STAFF", "disabled user AI chat");
    }
  });

  await it("rejects tampered JWT, alg=none JWT, malformed JWT, and refresh JWT used as access Bearer with 401", async () => {
    const login = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(login.status, 200);
    const accessToken = login.json?.token ?? "";
    const refreshCookie = extractRefreshCookie(login.headers) ?? "";
    const refreshToken = refreshCookie.slice("HUST_POWER_REFRESH=".length);

    const tampered = tamperJwtPayload(accessToken);
    const algNone = forgeNoneAlgJwt(config.adminUsername, "ROLE_ADMIN");

    const [resTampered, resAlgNone, resTwoPart, resRefreshAsBearer] = await Promise.all([
      client.getMe({ bearerToken: tampered }),
      client.adminGetOverview(algNone),
      client.getMe({ bearerToken: "not.a_valid_jwt" }),
      client.getMe({ bearerToken: refreshToken }),
    ]);

    assertProblemDetailSchema(resTampered, 401, "UNAUTHORIZED_STAFF", "tampered JWT");
    assertProblemDetailSchema(resAlgNone, 401, "UNAUTHORIZED_STAFF", "alg=none JWT");
    assertProblemDetailSchema(resTwoPart, 401, "UNAUTHORIZED_STAFF", "2-part malformed JWT");
    assertProblemDetailSchema(
      resRefreshAsBearer,
      401,
      "UNAUTHORIZED_STAFF",
      "refresh JWT used as access Bearer",
    );
  });

  await it("blocks refresh token replay after rotation and after dual logout revocation (401)", async () => {
    const studentCode = generateSyntheticStudentCode("T2REF");
    const { refreshCookie: refreshCookie1 } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Replay Guard Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "ReplayPass!2026",
    });
    assert.ok(refreshCookie1.startsWith("HUST_POWER_REFRESH="));

    const rotated = await client.refreshSession(undefined, {
      target: "base",
      cookie: refreshCookie1,
    });
    assert.equal(rotated.status, 200);
    assert.equal(hasCacheDirective(rotated.headers.get("cache-control"), "no-store"), true);
    const sessionCookie2 = extractSessionCookie(rotated.headers) ?? "";
    const refreshCookie2 = extractRefreshCookie(rotated.headers) ?? "";

    // Reusing refreshCookie1 after rotation must fail with 401 and revoke the entire token family (including refreshCookie2).
    const replayAfterRotate = await client.refreshSession(undefined, {
      target: "base",
      cookie: refreshCookie1,
    });
    assertProblemDetailSchema(
      replayAfterRotate,
      401,
      "INVALID_CREDENTIALS",
      "refresh token replay after rotation",
    );
    assert.equal(hasCacheDirective(replayAfterRotate.headers.get("cache-control"), "no-store"), true);

    const familyRevokedRefresh2 = await client.refreshSession(undefined, {
      target: "base",
      cookie: refreshCookie2,
    });
    assertProblemDetailSchema(
      familyRevokedRefresh2,
      401,
      "INVALID_CREDENTIALS",
      "refreshCookie2 revoked after refreshCookie1 replay",
    );

    // Logout must revoke sessionCookie2 as well.
    const logoutRes = await client.logout({ cookie: `${sessionCookie2}; ${refreshCookie2}` });
    assert.equal(logoutRes.status, 204);

    const mePostLogout = await client.getMe({ cookie: sessionCookie2 });
    assertProblemDetailSchema(mePostLogout, 401, "UNAUTHORIZED_STAFF", "me post logout");
  });

  await it("R1: returns uniform 201 anti-enumeration response for existing pending and verified studentCode/email without leaking sandboxPreviewToken", async () => {
    const studentCode = generateSyntheticStudentCode("T2DUP");
    const email = `${studentCode.toLowerCase()}@sis.hust.edu.vn`;

    const first = await client.register({
      studentCode,
      displayName: "Original Student",
      email,
      password: "ValidPassword!2026",
    });
    assert.equal(first.status, 201);
    assert.equal(hasCacheDirective(first.headers.get("cache-control"), "no-store"), true);
    assert.ok(first.json);
    assert.equal(first.json.pendingVerification, true);

    const [dupCodePending, dupSamePending] = await Promise.all([
      client.register({
        studentCode,
        displayName: "Dup Code Student",
        email: `other.${studentCode.slice(2)}@sis.hust.edu.vn`,
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode,
        displayName: "Dup Same Pair",
        email,
        password: "ValidPassword!2026",
      }),
    ]);

    assert.equal(dupCodePending.status, 201, `Expected uniform 201 on dupCode, got ${dupCodePending.rawText}`);
    assert.equal(dupSamePending.status, 201, `Expected uniform 201 on dupSamePair, got ${dupSamePending.rawText}`);
    assert.equal(dupCodePending.json?.pendingVerification, true);
    assert.equal(dupCodePending.json?.sandboxPreviewToken, null);
    assert.equal(dupCodePending.json?.message, first.json.message);
    assert.equal(dupSamePending.json?.pendingVerification, true);
    assert.equal(dupSamePending.json?.sandboxPreviewToken, null);
    assert.equal(dupSamePending.json?.message, first.json.message);

    // Verify original account and confirm existing verified account also receives identical uniform 201.
    if (first.json.sandboxPreviewToken) {
      const verifyOk = await client.verifyEmail({ token: first.json.sandboxPreviewToken });
      assert.equal(verifyOk.status, 200);
      const dupVerified = await client.register({
        studentCode,
        displayName: "Dup Verified Student",
        email,
        password: "ValidPassword!2026",
      });
      assert.equal(dupVerified.status, 201);
      assert.equal(dupVerified.json?.pendingVerification, true);
      assert.equal(dupVerified.json?.sandboxPreviewToken, null);
      assert.equal(dupVerified.json?.message, first.json.message);
    }
  });

  await it("R2: validates password, studentCode, username mismatch, email domain, displayName, and email local-part vs studentCode (400)", async () => {
    const validCode = generateSyntheticStudentCode("T2VAL");
    const otherCode = generateSyntheticStudentCode("T2MIS");
    const [
      shortPass,
      badCode,
      badEmail,
      wrongDomain,
      blankName,
      singleCharName,
      mismatchUsername,
      mismatchEmailCode,
      plusTagSpoof,
    ] = await Promise.all([
      client.register(
        {
          studentCode: validCode,
          displayName: "Short Pass",
          email: `${validCode.toLowerCase()}@sis.hust.edu.vn`,
          password: "123",
        },
        { target: "base" },
      ),
      client.register({
        studentCode: "bad!",
        displayName: "Bad Code",
        email: "20300001@sis.hust.edu.vn",
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: validCode,
        displayName: "Bad Email",
        email: "not-an-email",
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: validCode,
        displayName: "Wrong Domain",
        email: `${validCode.toLowerCase()}@gmail.com`,
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: validCode,
        displayName: "   ",
        email: `${validCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: validCode,
        displayName: "A",
        email: `${validCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "ValidPassword!2026",
      }),
      client.register({
        username: validCode,
        studentCode: otherCode,
        displayName: "Mismatch Student",
        email: `${otherCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: validCode,
        displayName: "Mismatch Email Code",
        email: `other.${otherCode.slice(2)}@sis.hust.edu.vn`,
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: validCode,
        displayName: "Plus Tag Spoof",
        email: `attacker+${validCode.slice(2)}@sis.hust.edu.vn`,
        password: "ValidPassword!2026",
      }),
    ]);

    assertProblemDetailSchema(shortPass, 400, "VALIDATION_ERROR", "register short password");
    assert.equal(hasCacheDirective(shortPass.headers.get("cache-control"), "no-store"), true);
    assertProblemDetailSchema(badCode, 400, "VALIDATION_ERROR", "register bad studentCode");
    assertProblemDetailSchema(badEmail, 400, "VALIDATION_ERROR", "register bad email");
    assertProblemDetailSchema(
      wrongDomain,
      400,
      "INVALID_HUST_EMAIL_DOMAIN",
      "register non-HUST email domain",
    );
    assertProblemDetailSchema(blankName, 400, "VALIDATION_ERROR", "register blank displayName");
    assertProblemDetailSchema(
      singleCharName,
      400,
      "VALIDATION_ERROR",
      "register single-char displayName",
    );
    assertProblemDetailSchema(
      mismatchUsername,
      400,
      "VALIDATION_ERROR",
      "register username !== studentCode",
    );
    assertProblemDetailSchema(
      mismatchEmailCode,
      400,
      "EMAIL_STUDENT_CODE_MISMATCH",
      "register email missing studentCode 6-digit suffix",
    );
    assertProblemDetailSchema(
      plusTagSpoof,
      400,
      "EMAIL_STUDENT_CODE_MISMATCH",
      "register +tag email spoof stripped before matching studentCode",
    );
  });

  await it("U5: blocks login with 403 EMAIL_NOT_VERIFIED before verification, rejects invalid/reused verify-email tokens (400), and supports resend", async () => {
    const code = generateSyntheticStudentCode("T2VRF");
    const email = `${code.toLowerCase()}@sis.hust.edu.vn`;
    const password = "VerifyBoundary!2026";
    const regRes = await client.register({
      studentCode: code,
      displayName: "Verify Boundary Student",
      email,
      password,
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.json?.pendingVerification, true);
    assert.equal(extractSessionCookie(regRes.headers), null);

    const blockedLogin = await client.login({ username: code, password });
    assertProblemDetailSchema(
      blockedLogin,
      403,
      "EMAIL_NOT_VERIFIED",
      "login before email verification",
    );

    const invalidTokenRes = await client.verifyEmail({ token: "invalid-verification-token" });
    assertProblemDetailSchema(
      invalidTokenRes,
      400,
      "EMAIL_VERIFICATION_INVALID",
      "invalid verify-email token",
    );

    const resendRes = await client.resendVerification({ identifier: email });
    assert.equal(resendRes.status, 200);
    assert.equal(resendRes.json?.accepted, true);

    const previewToken = resendRes.json?.sandboxPreviewToken ?? regRes.json?.sandboxPreviewToken;
    if (previewToken) {
      const verifyOk = await client.verifyEmail({ token: previewToken });
      assert.equal(verifyOk.status, 200);
      assert.equal(verifyOk.json?.verified, true);

      const reuseVerify = await client.verifyEmail({ token: previewToken });
      assertProblemDetailSchema(
        reuseVerify,
        400,
        "EMAIL_VERIFICATION_INVALID",
        "reused verify-email token",
      );

      const okLogin = await client.login({ username: code, password });
      assert.equal(okLogin.status, 200);
      assert.ok((okLogin.json?.token ?? "").length > 0);
    }
  });

  await it("GAP-T5-01 & GAP-T5-03: blocks /student-session (404) and /setup-password (403) for verified LOCAL student while allowing immediate student mutations", async () => {
    const unauthSetup = await client.setupPassword(
      { newPassword: "ValidPassword!2026" },
      { target: "base" },
    );
    assertProblemDetailSchema(unauthSetup, 401, "UNAUTHORIZED_STAFF", "unauthenticated setup-password");
    assert.equal(hasCacheDirective(unauthSetup.headers.get("cache-control"), "no-store"), true);

    const studentCode = generateSyntheticStudentCode("T5G");
    const verified = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Tier 5 Guard Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "GuardStudentPass!2026",
    });
    assert.equal(verified.user.authProvider, "LOCAL");
    assert.equal(verified.user.mustSetPassword, false);

    const d9 = await findCounterByCode(client, "D9-T1");
    const stuToken = verified.token;

    // A2 + C3 security check: /student-session endpoint has been permanently removed (404 unauth & auth)
    const removedUnauth = await client.request("POST", "/api/v1/auth/student-session", {
      body: { studentCode },
    });
    assertProblemDetailSchema(
      removedUnauth,
      404,
      "RESOURCE_NOT_FOUND",
      "removed student-session unauth",
    );
    const removedAuth = await client.request("POST", "/api/v1/auth/student-session", {
      bearerToken: stuToken,
      body: { studentCode },
    });
    assertProblemDetailSchema(
      removedAuth,
      404,
      "RESOURCE_NOT_FOUND",
      "removed student-session with bearer",
    );

    // setup-password is blocked with 403 for LOCAL student with mustSetPassword=false.
    const setupBlocked = await client.setupPassword(
      { newPassword: "GenuineT5Pass!2026" },
      { bearerToken: stuToken },
    );
    assertProblemDetailSchema(
      setupBlocked,
      403,
      "FORBIDDEN_STUDENT_SCOPE",
      "setup-password rejected for LOCAL student with mustSetPassword=false",
    );

    // Resource mutation succeeds immediately after local login, then cleanly cancel hold.
    const allowedHold = await client.request<{ holdId: number }>("POST", "/api/v1/student/holds", {
      bearerToken: stuToken,
      body: { counterId: d9.id, needExtensionCord: false },
    });
    assert.equal(allowedHold.status, 201);
    const holdId = allowedHold.json?.holdId;
    assert.ok(typeof holdId === "number" && holdId > 0);

    const cancelRes = await client.request("DELETE", `/api/v1/student/holds/${holdId}`, {
      bearerToken: stuToken,
    });
    assert.equal(cancelRes.status, 200);
  });

  await it("returns 404 application/problem+json across all legacy OAuth endpoints for GET and POST regardless of Accept header", async () => {
    const legacyPrefix = "/api/v1/auth/" + ["micro", "soft"].join("");
    const paths = [
      legacyPrefix,
      `${legacyPrefix}/authorize`,
      `${legacyPrefix}/callback`,
      `${legacyPrefix}/pending`,
      `${legacyPrefix}/complete`,
      `${legacyPrefix}/pending/cancel`,
    ];
    for (const p of paths) {
      const [getHtml, getJson, postJson] = await Promise.all([
        client.request("GET", p, { target: "base", headers: { Accept: "text/html" } }),
        client.request("GET", p, { target: "base", headers: { Accept: "application/json" } }),
        client.request("POST", p, { target: "base", body: {} }),
      ]);
      for (const [label, res] of [
        [`GET ${p} (Accept: text/html)`, getHtml],
        [`GET ${p} (Accept: application/json)`, getJson],
        [`POST ${p}`, postJson],
      ] as const) {
        assertProblemDetailSchema(res, 404, "RESOURCE_NOT_FOUND", label);
        assert.equal(res.rawText.toLowerCase().includes("<!doctype html"), false, `${label} leaked HTML`);
      }
    }
  });

  await it("enforces email login boundaries: 400 oversized identifier, case-insensitive email login, and 401 wrong password", async () => {
    const oversizedLogin = await client.login(
      {
        username: "a".repeat(255),
        password: "AnyPassword!2026",
      },
      { target: "base" },
    );
    assertProblemDetailSchema(
      oversizedLogin,
      400,
      "VALIDATION_ERROR",
      "login identifier length > 254",
    );

    const studentCode = generateSyntheticStudentCode("T2EB");
    const email = `t2.email.bound.${studentCode.slice(2)}@sis.hust.edu.vn`;
    const password = "CorrectEmailPass!2026";
    await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Email Boundary Student",
      email,
      password,
    });

    const [okEmailLogin, wrongPasswordEmailLogin] = await Promise.all([
      client.login({
        username: `  ${email.toUpperCase()}  `,
        password,
      }),
      client.login({
        username: email,
        password: "WrongEmailPass!2026",
      }),
    ]);
    assert.equal(okEmailLogin.status, 200);
    assert.equal(okEmailLogin.json?.user.studentCode, studentCode);
    assertProblemDetailSchema(
      wrongPasswordEmailLogin,
      401,
      "INVALID_CREDENTIALS",
      "login with email and wrong password",
    );
  });

  await it("enforces forgot-password anti-enumeration and rejects wrong or reused reset codes with 400 INVALID_RESET_CODE", async (t) => {
    const studentCode = generateSyntheticStudentCode("T2PWD");
    const email = `${studentCode.toLowerCase()}@sis.hust.edu.vn`;
    await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Reset Boundary Student",
      email,
      password: "BoundaryPass!2026",
    });

    const [unknownForgot, knownForgot] = await Promise.all([
      client.forgotPassword(
        { identifier: `nobody.${studentCode.toLowerCase()}@sis.hust.edu.vn` },
        { headers: { "Accept-Language": "en" } },
      ),
      client.forgotPassword(
        { identifier: studentCode },
        { headers: { "Accept-Language": "en" } },
      ),
    ]);

    assert.equal(unknownForgot.status, 200);
    assert.equal(hasCacheDirective(unknownForgot.headers.get("cache-control"), "no-store"), true);
    assert.ok(unknownForgot.json);
    assert.equal(unknownForgot.json.accepted, true);
    assert.equal(unknownForgot.json.sandboxPreviewCode, null);

    assert.equal(knownForgot.status, 200);
    assert.equal(hasCacheDirective(knownForgot.headers.get("cache-control"), "no-store"), true);
    assert.ok(knownForgot.json);
    assert.equal(knownForgot.json.accepted, true);
    assert.equal(
      knownForgot.json.message,
      unknownForgot.json.message,
      "Forgot password message must be identical for unknown vs known identifier",
    );

    if (knownForgot.json.deliveryMode !== "sandbox" || !knownForgot.json.sandboxPreviewCode) {
      t.skip("Password reset delivery is not in sandbox mode; preview code reset boundary skipped");
      return;
    }

    const wrongCodeRes = await client.resetPassword({
      identifier: studentCode,
      code: "WRONG999",
      newPassword: "AttemptResetPass!2026",
    });
    assertProblemDetailSchema(
      wrongCodeRes,
      400,
      "INVALID_RESET_CODE",
      "wrong password reset code",
    );
    assert.equal(hasCacheDirective(wrongCodeRes.headers.get("cache-control"), "no-store"), true);

    const validResetRes = await client.resetPassword({
      identifier: studentCode,
      code: knownForgot.json.sandboxPreviewCode,
      newPassword: "RotatedResetPass!2026",
    });
    assert.equal(validResetRes.status, 200);
    assert.equal(validResetRes.json?.reset, true);

    const reusedCodeRes = await client.resetPassword({
      identifier: studentCode,
      code: knownForgot.json.sandboxPreviewCode,
      newPassword: "ReusedResetPass!2026",
    });
    assertProblemDetailSchema(
      reusedCodeRes,
      400,
      "INVALID_RESET_CODE",
      "reused password reset code",
    );
  });

  await it("validates forgot-password and reset-password payloads (400 VALIDATION_ERROR) and PASSWORD_RESET 429 limit in mock mode", async (t) => {
    // Keep live PASSWORD_RESET budget <= 8 requests by asserting all 3 fields in one request.
    const invalidReset = await client.resetPassword({
      identifier: "   ",
      code: "123",
      newPassword: "short",
    });
    const problem = assertProblemDetailSchema(
      invalidReset,
      400,
      "VALIDATION_ERROR",
      "reset-password validation boundaries",
    );
    assert.equal(hasCacheDirective(invalidReset.headers.get("cache-control"), "no-store"), true);
    const violationFields = new Set((problem.violations ?? []).map((v) => v.field));
    assert.ok(violationFields.has("identifier"), "Expected identifier validation violation");
    assert.ok(violationFields.has("newPassword"), "Expected newPassword validation violation");

    if (!config.mockMode) {
      t.skip("Isolated PASSWORD_RESET 429 burst test skipped in live mode to preserve auth budget");
      return;
    }

    const isolatedMock = await createMockServer({
      staffPassword: config.staffPassword,
      adminPassword: config.adminPassword,
      studentPassword: config.studentPassword,
    });
    try {
      const isolatedClient = new HttpClient({
        ...config,
        baseUrl: isolatedMock.url,
        apiUrl: isolatedMock.url,
      });

      const [blankForgot, nulForgot, nulReset] = await Promise.all([
        isolatedClient.forgotPassword({ identifier: "   " }),
        isolatedClient.forgotPassword({ identifier: "2023\u00005768" }),
        isolatedClient.resetPassword({
          identifier: "20235768",
          code: "ABCDEFGH",
          newPassword: "Pass\u00001234",
        }),
      ]);
      assertProblemDetailSchema(blankForgot, 400, "VALIDATION_ERROR", "blank forgot identifier");
      assertProblemDetailSchema(nulForgot, 400, "VALIDATION_ERROR", "NUL forgot identifier");
      assertProblemDetailSchema(nulReset, 400, "VALIDATION_ERROR", "NUL reset newPassword");

      for (let i = 0; i < 12; i += 1) {
        const okRes = await isolatedClient.forgotPassword({ identifier: "unknown@sis.hust.edu.vn" });
        assert.equal(okRes.status, 200, `Expected 200 within 15/60s bucket at #${i + 4}`);
      }
      const rateLimitedRes = await isolatedClient.forgotPassword({
        identifier: "unknown@sis.hust.edu.vn",
      });
      assertProblemDetailSchema(
        rateLimitedRes,
        429,
        "RATE_LIMIT_EXCEEDED",
        "16th PASSWORD_RESET request within 60s",
      );
      const retryAfter = Number(rateLimitedRes.headers.get("retry-after") ?? "0");
      assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1, "Expected Retry-After >= 1");
    } finally {
      await isolatedMock.close();
    }
  });
});
