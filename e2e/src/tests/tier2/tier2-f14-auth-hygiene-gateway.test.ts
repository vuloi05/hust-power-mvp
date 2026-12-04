import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { generateSyntheticStudentCode, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer } from "../../mock-server.js";
import {
  assertProblemDetailSchema,
  buildLegacyPasswords,
  createAuthenticatedStudent,
  obtainAdminToken,
  obtainReadOnlyStudentToken,
} from "../tier1/_helpers.js";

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
    const reg = await client.register({
      studentCode: code,
      displayName: "AI Revocation Probe",
      email: `${code.toLowerCase()}@sis.hust.edu.vn`,
      password: syntheticPassword,
    });
    assert.equal(reg.status, 201);
    const token = reg.json?.token ?? "";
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
});
