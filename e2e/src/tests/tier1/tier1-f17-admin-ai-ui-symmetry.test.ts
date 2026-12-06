import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { runCdpRoutesAudit } from "../../cdp-browser.js";
import { hasCacheDirective, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { hasButtonNoUnderlineRule, hasDesktopHiddenSelectorRule } from "../../css-parser.js";
import {
  assertSecurityHeaders,
  discoverHtmlAssets,
  loginWithCookie,
  obtainAdminToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #17 — Admin AI Dashboard, Token Usage & UI Symmetry Contracts", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("reads and updates Admin AI config cleanly and restores original settings", async () => {
    const adminToken = await obtainAdminToken(client);
    const initialRes = await client.adminGetAiConfig(adminToken);
    assert.equal(initialRes.status, 200);
    const original = initialRes.json;
    assert.ok(original);

    try {
      const updatedRes = await client.adminUpdateAiConfig(adminToken, {
        primaryProvider: "orcarouter",
        temperature: 0.45,
        maxTokens: 1500,
        customSystemNotes: "Prioritize quiet rooms in TQB during exam weeks.",
      });
      assert.equal(updatedRes.status, 200, `PUT /admin/config failed: ${updatedRes.rawText}`);
      assert.equal(updatedRes.json?.primaryProvider, "orcarouter");
      assert.ok((updatedRes.json?.orcarouterModel ?? "").length > 0);
      assert.ok((updatedRes.json?.orcarouterFallbackModel ?? "").length > 0);
      assert.equal(updatedRes.json?.temperature, 0.45);
      assert.equal(updatedRes.json?.maxTokens, 1500);
      assert.equal(
        updatedRes.json?.customSystemNotes,
        "Prioritize quiet rooms in TQB during exam weeks.",
      );

      const reloaded = await client.adminGetAiConfig(adminToken);
      assert.equal(reloaded.status, 200);
      assert.equal(reloaded.json?.primaryProvider, "orcarouter");
      assert.equal(reloaded.json?.temperature, 0.45);
      assert.equal(reloaded.json?.maxTokens, 1500);
    } finally {
      await client.adminUpdateAiConfig(adminToken, {
        guestChatEnabled: original.guestChatEnabled,
        studentAutoToolsEnabled: original.studentAutoToolsEnabled,
        rtkCompressionEnabled: original.rtkCompressionEnabled,
        rateLimitRpmAnonymous: original.rateLimitRpmAnonymous,
        rateLimitRpmStudent: original.rateLimitRpmStudent,
        rateLimitRpmStaff: original.rateLimitRpmStaff,
        primaryProvider: original.primaryProvider,
        orcarouterModel: original.orcarouterModel,
        orcarouterFallbackModel: original.orcarouterFallbackModel,
        temperature: original.temperature,
        maxTokens: original.maxTokens,
        reasoningEffort: original.reasoningEffort,
        customSystemNotes: original.customSystemNotes,
      });
    }
  });

  await it("returns 9Router key-pool health with strictly masked keys and RTK stats", async () => {
    const adminToken = await obtainAdminToken(client);
    const res = await client.adminGetAiRouterStatus(adminToken);
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.ok(res.json.keys.length >= 1);
    for (const key of res.json.keys) {
      assert.ok(key.keyMask.includes("***"), `Expected masked key, got ${key.keyMask}`);
      assert.equal(/gsk_[A-Za-z0-9]{16,}/.test(key.keyMask), false);
      assert.equal(/sk-or-v1-[A-Za-z0-9]{16,}/.test(key.keyMask), false);
      assert.equal(/sk-orca-[A-Za-z0-9_-]{16,}/.test(key.keyMask), false);
    }
    assert.equal(typeof res.json.rtkCompression.enabled, "boolean");
    assert.ok(res.json.rtkCompression.totalCompressions >= 0);
  });

  await it("returns Admin AI token usage analytics across 24h, 7d, and 30d ranges", async () => {
    const adminToken = await obtainAdminToken(client);
    for (const range of ["24h", "7d", "30d"] as const) {
      const res = await client.adminGetAiUsage(adminToken, range);
      assert.equal(res.status, 200, `Expected 200 on usage?range=${range}`);
      assert.equal(res.json?.range, range);
      assert.ok(res.json?.summary);
      assert.ok(Array.isArray(res.json?.timeSeries));
      assert.ok(Array.isArray(res.json?.byProviderModel));
      assert.ok(Array.isArray(res.json?.byRole));
      assert.ok(Array.isArray(res.json?.recentLogs));
    }
  });

  await it("serves /admin/ai SPA shell and JS bundle containing AI drawer and admin AI routes", async () => {
    const adminAiPage = await client.getText("/admin/ai", { target: "base" });
    assert.equal(adminAiPage.status, 200);
    assert.ok((adminAiPage.headers.get("content-type") ?? "").toLowerCase().includes("text/html"));
    assert.ok(adminAiPage.rawText.includes('<div id="root">'));
    assert.equal(hasCacheDirective(adminAiPage.headers.get("cache-control"), "no-cache"), true);

    const assets = discoverHtmlAssets(adminAiPage.rawText);
    assert.ok(assets.scripts.length >= 1);
    const jsTexts = await Promise.all(
      assets.scripts.map((s) => client.getText(s, { target: "base" })),
    );
    const combinedJs = jsTexts.map((r) => r.rawText).join("\n");
    assert.ok(combinedJs.includes("/admin/ai"), "Expected JS bundle to include /admin/ai route");
    assert.ok(
      combinedJs.includes("/v1/ai/") || combinedJs.includes("/api/v1/ai/"),
      "Expected JS bundle to include /v1/ai/ or /api/v1/ai/ calls",
    );
  });

  await it("enforces .pl-btn no-underline and desktop hiding of .pl-ws-mobile-controls in served CSS", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);
    assert.ok(assets.stylesheets.length >= 1);
    const cssTexts = await Promise.all(
      assets.stylesheets.map((c) => client.getText(c, { target: "base" })),
    );
    const combinedCss = cssTexts.map((r) => r.rawText).join("\n");

    assert.equal(
      hasButtonNoUnderlineRule(combinedCss),
      true,
      "Expected .pl-btn rule with text-decoration: none in served CSS (including grouped/minified selectors)",
    );
    assert.equal(
      hasDesktopHiddenSelectorRule(combinedCss, "pl-ws-mobile-controls"),
      true,
      "Expected @media (...min-width: 768px...) block hiding .pl-ws-mobile-controls with display: none in served CSS",
    );
  });

  await it("verifies SPA route/asset contracts, CSS token hygiene, and real DOM computed geometry", async () => {
    for (const route of ["/", "/lending", "/staff", "/admin/ai"]) {
      const page = await client.getText(route, { target: "base" });
      assert.equal(page.status, 200, `Expected 200 on SPA route ${route}`);
      assert.ok((page.headers.get("content-type") ?? "").toLowerCase().includes("text/html"));
      assert.ok(page.rawText.includes('<div id="root">'));
      assert.equal(hasCacheDirective(page.headers.get("cache-control"), "no-cache"), true);
      assertSecurityHeaders(page.headers, `T1-F17 SPA ${route}`, true);
    }

    const spa = await client.getText("/", { target: "base" });
    const assets = discoverHtmlAssets(spa.rawText);
    const cssTexts = await Promise.all(
      assets.stylesheets.map((c) => client.getText(c, { target: "base" })),
    );
    const combinedCss = cssTexts.map((r) => r.rawText).join("\n");
    assert.equal(
      combinedCss.includes("var(--pl-surface)"),
      false,
      "Served CSS must not reference undefined var(--pl-surface)",
    );
    assert.equal(
      combinedCss.includes("fonts.googleapis.com"),
      false,
      "Served CSS must not reference external Google Fonts CDN",
    );

    const adminSession = await loginWithCookie(client, config.adminUsername, config.adminPassword);
    const cookieVal = adminSession.cookie.slice("HUST_POWER_SESSION=".length);
    const metrics = await runCdpRoutesAudit(
      config.baseUrl,
      ["/", "/admin/ai"],
      [
        { width: 375, height: 812, mobile: true },
        { width: 768, height: 1024, mobile: false },
        { width: 1366, height: 768, mobile: false },
        { width: 1920, height: 1080, mobile: false },
      ],
      config.requestTimeoutMs,
      {
        cookies: [{ name: "HUST_POWER_SESSION", value: cookieVal, url: config.baseUrl }],
      },
    );

    assert.equal(metrics.length, 8);
    for (const m of metrics) {
      assert.equal(m.overflowX, false, `Horizontal overflow on ${m.route} @ ${m.viewport}`);
      assert.equal(m.linkButtonsUnderlined, 0, `Underlined a.pl-btn on ${m.route} @ ${m.viewport}`);
      assert.equal(
        m.aiTriggerOverlapInteractive,
        false,
        `AI trigger overlaps interactive submit button on ${m.route} @ ${m.viewport}`,
      );
      if (m.innerWidth >= 768) {
        assert.equal(m.mobileControlsVisible, false, `Mobile controls visible at ${m.viewport}`);
      }
      assert.ok(
        m.adjacentControlHeightDiffPx <= 2,
        `Control height mismatch (${m.adjacentControlHeightDiffPx}px) on ${m.route} @ ${m.viewport}`,
      );
      if (m.route === "/admin/ai") {
        assert.equal(m.resolvedPathname, "/admin/ai");
        assert.equal(m.hasSvgChart, true, `Expected Admin AI SVG chart on /admin/ai @ ${m.viewport}`);
      }
    }
  });
});
