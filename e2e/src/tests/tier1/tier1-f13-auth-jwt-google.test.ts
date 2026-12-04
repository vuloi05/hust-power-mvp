import assert from "node:assert/strict";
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
  assertProblemDetailSchema,
  assertValidJwt,
  discoverHtmlAssets,
  findAvailableDesk,
  obtainAdminToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #13 — RFC 7519 HS256 JWT, Quick Register, Google Sign-In & 5-Counter Staff", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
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

  await it("registers a new student via POST /api/v1/auth/register (201) with immediate JWT, dual cookies, and desk check-in", async () => {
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
    assert.equal(regRes.json.user.studentCode, studentCode);
    assert.equal(regRes.json.user.email, email);
    assert.equal(regRes.json.user.role, "STUDENT");
    assert.equal(regRes.json.user.authProvider, "LOCAL");
    assert.equal(regRes.json.user.mustSetPassword, false);

    const jwt = assertValidJwt(regRes.json.token, "access", "ROLE_STUDENT");
    assert.equal(jwt.claims.sub, studentCode);

    const sessionCookie = extractSessionCookie(regRes.headers);
    const refreshCookie = extractRefreshCookie(regRes.headers);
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
        { bearerToken: regRes.json.token },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      tracker.trackDeskSession({
        deskId: desk.id,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: regRes.json.token,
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
    const regRes = await client.register({
      studentCode,
      displayName: "Refresh Flow Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "RefreshPass!2026",
    });
    assert.equal(regRes.status, 201);
    const initialAccess = regRes.json?.token ?? "";
    const initialAccessJwt = assertValidJwt(initialAccess, "access", "ROLE_STUDENT");
    const initialRefreshCookie = extractRefreshCookie(regRes.headers) ?? "";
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

  await it("completes Google sandbox sign-in -> mustSetPassword true -> /setup-password -> local password login", async (t) => {
    const providers = await client.getAuthProviders();
    assert.equal(providers.status, 200);
    assert.ok(providers.json);
    assert.equal(providers.json.googleEnabled, true);
    if (providers.json.googleMode !== "sandbox") {
      t.skip(`Google provider is in ${providers.json.googleMode} mode; sandbox test skipped`);
      return;
    }

    const adminToken = await obtainAdminToken(client);
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const sandboxEmail = `google.first.${suffix}@sis.hust.edu.vn`;
    const sandboxSub = `google-sub-${suffix}`;
    let createdGoogleUsername: string | null = null;
    try {
      const firstGoogle = await client.googleAuth({
        sandboxEmail,
        sandboxName: "Google First Time",
        sandboxSub,
      });
      assert.equal(firstGoogle.status, 200, `Google sandbox failed: ${firstGoogle.rawText}`);
      assert.equal(hasCacheDirective(firstGoogle.headers.get("cache-control"), "no-store"), true);
      assert.ok(firstGoogle.json);
      createdGoogleUsername = firstGoogle.json.user.username;
      assert.equal(firstGoogle.json.user.authProvider, "GOOGLE");
      assert.equal(firstGoogle.json.user.mustSetPassword, true);
      assertValidJwt(firstGoogle.json.token, "access", "ROLE_STUDENT");

      const newPassword = "SetupPassword!2026";
      const setupRes = await client.setupPassword(
        { newPassword },
        { bearerToken: firstGoogle.json.token },
      );
      assert.equal(setupRes.status, 200, `Setup password failed: ${setupRes.rawText}`);
      assert.equal(hasCacheDirective(setupRes.headers.get("cache-control"), "no-store"), true);
      assert.ok(setupRes.json);
      assert.equal(setupRes.json.user.mustSetPassword, false);
      assert.equal(setupRes.json.user.authProvider, "LOCAL_AND_GOOGLE");
      const upgradedJwt = assertValidJwt(setupRes.json.token, "access", "ROLE_STUDENT");
      assert.ok(upgradedJwt.claims.ver >= 2, "Expected incremented token version after setup-password");

      const localLogin = await client.login({
        username: setupRes.json.user.username,
        password: newPassword,
      });
      assert.equal(localLogin.status, 200);
      assert.equal(localLogin.json?.user.mustSetPassword, false);

      const setupSessionCookie = extractSessionCookie(setupRes.headers) ?? "";
      const setupRefreshCookie = extractRefreshCookie(setupRes.headers) ?? "";
      const logoutRes = await client.logout({
        cookie: [setupSessionCookie, setupRefreshCookie].filter(Boolean).join("; "),
        bearerToken: setupRes.json.token,
      });
      assert.equal(logoutRes.status, 204);

      const googleUsername = setupRes.json.user.username;
      const emailLogin = await client.login({
        username: sandboxEmail,
        password: newPassword,
      });
      assert.equal(emailLogin.status, 200, `Email login failed: ${emailLogin.rawText}`);
      assert.ok(emailLogin.json);
      assert.equal(emailLogin.json.user.username, googleUsername);
      assert.equal(emailLogin.json.user.email, sandboxEmail);
      assertValidJwt(emailLogin.json.token, "access", "ROLE_STUDENT");
      const emailSessionCookie = extractSessionCookie(emailLogin.headers) ?? "";
      const emailRefreshCookie = extractRefreshCookie(emailLogin.headers) ?? "";
      assert.ok(emailSessionCookie.startsWith("HUST_POWER_SESSION="));
      assert.ok(emailRefreshCookie.startsWith("HUST_POWER_REFRESH="));

      const meAfterEmailLogin = await client.getMe({ cookie: emailSessionCookie });
      assert.equal(meAfterEmailLogin.status, 200);
      assert.equal(meAfterEmailLogin.json?.user.username, googleUsername);
      assert.equal(meAfterEmailLogin.json?.user.email, sandboxEmail);

      const upperEmailLogin = await client.login({
        username: `  ${sandboxEmail.toUpperCase()}  `,
        password: newPassword,
      });
      assert.equal(upperEmailLogin.status, 200, `Uppercase email login failed: ${upperEmailLogin.rawText}`);
      assert.equal(upperEmailLogin.json?.user.username, googleUsername);

      const secondGoogle = await client.googleAuth({
        sandboxEmail,
        sandboxName: "Google First Time",
        sandboxSub,
      });
      assert.equal(secondGoogle.status, 200);
      assert.equal(secondGoogle.json?.user.mustSetPassword, false);
      assert.equal(secondGoogle.json?.user.authProvider, "LOCAL_AND_GOOGLE");
    } finally {
      if (createdGoogleUsername) {
        const usersRes = await client.adminGetUsers(adminToken);
        const created = usersRes.json?.users.find((u) => u.username === createdGoogleUsername);
        if (created) {
          await client.adminPatchUser(adminToken, created.id, { enabled: false });
        }
      }
    }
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

    const regRes = await client.register({
      studentCode,
      displayName: "Password Reset Student",
      email,
      password: initialPassword,
    });
    assert.equal(regRes.status, 201, `Register failed: ${regRes.rawText}`);
    const oldAccessToken = regRes.json?.token ?? "";
    const oldRefreshCookie = extractRefreshCookie(regRes.headers) ?? "";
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

      assert.equal(newPassLoginRes.status, 200, `New password login failed: ${newPassLoginRes.rawText}`);
      const newJwt = assertValidJwt(newPassLoginRes.json?.token ?? "", "access", "ROLE_STUDENT");
      assert.ok(newJwt.claims.ver >= 2, `Expected token version >= 2 after reset, got ${newJwt.claims.ver}`);
    } finally {
      const usersRes = await client.adminGetUsers(adminToken);
      const created = usersRes.json?.users.find((u) => u.username === studentCode);
      if (created) {
        await client.adminPatchUser(adminToken, created.id, { enabled: false });
      }
    }
  });

  await it("serves 4-color Google brand tokens and /forgot-password without quick-demo or staff_d9 UI leaks", async () => {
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
    for (const token of [
      "--pl-brand-google-blue",
      "--pl-brand-google-green",
      "--pl-brand-google-yellow",
      "--pl-brand-google-red",
    ]) {
      assert.ok(combinedCss.includes(token), `Expected CSS bundle to define ${token}`);
    }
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
      combinedJs.includes("--pl-brand-google-"),
      "Expected JS bundle to reference --pl-brand-google-* brand tokens",
    );
    assert.equal(combinedJs.includes("Tài khoản trải nghiệm nhanh"), false);
    assert.equal(combinedJs.includes("staff_d9"), false);
  });
});
