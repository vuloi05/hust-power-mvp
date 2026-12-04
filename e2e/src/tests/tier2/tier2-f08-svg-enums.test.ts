import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import type { ReportedDeskStatus } from "../../types.js";
import {
  assertNoEmoji,
  assertProblemDetailSchema,
  discoverHtmlAssets,
  obtainSharedStudent,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #08 — Custom SVGs, 4-Channel Enums & Desk Report Boundaries", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("rejects invalid reportedStatus values (BROKEN, NO_OUTLET, empty) with 400 VALIDATION_ERROR", async () => {
    const [{ studentCode, token }, mapRes] = await Promise.all([
      obtainSharedStudent(client, "RO"),
      client.getRoomMap("D9-306"),
    ]);
    assert.equal(mapRes.status, 200);
    const desk = mapRes.json?.desks.find((d) => d.hasOutlet);
    assert.ok(desk);

    for (const invalidStatus of ["BROKEN", "NO_OUTLET", ""]) {
      const res = await client.reportDesk(
        desk.id,
        {
          studentCode,
          reportedStatus: invalidStatus as ReportedDeskStatus,
        },
        { bearerToken: token },
      );
      const problem = assertProblemDetailSchema(
        res,
        400,
        "VALIDATION_ERROR",
        `reportDesk status=${invalidStatus}`,
      );
      assert.ok(Array.isArray(problem.violations) && problem.violations.length >= 1);
    }
  });

  await it("transitions seeded MAINTENANCE desk AVAILABLE -> IN_USE -> MAINTENANCE cleanly", async () => {
    const [{ studentCode, token }, mapRes] = await Promise.all([
      obtainSharedStudent(client, "RO"),
      client.getRoomMap("D9-501"),
    ]);
    assert.equal(mapRes.status, 200);
    const maintDesk = mapRes.json?.desks.find((d) => d.status === "MAINTENANCE");
    assert.ok(maintDesk, "Expected seeded MAINTENANCE desk in D9-501");

    try {
      const availRes = await client.reportDesk(
        maintDesk.id,
        {
          studentCode,
          reportedStatus: "AVAILABLE",
        },
        { bearerToken: token },
      );
      assert.equal(availRes.status, 200);
      assert.equal(availRes.json?.status, "AVAILABLE");
      assert.ok((availRes.json?.freePorts ?? 0) >= 1);

      const inUseRes = await client.reportDesk(
        maintDesk.id,
        {
          studentCode,
          reportedStatus: "IN_USE",
        },
        { bearerToken: token },
      );
      assert.equal(inUseRes.status, 200);
      assert.equal(inUseRes.json?.status, "IN_USE");
      assert.ok(inUseRes.json?.lastVerifiedAt);
    } finally {
      const restoreRes = await client.reportDesk(
        maintDesk.id,
        {
          studentCode,
          reportedStatus: "MAINTENANCE",
        },
        { bearerToken: token },
      );
      assert.equal(restoreRes.status, 200);
      assert.equal(restoreRes.json?.status, "MAINTENANCE");
      assert.equal(restoreRes.json?.freePorts, 0);
    }
  });

  await it("preserves NO_OUTLET status and 0 freePorts when reporting CENTER_NO_OUTLET desk", async () => {
    const [{ studentCode, token }, mapRes] = await Promise.all([
      obtainSharedStudent(client, "RO"),
      client.getRoomMap("D9-306"),
    ]);
    assert.equal(mapRes.status, 200);
    const centerDesk = mapRes.json?.desks.find((d) => d.zone === "CENTER_NO_OUTLET");
    assert.ok(centerDesk);

    const res = await client.reportDesk(
      centerDesk.id,
      {
        studentCode,
        reportedStatus: "AVAILABLE",
      },
      { bearerToken: token },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json?.status, "NO_OUTLET");
    assert.equal(res.json?.freePorts, 0);
    assert.equal(res.json?.hasOutlet, false);
  });

  await it("scans SPA HTML, discovered JS/CSS assets, and JSON payloads for zero Unicode emojis", async () => {
    const [spa, buildings, counters, shifts, mapRes] = await Promise.all([
      client.getText("/", { target: "base" }),
      client.getBuildings(),
      client.getCounters(),
      client.getCurrentShift(),
      client.getRoomMap("D9-306"),
    ]);

    assertNoEmoji(spa.rawText, "GET /");
    assertNoEmoji(buildings.rawText, "GET /api/v1/topology/buildings");
    assertNoEmoji(counters.rawText, "GET /api/v1/counters");
    assertNoEmoji(shifts.rawText, "GET /api/v1/shifts/current");
    assertNoEmoji(mapRes.rawText, "GET /api/v1/rooms/D9-306/map");

    const assets = discoverHtmlAssets(spa.rawText);
    for (const assetPath of [...assets.scripts, ...assets.stylesheets]) {
      const assetRes = await client.getText(assetPath, { target: "base" });
      assert.equal(assetRes.status, 200);
      assertNoEmoji(assetRes.rawText, assetPath);
    }
  });

  await it("validates 4-channel enum integrity across rooms and SVG asset hygiene", async () => {
    const roomsToCheck = ["D9-306", "D9-501", "D4-302", "TC-204", "TQB-501"];
    for (const code of roomsToCheck) {
      const mapRes = await client.getRoomMap(code);
      assert.equal(mapRes.status, 200);
      for (const desk of mapRes.json?.desks ?? []) {
        assert.ok(["WALL_OUTLET", "WINDOW_OUTLET", "CENTER_NO_OUTLET"].includes(desk.zone));
        assert.ok(["AVAILABLE", "IN_USE", "NO_OUTLET", "MAINTENANCE"].includes(desk.status));
        for (const ot of desk.outletTypes) {
          assert.ok(["TWO_PIN", "THREE_PIN", "USB_C"].includes(ot));
        }
      }
    }

    const spa = await client.getText("/", { target: "base" });
    const assets = discoverHtmlAssets(spa.rawText);
    const svgPath = assets.svgLinks[0] ?? (config.mockMode ? "/favicon.svg" : undefined);
    if (svgPath) {
      const svgRes = await client.getText(svgPath, { target: "base" });
      assert.equal(svgRes.status, 200);
      assert.ok((svgRes.headers.get("content-type") ?? "").toLowerCase().includes("image/svg+xml"));
      assert.ok(svgRes.rawText.includes("<svg"));
      assert.ok(svgRes.rawText.includes("viewBox="));
      assert.equal(svgRes.rawText.toLowerCase().includes("<script"), false);
    }
  });
});
