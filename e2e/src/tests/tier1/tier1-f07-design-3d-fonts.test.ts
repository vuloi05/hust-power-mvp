import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertValidCueKeys,
  discoverFontUrlsFromCss,
  discoverHtmlAssets,
  obtainAdminToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #07 — Hust Power Design System, 2D/3D Campus & Font/CSP", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("serves Hust Power SPA HTML shell with #root mount point, vi lang, and zero Round 1 Foundation copy", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const contentType = (spa.headers.get("content-type") ?? "").toLowerCase();
    assert.ok(contentType.includes("text/html"));
    assert.ok(spa.rawText.includes('<div id="root">'));
    assert.match(spa.rawText, /<html[^>]*\blang=["']vi["']/i);
    assert.match(spa.rawText, /<meta[^>]*\bname=["']viewport["']/i);
    assert.match(spa.rawText, /<title>[^<]*Hust Power[^<]*<\/title>/i);
    assert.equal(
      spa.rawText.includes("Round 1 Foundation"),
      false,
      "Stale Round 1 Foundation copy leaked in HTML shell",
    );
  });

  await it("references and serves bundled JS module and CSS stylesheet assets cleanly", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);
    assert.ok(assets.scripts.length >= 1, "Expected at least 1 script asset in SPA HTML");
    assert.ok(assets.stylesheets.length >= 1, "Expected at least 1 stylesheet asset in SPA HTML");

    for (const scriptPath of assets.scripts) {
      const jsRes = await client.getText(scriptPath, { target: "base" });
      assert.equal(jsRes.status, 200);
      assert.ok((jsRes.headers.get("content-type") ?? "").toLowerCase().includes("javascript"));
      assert.ok(jsRes.rawText.length > 0);
      assert.equal(
        jsRes.rawText.includes("Round 1 Foundation"),
        false,
        `Stale Round 1 Foundation copy leaked in ${scriptPath}`,
      );
    }

    for (const cssPath of assets.stylesheets) {
      const cssRes = await client.getText(cssPath, { target: "base" });
      assert.equal(cssRes.status, 200);
      assert.ok((cssRes.headers.get("content-type") ?? "").toLowerCase().includes("text/css"));
      assert.ok(cssRes.rawText.length > 0);
    }
  });

  await it("bundles self-hosted fonts as static .woff2 files with zero inline data:font/ URIs or external CDNs", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);

    const forbiddenCdnHosts = [
      "fonts.googleapis.com",
      "fonts.gstatic.com",
      "cdn.jsdelivr.net",
      "unpkg.com",
    ];
    for (const host of forbiddenCdnHosts) {
      assert.equal(spa.rawText.includes(host), false, `Found forbidden CDN ${host} in HTML`);
    }

    const discoveredFonts: string[] = [];
    for (const cssPath of assets.stylesheets) {
      const cssRes = await client.getText(cssPath, { target: "base" });
      assert.equal(cssRes.status, 200);
      for (const host of forbiddenCdnHosts) {
        assert.equal(cssRes.rawText.includes(host), false, `Found forbidden CDN ${host} in ${cssPath}`);
      }
      // Bug #1 regression gate: never inline data:font/ URIs blocked by CSP font-src 'self'.
      assert.equal(
        /data:(?:font|application\/font)/i.test(cssRes.rawText),
        false,
        `Inline data:font/ URI found in served CSS ${cssPath}`,
      );
      for (const fontUrl of discoverFontUrlsFromCss(cssRes.rawText, cssPath)) {
        if (!discoveredFonts.includes(fontUrl)) {
          discoveredFonts.push(fontUrl);
        }
      }
    }

    const firstFont = discoveredFonts[0];
    assert.ok(firstFont, "Expected at least one self-hosted .woff2 font asset in served CSS");

    const fontRes = await client.getText(firstFont, {
      target: "base",
    });
    assert.equal(fontRes.status, 200);
    const fontCt = (fontRes.headers.get("content-type") ?? "").toLowerCase();
    assert.equal(fontCt.includes("text/html"), false, "Font asset fell back to SPA HTML");
    assert.ok(fontRes.rawText.length > 0);

    if (process.env["E2E_CHECK_FRONTEND_DIST"] === "1") {
      const distDir = path.resolve(process.cwd(), "..", "frontend", "dist");
      assert.equal(existsSync(distDir), true, `Missing built frontend/dist at ${distDir}`);
      const distHtml = readFileSync(path.join(distDir, "index.html"), "utf8");
      assert.match(distHtml, /<title>[^<]*Hust Power[^<]*<\/title>/i);
      const distAssetsDir = path.join(distDir, "assets");
      const assetFiles = readdirSync(distAssetsDir);
      const cssFiles = assetFiles.filter((f) => f.endsWith(".css"));
      const woff2Files = assetFiles.filter((f) => f.endsWith(".woff2"));
      assert.ok(cssFiles.length >= 1, "Expected built CSS files in frontend/dist/assets");
      assert.ok(woff2Files.length >= 1, "Expected emitted .woff2 files in frontend/dist/assets");
      for (const cssFile of cssFiles) {
        const cssBody = readFileSync(path.join(distAssetsDir, cssFile), "utf8");
        assert.equal(
          /data:(?:font|application\/font)/i.test(cssBody),
          false,
          `Built CSS ${cssFile} still contains inline data:font/ URI`,
        );
      }
    }
  });

  await it("enforces self-hosted CSP font-src and connect-src policies on SPA shell", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const csp = spa.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("font-src 'self'"));
    assert.ok(csp.includes("connect-src 'self'"));
  });

  await it("exposes 3D campus silhouette types, architecturalCueKeys, and coordinates across all 14 buildings", async () => {
    const res = await client.getBuildings();
    assert.equal(res.status, 200);
    assert.ok(res.json);

    for (const b of res.json) {
      assertValidCueKeys(b.architecturalCueKeys, b.code);
    }

    const byCode = new Map(res.json.map((b) => [b.code, b]));
    assert.equal(byCode.get("C1")?.silhouetteType, "C1_WINGED_HALL");
    assert.equal(byCode.get("C7")?.silhouetteType, "E_SHAPED_TOWER");
    assert.equal(byCode.get("TQB")?.silhouetteType, "LIBRARY_PODIUM_TOWER");
    assert.equal(byCode.get("D9")?.silhouetteType, "LECTURE_SLAB_HIGHLIGHT");
    assert.equal(byCode.get("D4")?.silhouetteType, "LECTURE_SLAB_HIGHLIGHT");
    assert.equal(byCode.get("TC")?.silhouetteType, "LECTURE_SLAB_HIGHLIGHT");

    const coords = new Set(res.json.map((b) => `${b.mapX}:${b.mapZ}`));
    assert.equal(coords.size, res.json.length, "Expected unique 3D map coordinates for all 14 buildings");
  });

  await it("exposes auth provider metadata and user mustSetPassword / authProvider flags for minimalist /login and popup flows", async () => {
    const [providersRes, adminToken] = await Promise.all([
      client.getAuthProviders({ target: "base" }),
      obtainAdminToken(client),
    ]);
    assert.equal(providersRes.status, 200);
    assert.ok(providersRes.json);
    assert.deepEqual(
      Object.keys(providersRes.json).sort(),
      ["allowedEmailDomains", "avatarUploadEnabled", "demoQuickLoginEnabled", "registrationEnabled"],
    );
    assert.equal(typeof providersRes.json.registrationEnabled, "boolean");
    assert.equal(typeof providersRes.json.demoQuickLoginEnabled, "boolean");
    assert.equal(typeof providersRes.json.avatarUploadEnabled, "boolean");
    assert.ok(Array.isArray(providersRes.json.allowedEmailDomains));

    const meRes = await client.getMe({
      target: "base",
      bearerToken: adminToken,
    });
    assert.equal(meRes.status, 200);
    assert.equal(typeof meRes.json?.user.mustSetPassword, "boolean");
    assert.equal(meRes.json?.user.mustSetPassword, false);
    assert.equal(typeof meRes.json?.user.authProvider, "string");
    assert.ok((meRes.json?.user.authProvider ?? "").length > 0);
    assert.ok(
      meRes.json?.user.avatarUrl === null || typeof meRes.json?.user.avatarUrl === "string",
      "Expected AuthUserView.avatarUrl to be string | null",
    );
  });
});
