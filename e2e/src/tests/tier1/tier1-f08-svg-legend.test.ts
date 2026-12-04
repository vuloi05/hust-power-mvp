import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import { assertNoEmoji, discoverHtmlAssets } from "./_helpers.js";

await describe("Tier 1 Feature #08 — Tier 1 & Tier 2 Custom Complex SVGs & 4-Channel Legend", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("serves SVG favicon/asset with valid image/svg+xml content-type, zero scripts, and zero emojis", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);

    const svgTarget =
      assets.svgLinks[0] ?? (config.mockMode ? "/favicon.svg" : undefined);

    if (svgTarget) {
      const svgRes = await client.getText(svgTarget, { target: "base" });
      assert.equal(svgRes.status, 200);
      assert.ok((svgRes.headers.get("content-type") ?? "").toLowerCase().includes("image/svg+xml"));
      assert.ok(svgRes.rawText.includes("<svg"));
      assert.ok(svgRes.rawText.includes("viewBox="));
      assert.equal(svgRes.rawText.toLowerCase().includes("<script"), false);
      assertNoEmoji(svgRes.rawText, svgTarget);
      return;
    }

    assert.ok(assets.scripts.length >= 1);
    const jsRes = await client.getText(assets.scripts[0] ?? "", { target: "base" });
    assert.equal(jsRes.status, 200);
    assertNoEmoji(jsRes.rawText, "main JS bundle");
    assert.ok(spa.rawText.includes("<svg") || jsRes.rawText.includes("viewBox"));
  });

  await it("exposes strictly canonical 4-status and 3-zone enums on all seeded room desks", async () => {
    const [d9501, tqb501] = await Promise.all([
      client.getRoomMap("D9-501"),
      client.getRoomMap("TQB-501"),
    ]);

    assert.equal(d9501.status, 200);
    assert.equal(tqb501.status, 200);
    assert.ok(d9501.json);
    assert.ok(tqb501.json);

    const allDesks = [...d9501.json.desks, ...tqb501.json.desks];
    for (const desk of allDesks) {
      assert.ok(["AVAILABLE", "IN_USE", "NO_OUTLET", "MAINTENANCE"].includes(desk.status));
      assert.ok(["WALL_OUTLET", "WINDOW_OUTLET", "CENTER_NO_OUTLET"].includes(desk.zone));
    }

    assert.ok(d9501.json.desks.some((d) => d.status === "NO_OUTLET" && d.hasOutlet === false));
    assert.ok(d9501.json.desks.some((d) => d.status === "MAINTENANCE"));
  });

  await it("exposes canonical outletTypes across room maps and port arrays", async () => {
    const [tqb501, d4302] = await Promise.all([
      client.getRoomMap("TQB-501"),
      client.getRoomMap("D4-302"),
    ]);

    assert.equal(tqb501.status, 200);
    assert.equal(d4302.status, 200);

    const desks = [...(tqb501.json?.desks ?? []), ...(d4302.json?.desks ?? [])];
    for (const desk of desks) {
      for (const outletType of desk.outletTypes) {
        assert.ok(["TWO_PIN", "THREE_PIN", "USB_C"].includes(outletType));
      }
      for (const port of desk.ports) {
        assert.ok(["TWO_PIN", "THREE_PIN", "USB_C"].includes(port.outletType));
      }
      if (desk.hasOutlet) {
        assert.ok(desk.totalPorts >= 1);
        assert.equal(desk.ports.length, desk.totalPorts);
      }
    }
  });

  await it("exposes deterministic roomProfile and extensionCordRecommended metadata for legend rendering", async () => {
    const expected: Array<[string, string]> = [
      ["D9-401", "LECTURE_TIERED"],
      ["D4-302", "CLASSROOM_COMPACT"],
      ["TQB-301", "LIBRARY_STUDY"],
      ["TQB-501", "LIBRARY_GROUP"],
    ];

    for (const [roomCode, profile] of expected) {
      const res = await client.getRoomMap(roomCode);
      assert.equal(res.status, 200);
      assert.equal(res.json?.room.roomProfile, profile);
      for (const desk of res.json?.desks ?? []) {
        assert.equal(typeof desk.extensionCordRecommended, "boolean");
        if (desk.zone === "CENTER_NO_OUTLET") {
          assert.equal(desk.extensionCordRecommended, true);
        }
      }
    }
  });

  await it("contains zero emoji characters in served JS bundle and CSS stylesheet", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);

    for (const scriptPath of assets.scripts) {
      const jsRes = await client.getText(scriptPath, { target: "base" });
      assert.equal(jsRes.status, 200);
      assertNoEmoji(jsRes.rawText, scriptPath);
    }

    for (const cssPath of assets.stylesheets) {
      const cssRes = await client.getText(cssPath, { target: "base" });
      assert.equal(cssRes.status, 200);
      assertNoEmoji(cssRes.rawText, cssPath);
    }
  });
});
