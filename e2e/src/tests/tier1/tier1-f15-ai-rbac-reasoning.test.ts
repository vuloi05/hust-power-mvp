import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertAiUsagePayload,
  assertNoCotOrToolLeak,
  assertNoEmoji,
  assertProblemDetailSchema,
  obtainAdminToken,
  obtainReadOnlyStudentToken,
  obtainStaffToken,
} from "./_helpers.js";

const VIETNAMESE_CHAR_PATTERN = /[\u00C0-\u024F\u1E00-\u1EFF]/;
const JAPANESE_CHAR_PATTERN = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

await describe("Tier 1 Feature #15 — AI 4-Role RBAC & Multilingual Reasoning", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("rejects ANONYMOUS AI chat (401 UNAUTHORIZED_STAFF) and serves authenticated student read-only inquiry", async () => {
    const [anonJson, anonSse] = await Promise.all([
      client.aiChat({
        message: "Phong D9 nao con o cam?",
        language: "vi",
        stream: false,
      }),
      client.aiChatStream({
        message: "Phong D9 nao con o cam?",
        language: "vi",
        stream: true,
      }),
    ]);
    assertProblemDetailSchema(anonJson, 401, "UNAUTHORIZED_STAFF", "T1-F15 anonymous JSON chat");
    assert.equal(anonSse.status, 401);

    const stuToken = await obtainReadOnlyStudentToken(client);
    const res = await client.aiChat(
      {
        message: "Phong D9 nao con o cam?",
        language: "vi",
        stream: false,
      },
      { bearerToken: stuToken },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json?.role, "ROLE_STUDENT");
    assert.equal(res.json?.pendingAction, null);
    assert.equal((res.json?.stateChanged ?? []).length, 0);
    assert.ok((res.json?.reply ?? "").includes("D9"));
    assertNoEmoji(res.rawText, "T1-F15 student read-only chat");
    assertNoCotOrToolLeak(res.rawText, "T1-F15 student read-only chat");
  });

  await it("responds in requested vi, en, and ja languages without CoT or tool tag leaks", async () => {
    const stuToken = await obtainReadOnlyStudentToken(client);
    const [viRes, enRes, jaRes] = await Promise.all([
      client.aiChat({ message: "Toi can tim phong hoc co o cam o D9", language: "vi" }, { bearerToken: stuToken }),
      client.aiChat({ message: "Find an available room with 100W counter near D9", language: "en" }, { bearerToken: stuToken }),
      client.aiChat({ message: "D9のコンセントがある部屋を教えてください", language: "ja" }, { bearerToken: stuToken }),
    ]);

    assert.equal(viRes.status, 200);
    assert.equal(enRes.status, 200);
    assert.equal(jaRes.status, 200);

    assert.equal(VIETNAMESE_CHAR_PATTERN.test(viRes.json?.reply ?? ""), true);
    const enReply = (enRes.json?.reply ?? "").trim();
    assert.ok(
      /[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(enReply) &&
        !JAPANESE_CHAR_PATTERN.test(enReply) &&
        !/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(enReply),
      `Expected English reply without Vietnamese/Japanese leakage, got "${enReply}"`,
    );
    assert.equal(JAPANESE_CHAR_PATTERN.test(jaRes.json?.reply ?? ""), true);

    for (const [label, res] of [
      ["vi", viRes],
      ["en", enRes],
      ["ja", jaRes],
    ] as const) {
      assertNoEmoji(res.rawText, `T1-F15 ${label}`);
      assertNoCotOrToolLeak(res.rawText, `T1-F15 ${label}`);
    }
  });

  await it("allows ROLE_STUDENT to query own lending/desk status and read scoped history", async () => {
    const login = await client.login({
      username: config.studentUsername,
      password: config.studentPassword,
    });
    assert.equal(login.status, 200);
    const stuToken = login.json?.token ?? "";
    const convId = `t1f15_stu_${Date.now()}`;

    const chatRes = await client.aiChat(
      {
        message: "Kiem tra trang thai muon pin va ban hoc cua toi",
        conversationId: convId,
        language: "vi",
      },
      { bearerToken: stuToken },
    );
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.json?.role, "ROLE_STUDENT");
    const toolsUsed = chatRes.json?.toolsUsed ?? [];
    assert.ok(toolsUsed.length >= 1, "Expected at least 1 tool invocation on student status query");
    for (const toolName of toolsUsed) {
      assert.ok(toolName.trim().length > 0, "Expected non-empty tool name");
    }
    assert.ok((chatRes.json?.reply ?? "").trim().length > 0);

    const historyRes = await client.aiHistory(convId, { bearerToken: stuToken });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.json?.conversationId, convId);
    assert.ok((historyRes.json?.messages.length ?? 0) >= 2);
  });

  await it("allows ROLE_STAFF to query counter lending status within staff scope", async () => {
    const staffToken = await obtainStaffToken(client);
    const staffRes = await client.aiChat(
      {
        message: "Kiem tra don muon pin tai quay D9-T1",
        language: "vi",
      },
      { bearerToken: staffToken },
    );
    assert.equal(staffRes.status, 200);
    assert.equal(staffRes.json?.role, "ROLE_STAFF");
    assert.equal(staffRes.json?.pendingAction, null);
    assert.ok((staffRes.json?.reply ?? "").includes("D9-T1"));
  });

  await it("allows ROLE_ADMIN to access /api/v1/ai/admin/config, router-status, and usage", async () => {
    const adminToken = await obtainAdminToken(client);
    const [cfgRes, routerRes, usageRes] = await Promise.all([
      client.adminGetAiConfig(adminToken),
      client.adminGetAiRouterStatus(adminToken),
      client.adminGetAiUsage(adminToken, "24h"),
    ]);

    assert.equal(cfgRes.status, 200);
    assert.equal(typeof cfgRes.json?.guestChatEnabled, "boolean");
    assert.equal(typeof cfgRes.json?.studentAutoToolsEnabled, "boolean");
    assert.equal(typeof cfgRes.json?.rtkCompressionEnabled, "boolean");
    assert.ok((cfgRes.json?.rateLimitRpmAnonymous ?? 0) >= 1);

    assert.equal(routerRes.status, 200);
    assert.ok(Array.isArray(routerRes.json?.keys));

    assert.equal(usageRes.status, 200);
    assert.equal(usageRes.json?.range, "24h");
    assert.equal(typeof usageRes.json?.summary.totalRequests, "number");
    assert.ok(
      (usageRes.json?.summary.totalRequests ?? 0) >= 1,
      `Expected >= 1 AI request recorded in usage telemetry, got ${usageRes.json?.summary.totalRequests}`,
    );
  });

  await it("emits structured usage telemetry metadata on every AI chat completion", async () => {
    const stuToken = await obtainReadOnlyStudentToken(client);
    const res = await client.aiChat(
      {
        message: "Check 100W battery availability at TQB-T3",
        language: "en",
      },
      { bearerToken: stuToken },
    );
    assert.equal(res.status, 200);
    assertAiUsagePayload(res.json?.usage, "T1-F15 usage telemetry");
  });
});
