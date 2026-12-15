import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { HttpClient, normalizeRoomsResponse } from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer } from "../../mock-server.js";
import {
  assertNoEmoji,
  assertProblemDetailSchema,
  loginWithCookie,
  obtainAdminToken,
  obtainStaffToken,
} from "../tier1/_helpers.js";

const RAW_TOOL_NAMES = [
  "get_my_lending_status",
  "list_counters",
  "list_rooms",
  "get_building_summary",
  "get_floor_map",
  "hold_powerbank",
  "extend_loan",
] as const;

function assertNoRawToolIdentifiers(text: string, context: string): void {
  assert.equal(
    /\bG_[A-Za-z0-9_]+\b/.test(text),
    false,
    `Internal guest prefix G_ leaked in ${context}: ${text}`,
  );
  for (const tool of RAW_TOOL_NAMES) {
    assert.equal(
      text.includes(tool),
      false,
      `Raw tool identifier "${tool}" leaked in ${context}: ${text}`,
    );
  }
}

await describe("Tier 2 Round 27 — 14-Building View-Only Floor Maps, AI Reply Quality & Zero-Secret Cards", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("T2-API: exposes all 14 buildings (4 PowerLink + 10 contextual view-only) with D6=4 floors and floorFunctions", async () => {
    const res = await client.getBuildings();
    assert.equal(res.status, 200);
    const buildings = res.json ?? [];
    assert.equal(buildings.length, 14, `Expected 14 buildings, got ${buildings.length}`);

    const powerLink = buildings.filter((b) => b.powerLinkEnabled && b.viewOnly !== true);
    const contextual = buildings.filter((b) => !b.powerLinkEnabled && b.viewOnly === true);
    assert.equal(powerLink.length, 4, "Expected 4 PowerLink-enabled buildings (D9, TQB, C3, C5)");
    assert.equal(contextual.length, 10, "Expected 10 contextual view-only buildings");

    const d6 = buildings.find((b) => b.code === "D6");
    assert.ok(d6, "Expected D6 building in topology");
    assert.equal(d6.floors, 4, "D6 must stay at 4 verified floors");

    for (const b of buildings) {
      assert.ok(
        Array.isArray(b.floorFunctions) && b.floorFunctions.length === b.floors,
        `Expected ${b.code}.floorFunctions length (${b.floorFunctions?.length ?? 0}) to equal floors (${b.floors})`,
      );
    }
  });

  await it("T2-FLOOR: serves floor-map across all 14 buildings, handles unverified floors, and rejects out-of-range floors", async () => {
    const buildingsRes = await client.getBuildings();
    assert.equal(buildingsRes.status, 200);
    const buildings = buildingsRes.json ?? [];
    assert.equal(buildings.length, 14);

    for (const b of buildings) {
      const floor1Res = await client.getFloorMap({ buildingCode: b.code, floorNumber: 1 });
      assert.equal(floor1Res.status, 200, `Expected 200 on ${b.code} floor 1`);
      assert.ok(floor1Res.json, `Expected FloorMapResponse body for ${b.code} floor 1`);
      assert.equal(floor1Res.json.buildingCode, b.code);
      assert.equal(floor1Res.json.floorNumber, 1);
      assert.equal(floor1Res.json.viewOnly, b.viewOnly === true);
      assert.ok(floor1Res.json.floorMeta, `Expected floorMeta on ${b.code} floor 1`);
      if (b.viewOnly === true) {
        assert.ok(
          floor1Res.json.contextualGuidance,
          `Expected contextualGuidance on view-only floor-map ${b.code}`,
        );
      }
    }

    const c7Floor6 = await client.getFloorMap({ buildingCode: "C7", floorNumber: 6 });
    assert.equal(c7Floor6.status, 200);
    assert.equal(c7Floor6.json?.viewOnly, true);
    assert.ok(
      c7Floor6.json?.rooms.some((r) => r.room.code === "C7-614M" && r.room.viewOnly === true && r.desks.length === 0),
      "Expected C7 floor 6 to include view-only room C7-614M with 0 desks",
    );

    const d35Floor2 = await client.getFloorMap({ buildingCode: "D3-5", floorNumber: 2 });
    assert.equal(d35Floor2.status, 200);
    assert.ok(
      d35Floor2.json?.rooms.some((r) => r.room.code === "D3-5-201" && r.room.viewOnly === true),
      "Expected D3-5 floor 2 to include D3-5-201",
    );

    const b1Floor3 = await client.getFloorMap({ buildingCode: "B1", floorNumber: 3 });
    assert.equal(b1Floor3.status, 200);
    const auditorium = b1Floor3.json?.rooms.find((r) => r.room.code === "B1-HOI-TRUONG");
    assert.ok(auditorium, "Expected B1-HOI-TRUONG on B1 floor 3");
    assert.equal(auditorium.room.roomProfile, "AUDITORIUM");
    assert.equal(auditorium.room.capacitySeats, 350);
    assert.ok(
      b1Floor3.json?.rooms.some((r) => r.room.code === "B1-301a"),
      "Expected B1-301a on B1 floor 3",
    );
    const b1Floor5 = await client.getFloorMap({ buildingCode: "B1", floorNumber: 5 });
    assert.equal(b1Floor5.status, 200);
    assert.ok(
      b1Floor5.json?.rooms.some((r) => r.room.code === "B1-505" && r.room.capacitySeats === null),
      "Expected B1-505 OFFICE_LAB with nullable capacitySeats on B1 floor 5",
    );

    const c1Floor4 = await client.getFloorMap({ buildingCode: "C1", floorNumber: 4 });
    assert.equal(c1Floor4.status, 200);
    assert.equal(c1Floor4.json?.floorMeta?.hasVerifiedRooms, false);
    assert.equal(c1Floor4.json?.rooms.length, 0);

    const d6Floor4 = await client.getFloorMap({ buildingCode: "D6", floorNumber: 4 });
    assert.equal(d6Floor4.status, 200);

    const d6Floor5 = await client.getFloorMap({ buildingCode: "D6", floorNumber: 5 });
    assertProblemDetailSchema(
      d6Floor5,
      404,
      ["FLOOR_NOT_FOUND", "ROOM_NOT_FOUND", "RESOURCE_NOT_FOUND"],
      "D6 floor 5",
    );
  });

  await it("T2-ROOM: resolves contextual room aliases, reports excludedViewOnlyCount on availability filters, and keeps unseeded C7-E301 404", async () => {
    const aliasMap = await client.getRoomMap("D3,5-201");
    assert.equal(aliasMap.status, 200, `Expected D3,5-201 alias lookup 200, got ${aliasMap.status}`);
    assert.equal(aliasMap.json?.room.code, "D3-5-201");
    assert.equal(aliasMap.json?.viewOnly, true);
    assert.equal(aliasMap.json?.desks.length, 0);
    assert.ok(aliasMap.json?.contextualGuidance, "Expected contextualGuidance on D3-5-201 room map");
    assert.ok(
      (aliasMap.json?.nearbyAvailableRooms.length ?? 0) >= 1,
      "Expected nearby PowerLink rooms on contextual room map",
    );

    const c7All = await client.getRooms({ buildingCode: "C7" });
    assert.equal(c7All.status, 200);
    assert.ok(c7All.json);
    const c7Payload = normalizeRoomsResponse(c7All.json);
    assert.ok(c7Payload.rooms.length >= 1, "Unfiltered C7 query must include verified view-only rooms");
    assert.ok(c7Payload.rooms.every((r) => r.buildingCode === "C7" && r.viewOnly === true));
    assert.ok(c7Payload.contextualGuidance, "Expected contextualGuidance for C7");

    const c7OnlyAvail = await client.getRooms({ buildingCode: "C7", onlyAvailable: true });
    assert.equal(c7OnlyAvail.status, 200);
    assert.ok(c7OnlyAvail.json);
    const c7AvailPayload = normalizeRoomsResponse(c7OnlyAvail.json);
    assert.equal(c7AvailPayload.rooms.length, 0, "Availability-filtered C7 query must exclude view-only rooms");
    assert.ok(
      (c7AvailPayload.excludedViewOnlyCount ?? 0) > 0,
      "Expected excludedViewOnlyCount > 0 when availability filter excludes contextual rooms",
    );

    const unseededC7 = await client.getRoomMap("C7-E301");
    assertProblemDetailSchema(
      unseededC7,
      404,
      ["ROOM_NOT_FOUND", "RESOURCE_NOT_FOUND"],
      "Unseeded C7-E301",
    );
  });

  await it("T5/T6-AI-MOCK: verifies displayName reply, zero tool leaks, zero-secret HOLD_QR/LOAN_TIMER cards, ROLE_STUDENT gate, and 0 live LLM calls", async (t) => {
    if (!config.mockMode) {
      t.skip("AI chat and rich card tests run strictly against mock-server to guarantee zero live LLM calls");
      return;
    }

    const fallbackPass = resolveDefaultTestPassword();
    const mock = await createMockServer({
      staffPassword: config.staffPassword || fallbackPass,
      adminPassword: config.adminPassword || fallbackPass,
      studentPassword: config.studentPassword || fallbackPass,
    });
    const mockClient = new HttpClient({
      ...config,
      baseUrl: mock.url,
      apiUrl: mock.url,
      aiUrl: mock.url,
      staffPassword: config.staffPassword || fallbackPass,
      adminPassword: config.adminPassword || fallbackPass,
      studentPassword: config.studentPassword || fallbackPass,
    });
    const tracker = new TestTracker();

    try {
      const studentPass = config.studentPassword || fallbackPass;
      const loginRes = await loginWithCookie(mockClient, "20235768", studentPass);
      const studentToken = loginRes.token;

      // 1. T5 status prompt (must greet Nguyen Minh Anh, zero G_ / raw tool identifiers)
      const statusChat = await mockClient.aiChat(
        {
          message: "Tôi đang giữ chỗ hay mượn pin nào không?",
          language: "vi",
          context: { currentRoute: "/map" },
        },
        { bearerToken: studentToken },
      );
      assert.equal(statusChat.status, 200);
      assert.ok(statusChat.json);
      assert.ok(
        statusChat.json.reply.includes("Nguyen Minh Anh"),
        `Expected student displayName in reply, got: ${statusChat.json.reply}`,
      );
      assertNoRawToolIdentifiers(statusChat.json.reply, "statusChat.reply");
      assertNoEmoji(statusChat.json.reply, "statusChat.reply");
      assert.ok(statusChat.json.toolsUsed.includes("get_my_lending_status"));

      // Verify SSE streaming path emits clean status label without raw tool identifier
      const sseRes = await mockClient.aiChatStream(
        {
          message: "Tôi đang giữ chỗ hay mượn pin nào không?",
          language: "vi",
          conversationId: statusChat.json.conversationId,
          context: { currentRoute: "/map" },
        },
        { bearerToken: studentToken },
      );
      assert.equal(sseRes.status, 200);
      const statusEvents = sseRes.events.filter((ev) => ev.event === "status");
      assert.ok(statusEvents.length >= 1, "Expected at least 1 SSE status event");
      for (const ev of statusEvents) {
        const dataRecord =
          typeof ev.data === "object" && ev.data !== null ? (ev.data as Record<string, unknown>) : null;
        const label = typeof dataRecord?.["label"] === "string" ? dataRecord["label"] : "";
        assert.ok(label.length > 0, "Expected non-empty human label in SSE status event");
        assertNoRawToolIdentifiers(label, "aiChatStream.status.label");
        assertNoEmoji(label, "aiChatStream.status.label");
      }

      // 2. T6 hold -> confirm -> HOLD_QR card without qrPayload + history persistence
      const holdPrompt = await mockClient.aiChat(
        {
          message: "Giữ pin 100W ở quầy D9-T1 giúp tôi",
          language: "vi",
          conversationId: statusChat.json.conversationId,
          context: { currentRoute: "/lending" },
        },
        { bearerToken: studentToken },
      );
      assert.equal(holdPrompt.status, 200);
      assert.ok(holdPrompt.json?.pendingAction, "Expected pendingAction for hold request");

      const confirmRes = await mockClient.aiConfirmAction(holdPrompt.json.pendingAction.actionId, {
        bearerToken: studentToken,
      });
      assert.equal(confirmRes.status, 200);
      assert.equal(confirmRes.json?.executed, true);
      const confirmCards = confirmRes.json?.cards ?? [];
      assert.equal(confirmCards.length, 1, "Expected 1 HOLD_QR card in confirm response");
      const holdCard = confirmCards[0];
      assert.ok(holdCard && holdCard.type === "HOLD_QR");
      tracker.trackHold({
        holdId: holdCard.holdId,
        studentCode: "20235768",
        bearerToken: studentToken,
      });
      assert.equal(holdCard.counterCode, "D9-T1");
      assert.equal(holdCard.status, "HELD");
      assert.equal(
        confirmRes.rawText.includes("qrPayload"),
        false,
        "AI confirm response must NEVER expose qrPayload",
      );

      // Dedicated lending-status endpoint MUST retain qrPayload
      const lendingStatus = await mockClient.getStudentLendingStatus({
        bearerToken: studentToken,
      });
      assert.equal(lendingStatus.status, 200);
      assert.ok(
        (lendingStatus.json?.activeHold?.qrPayload ?? "").length > 0,
        "Student lending-status must remain sole source of truth for qrPayload",
      );

      // Second status query returns HOLD_QR card directly without qrPayload
      const activeStatusChat = await mockClient.aiChat(
        {
          message: "Tôi đang giữ chỗ hay mượn pin nào không?",
          language: "vi",
          conversationId: statusChat.json.conversationId,
          context: { currentRoute: "/map" },
        },
        { bearerToken: studentToken },
      );
      assert.equal(activeStatusChat.status, 200);
      assert.ok(
        activeStatusChat.json?.cards?.some((c) => c.type === "HOLD_QR" && c.holdId === holdCard.holdId),
        "Expected active HOLD_QR card in status query",
      );
      assert.equal(
        activeStatusChat.rawText.includes("qrPayload"),
        false,
        "AI chat response must NEVER expose qrPayload",
      );

      const historyRes = await mockClient.aiHistory(statusChat.json.conversationId, {
        bearerToken: studentToken,
      });
      assert.equal(historyRes.status, 200);
      assert.ok(
        historyRes.json?.messages.some((m) => (m.cards ?? []).some((c) => c.type === "HOLD_QR")),
        "Expected HOLD_QR card persisted in AI history",
      );
      assert.equal(historyRes.rawText.includes("qrPayload"), false, "AI history must NEVER expose qrPayload");

      // 3. ROLE_STAFF and ROLE_ADMIN must NOT receive student HOLD_QR/LOAN_TIMER cards
      const [staffToken, adminToken] = await Promise.all([
        obtainStaffToken(mockClient),
        obtainAdminToken(mockClient),
      ]);
      for (const [roleName, roleToken] of [
        ["ROLE_STAFF", staffToken],
        ["ROLE_ADMIN", adminToken],
      ] as const) {
        const staffChat = await mockClient.aiChat(
          {
            message: "Tôi đang giữ chỗ hay mượn pin nào không?",
            language: "vi",
          },
          { bearerToken: roleToken },
        );
        assert.equal(staffChat.status, 200, `${roleName} chat failed`);
        assert.equal(
          (staffChat.json?.cards ?? []).length,
          0,
          `${roleName} must receive 0 student HOLD_QR/LOAN_TIMER cards`,
        );
      }

      // 4. Verify zero external / live LLM hosts were touched
      const recorded = mock.getRecordedRequests();
      assert.ok(recorded.length >= 6, "Expected recorded mock requests");
      const externalRequests = recorded.filter(
        (req) =>
          req.host !== null &&
          req.host.length > 0 &&
          !req.host.startsWith("127.0.0.1") &&
          !req.host.startsWith("localhost"),
      );
      assert.equal(externalRequests.length, 0, "Expected zero external hosts in mock requests");
    } finally {
      await tracker.cleanupAll(mockClient);
      await mock.close();
    }
  });
});
