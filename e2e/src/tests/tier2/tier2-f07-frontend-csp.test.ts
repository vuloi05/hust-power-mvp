import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient, hasCacheDirective } from "../../client.js";
import { loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  discoverFontUrlsFromCss,
  discoverHtmlAssets,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #07 — Frontend SPA Fallback, Strict CSP & Self-Hosted Asset Caching", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("serves SPA fallback HTML on M2/R3 client deep-links while returning 404 JSON on missing /api/* routes", async () => {
    const routes = [
      "/login",
      "/forgot-password",
      "/map",
      "/map/D9/D9-306",
      "/lending",
      "/staff",
      "/staff/terminal",
      "/admin/users",
      "/403",
    ];
    const [routeResponses, missingApi] = await Promise.all([
      Promise.all(routes.map((route) => client.getText(route, { target: "base" }))),
      client.request("GET", "/api/v1/no-such-route", { target: "base" }),
    ]);

    for (let i = 0; i < routes.length; i += 1) {
      const spaRes = routeResponses[i];
      assert.ok(spaRes, `Missing response for ${routes[i]}`);
      assert.equal(spaRes.status, 200, `Expected 200 on ${routes[i]}`);
      assert.ok((spaRes.headers.get("content-type") ?? "").toLowerCase().includes("text/html"));
      assert.ok(spaRes.rawText.includes('<div id="root">'));
      assert.equal(hasCacheDirective(spaRes.headers.get("cache-control"), "no-cache"), true);
      assert.match(spaRes.rawText, /<title>[^<]*Hust Power[^<]*<\/title>/i);
      assert.equal(spaRes.rawText.includes("Round 1 Foundation"), false);
    }

    assertProblemDetailSchema(missingApi, 404, "RESOURCE_NOT_FOUND", "missing /api/v1 route");
  });

  await it("enforces strict Content-Security-Policy directives without wildcard or Google Fonts hosts", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const csp = spa.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("font-src 'self'"));
    assert.ok(csp.includes("connect-src 'self'"));
    assert.ok(csp.includes("img-src 'self' data: blob: https://res.cloudinary.com"));
    assert.equal(csp.includes("fonts.googleapis.com"), false);
    assert.equal(csp.includes("fonts.gstatic.com"), false);
    assert.equal(/\s\*\s/.test(csp), false);
  });

  await it("serves dynamically discovered JS and CSS assets with valid MIME, zero data:font/, and zero external CDNs", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);
    assert.ok(assets.scripts.length >= 1);
    assert.ok(assets.stylesheets.length >= 1);

    const externalCdnMarkers = [
      "fonts.googleapis.com",
      "fonts.gstatic.com",
      "unpkg.com",
      "cdn.jsdelivr.net",
    ];

    for (const jsPath of assets.scripts) {
      const res = await client.getText(jsPath, { target: "base" });
      assert.equal(res.status, 200);
      assert.ok((res.headers.get("content-type") ?? "").toLowerCase().includes("javascript"));
      assert.equal(res.rawText.includes("Round 1 Foundation"), false);
      for (const marker of externalCdnMarkers) {
        assert.equal(res.rawText.includes(marker), false);
      }
    }

    for (const cssPath of assets.stylesheets) {
      const res = await client.getText(cssPath, { target: "base" });
      assert.equal(res.status, 200);
      assert.ok((res.headers.get("content-type") ?? "").toLowerCase().includes("text/css"));
      // Bug #1 CSP gate: CSS must not inline data:font/ URIs.
      assert.equal(
        /data:(?:font|application\/font)/i.test(res.rawText),
        false,
        `CSS ${cssPath} contains disallowed inline data:font/ URI`,
      );
      for (const marker of externalCdnMarkers) {
        assert.equal(res.rawText.includes(marker), false);
      }
    }
  });

  await it("serves self-hosted .woff2 font binaries without falling back to index.html", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);
    const fontUrls: string[] = [];

    for (const cssPath of assets.stylesheets) {
      const cssRes = await client.getText(cssPath, { target: "base" });
      assert.equal(cssRes.status, 200);
      for (const url of discoverFontUrlsFromCss(cssRes.rawText, cssPath)) {
        if (!fontUrls.includes(url)) {
          fontUrls.push(url);
        }
      }
    }

    assert.ok(fontUrls.length >= 1, "Expected at least 1 self-hosted .woff2 font asset in served CSS");

    for (const fontPath of fontUrls.slice(0, 3)) {
      const fontRes = await client.getText(fontPath, { target: "base" });
      assert.equal(fontRes.status, 200);
      assert.ok(fontRes.rawText.length > 0);
      const ct = (fontRes.headers.get("content-type") ?? "").toLowerCase();
      assert.equal(ct.includes("text/html"), false, `Font ${fontPath} returned HTML fallback`);
    }
  });

  await it("handles conditional ETag match (304) and mismatch (200) on SPA shell and discovered JS bundle", async () => {
    const spaFirst = await client.getText("/", { target: "base" });
    assert.equal(spaFirst.status, 200);
    const spaEtag = spaFirst.headers.get("etag");
    assert.ok(spaEtag && spaEtag.length > 0);

    const [spa304, spa200] = await Promise.all([
      client.getText("/", { target: "base", ifNoneMatch: spaEtag }),
      client.getText("/", { target: "base", ifNoneMatch: '"wrong-etag-spa"' }),
    ]);
    assert.equal(spa304.status, 304);
    assert.equal(spa200.status, 200);

    const assets = discoverHtmlAssets(spaFirst.rawText);
    const jsPath = assets.scripts[0];
    assert.ok(jsPath);
    const jsFirst = await client.getText(jsPath, { target: "base" });
    assert.equal(jsFirst.status, 200);
    const jsEtag = jsFirst.headers.get("etag");
    assert.ok(jsEtag && jsEtag.length > 0);

    const [js304, js200] = await Promise.all([
      client.getText(jsPath, { target: "base", ifNoneMatch: jsEtag }),
      client.getText(jsPath, { target: "base", ifNoneMatch: '"wrong-etag-js"' }),
    ]);
    assert.equal(js304.status, 304);
    assert.equal(js200.status, 200);
  });
});
