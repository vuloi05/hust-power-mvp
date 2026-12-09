import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { deflateSync } from "node:zlib";
import { TestTracker } from "../../cleanup.js";
import {
  extractRefreshCookie,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { createMockServer } from "../../mock-server.js";
import {
  assertProblemDetailSchema,
  findCounterByCode,
  loginWithCookie,
  obtainAdminToken,
  obtainStaffToken,
  registerAndVerifyStudent,
} from "../tier1/_helpers.js";

function makeTinyPng(width = 4, height = 4): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[i] = c >>> 0;
  }
  const crc32 = (data: Buffer): number => {
    let c = 0xffffffff;
    for (const b of data) {
      c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.allocUnsafe(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.allocUnsafe(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height, 255);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
  }
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function makeAnimatedWebpHeader(): Buffer {
  const buf = Buffer.alloc(32, 0);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(24, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(4, 16);
  buf.write("ANIM", 24, "ascii");
  buf.writeUInt32LE(0, 28);
  return buf;
}

await describe("Tier 2 Round 19 — Profile, Change Password, Avatar Upload, Lending Duration/5m Window & Floor Map", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("R19-1b: supports PATCH /api/v1/auth/me displayName update and rejects immutable fields & control chars", async () => {
    const adminToken = await obtainAdminToken(client);
    const studentCode = generateSyntheticStudentCode("R19PR");
    const password = "ProfileTest!2026";
    const { token, user } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Initial Name",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password,
    });
    const userId = user.id ?? 0;

    try {
      const unauthPatch = await client.updateMe({ displayName: "Blocked Guest" });
      assertProblemDetailSchema(unauthPatch, 401, "UNAUTHORIZED_STAFF", "unauth PATCH /auth/me");

      const [shortName, controlName, immutableEmail, immutableRole, immutableCode] =
        await Promise.all([
          client.updateMe({ displayName: "A" }, { bearerToken: token }),
          client.updateMe({ displayName: "Bad\u0007Name" }, { bearerToken: token }),
          client.updateMe(
            { displayName: "Valid Name", email: "attacker@sis.hust.edu.vn" },
            { bearerToken: token },
          ),
          client.updateMe(
            { displayName: "Valid Name", role: "ADMIN" },
            { bearerToken: token },
          ),
          client.updateMe(
            { displayName: "Valid Name", studentCode: "20235768" },
            { bearerToken: token },
          ),
        ]);

      assertProblemDetailSchema(shortName, 400, "VALIDATION_ERROR", "short displayName");
      assertProblemDetailSchema(controlName, 400, "VALIDATION_ERROR", "control char displayName");
      assertProblemDetailSchema(immutableEmail, 400, "VALIDATION_ERROR", "immutable email");
      assertProblemDetailSchema(immutableRole, 400, "VALIDATION_ERROR", "immutable role");
      assertProblemDetailSchema(immutableCode, 400, "VALIDATION_ERROR", "immutable studentCode");

      const updated = await client.updateMe(
        { displayName: "  Nguyen Van R19  " },
        { bearerToken: token },
      );
      assert.equal(updated.status, 200);
      assert.equal(hasCacheDirective(updated.headers.get("cache-control"), "no-store"), true);
      assert.equal(updated.json?.user.displayName, "Nguyen Van R19");
      assert.equal(updated.json?.user.studentCode, studentCode);
      assert.equal(updated.json?.user.role, "STUDENT");

      const meAfter = await client.getMe({ bearerToken: token });
      assert.equal(meAfter.status, 200);
      assert.equal(meAfter.json?.user.displayName, "Nguyen Van R19");
    } finally {
      if (userId > 0) {
        await client.adminPatchUser(adminToken, userId, { enabled: false });
      }
    }
  });

  await it("R19-1a: enforces change-password validation, revocation, concurrency safety, and STAFF/ADMIN support", async () => {
    const adminToken = await obtainAdminToken(client);
    const studentCode = generateSyntheticStudentCode("R19PW");
    const oldPass = "OldPassword!2026";
    const newPass = "NewStrongPass!2026";
    const {
      token: session1Token,
      refreshCookie: session1Refresh,
      user,
    } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Change Pass Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: oldPass,
    });
    const userId = user.id ?? 0;

    try {
      // Second independent session before password change (must be revoked after change).
      const session2Login = await client.login({ username: studentCode, password: oldPass });
      assert.equal(session2Login.status, 200);
      const session2Token = session2Login.json?.token ?? "";
      const session2Refresh = extractRefreshCookie(session2Login.headers) ?? "";

      const [wrongCur, reuseCur, weakBlock, weakUsername] = await Promise.all([
        client.changePassword(
          { currentPassword: "WrongCurrent!2026", newPassword: newPass },
          { bearerToken: session1Token },
        ),
        client.changePassword(
          { currentPassword: oldPass, newPassword: oldPass },
          { bearerToken: session1Token },
        ),
        client.changePassword(
          { currentPassword: oldPass, newPassword: "password123" },
          { bearerToken: session1Token },
        ),
        client.changePassword(
          { currentPassword: oldPass, newPassword: `Prefix_${studentCode}_1!` },
          { bearerToken: session1Token },
        ),
      ]);

      assertProblemDetailSchema(
        wrongCur,
        401,
        "CURRENT_PASSWORD_INVALID",
        "wrong currentPassword",
      );
      assertProblemDetailSchema(reuseCur, 400, "PASSWORD_REUSE", "new == current");
      assertProblemDetailSchema(weakBlock, 400, "PASSWORD_TOO_WEAK", "common weak password");
      assertProblemDetailSchema(weakUsername, 400, "PASSWORD_TOO_WEAK", "contains studentCode");

      // Race two parallel change-password requests with the same old password: exactly 1 succeeds, 1 fails.
      const [raceA, raceB] = await Promise.all([
        client.changePassword(
          { currentPassword: oldPass, newPassword: newPass },
          { bearerToken: session1Token },
        ),
        client.changePassword(
          { currentPassword: oldPass, newPassword: "ParallelPass!2026" },
          { bearerToken: session2Token },
        ),
      ]);
      const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
      assert.deepEqual(
        statuses,
        [200, 401],
        `Parallel change-password race must yield [200, 401], got ${JSON.stringify(statuses)}`,
      );
      const winner = raceA.status === 200 ? raceA : raceB;
      const winningPass = raceA.status === 200 ? newPass : "ParallelPass!2026";
      assert.equal(hasCacheDirective(winner.headers.get("cache-control"), "no-store"), true);
      const rotatedToken = winner.json?.token ?? "";
      assert.ok(rotatedToken.length > 0);
      assert.ok(extractSessionCookie(winner.headers));
      assert.ok(extractRefreshCookie(winner.headers));

      // Verify old sessions, old refresh tokens, and old password are all rejected.
      const [oldSess1Me, oldSess2Me, oldRef1, oldRef2, oldPassLogin, newPassLogin] =
        await Promise.all([
          client.getMe({ bearerToken: session1Token }),
          client.getMe({ bearerToken: session2Token }),
          client.refreshSession(undefined, { cookie: session1Refresh }),
          client.refreshSession(undefined, { cookie: session2Refresh }),
          client.login({ username: studentCode, password: oldPass }),
          client.login({ username: studentCode, password: winningPass }),
        ]);

      assertProblemDetailSchema(oldSess1Me, 401, "UNAUTHORIZED_STAFF", "old session1 token revoked");
      assertProblemDetailSchema(oldSess2Me, 401, "UNAUTHORIZED_STAFF", "old session2 token revoked");
      assertProblemDetailSchema(oldRef1, 401, "INVALID_CREDENTIALS", "old refresh1 revoked");
      assertProblemDetailSchema(oldRef2, 401, "INVALID_CREDENTIALS", "old refresh2 revoked");
      assertProblemDetailSchema(oldPassLogin, 401, "INVALID_CREDENTIALS", "old password rejected");
      assert.equal(newPassLogin.status, 200);
      assert.equal((await client.getMe({ bearerToken: rotatedToken })).status, 200);

      // Verify temp STAFF and temp ADMIN accounts also support POST /api/v1/auth/change-password.
      const suffix = Date.now().toString(36).slice(-6);
      const tempStaff = await client.adminCreateUser(adminToken, {
        username: `r19_stf_${suffix}`,
        password: "StaffOldPass!2026",
        role: "STAFF",
        displayName: "R19 Temp Staff",
        counterCode: "D9-T1",
      });
      const tempAdmin = await client.adminCreateUser(adminToken, {
        username: `r19_adm_${suffix}`,
        password: "AdminOldPass!2026",
        role: "ADMIN",
        displayName: "R19 Temp Admin",
      });
      assert.equal(tempStaff.status, 201);
      assert.equal(tempAdmin.status, 201);
      const tempStaffId = tempStaff.json?.id ?? 0;
      const tempAdminId = tempAdmin.json?.id ?? 0;

      try {
        const staffLogin = await client.staffLogin({
          username: `r19_stf_${suffix}`,
          password: "StaffOldPass!2026",
        });
        const adminLogin = await client.login({
          username: `r19_adm_${suffix}`,
          password: "AdminOldPass!2026",
        });
        assert.equal(staffLogin.status, 200);
        assert.equal(adminLogin.status, 200);

        const [staffChange, adminChange] = await Promise.all([
          client.changePassword(
            { currentPassword: "StaffOldPass!2026", newPassword: "StaffNewPass!2026" },
            { bearerToken: staffLogin.json?.token ?? "" },
          ),
          client.changePassword(
            { currentPassword: "AdminOldPass!2026", newPassword: "AdminNewPass!2026" },
            { bearerToken: adminLogin.json?.token ?? "" },
          ),
        ]);
        assert.equal(staffChange.status, 200);
        assert.equal(adminChange.status, 200);

        const [staffRelogin, adminRelogin] = await Promise.all([
          client.staffLogin({
            username: `r19_stf_${suffix}`,
            password: "StaffNewPass!2026",
          }),
          client.login({
            username: `r19_adm_${suffix}`,
            password: "AdminNewPass!2026",
          }),
        ]);
        assert.equal(staffRelogin.status, 200);
        assert.equal(adminRelogin.status, 200);
      } finally {
        if (tempStaffId > 0) {
          await client.adminPatchUser(adminToken, tempStaffId, { enabled: false });
        }
        if (tempAdminId > 0) {
          await client.adminPatchUser(adminToken, tempAdminId, { enabled: false });
        }
      }
    } finally {
      if (userId > 0) {
        await client.adminPatchUser(adminToken, userId, { enabled: false });
      }
    }
  });

  await it("R19-1a: enforces change-password 429 rate limit on verified LOCAL user in mock mode", async (t) => {
    if (!config.mockMode) {
      t.skip("Isolated change-password 429 burst test skipped in live mode");
      return;
    }

    const isolatedMock = await createMockServer({
      staffPassword: config.staffPassword,
      adminPassword: config.adminPassword,
      studentPassword: config.studentPassword,
    });
    try {
      const isoClient = new HttpClient({
        ...config,
        baseUrl: isolatedMock.url,
        apiUrl: isolatedMock.url,
      });
      const stuCode = generateSyntheticStudentCode("R19RL");
      const { token: tok } = await registerAndVerifyStudent(isoClient, {
        studentCode: stuCode,
        displayName: "RateLimit ChangePass",
        email: `${stuCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "InitPass!2026",
      });
      let hit429 = null;
      for (let i = 0; i < 20; i += 1) {
        const res = await isoClient.changePassword(
          { currentPassword: "WrongCurrent!2026", newPassword: "AttemptNew!2026" },
          { bearerToken: tok },
        );
        if (res.status === 429) {
          hit429 = res;
          break;
        }
      }
      assert.ok(hit429, "Expected 429 RATE_LIMIT_EXCEEDED on change-password burst");
      assertProblemDetailSchema(hit429, 429, "RATE_LIMIT_EXCEEDED", "change-password 429");
      const retryAfter = Number.parseInt(hit429.headers.get("retry-after") ?? "", 10);
      assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1);
    } finally {
      await isolatedMock.close();
    }
  });

  await it("R19-1b-2: validates avatar magic bytes, oversized 413, unconfigured 503, and mock upload/delete lifecycle", async () => {
    const unauthUpload = await client.uploadAvatar(makeTinyPng(), "avatar.png", "image/png");
    assertProblemDetailSchema(unauthUpload, 401, "UNAUTHORIZED_STAFF", "unauth avatar upload");

    const unauthDelete = await client.deleteAvatar();
    assertProblemDetailSchema(unauthDelete, 401, "UNAUTHORIZED_STAFF", "unauth avatar delete");

    if (!config.mockMode) {
      return;
    }

    const stuCode = generateSyntheticStudentCode("R19AV");
    const { token } = await registerAndVerifyStudent(client, {
      studentCode: stuCode,
      displayName: "Avatar Student",
      email: `${stuCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "AvatarPass!2026",
    });

    // Reject SVG, animated WebP, and oversized > 2MB payloads.
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "utf8");
    const svgRes = await client.uploadAvatar(svgBytes, "evil.png", "image/png", {
      bearerToken: token,
    });
    assertProblemDetailSchema(svgRes, 400, "VALIDATION_ERROR", "SVG spoofed as PNG");

    const animWebpRes = await client.uploadAvatar(makeAnimatedWebpHeader(), "anim.webp", "image/webp", {
      bearerToken: token,
    });
    assertProblemDetailSchema(animWebpRes, 400, "VALIDATION_ERROR", "animated WebP rejected");

    const tooLargeBuf = Buffer.concat([makeTinyPng(), Buffer.alloc(2_100_000, 0)]);
    const largeRes = await client.uploadAvatar(tooLargeBuf, "big.png", "image/png", {
      bearerToken: token,
    });
    assertProblemDetailSchema(largeRes, 413, "PAYLOAD_TOO_LARGE", "avatar > 2MB");

    // Valid static PNG upload + delete in mock server (zero real Cloudinary calls).
    const okUpload = await client.uploadAvatar(makeTinyPng(), "ok.png", "image/png", {
      bearerToken: token,
    });
    assert.equal(okUpload.status, 200);
    assert.ok(okUpload.json?.user.avatarUrl?.startsWith("https://res.cloudinary.com/"));
    assert.equal("avatarPublicId" in (okUpload.json?.user ?? {}), false);

    const okDelete = await client.deleteAvatar({ bearerToken: token });
    assert.equal(okDelete.status, 200);
    assert.equal(okDelete.json?.user.avatarUrl, null);

    // Unconfigured Cloudinary -> avatarUploadEnabled=false and 503 MEDIA_UPLOAD_NOT_CONFIGURED.
    const unconfiguredMock = await createMockServer({
      staffPassword: config.staffPassword,
      adminPassword: config.adminPassword,
      studentPassword: config.studentPassword,
      avatarUploadEnabled: false,
    });
    try {
      const uncfgClient = new HttpClient({
        ...config,
        baseUrl: unconfiguredMock.url,
        apiUrl: unconfiguredMock.url,
      });
      const prov = await uncfgClient.getAuthProviders();
      assert.equal(prov.status, 200);
      assert.equal(prov.json?.avatarUploadEnabled, false);

      const uncfgCode = generateSyntheticStudentCode("R19UC");
      const uncfgReg = await registerAndVerifyStudent(uncfgClient, {
        studentCode: uncfgCode,
        displayName: "Uncfg Avatar",
        email: `${uncfgCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "UncfgPass!2026",
      });
      const uncfgRes = await uncfgClient.uploadAvatar(makeTinyPng(), "ok.png", "image/png", {
        bearerToken: uncfgReg.token,
      });
      assertProblemDetailSchema(
        uncfgRes,
        503,
        "MEDIA_UPLOAD_NOT_CONFIGURED",
        "unconfigured cloudinary 503",
      );
    } finally {
      await unconfiguredMock.close();
    }
  });

  await it("R20-F5: exposes non-error GET /api/v1/auth/session probe for guests, stale cookies, refreshable cookies, and active sessions", async () => {
    const guestProbe = await client.getAuthSession({ target: "base" });
    assert.equal(guestProbe.status, 200);
    assert.equal(hasCacheDirective(guestProbe.headers.get("cache-control"), "no-store"), true);
    assert.deepEqual(guestProbe.json, {
      authenticated: false,
      canRefresh: false,
      user: null,
    });

    const staleProbe = await client.getAuthSession({
      target: "base",
      cookie: "HUST_POWER_SESSION=not.a.valid.jwt",
    });
    assert.equal(staleProbe.status, 200);
    assert.deepEqual(staleProbe.json, {
      authenticated: false,
      canRefresh: false,
      user: null,
    });

    const adminToken = await obtainAdminToken(client);
    const studentCode = generateSyntheticStudentCode("R20SS");
    const password = "SessionProbe!2026";
    const { user } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: "Session Probe Student",
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password,
    });
    const userId = user.id ?? 0;

    try {
      const loginRes = await loginWithCookie(client, studentCode, password);
      const sessionCookie = loginRes.cookie;
      const refreshCookie = loginRes.refreshCookie ?? "";
      assert.ok(sessionCookie.startsWith("HUST_POWER_SESSION="));
      assert.ok(refreshCookie.startsWith("HUST_POWER_REFRESH="));

      const activeProbe = await client.getAuthSession({
        target: "base",
        cookie: `${sessionCookie}; ${refreshCookie}`,
      });
      assert.equal(activeProbe.status, 200);
      assert.equal(activeProbe.json?.authenticated, true);
      assert.equal(activeProbe.json?.canRefresh, true);
      assert.equal(activeProbe.json?.user?.studentCode, studentCode);

      const refreshOnlyProbe = await client.getAuthSession({
        target: "base",
        cookie: refreshCookie,
      });
      assert.equal(refreshOnlyProbe.status, 200);
      assert.deepEqual(refreshOnlyProbe.json, {
        authenticated: false,
        canRefresh: true,
        user: null,
      });

      const logoutRes = await client.logout({
        target: "base",
        cookie: `${sessionCookie}; ${refreshCookie}`,
      });
      assert.equal(logoutRes.status, 204);

      const afterLogoutProbe = await client.getAuthSession({
        target: "base",
        cookie: `${sessionCookie}; ${refreshCookie}`,
      });
      assert.equal(afterLogoutProbe.status, 200);
      assert.deepEqual(afterLogoutProbe.json, {
        authenticated: false,
        canRefresh: false,
        user: null,
      });
    } finally {
      if (userId > 0) {
        await client.adminPatchUser(adminToken, userId, { enabled: false });
      }
    }
  });

  await it("R19-4: exposes /api/v1/lending/policy (default max 120m, [30,60,90,120]), selectable requestedLoanMinutes, and 5-minute extension boundary", async () => {
    const tracker = new TestTracker();
    const [policyRes, adminToken, staffToken, d9] = await Promise.all([
      client.getLendingPolicy({ target: "base" }),
      obtainAdminToken(client),
      obtainStaffToken(client),
      findCounterByCode(client, "D9-T1"),
    ]);

    assert.equal(policyRes.status, 200);
    assert.ok(policyRes.json);
    assert.deepEqual(policyRes.json.allowedDurationsMinutes, [30, 60, 90, 120]);
    assert.equal(policyRes.json.defaultDurationMinutes, 120);
    assert.equal(policyRes.json.maxLoanDurationMinutes, 120);
    assert.equal(policyRes.json.extensionWindowMinutes, 5);
    assert.equal(policyRes.json.loanReminderMinutes, 5);
    const policyCc = policyRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(policyCc, "no-cache"), true);
    assert.equal(hasCacheDirective(policyCc, "private"), true);
    assert.equal(hasCacheDirective(policyCc, "max-age=15"), false);
    assert.equal(hasCacheDirective(policyCc, "public"), false);
    assert.equal(hasCacheDirective(policyCc, "no-store"), false);
    const policyEtag = policyRes.headers.get("etag");
    assert.ok(policyEtag && policyEtag.length > 0);
    const policy304 = await client.getLendingPolicy({ target: "base", ifNoneMatch: policyEtag });
    assert.equal(policy304.status, 304);

    const stuCode = generateSyntheticStudentCode("R19LN");
    const { token, user } = await registerAndVerifyStudent(client, {
      studentCode: stuCode,
      displayName: "Loan Duration Student",
      email: `${stuCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "LoanDurPass!2026",
    });
    const userId = user.id ?? 0;

    try {
      const badDuration = await client.studentCreateHold(
        { counterId: d9.id, needExtensionCord: false, requestedLoanMinutes: 45 },
        { bearerToken: token },
      );
      assertProblemDetailSchema(badDuration, 400, "VALIDATION_ERROR", "requestedLoanMinutes=45");

      const overDefaultMax180 = await client.studentCreateHold(
        { counterId: d9.id, needExtensionCord: false, requestedLoanMinutes: 180 },
        { bearerToken: token },
      );
      assertProblemDetailSchema(
        overDefaultMax180,
        400,
        "VALIDATION_ERROR",
        "requestedLoanMinutes=180 > default maxLoanDurationMinutes=120",
      );

      const overMaxDuration = await client.studentCreateHold(
        { counterId: d9.id, needExtensionCord: false, requestedLoanMinutes: 300 },
        { bearerToken: token },
      );
      assertProblemDetailSchema(
        overMaxDuration,
        400,
        "VALIDATION_ERROR",
        "requestedLoanMinutes > maxLoanDurationMinutes",
      );

      const hold60 = await client.studentCreateHold(
        { counterId: d9.id, needExtensionCord: false, requestedLoanMinutes: 60 },
        { bearerToken: token },
      );
      assert.equal(hold60.status, 201);
      assert.equal(hold60.json?.requestedLoanMinutes, 60);
      tracker.trackHold({
        holdId: hold60.json?.holdId ?? 0,
        studentCode: stuCode,
        bearerToken: token,
      });

      const checkout60 = await client.staffCheckout(staffToken, {
        studentCodeOrQr: hold60.json?.qrPayload ?? stuCode,
        counterId: d9.id,
        holdId: hold60.json?.holdId,
      });
      assert.equal(checkout60.status, 201);
      assert.ok(checkout60.json);
      assert.equal(checkout60.json.requestedLoanMinutes, 60);
      const loanTtlMs =
        Date.parse(checkout60.json.dueAt) - Date.parse(checkout60.json.checkedOutAt);
      assert.ok(Math.abs(loanTtlMs - 60 * 60_000) <= 2000);
      tracker.trackLoan({ loanId: checkout60.json.loanId, counterId: d9.id });

      // Outside 5-minute window -> 409 EXTENSION_WINDOW_NOT_OPEN
      const earlyExt = await client.studentExtendLoan(
        checkout60.json.loanId,
        { extendMinutes: 30 },
        { bearerToken: token },
      );
      assertProblemDetailSchema(
        earlyExt,
        409,
        "EXTENSION_WINDOW_NOT_OPEN",
        "extend with 60m remaining",
      );

      if (config.mockMode) {
        // Exact boundary 5:01 remaining -> rejected; 5:00 remaining -> allowed.
        const at5m01s = await client.studentExtendLoan(
          checkout60.json.loanId,
          { extendMinutes: 30 },
          {
            bearerToken: token,
            headers: { "X-Mock-Now-Offset-Ms": String(55 * 60_000 - 1000) },
          },
        );
        assertProblemDetailSchema(
          at5m01s,
          409,
          "EXTENSION_WINDOW_NOT_OPEN",
          "exact boundary 5:01 remaining",
        );

        const at5m00s = await client.studentExtendLoan(
          checkout60.json.loanId,
          { extendMinutes: 30 },
          {
            bearerToken: token,
            headers: { "X-Mock-Now-Offset-Ms": String(55 * 60_000) },
          },
        );
        assert.equal(at5m00s.status, 200);
        assert.equal(at5m00s.json?.extensionCount, 1);
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
      if (userId > 0) {
        await client.adminPatchUser(adminToken, userId, { enabled: false });
      }
    }
  });

  await it("R19-4 & R19-3: serves GET /api/v1/rooms/floor-map and public Cache-Control + ETag 304 revalidation", async () => {
    const [d9Floor3, tqbFloor3, badFloor, missingBldg] = await Promise.all([
      client.getFloorMap({ buildingCode: "D9", floorNumber: 3 }, { target: "base" }),
      client.getFloorMap({ buildingCode: "TQB", floorNumber: 3 }, { target: "base" }),
      client.request("GET", "/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=0", {
        target: "base",
      }),
      client.getFloorMap({ buildingCode: "ZZ9", floorNumber: 1 }, { target: "base" }),
    ]);

    assert.equal(d9Floor3.status, 200);
    assert.equal(d9Floor3.json?.buildingCode, "D9");
    assert.equal(d9Floor3.json?.floorNumber, 3);
    const d9Codes = (d9Floor3.json?.rooms ?? []).map((r) => r.room.code).sort();
    assert.ok(d9Codes.includes("D9-302") && d9Codes.includes("D9-306"));

    assert.equal(tqbFloor3.status, 200);
    const tqbCodes = (tqbFloor3.json?.rooms ?? []).map((r) => r.room.code).sort();
    assert.ok(
      tqbCodes.includes("TQB-301") && tqbCodes.includes("TQB-302") && tqbCodes.includes("TQB-303"),
    );

    assertProblemDetailSchema(badFloor, 400, "VALIDATION_ERROR", "floorNumber=0");
    assertProblemDetailSchema(missingBldg, 404, "RESOURCE_NOT_FOUND", "unknown building floor-map");

    const floorEtag = d9Floor3.headers.get("etag");
    assert.ok(floorEtag && floorEtag.length > 0);
    const floor304 = await client.getFloorMap(
      { buildingCode: "D9", floorNumber: 3 },
      { target: "base", ifNoneMatch: floorEtag },
    );
    assert.equal(floor304.status, 304);

    // Public read endpoints must emit Cache-Control: no-cache, private (never max-age=15 or public) and honor ETag 304 Not Modified.
    const [bldgRes, countersRes, roomsRes, roomMapRes] = await Promise.all([
      client.getBuildings({ target: "base" }),
      client.getCounters(undefined, { target: "base" }),
      client.getRooms({ buildingCode: "D9" }, { target: "base" }),
      client.getRoomMap("D9-306", undefined, { target: "base" }),
    ]);
    assert.equal(bldgRes.status, 200);
    assert.equal(countersRes.status, 200);
    assert.equal(roomsRes.status, 200);
    assert.equal(roomMapRes.status, 200);
    for (const [label, res] of [
      ["floor-map", d9Floor3],
      ["buildings", bldgRes],
      ["counters", countersRes],
      ["rooms", roomsRes],
      ["room-map", roomMapRes],
    ] as const) {
      const cc = res.headers.get("cache-control");
      assert.equal(hasCacheDirective(cc, "no-cache"), true, `${label} missing no-cache: ${String(cc)}`);
      assert.equal(hasCacheDirective(cc, "private"), true, `${label} missing private: ${String(cc)}`);
      assert.equal(hasCacheDirective(cc, "max-age=15"), false, `${label} leaked max-age=15: ${String(cc)}`);
      assert.equal(hasCacheDirective(cc, "public"), false, `${label} leaked public: ${String(cc)}`);
      assert.equal(hasCacheDirective(cc, "no-store"), false, `${label} must not emit no-store: ${String(cc)}`);
    }
    const bldgEtag = bldgRes.headers.get("etag");
    assert.ok(bldgEtag);
    const bldg304 = await client.getBuildings({ target: "base", ifNoneMatch: bldgEtag });
    assert.equal(bldg304.status, 304);
    const countersEtag = countersRes.headers.get("etag");
    assert.ok(countersEtag);
    const counters304 = await client.getCounters(undefined, { target: "base", ifNoneMatch: countersEtag });
    assert.equal(counters304.status, 304);
  });
});
