import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import {
  extractRefreshCookie,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertAiUsagePayload,
  assertEnvExampleParity,
  assertNoCotOrToolLeak,
  assertNoEmoji,
  assertProblemDetailSchema,
  assertSecurityHeaders,
  assertSseStreamSequence,
  assertValidJwt,
  discoverHtmlAssets,
  findAvailableDesk,
  obtainAdminToken,
  registerAndVerifyStudent,
  resolveEnvExamplePath,
} from "./_helpers.js";

await describe("Tier 1 Feature #14 — Unified Auth Hygiene & Microservice Gateway", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("authenticates student, all 5 counter staff accounts, and admin with unified env/config passwords", async () => {
    const stuLogin = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(stuLogin.status, 200, `Student login failed: ${stuLogin.rawText}`);
    assert.equal(hasCacheDirective(stuLogin.headers.get("cache-control"), "no-store"), true);
    assertValidJwt(stuLogin.json?.token ?? "", "access", "ROLE_STUDENT");
    const stuCookie = extractSessionCookie(stuLogin.headers);
    assert.ok(stuCookie && stuCookie.startsWith("HUST_POWER_SESSION="));

    for (const [counterCode, staffUsername] of Object.entries(config.counterStaffUsernames)) {
      const staffRes = await client.staffLogin({
        username: staffUsername,
        password: config.staffPassword,
      });
      assert.equal(
        staffRes.status,
        200,
        `Staff login failed for ${counterCode} (${staffUsername}): ${staffRes.rawText}`,
      );
      assertValidJwt(staffRes.json?.token ?? "", "access", "ROLE_STAFF");
    }

    const adminLogin = await client.login({
      username: config.adminUsername,
      password: config.adminPassword,
    });
    assert.equal(adminLogin.status, 200, `Admin login failed: ${adminLogin.rawText}`);
    assertValidJwt(adminLogin.json?.token ?? "", "access", "ROLE_ADMIN");
  });

  await it("exposes GET /api/v1/ai/health via gateway with UP status, minimal schema, OWASP headers, and zero emoji", async () => {
    const res = await client.getAiHealth("base");
    assert.equal(res.status, 200, `Expected 200 on /api/v1/ai/health, got ${res.status}`);
    assert.equal(res.json?.status, "UP");
    assert.equal(res.json?.service, "ai-service");
    const body = res.json as unknown as Record<string, unknown>;
    assert.equal("providers" in body, false, "A6: ai/health must not expose providers");
    assert.equal("model" in body, false, "A6: ai/health must not expose model names");
    assert.equal("configuredKeys" in body, false, "A6: ai/health must not expose key counts");
    assert.equal("totalKeys" in body, false, "A6: ai/health must not expose totalKeys");
    assertSecurityHeaders(res.headers, "GET /api/v1/ai/health (base)");
    assertNoEmoji(res.rawText, "GET /api/v1/ai/health");
  });

  await it("rejects unauthenticated POST /api/v1/ai/chat (401) and routes authenticated student chat (JSON mode) through gateway", async () => {
    const stuLogin = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(stuLogin.status, 200);
    const stuToken = stuLogin.json?.token ?? "";

    const anonRes = await client.aiChat({
      message: "Phong D9 nao con o cam?",
      language: "vi",
      stream: false,
    });
    assertProblemDetailSchema(anonRes, 401, "UNAUTHORIZED_STAFF", "unauthenticated JSON AI chat");

    if (config.mockMode) {
      const studentRes = await client.aiChat(
        { message: "Check available rooms in TQB", language: "en", stream: false },
        { bearerToken: stuToken },
      );
      assert.equal(studentRes.status, 200, `Student AI chat failed: ${studentRes.rawText}`);
      assert.equal(studentRes.json?.role, "ROLE_STUDENT");
      assert.ok((studentRes.json?.reply ?? "").trim().length > 0);
      assertNoCotOrToolLeak(studentRes.rawText, "student JSON chat");
      assertAiUsagePayload(studentRes.json?.usage, "student JSON chat");
    }
  });

  await it("streams SSE events (meta, status, delta, done) for authenticated student on POST /api/v1/ai/chat and rejects unauthenticated SSE with 401", async () => {
    const stuLogin = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(stuLogin.status, 200);
    const stuToken = stuLogin.json?.token ?? "";

    const anonStreamRes = await client.aiChatStream({
      message: "Tim phong D9 con trong o cam",
      language: "vi",
      stream: true,
    });
    assert.equal(anonStreamRes.status, 401, `Expected 401 for unauthenticated SSE stream, got ${anonStreamRes.status}`);

    if (config.mockMode) {
      const streamRes = await client.aiChatStream(
        {
          message: "Tim phong D9 con trong o cam",
          language: "vi",
          stream: true,
        },
        { bearerToken: stuToken },
      );
      assert.equal(streamRes.status, 200, `SSE stream failed with ${streamRes.status}`);
      const contentType = (streamRes.headers.get("content-type") ?? "").toLowerCase();
      assert.ok(
        contentType.includes("text/event-stream"),
        `Expected text/event-stream content-type, got "${contentType}"`,
      );
      assert.equal(hasCacheDirective(streamRes.headers.get("cache-control"), "no-cache"), true);
      assertSseStreamSequence(streamRes.events, "T1-F14 SSE stream");
      assertNoEmoji(streamRes.rawText, "T1-F14 SSE stream");
      assertNoCotOrToolLeak(streamRes.rawText, "T1-F14 SSE stream");
    }
  });

  await it("validates .env.example parity and CORS preflight for /api/v1/ai/chat", async () => {
    const envExamplePath = resolveEnvExamplePath();
    assert.equal(existsSync(envExamplePath), true, `Missing .env.example at ${envExamplePath}`);
    assertEnvExampleParity(readFileSync(envExamplePath, "utf8"), "T1-F14 .env.example");

    for (const target of ["ai", "base"] as const) {
      const preflight = await client.preflightCors(
        "/api/v1/ai/chat",
        "http://localhost:3000",
        "POST",
        "Content-Type, Authorization",
        { target },
      );
      assert.ok(
        preflight.status === 200 || preflight.status === 204,
        `Expected 200/204 CORS preflight on ${target}, got ${preflight.status}`,
      );
      assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:3000");
    }
  });

  await it("probes backend, actuator, and AI microservice health concurrently", async () => {
    const [coreHealth, actuator, aiGateway, aiDirect] = await Promise.all([
      client.getHealth("base"),
      client.getActuatorHealth(),
      client.getAiHealth("base"),
      client.getAiHealth("ai"),
    ]);
    assert.equal(coreHealth.status, 200);
    assert.equal(coreHealth.json?.status, "UP");
    assert.equal(actuator.status, 200);
    assert.equal(actuator.json?.status, "UP");
    assert.equal(aiGateway.status, 200);
    assert.equal(aiGateway.json?.status, "UP");
    assert.equal(aiDirect.status, 200);
    assert.equal(aiDirect.json?.status, "UP");
  });

  await it("issues standard 3-part HS256 JWTs with iss, sub, iat, exp, jti, role, ver, type across login and staff-login", async () => {
    const [studentLogin, staffLogin, adminToken] = await Promise.all([
      client.login({ username: config.studentUsername, password: config.studentPassword }),
      client.staffLogin(),
      obtainAdminToken(client),
    ]);

    assert.equal(studentLogin.status, 200);
    assert.equal(staffLogin.status, 200);

    const stuJwt = assertValidJwt(studentLogin.json?.token ?? "", "access", "ROLE_STUDENT");
    assert.equal(stuJwt.claims.sub, config.studentUsername);
    const staffJwt = assertValidJwt(staffLogin.json?.token ?? "", "access", "ROLE_STAFF");
    assert.equal(staffJwt.claims.sub, config.staffUsername);
    const admJwt = assertValidJwt(adminToken, "access", "ROLE_ADMIN");
    assert.equal(admJwt.claims.sub, config.adminUsername);

    const refreshCookie = extractRefreshCookie(studentLogin.headers) ?? "";
    assert.ok(refreshCookie.startsWith("HUST_POWER_REFRESH="));
    const refreshRaw = refreshCookie.slice("HUST_POWER_REFRESH=".length);
    const refreshJwt = assertValidJwt(refreshRaw, "refresh", "ROLE_STUDENT");
    assert.notEqual(refreshJwt.claims.jti, stuJwt.claims.jti);
  });

  await it("registers a student via POST /api/v1/auth/register (201 PENDING_VERIFICATION), blocks unverified login (403), verifies email, then logs in and checks in", async () => {
    const tracker = new TestTracker();
    const studentCode = generateSyntheticStudentCode("REG1");
    const email = `${studentCode.toLowerCase()}@sis.hust.edu.vn`;
    const password = "RegPass!2026";

    const regRes = await client.register({
      studentCode,
      displayName: "Nguyen Van Dang Ky",
      email,
      password,
    });
    assert.equal(regRes.status, 201, `Register failed: ${regRes.rawText}`);
    assert.equal(hasCacheDirective(regRes.headers.get("cache-control"), "no-store"), true);
    assert.ok(regRes.json);
    assert.equal(regRes.json.pendingVerification, true);
    assert.equal(regRes.json.studentCode, studentCode);
    assert.equal(
      extractSessionCookie(regRes.headers),
      null,
      "Unverified registration must not issue session cookie",
    );
    assert.equal(
      extractRefreshCookie(regRes.headers),
      null,
      "Unverified registration must not issue refresh cookie",
    );

    // Logging in before email verification fails with 403 EMAIL_NOT_VERIFIED
    const preVerifyLogin = await client.login({ username: studentCode, password });
    assertProblemDetailSchema(
      preVerifyLogin,
      403,
      "EMAIL_NOT_VERIFIED",
      "login before verify-email",
    );

    const previewToken = regRes.json.sandboxPreviewToken ?? "";
    assert.ok(previewToken.length > 0, "Expected sandboxPreviewToken for E2E verification");
    const verifyRes = await client.verifyEmail({ token: previewToken });
    assert.equal(verifyRes.status, 200, `verify-email failed: ${verifyRes.rawText}`);
    assert.equal(verifyRes.json?.verified, true);

    const loginRes = await client.login({ username: studentCode, password });
    assert.equal(loginRes.status, 200, `Login after verify failed: ${loginRes.rawText}`);
    assert.equal(hasCacheDirective(loginRes.headers.get("cache-control"), "no-store"), true);
    assert.ok(loginRes.json);
    assert.equal(loginRes.json.user.studentCode, studentCode);
    assert.equal(loginRes.json.user.email, email);
    assert.equal(loginRes.json.user.role, "STUDENT");
    assert.equal(loginRes.json.user.authProvider, "LOCAL");
    assert.equal(loginRes.json.user.mustSetPassword, false);

    const jwt = assertValidJwt(loginRes.json.token, "access", "ROLE_STUDENT");
    assert.equal(jwt.claims.sub, studentCode);

    const sessionCookie = extractSessionCookie(loginRes.headers);
    const refreshCookie = extractRefreshCookie(loginRes.headers);
    assert.ok(sessionCookie && sessionCookie.startsWith("HUST_POWER_SESSION="));
    assert.ok(refreshCookie && refreshCookie.startsWith("HUST_POWER_REFRESH="));

    const meRes = await client.getMe({ cookie: sessionCookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json?.user.studentCode, studentCode);

    const adminToken = await obtainAdminToken(client);
    const { desk } = await findAvailableDesk(client, "D9-306");
    try {
      const checkIn = await client.studentCheckInDesk(
        desk.id,
        { portCount: 1 },
        { bearerToken: loginRes.json.token },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: loginRes.json.token,
      });
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
      const usersRes = await client.adminGetUsers(adminToken);
      const created = usersRes.json?.users.find((u) => u.username === studentCode);
      if (created) {
        await client.adminPatchUser(adminToken, created.id, { enabled: false });
      }
    }
  });

  await it("rotates access and refresh JWTs via POST /api/v1/auth/refresh and updates dual cookies", async () => {
    const studentCode = generateSyntheticStudentCode("REF1");
    const verified = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Refresh Flow Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "RefreshPass!2026",
    });
    const initialAccess = verified.token;
    const initialAccessJwt = assertValidJwt(initialAccess, "access", "ROLE_STUDENT");
    const initialRefreshCookie = verified.refreshCookie;
    assert.ok(initialRefreshCookie.startsWith("HUST_POWER_REFRESH="));

    const refreshRes = await client.refreshSession(undefined, { cookie: initialRefreshCookie });
    assert.equal(refreshRes.status, 200, `Refresh failed: ${refreshRes.rawText}`);
    assert.equal(hasCacheDirective(refreshRes.headers.get("cache-control"), "no-store"), true);
    const nextAccess = refreshRes.json?.token ?? "";
    const nextAccessJwt = assertValidJwt(nextAccess, "access", "ROLE_STUDENT");
    assert.notEqual(nextAccessJwt.claims.jti, initialAccessJwt.claims.jti);

    const nextSessionCookie = extractSessionCookie(refreshRes.headers) ?? "";
    const nextRefreshCookie = extractRefreshCookie(refreshRes.headers) ?? "";
    assert.ok(nextSessionCookie.startsWith("HUST_POWER_SESSION="));
    assert.ok(nextRefreshCookie.startsWith("HUST_POWER_REFRESH="));
    assert.notEqual(nextRefreshCookie, initialRefreshCookie);

    const meRes = await client.getMe({ cookie: nextSessionCookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json?.user.studentCode, studentCode);
  });

  await it("logs in by studentCode when username differs from studentCode", async () => {
    const adminToken = await obtainAdminToken(client);
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const customUsername = `e2e_sc_${suffix}`.slice(0, 32);
    const syntheticCode = generateSyntheticStudentCode("SC");
    const password = "StudentCodePass!2026";

    const created = await client.adminCreateUser(adminToken, {
      username: customUsername,
      password,
      role: "STUDENT",
      displayName: "Student Code Login E2E",
      studentCode: syntheticCode,
      enabled: true,
    });
    assert.equal(created.status, 201, `Admin create student failed: ${created.rawText}`);
    const createdUserId = created.json?.id ?? 0;
    assert.ok(createdUserId > 0);

    try {
      const loginByCode = await client.login({
        username: syntheticCode,
        password,
      });
      assert.equal(loginByCode.status, 200, `Login by studentCode failed: ${loginByCode.rawText}`);
      assert.equal(loginByCode.json?.user.username, customUsername);
      assert.equal(loginByCode.json?.user.studentCode, syntheticCode);
    } finally {
      const disabled = await client.adminPatchUser(adminToken, createdUserId, { enabled: false });
      assert.equal(disabled.status, 200);
    }
  });

  await it("authenticates staff accounts across all 5 counters (D9-T1, TC-T1, D4-T1, TQB-T3, TQB-T4)", async () => {
    const entries = Object.entries(config.counterStaffUsernames) as Array<
      [keyof typeof config.counterStaffUsernames, string]
    >;
    assert.equal(entries.length, 5);

    const countersRes = await client.getCounters();
    assert.equal(countersRes.status, 200);
    const counterByCode = new Map((countersRes.json ?? []).map((c) => [c.code, c]));

    for (const [counterCode, username] of entries) {
      const loginRes = await client.staffLogin({
        username,
        password: config.staffPassword,
      });
      assert.equal(
        loginRes.status,
        200,
        `Staff login failed for ${counterCode} (${username}): ${loginRes.rawText}`,
      );
      assert.equal(loginRes.json?.role, "ROLE_STAFF");
      assert.equal(loginRes.json?.counterCode, counterCode);
      const token = loginRes.json?.token ?? "";
      const jwt = assertValidJwt(token, "access", "ROLE_STAFF");
      assert.equal(jwt.claims.counterCode, counterCode);

      const counter = counterByCode.get(counterCode);
      assert.ok(counter, `Missing counter ${counterCode}`);
      const loansRes = await client.getStaffLoans(token, { counterId: counter.id });
      assert.equal(loansRes.status, 200);
      assert.ok(Array.isArray(loansRes.json));
    }
  });

  await it("completes forgot-password -> sandboxPreviewCode -> reset-password -> revokes old sessions & preserves password whitespace", async (t) => {
    const adminToken = await obtainAdminToken(client);
    const studentCode = generateSyntheticStudentCode("PWR1");
    const email = `${studentCode.toLowerCase()}@sis.hust.edu.vn`;
    const initialPassword = "InitialResetPass!2026";
    const untrimmedNewPassword = "  NewResetPass!2026  ";

    const verified = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Password Reset Student",
      email,
      password: initialPassword,
    });
    const oldAccessToken = verified.token;
    const oldRefreshCookie = verified.refreshCookie;
    assert.ok(oldAccessToken.length > 0);
    assert.ok(oldRefreshCookie.startsWith("HUST_POWER_REFRESH="));

    try {
      const forgotRes = await client.forgotPassword(
        { identifier: email.toUpperCase() },
        { headers: { "Accept-Language": "vi" } },
      );
      assert.equal(forgotRes.status, 200, `Forgot password failed: ${forgotRes.rawText}`);
      assert.equal(hasCacheDirective(forgotRes.headers.get("cache-control"), "no-store"), true);
      assert.ok(forgotRes.json);
      assert.equal(forgotRes.json.accepted, true);
      assert.equal(forgotRes.json.expiresInMinutes, 15);
      assert.ok(forgotRes.json.message.trim().length > 0);

      if (forgotRes.json.deliveryMode !== "sandbox" || !forgotRes.json.sandboxPreviewCode) {
        t.skip("Password reset delivery is not in sandbox mode; preview code reset skipped");
        return;
      }

      const resetRes = await client.resetPassword({
        identifier: studentCode,
        code: forgotRes.json.sandboxPreviewCode.toLowerCase(),
        newPassword: untrimmedNewPassword,
      });
      assert.equal(resetRes.status, 200, `Reset password failed: ${resetRes.rawText}`);
      assert.equal(hasCacheDirective(resetRes.headers.get("cache-control"), "no-store"), true);
      assert.ok(resetRes.json);
      assert.equal(resetRes.json.reset, true);
      assert.ok(resetRes.json.message.trim().length > 0);

      const [oldMeRes, oldRefreshRes, oldPassLoginRes, trimmedPassLoginRes, newPassLoginRes] =
        await Promise.all([
          client.getMe({ bearerToken: oldAccessToken }),
          client.refreshSession(undefined, { cookie: oldRefreshCookie }),
          client.login({ username: studentCode, password: initialPassword }),
          client.login({ username: studentCode, password: untrimmedNewPassword.trim() }),
          client.login({ username: studentCode, password: untrimmedNewPassword }),
        ]);

      assertProblemDetailSchema(
        oldMeRes,
        401,
        "UNAUTHORIZED_STAFF",
        "old access token revoked after password reset",
      );
      assertProblemDetailSchema(
        oldRefreshRes,
        401,
        "INVALID_CREDENTIALS",
        "old refresh cookie revoked after password reset",
      );
      assertProblemDetailSchema(
        oldPassLoginRes,
        401,
        "INVALID_CREDENTIALS",
        "old password rejected after password reset",
      );
      assertProblemDetailSchema(
        trimmedPassLoginRes,
        401,
        "INVALID_CREDENTIALS",
        "trimmed new password rejected (whitespace preserved)",
      );

      assert.equal(
        newPassLoginRes.status,
        200,
        `New password login failed: ${newPassLoginRes.rawText}`,
      );
      const newJwt = assertValidJwt(newPassLoginRes.json?.token ?? "", "access", "ROLE_STUDENT");
      assert.ok(
        newJwt.claims.ver >= 2,
        `Expected token version >= 2 after reset, got ${newJwt.claims.ver}`,
      );
    } finally {
      const usersRes = await client.adminGetUsers(adminToken);
      const created = usersRes.json?.users.find((u) => u.username === studentCode);
      if (created) {
        await client.adminPatchUser(adminToken, created.id, { enabled: false });
      }
    }
  });

  await it("serves /login, /verify-email and /forgot-password without quick-demo, staff_d9, or removed brand token leaks and returns 404 ProblemDetail on legacy OAuth paths", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    assert.equal(spa.rawText.includes("Tài khoản trải nghiệm nhanh"), false);
    assert.equal(spa.rawText.includes("staff_d9"), false);

    const assets = discoverHtmlAssets(spa.rawText);
    assert.ok(assets.stylesheets.length >= 1, "Expected at least 1 stylesheet in SPA shell");
    assert.ok(assets.scripts.length >= 1, "Expected at least 1 JS bundle in SPA shell");

    const cssBodies = await Promise.all(
      assets.stylesheets.map(async (cssPath) => {
        const res = await client.getText(cssPath, { target: "base" });
        assert.equal(res.status, 200, `Expected 200 for ${cssPath}`);
        return res.rawText;
      }),
    );
    const combinedCss = cssBodies.join("\n");
    assert.equal(
      combinedCss.includes("--pl-brand-ms-"),
      false,
      "Removed --pl-brand-ms-* CSS tokens must not be present in served CSS",
    );
    assert.equal(combinedCss.includes("Tài khoản trải nghiệm nhanh"), false);
    assert.equal(combinedCss.includes("staff_d9"), false);

    const jsBodies = await Promise.all(
      assets.scripts.map(async (jsPath) => {
        const res = await client.getText(jsPath, { target: "base" });
        assert.equal(res.status, 200, `Expected 200 for ${jsPath}`);
        return res.rawText;
      }),
    );
    const combinedJs = jsBodies.join("\n");
    assert.ok(
      combinedJs.includes("/forgot-password"),
      "Expected JS bundle to include /forgot-password route",
    );
    assert.ok(
      combinedJs.includes("/verify-email"),
      "Expected JS bundle to include /verify-email route",
    );
    assert.equal(
      combinedJs.includes("--pl-brand-ms-"),
      false,
      "Removed --pl-brand-ms-* brand tokens must not be present in served JS",
    );
    assert.equal(combinedJs.includes("Tài khoản trải nghiệm nhanh"), false);
    assert.equal(combinedJs.includes("staff_d9"), false);

    const legacyPrefix = "/api/v1/auth/" + ["micro", "soft"].join("");
    const legacyPaths = [
      legacyPrefix,
      `${legacyPrefix}/authorize`,
      `${legacyPrefix}/callback`,
      `${legacyPrefix}/pending`,
      `${legacyPrefix}/complete`,
      `${legacyPrefix}/pending/cancel`,
    ];
    for (const p of legacyPaths) {
      const [getRes, postRes] = await Promise.all([
        client.request("GET", p, { target: "base", headers: { Accept: "text/html" } }),
        client.request("POST", p, { target: "base", body: {} }),
      ]);
      assertProblemDetailSchema(getRes, 404, "RESOURCE_NOT_FOUND", `GET ${p} (Accept: text/html)`);
      assertProblemDetailSchema(postRes, 404, "RESOURCE_NOT_FOUND", `POST ${p}`);
    }
  });
});
