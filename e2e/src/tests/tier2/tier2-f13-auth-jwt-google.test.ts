import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  extractRefreshCookie,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { createMockServer } from "../../mock-server.js";
import { assertProblemDetailSchema, findCounterByCode, obtainAdminToken, obtainStaffToken } from "../tier1/_helpers.js";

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

await describe("Tier 2 Feature #13 — JWT Integrity, Refresh Replay, Registration & Google/Setup-Password Boundaries", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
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
    const reg = await client.register({
      studentCode,
      displayName: "Replay Guard Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "ReplayPass!2026",
    });
    assert.equal(reg.status, 201);
    const refreshCookie1 = extractRefreshCookie(reg.headers) ?? "";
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

  await it("rejects duplicate username, studentCode, and email on /api/v1/auth/register with 409 DUPLICATE_USER", async () => {
    const studentCode = generateSyntheticStudentCode("T2DUP");
    const email = `${studentCode.toLowerCase()}@sis.hust.edu.vn`;

    const first = await client.register({
      studentCode,
      displayName: "Original Student",
      email,
      password: "ValidPassword!2026",
    });
    assert.equal(first.status, 201);

    const [dupCode, dupEmail] = await Promise.all([
      client.register({
        studentCode,
        displayName: "Dup Code Student",
        email: `other.${email}`,
        password: "ValidPassword!2026",
      }),
      client.register({
        studentCode: generateSyntheticStudentCode("T2D2"),
        displayName: "Dup Email Student",
        email,
        password: "ValidPassword!2026",
      }),
    ]);

    assertProblemDetailSchema(dupCode, 409, "DUPLICATE_USER", "duplicate studentCode");
    assertProblemDetailSchema(dupEmail, 409, "DUPLICATE_USER", "duplicate email");
  });

  await it("validates password length, studentCode, username mismatch, email, and displayName on /api/v1/auth/register (400)", async () => {
    const validCode = generateSyntheticStudentCode("T2VAL");
    const otherCode = generateSyntheticStudentCode("T2MIS");
    const [shortPass, badCode, badEmail, blankName, singleCharName, mismatchUsername] =
      await Promise.all([
        client.register(
          {
            studentCode: validCode,
            displayName: "Short Pass",
            password: "123",
          },
          { target: "base" },
        ),
        client.register({
          studentCode: "bad!",
          displayName: "Bad Code",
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
          displayName: "   ",
          password: "ValidPassword!2026",
        }),
        client.register({
          studentCode: validCode,
          displayName: "A",
          password: "ValidPassword!2026",
        }),
        client.register({
          username: validCode,
          studentCode: otherCode,
          displayName: "Mismatch Student",
          password: "ValidPassword!2026",
        }),
      ]);

    assertProblemDetailSchema(shortPass, 400, "VALIDATION_ERROR", "register short password");
    assert.equal(hasCacheDirective(shortPass.headers.get("cache-control"), "no-store"), true);
    assertProblemDetailSchema(badCode, 400, "VALIDATION_ERROR", "register bad studentCode");
    assertProblemDetailSchema(badEmail, 400, "VALIDATION_ERROR", "register bad email");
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
  });

  await it("rejects invalid Google sandbox payloads (400), blocks staff/admin escalation (403), and handles OAuth authorize safely", async () => {
    const [emptyGoogle, badEmailGoogle, authorizeRes, providersRes] = await Promise.all([
      client.googleAuth({}, { target: "base" }),
      client.googleAuth({ sandboxEmail: "invalid-email" }),
      client.googleAuthorize(),
      client.getAuthProviders(),
    ]);

    assert.equal(hasCacheDirective(emptyGoogle.headers.get("cache-control"), "no-store"), true);

    if (providersRes.json?.googleMode === "oauth2") {
      assertProblemDetailSchema(emptyGoogle, 403, "FORBIDDEN_STUDENT_SCOPE", "empty googleAuth in oauth2 mode");
      assertProblemDetailSchema(
        badEmailGoogle,
        400,
        "VALIDATION_ERROR",
        "invalid sandboxEmail syntax in oauth2 mode",
      );
      const validSandboxBlocked = await client.googleAuth(
        { sandboxEmail: "sandbox.blocked@sis.hust.edu.vn" },
        { target: "base" },
      );
      assertProblemDetailSchema(
        validSandboxBlocked,
        403,
        "FORBIDDEN_STUDENT_SCOPE",
        "valid sandboxEmail blocked in oauth2 mode",
      );
      const idTokenNul = await client.googleAuth({ idToken: "bad\u0000token" }, { target: "base" });
      assertProblemDetailSchema(idTokenNul, 400, "VALIDATION_ERROR", "NUL idToken in oauth2 mode");

      assert.equal(authorizeRes.status, 302, `Expected 302 on /api/v1/auth/google/authorize, got ${authorizeRes.status}`);
      const loc = authorizeRes.headers.get("location") ?? "";
      assert.ok(loc.startsWith("https://accounts.google.com/o/oauth2/v2/auth"), `Unexpected OAuth2 redirect: ${loc}`);
      assert.ok(loc.includes("client_id="), "Missing client_id in OAuth2 authorize URL");
      assert.ok(loc.includes("redirect_uri="), "Missing redirect_uri in OAuth2 authorize URL");
      assert.ok(loc.includes("state="), "Missing state in OAuth2 authorize URL");
      assert.ok(loc.includes("nonce="), "Missing nonce in OAuth2 authorize URL");
      const setCookies = authorizeRes.headers.getSetCookie?.() ?? [authorizeRes.headers.get("set-cookie") ?? ""];
      assert.ok(
        setCookies.some((c) => c.includes("HUST_POWER_OAUTH_STATE=")),
        "Expected HUST_POWER_OAUTH_STATE cookie on OAuth2 authorize",
      );

      const callbackRes = await client.request<never>("GET", "/api/v1/auth/google/callback", {
        target: "base",
        redirect: "manual",
      });
      assert.equal(callbackRes.status, 302);
      const cbLoc = callbackRes.headers.get("location") ?? "";
      assert.ok(cbLoc.includes("/login?oauth=error&reason=oauth_failed"), `Unexpected callback redirect: ${cbLoc}`);
      return;
    }

    assertProblemDetailSchema(emptyGoogle, 400, "VALIDATION_ERROR", "empty googleAuth payload");
    assertProblemDetailSchema(
      badEmailGoogle,
      400,
      "VALIDATION_ERROR",
      "invalid sandboxEmail googleAuth",
    );
    assert.ok(
      [302, 403].includes(authorizeRes.status),
      `Unexpected status ${authorizeRes.status} on GET /api/v1/auth/google/authorize`,
    );
    if (authorizeRes.status === 403) {
      assertProblemDetailSchema(
        authorizeRes,
        403,
        "FORBIDDEN_STUDENT_SCOPE",
        "google authorize in non-oauth2 mode",
      );
    }

    if (providersRes.json?.googleMode === "sandbox") {
      const [adminToken, staffToken] = await Promise.all([
        obtainAdminToken(client),
        obtainStaffToken(client),
      ]);
      const [adminMe, staffMe] = await Promise.all([
        client.getMe({ bearerToken: adminToken }),
        client.getMe({ bearerToken: staffToken }),
      ]);
      assert.equal(adminMe.status, 200);
      assert.equal(staffMe.status, 200);
      const adminEmail = adminMe.json?.user.email ?? "";
      const staffEmail = staffMe.json?.user.email ?? "";
      assert.ok(adminEmail.length > 0 && staffEmail.length > 0);

      const [adminEsc, staffEsc] = await Promise.all([
        client.googleAuth({
          sandboxEmail: adminEmail,
          sandboxName: "Escalation Admin",
          sandboxSub: "sbx-esc-admin",
        }),
        client.googleAuth({
          sandboxEmail: staffEmail,
          sandboxName: "Escalation Staff",
          sandboxSub: "sbx-esc-staff",
        }),
      ]);
      assertProblemDetailSchema(
        adminEsc,
        403,
        "FORBIDDEN_STUDENT_SCOPE",
        "Google sandbox rejects ADMIN email",
      );
      assertProblemDetailSchema(
        staffEsc,
        403,
        "FORBIDDEN_STUDENT_SCOPE",
        "Google sandbox rejects STAFF email",
      );
    }
  });

  await it("enforces auth, 8-char length, and tokenVersion revocation on /api/v1/auth/setup-password", async (t) => {
    const unauth = await client.setupPassword(
      { newPassword: "ValidPassword!2026" },
      { target: "base" },
    );
    assertProblemDetailSchema(unauth, 401, "UNAUTHORIZED_STAFF", "unauthenticated setup-password");
    assert.equal(hasCacheDirective(unauth.headers.get("cache-control"), "no-store"), true);

    const providersRes = await client.getAuthProviders();
    if (providersRes.json?.googleMode !== "sandbox") {
      const blockedSandbox = await client.googleAuth({
        sandboxEmail: "blocked.oauth2.probe@sis.hust.edu.vn",
        sandboxName: "Blocked Sandbox Probe",
        sandboxSub: "sbx-blocked",
      });
      assertProblemDetailSchema(
        blockedSandbox,
        403,
        "FORBIDDEN_STUDENT_SCOPE",
        "sandbox login blocked outside sandbox mode",
      );
      const localLogin = await client.login({
        username: config.studentUsername,
        password: config.studentPassword,
      });
      assert.equal(localLogin.status, 200);
      const localSetup = await client.setupPassword(
        { newPassword: "LocalCantSetup!2026" },
        { bearerToken: localLogin.json?.token ?? "" },
      );
      assertProblemDetailSchema(
        localSetup,
        403,
        "FORBIDDEN_STUDENT_SCOPE",
        "LOCAL student blocked from setup-password",
      );
      t.skip(`Google provider is in ${providersRes.json?.googleMode ?? "unknown"} mode; sandbox setup-password boundary skipped`);
      return;
    }

    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const googleRes = await client.googleAuth({
      sandboxEmail: `setup.bound.${suffix}@sis.hust.edu.vn`,
      sandboxName: "Setup Boundary",
      sandboxSub: `sbx-bound-${suffix}`,
    });
    assert.equal(googleRes.status, 200);
    const oldToken = googleRes.json?.token ?? "";

    const tooShort = await client.setupPassword(
      { newPassword: "short" },
      { bearerToken: oldToken },
    );
    assertProblemDetailSchema(tooShort, 400, "VALIDATION_ERROR", "short newPassword");

    const validSetup = await client.setupPassword(
      { newPassword: "StrongNewPassword!2026" },
      { bearerToken: oldToken },
    );
    assert.equal(validSetup.status, 200);
    assert.equal(validSetup.json?.user.mustSetPassword, false);

    // Pre-setup token must be invalidated when tokenVersion increments.
    const oldTokenCheck = await client.getMe({ bearerToken: oldToken });
    assertProblemDetailSchema(
      oldTokenCheck,
      401,
      "UNAUTHORIZED_STAFF",
      "old token invalidated after setup-password",
    );

    const newTokenCheck = await client.getMe({ bearerToken: validSetup.json?.token ?? "" });
    assert.equal(newTokenCheck.status, 200);
  });

  await it("verifies OAuth2 redirect, callback error redirect, and sandbox rejection when googleMode is oauth2", async (t) => {
    if (!config.mockMode) {
      t.skip("Mock-only synthetic OAuth2 server boundary test skipped in live mode");
      return;
    }
    const oauthMock = await createMockServer({
      staffPassword: config.staffPassword,
      adminPassword: config.adminPassword,
      studentPassword: config.studentPassword,
      googleMode: "oauth2",
    });
    try {
      const oauthClient = new HttpClient({
        ...config,
        baseUrl: oauthMock.url,
        apiUrl: oauthMock.url,
      });
      const [providers, authorize, callback, sandboxAttempt, idTokenNul] = await Promise.all([
        oauthClient.getAuthProviders({ target: "base" }),
        oauthClient.googleAuthorize({ target: "base" }),
        oauthClient.request<never>("GET", "/api/v1/auth/google/callback", {
          target: "base",
          redirect: "manual",
        }),
        oauthClient.googleAuth({ sandboxEmail: "test@sis.hust.edu.vn" }, { target: "base" }),
        oauthClient.googleAuth({ idToken: "bad\u0000token" }, { target: "base" }),
      ]);
      assert.equal(providers.status, 200);
      assert.equal(providers.json?.googleEnabled, true);
      assert.equal(providers.json?.googleMode, "oauth2");
      assert.equal(authorize.status, 302);
      assert.ok((authorize.headers.get("location") ?? "").startsWith("https://accounts.google.com/o/oauth2/v2/auth"));
      assert.equal(callback.status, 302);
      assert.ok((callback.headers.get("location") ?? "").includes("/login?oauth=error&reason=oauth_failed"));
      assertProblemDetailSchema(sandboxAttempt, 403, "FORBIDDEN_STUDENT_SCOPE", "mock oauth2 blocks sandbox");
      assertProblemDetailSchema(idTokenNul, 400, "VALIDATION_ERROR", "mock oauth2 rejects NUL idToken");
    } finally {
      await oauthMock.close();
    }
  });

  await it("GAP-T5-01 & GAP-T5-03: blocks /student-session and repeat calls on /setup-password and guards resource mutations before setup-password", async (t) => {
    const providers = await client.getAuthProviders();
    if (!providers.json?.googleEnabled || providers.json.googleMode !== "sandbox") {
      t.skip(`Google provider is in ${providers.json?.googleMode ?? "unknown"} mode; sandbox guard test skipped`);
      return;
    }
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const googleRes = await client.googleAuth({
      sandboxEmail: `t5.guard.${suffix}@sis.hust.edu.vn`,
      sandboxName: "Tier 5 Guard Student",
      sandboxSub: `sbx-t5-${suffix}`,
    });
    assert.equal(googleRes.status, 200);
    const d9 = await findCounterByCode(client, "D9-T1");
    const googleUser = googleRes.json?.user.username ?? "";
    const preSetupToken = googleRes.json?.token ?? "";
    assert.equal(googleRes.json?.user.mustSetPassword, true);

    // A2 + C3 security check: /student-session endpoint has been permanently removed (404 unauth & auth)
    const removedUnauth = await client.request("POST", "/api/v1/auth/student-session", {
      body: { studentCode: googleUser },
    });
    assertProblemDetailSchema(
      removedUnauth,
      404,
      "RESOURCE_NOT_FOUND",
      "removed student-session unauth",
    );
    const removedAuth = await client.request("POST", "/api/v1/auth/student-session", {
      bearerToken: preSetupToken,
      body: { studentCode: googleUser },
    });
    assertProblemDetailSchema(
      removedAuth,
      404,
      "RESOURCE_NOT_FOUND",
      "removed student-session with bearer",
    );

    // Resource mutation blocked with 403 while mustSetPassword=true
    const blockedHold = await client.request("POST", "/api/v1/student/holds", {
      bearerToken: preSetupToken,
      body: { counterId: d9.id, needExtensionCord: false },
    });
    assertProblemDetailSchema(
      blockedHold,
      403,
      "FORBIDDEN_STUDENT_SCOPE",
      "student mutation blocked while mustSetPassword=true",
    );

    // Genuine Google token completes /setup-password once
    const setupRes = await client.setupPassword(
      { newPassword: "GenuineT5Pass!2026" },
      { bearerToken: preSetupToken },
    );
    assert.equal(setupRes.status, 200);
    const postSetupToken = setupRes.json?.token ?? "";
    assert.equal(setupRes.json?.user.mustSetPassword, false);

    // Repeat /setup-password call must be rejected with 403
    const repeatSetup = await client.setupPassword(
      { newPassword: "AnotherT5Pass!2026" },
      { bearerToken: postSetupToken },
    );
    assertProblemDetailSchema(
      repeatSetup,
      403,
      "FORBIDDEN_STUDENT_SCOPE",
      "repeat /setup-password rejected",
    );

    // Resource mutation succeeds once setup-password is complete, then cleanly cancel hold
    const allowedHold = await client.request<{ holdId: number }>("POST", "/api/v1/student/holds", {
      bearerToken: postSetupToken,
      body: { counterId: d9.id, needExtensionCord: false },
    });
    assert.equal(allowedHold.status, 201);
    const holdId = allowedHold.json?.holdId;
    assert.ok(typeof holdId === "number" && holdId > 0);

    const cancelRes = await client.request("DELETE", `/api/v1/student/holds/${holdId}`, {
      bearerToken: postSetupToken,
    });
    assert.equal(cancelRes.status, 200);
  });

  await it("enforces email login boundaries: 401 before setup-password, 401 wrong password, and 400 oversized identifier", async (t) => {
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

    const providers = await client.getAuthProviders();
    if (providers.json?.googleMode !== "sandbox") {
      t.skip(`Google provider is in ${providers.json?.googleMode ?? "unknown"} mode; email login boundary test skipped`);
      return;
    }

    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const sandboxEmail = `t2.email.bound.${suffix}@sis.hust.edu.vn`;
    const googleRes = await client.googleAuth({
      sandboxEmail,
      sandboxName: "Email Boundary Student",
      sandboxSub: `sbx-eb-${suffix}`,
    });
    assert.equal(googleRes.status, 200);
    const preSetupToken = googleRes.json?.token ?? "";

    const beforeSetupLogin = await client.login({
      username: sandboxEmail,
      password: "AnyPassword!2026",
    });
    assertProblemDetailSchema(
      beforeSetupLogin,
      401,
      "INVALID_CREDENTIALS",
      "login with Google email before setup-password",
    );

    const setupRes = await client.setupPassword(
      { newPassword: "CorrectEmailPass!2026" },
      { bearerToken: preSetupToken },
    );
    assert.equal(setupRes.status, 200);

    const wrongPasswordEmailLogin = await client.login({
      username: sandboxEmail,
      password: "WrongEmailPass!2026",
    });
    assertProblemDetailSchema(
      wrongPasswordEmailLogin,
      401,
      "INVALID_CREDENTIALS",
      "login with Google email and wrong password",
    );
  });

  await it("enforces forgot-password anti-enumeration and rejects wrong or reused reset codes with 400 INVALID_RESET_CODE", async (t) => {
    const studentCode = generateSyntheticStudentCode("T2PWD");
    const email = `${studentCode.toLowerCase()}@sis.hust.edu.vn`;
    const regRes = await client.register({
      studentCode,
      displayName: "Reset Boundary Student",
      email,
      password: "BoundaryPass!2026",
    });
    assert.equal(regRes.status, 201);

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
