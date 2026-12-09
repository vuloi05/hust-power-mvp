import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  generateSyntheticStudentCode,
  hasCacheDirective,
  HttpClient,
} from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertSecurityHeaders,
  discoverHtmlAssets,
  obtainAdminToken,
  obtainStaffToken,
  registerAndVerifyStudent,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #10 — Nginx Cache Policy, Gzip, Method Guard & OWASP Consistency", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("separates Cache-Control no-cache on / from immutable max-age=31536000 on /assets/*", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const rootCc = spa.headers.get("cache-control");
    assert.equal(hasCacheDirective(rootCc, "no-cache"), true);
    assert.equal(hasCacheDirective(rootCc, "immutable"), false);

    const assets = discoverHtmlAssets(spa.rawText);
    for (const assetPath of [...assets.scripts, ...assets.stylesheets]) {
      const assetRes = await client.getText(assetPath, { target: "base" });
      assert.equal(assetRes.status, 200);
      const assetCc = assetRes.headers.get("cache-control");
      assert.equal(
        hasCacheDirective(assetCc, "max-age=31536000"),
        true,
        `Missing max-age=31536000 on ${assetPath}: ${assetCc ?? ""}`,
      );
      assert.equal(
        hasCacheDirective(assetCc, "immutable"),
        true,
        `Missing immutable on ${assetPath}: ${assetCc ?? ""}`,
      );
    }
  });

  await it("enforces Cache-Control no-store on auth (/login,/me,/logout), staff, and admin endpoints including 400/401/403/415", async () => {
    const logoutStudentCode = generateSyntheticStudentCode("T2NLO");
    const regRes = await client.register(
      {
        studentCode: logoutStudentCode,
        displayName: "Nginx NoStore Student",
        email: `${logoutStudentCode.toLowerCase()}@sis.hust.edu.vn`,
        password: "NginxNoStore!2026",
      },
      { target: "base" },
    );
    assert.equal(regRes.status, 201);
    assert.equal(hasCacheDirective(regRes.headers.get("cache-control"), "no-store"), true);

    const nlvCode = generateSyntheticStudentCode("T2NLV");
    const { token: studentToken, sessionCookie: cookie } = await registerAndVerifyStudent(client, {
      studentCode: nlvCode,
      displayName: "Nginx NoStore Verified Student",
      email: `${nlvCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "NginxNoStore!2026",
      target: "base",
    });
    assert.ok(studentToken.length > 0 && cookie.length > 0);

    const [staffToken, adminToken] = await Promise.all([
      obtainStaffToken(client),
      obtainAdminToken(client),
    ]);

    const [okLoans, okAdmin, okMe, err400, err415, err401, err403, errAdmin403, logoutRes] =
      await Promise.all([
        client.getStaffLoans(staffToken, {}, { target: "base" }),
        client.adminGetOverview(adminToken, { target: "base" }),
        client.getMe({ target: "base", cookie }),
        client.request("POST", "/api/v1/auth/login", {
          target: "base",
          body: { username: "", password: "" },
        }),
        client.request("POST", "/api/v1/auth/login", {
          target: "base",
          headers: { "Content-Type": "text/plain" },
          body: "username=x&password=y",
        }),
        client.request("GET", "/api/v1/staff/loans", { target: "base" }),
        client.getStaffLoans(studentToken, {}, { target: "base" }),
        client.adminGetOverview(staffToken, { target: "base" }),
        client.logout({ target: "base", cookie }),
      ]);

    assert.equal(okLoans.status, 200);
    assert.equal(hasCacheDirective(okLoans.headers.get("cache-control"), "no-store"), true);
    assert.equal(okAdmin.status, 200);
    assert.equal(hasCacheDirective(okAdmin.headers.get("cache-control"), "no-store"), true);
    assert.equal(okMe.status, 200);
    assert.equal(hasCacheDirective(okMe.headers.get("cache-control"), "no-store"), true);
    assert.equal(err400.status, 400);
    assert.equal(hasCacheDirective(err400.headers.get("cache-control"), "no-store"), true);
    assert.equal(err415.status, 415);
    assert.equal(hasCacheDirective(err415.headers.get("cache-control"), "no-store"), true);
    assert.equal(err401.status, 401);
    assert.equal(hasCacheDirective(err401.headers.get("cache-control"), "no-store"), true);
    assert.equal(err403.status, 403);
    assert.equal(hasCacheDirective(err403.headers.get("cache-control"), "no-store"), true);
    assert.equal(errAdmin403.status, 403);
    assert.equal(hasCacheDirective(errAdmin403.headers.get("cache-control"), "no-store"), true);
    assert.equal(logoutRes.status, 204);
    assert.equal(hasCacheDirective(logoutRes.headers.get("cache-control"), "no-store"), true);
  });

  await it("compresses large JSON and static assets with gzip and emits Vary: Accept-Encoding", async () => {
    const spa = await client.getText("/", { target: "base" });
    const assets = discoverHtmlAssets(spa.rawText);
    const jsPath = assets.scripts[0];
    assert.ok(jsPath);

    const [buildingsRes, roomsRes, jsRes] = await Promise.all([
      client.getBuildings({ target: "base", acceptGzip: true }),
      client.getRooms({}, { target: "base", acceptGzip: true }),
      client.getText(jsPath, { target: "base", acceptGzip: true }),
    ]);

    for (const [name, res] of [
      ["buildings", buildingsRes],
      ["rooms", roomsRes],
      ["js", jsRes],
    ] as const) {
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-encoding"), "gzip", `Expected gzip on ${name}`);
      assert.ok(
        (res.headers.get("vary") ?? "").toLowerCase().includes("accept-encoding"),
        `Expected Vary: Accept-Encoding on ${name}`,
      );
    }

    const cssPath = assets.stylesheets[0];
    if (cssPath && config.mockMode) {
      const cssRes = await client.getText(cssPath, { target: "base", acceptGzip: true });
      assert.equal(cssRes.status, 200);
      assert.equal(cssRes.headers.get("content-encoding"), "gzip");
    }
  });

  await it("rejects disallowed HTTP methods on read API routes and root SPA without 200 or 500", async () => {
    const [postBuildings, deleteCounters, putShifts, postRoot] = await Promise.all([
      client.request("POST", "/api/v1/topology/buildings", { target: "base" }),
      client.request("DELETE", "/api/v1/counters", { target: "base" }),
      client.request("PUT", "/api/v1/shifts/current", { target: "base" }),
      client.request("POST", "/", { target: "base" }),
    ]);

    for (const [label, res] of [
      ["POST buildings", postBuildings],
      ["DELETE counters", deleteCounters],
      ["PUT shifts", putShifts],
    ] as const) {
      assert.ok([404, 405].includes(res.status), `Expected 404/405 for ${label}, got ${res.status}`);
      assert.ok((res.headers.get("content-type") ?? "").toLowerCase().includes("json"));
    }

    assert.ok([404, 405].includes(postRoot.status), `Expected 404/405 for POST /, got ${postRoot.status}`);
  });

  await it("emits consistent OWASP headers across HTML root, discovered JS asset, and proxied API", async () => {
    const spa = await client.getText("/", { target: "base" });
    assertSecurityHeaders(spa.headers, "GET /", true);

    const assets = discoverHtmlAssets(spa.rawText);
    const jsPath = assets.scripts[0];
    assert.ok(jsPath);

    const [jsRes, apiRes] = await Promise.all([
      client.getText(jsPath, { target: "base" }),
      client.getBuildings({ target: "base" }),
    ]);
    assertSecurityHeaders(jsRes.headers, jsPath, true);
    assertSecurityHeaders(apiRes.headers, "/api/v1/topology/buildings (base)");
  });

  await it("rejects disallowed CORS preflight origins on /api/*", async () => {
    const [disallowed, unknownSubdomain] = await Promise.all([
      client.preflightCors("/api/v1/auth/login", "https://evil.attacker.invalid", "POST"),
      client.preflightCors("/api/v1/auth/register", "http://untrusted.local:9999", "POST"),
    ]);
    assert.equal(disallowed.headers.get("access-control-allow-origin"), null);
    assert.equal(unknownSubdomain.headers.get("access-control-allow-origin"), null);
  });
});
