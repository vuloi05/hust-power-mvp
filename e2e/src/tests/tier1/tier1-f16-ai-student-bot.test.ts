import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  createAuthenticatedStudent,
  findCounterByCode,
  obtainStaffToken,
} from "./_helpers.js";

await describe("Tier 1 Feature #16 — Autonomous Student Bot Workflows", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("discovers quiet/outlet rooms and emits valid /map/:building/:room deep links", async () => {
    const { token } = await createAuthenticatedStudent(client, "F16RM");
    const res = await client.aiChat(
      {
        message: "Tim phong yen tinh o TQB con nhieu o cam",
        language: "vi",
        context: { currentRoute: "/map" },
      },
      { bearerToken: token },
    );
    assert.equal(res.status, 200);
    assert.ok((res.json?.links.length ?? 0) >= 1);
    const firstLink = res.json?.links[0];
    assert.ok(firstLink && firstLink.to.startsWith("/map/"));
  });

  await it("creates 5-min Quick Hold via pendingAction -> confirm and syncs with /student/lending-status", async () => {
    const tracker = new TestTracker();
    const [{ studentCode, token }, staffToken] = await Promise.all([
      createAuthenticatedStudent(client, "F16HD"),
      obtainStaffToken(client),
    ]);

    try {
      const chatRes = await client.aiChat(
        { message: "Giu pin 100W va day noi dai o quay D9-T1 giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(chatRes.status, 200);
      assert.ok((chatRes.json?.toolsUsed ?? []).length >= 1);
      const pending = chatRes.json?.pendingAction;
      assert.ok(pending, "Expected pendingAction for 5-min hold");
      assert.ok(pending.actionId.trim().length > 0, "Expected non-empty pendingAction.actionId");
      assert.ok(pending.tool.trim().length > 0, "Expected non-empty pendingAction.tool");

      const confirmRes = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assert.equal(confirmRes.status, 200, `Confirm hold failed: ${confirmRes.rawText}`);
      assert.equal(confirmRes.json?.executed, true);
      assert.ok(confirmRes.json?.stateChanged.includes("lending"));

      const statusRes = await client.getStudentLendingStatus({ bearerToken: token });
      assert.equal(statusRes.status, 200);
      assert.ok(statusRes.json?.activeHold, "Expected activeHold after AI confirm");
      assert.equal(statusRes.json.activeHold.counterCode, "D9-T1");
      assert.equal(statusRes.json.activeHold.needExtensionCord, true);
      tracker.trackHold({
        holdId: statusRes.json.activeHold.holdId,
        studentCode,
        bearerToken: token,
      });
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("cancels an active hold via AI bot confirm and restores counter inventory", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "F16CN");
    const d9Before = await findCounterByCode(client, "D9-T1");

    try {
      const holdRes = await client.createHold(
        { counterId: d9Before.id, studentCode, needExtensionCord: false },
        { bearerToken: token },
      );
      assert.equal(holdRes.status, 201);
      assert.ok(holdRes.json);
      tracker.trackHold({ holdId: holdRes.json.holdId, studentCode, bearerToken: token });

      const cancelChat = await client.aiChat(
        { message: "Huy giu pin giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(cancelChat.status, 200);
      const pending = cancelChat.json?.pendingAction;
      assert.ok(
        pending && pending.actionId.trim().length > 0 && pending.tool.trim().length > 0,
        "Expected non-empty pendingAction for cancel hold",
      );

      const confirmCancel = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assert.equal(confirmCancel.status, 200);
      assert.equal(confirmCancel.json?.executed, true);
      assert.ok(confirmCancel.json?.stateChanged.includes("lending"));

      const statusAfter = await client.getStudentLendingStatus({ bearerToken: token });
      assert.equal(statusAfter.status, 200);
      assert.equal(statusAfter.json?.activeHold, null);

      const d9After = await findCounterByCode(client, "D9-T1");
      assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("checks in a desk via AI bot confirm and reflects in /student/active-desk", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "F16CI");

    try {
      const chatRes = await client.aiChat(
        { message: "Check-in bat ky ban nao con o cam trong tai D9-306 giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(chatRes.status, 200);
      const pending = chatRes.json?.pendingAction;
      assert.ok(
        pending && pending.actionId.trim().length > 0 && pending.tool.trim().length > 0,
        "Expected non-empty pendingAction for desk check-in",
      );

      const confirmRes = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assert.equal(confirmRes.status, 200);
      assert.equal(confirmRes.json?.executed, true);
      assert.ok(confirmRes.json?.stateChanged.includes("desk"));

      const activeDesk = await client.getStudentActiveDesk({ bearerToken: token });
      assert.equal(activeDesk.status, 200);
      assert.equal(activeDesk.json?.roomCode, "D9-306");
      tracker.trackDeskSession({
        deskId: activeDesk.json?.deskId ?? 0,
        studentCode,
        sessionId: activeDesk.json?.sessionId ?? 0,
        bearerToken: token,
      });
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("leaves an active desk via AI bot confirm and clears /student/active-desk to 204", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "F16LV");

    try {
      const mapRes = await client.getRoomMap("D9-306");
      assert.equal(mapRes.status, 200);
      const freeDesk = mapRes.json?.desks.find((d) => d.hasOutlet && d.freePorts >= 1);
      assert.ok(freeDesk);

      const checkIn = await client.checkInDesk(
        freeDesk.id,
        { studentCode, portCount: 1 },
        { bearerToken: token },
      );
      assert.equal(checkIn.status, 201);
      assert.ok(checkIn.json);
      tracker.trackDeskSession({
        deskId: checkIn.json.deskId,
        studentCode,
        sessionId: checkIn.json.sessionId,
        bearerToken: token,
      });

      const leaveChat = await client.aiChat(
        { message: "Roi cho giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(leaveChat.status, 200);
      const pending = leaveChat.json?.pendingAction;
      assert.ok(
        pending && pending.actionId.trim().length > 0 && pending.tool.trim().length > 0,
        "Expected non-empty pendingAction for leave desk",
      );

      const confirmLeave = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assert.equal(confirmLeave.status, 200);
      assert.equal(confirmLeave.json?.executed, true);
      assert.ok(confirmLeave.json?.stateChanged.includes("desk"));

      const afterLeave = await client.getStudentActiveDesk({ bearerToken: token });
      assert.equal(afterLeave.status, 204);
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("extends an active 100W loan by +30m via AI bot confirm when spare stock exists", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "F16EX");
    const staffToken = await obtainStaffToken(client);
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9.id });

      const extendChat = await client.aiChat(
        { message: "Gia han pin them 30 phut giup toi", language: "vi" },
        { bearerToken: token },
      );
      assert.equal(extendChat.status, 200);
      const pending = extendChat.json?.pendingAction;
      assert.ok(
        pending && pending.actionId.trim().length > 0 && pending.tool.trim().length > 0,
        "Expected non-empty pendingAction for extend loan",
      );

      if (!config.mockMode) {
        const earlyConfirm = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
        assert.equal(earlyConfirm.status, 409);
      } else {
        const confirmExtend = await client.aiConfirmAction(pending.actionId, {
          bearerToken: token,
          headers: { "X-Mock-Now-Offset-Ms": String(115 * 60_000) },
        });
        assert.equal(confirmExtend.status, 200);
        assert.equal(confirmExtend.json?.executed, true);
        assert.ok(confirmExtend.json?.stateChanged.includes("lending"));

        const statusAfter = await client.getStudentLendingStatus({ bearerToken: token });
        assert.equal(statusAfter.status, 200);
        assert.equal(statusAfter.json?.activeLoan?.extensionCount, 1);
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });
});
