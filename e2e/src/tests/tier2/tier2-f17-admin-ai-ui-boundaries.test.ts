import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { runCdpRoutesAudit } from "../../cdp-browser.js";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  createAuthenticatedStudent,
  discoverHtmlAssets,
  loginWithCookie,
  obtainAdminToken,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #17 — Admin AI Boundaries & Multi-Viewport UI Symmetry", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("rejects invalid PUT /api/v1/ai/admin/config values with 400 VALIDATION_ERROR", async () => {
    const adminToken = await obtainAdminToken(client);
    const [badTempHigh, badTempLow, badTokensLow, badTokensHigh, badRateAnon, badProvider] =
      await Promise.all([
        client.adminUpdateAiConfig(adminToken, { temperature: 1.6 }),
        client.adminUpdateAiConfig(adminToken, { temperature: -0.1 }),
        client.adminUpdateAiConfig(adminToken, { maxTokens: 64 }),
        client.adminUpdateAiConfig(adminToken, { maxTokens: 9000 }),
        client.adminUpdateAiConfig(adminToken, { rateLimitRpmAnonymous: 0 }),
        client.adminUpdateAiConfig(adminToken, { primaryProvider: "unknown_provider" }),
      ]);

    assertProblemDetailSchema(badTempHigh, 400, "VALIDATION_ERROR", "temperature > 1.5");
    assertProblemDetailSchema(badTempLow, 400, "VALIDATION_ERROR", "temperature < 0");
    assertProblemDetailSchema(badTokensLow, 400, "VALIDATION_ERROR", "maxTokens < 128");
    assertProblemDetailSchema(badTokensHigh, 400, "VALIDATION_ERROR", "maxTokens > 8192");
    assertProblemDetailSchema(badRateAnon, 400, "VALIDATION_ERROR", "rateLimitRpmAnonymous <= 0");
    assertProblemDetailSchema(badProvider, 400, "VALIDATION_ERROR", "invalid AI primaryProvider");
  });

  await it("rejects whitespace-only model names across all 6 AI model fields with 400 VALIDATION_ERROR", async () => {
    const adminToken = await obtainAdminToken(client);
    const beforeCfg = await client.adminGetAiConfig(adminToken);
    assert.equal(beforeCfg.status, 200);

    const modelFields = [
      "groqModel",
      "groqFallbackModel",
      "openrouterModel",
      "openrouterFallbackModel",
      "orcarouterModel",
      "orcarouterFallbackModel",
    ] as const;

    const responses = await Promise.all(
      modelFields.map((field) => client.adminUpdateAiConfig(adminToken, { [field]: "   " })),
    );

    for (let i = 0; i < modelFields.length; i += 1) {
      const field = modelFields[i];
      const res = responses[i];
      assert.ok(res !== undefined && field !== undefined);
      assertProblemDetailSchema(res, 400, "VALIDATION_ERROR", `whitespace-only ${field}`);
    }

    const afterCfg = await client.adminGetAiConfig(adminToken);
    assert.equal(afterCfg.status, 200);
    for (const field of modelFields) {
      assert.equal(afterCfg.json?.[field], beforeCfg.json?.[field]);
    }
  });

  await it("rejects invalid range query on GET /api/v1/ai/admin/usage with 400 VALIDATION_ERROR", async () => {
    const adminToken = await obtainAdminToken(client);
    const res = await client.adminGetAiUsage(adminToken, "999d");
    assertProblemDetailSchema(res, 400, "VALIDATION_ERROR", "invalid AI usage range");
  });

  await it("never exposes unmasked Groq, OrcaRouter, or OpenRouter API keys across AI admin endpoints", async () => {
    const adminToken = await obtainAdminToken(client);
    const [cfg, router, usage] = await Promise.all([
      client.adminGetAiConfig(adminToken),
      client.adminGetAiRouterStatus(adminToken),
      client.adminGetAiUsage(adminToken, "30d"),
    ]);

    for (const [label, res] of [
      ["config", cfg],
      ["router-status", router],
      ["usage", usage],
    ] as const) {
      assert.equal(res.status, 200);
      assert.equal(/gsk_[A-Za-z0-9]{16,}/.test(res.rawText), false, `Unmasked gsk_ key in ${label}`);
      assert.equal(
        /sk-or-v1-[A-Za-z0-9]{16,}/.test(res.rawText),
        false,
        `Unmasked sk-or-v1- key in ${label}`,
      );
      assert.equal(
        /sk-orca-[A-Za-z0-9_-]{16,}/.test(res.rawText),
        false,
        `Unmasked sk-orca- key in ${label}`,
      );
    }
  });

  await it("restricts autonomous student mutations when studentAutoToolsEnabled=false and restores cleanly", async () => {
    const adminToken = await obtainAdminToken(client);
    const { token: studentToken } = await createAuthenticatedStudent(client, "F17AT");
    const original = await client.adminGetAiConfig(adminToken);
    assert.equal(original.status, 200);

    try {
      const disabled = await client.adminUpdateAiConfig(adminToken, {
        studentAutoToolsEnabled: false,
      });
      assert.equal(disabled.status, 200);
      assert.equal(disabled.json?.studentAutoToolsEnabled, false);

      const holdChat = await client.aiChat(
        { message: "Giu pin 100W o quay D9-T1 giup toi" },
        { bearerToken: studentToken },
      );
      const readChat = await client.aiChat(
        { message: "Phong D9 nao con o cam?" },
        { bearerToken: studentToken },
      );
      assert.equal(holdChat.status, 200);
      assert.equal(holdChat.json?.pendingAction, null);
      assert.equal((holdChat.json?.stateChanged ?? []).length, 0);
      assert.equal(readChat.status, 200);
      assert.ok((readChat.json?.reply ?? "").trim().length > 0);
    } finally {
      await client.adminUpdateAiConfig(adminToken, {
        studentAutoToolsEnabled: original.json?.studentAutoToolsEnabled ?? true,
      });
    }
  });

  await it("enforces zero data:font/, zero external CDNs, and connect-src 'self' for AI SSE", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const csp = spa.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("connect-src 'self'"));

    const assets = discoverHtmlAssets(spa.rawText);
    for (const cssPath of assets.stylesheets) {
      const cssRes = await client.getText(cssPath, { target: "base" });
      assert.equal(cssRes.status, 200);
      assert.equal(/data:(?:font|application\/font)/i.test(cssRes.rawText), false);
      assert.equal(cssRes.rawText.includes("fonts.googleapis.com"), false);
    }
  });

  await it("audits authenticated browser DOM geometry across 375, 768, 1280, and 1920 viewports via headless CDP", async () => {
    const adminSession = await loginWithCookie(client, config.adminUsername, config.adminPassword);
    const cookieValue = adminSession.cookie.slice("HUST_POWER_SESSION=".length);
    const routes = ["/", "/lending", "/staff", "/admin/ai", "/403"];
    const results = await runCdpRoutesAudit(
      config.baseUrl,
      routes,
      [
        { width: 375, height: 812, mobile: true },
        { width: 768, height: 1024, mobile: false },
        { width: 1280, height: 720, mobile: false },
        { width: 1920, height: 1080, mobile: false },
      ],
      config.requestTimeoutMs,
      {
        cookies: [{ name: "HUST_POWER_SESSION", value: cookieValue, url: config.baseUrl }],
      },
    );

    assert.equal(results.length, 20);
    for (const metric of results) {
      assert.equal(
        metric.overflowX,
        false,
        `Horizontal overflow detected on ${metric.route} @ ${metric.viewport}: scrollWidth=${metric.scrollWidth}, innerWidth=${metric.innerWidth}`,
      );
      assert.equal(
        metric.linkButtonsUnderlined,
        0,
        `Underlined <a class="pl-btn"> detected on ${metric.route} @ ${metric.viewport}`,
      );
      if (metric.innerWidth >= 768) {
        assert.equal(
          metric.mobileControlsVisible,
          false,
          `Desktop viewport ${metric.viewport} leaked visible .pl-ws-mobile-controls on ${metric.route}`,
        );
      }
      assert.ok(
        metric.adjacentControlHeightDiffPx <= 2,
        `Adjacent control height mismatch (${metric.adjacentControlHeightDiffPx}px) on ${metric.route} @ ${metric.viewport}`,
      );
      assert.equal(
        metric.consoleErrorCount,
        0,
        `Unexpected browser console/page errors on ${metric.route} @ ${metric.viewport}`,
      );
      if (metric.route === "/lending" || metric.route === "/staff" || metric.route === "/admin/ai") {
        assert.equal(
          metric.resolvedPathname,
          metric.route,
          `Authenticated route ${metric.route} unexpectedly redirected to ${metric.resolvedPathname}`,
        );
        assert.equal(
          metric.aiTriggerOverlapFooter,
          false,
          `AI trigger overlaps footer text/controls on ${metric.route} @ ${metric.viewport}`,
        );
      }
      if (metric.route === "/admin/ai") {
        assert.equal(
          metric.hasSvgChart,
          true,
          `Expected SVG chart on /admin/ai @ ${metric.viewport}`,
        );
      }
    }
  });
});
