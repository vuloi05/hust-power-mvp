import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { extractSessionCookie, hasCacheDirective, HttpClient } from "../../client.js";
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
});
