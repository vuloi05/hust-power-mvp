import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { HttpClient } from "../../client.js";
import { loadConfig } from "../../config.js";
import {
  assertProblemDetailSchema,
  createAuthenticatedStudent,
  findCounterByCode,
  obtainStaffToken,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #16 — Autonomous Student Bot Error & Boundary Cases", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("returns 404 for unknown actionId and 409 on replay confirm of an executed action", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "F16RPL");

    try {
      const missingRes = await client.aiConfirmAction("act_nonexistent_999", {
        bearerToken: token,
      });
      assertProblemDetailSchema(missingRes, 404, "RESOURCE_NOT_FOUND", "missing AI actionId");

      const chatRes = await client.aiChat(
        { message: "Giu pin 100W o quay D9-T1" },
        { bearerToken: token },
      );
      assert.equal(chatRes.status, 200);
      const pending = chatRes.json?.pendingAction;
      assert.ok(pending);

      const firstConfirm = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assert.equal(firstConfirm.status, 200);

      const statusRes = await client.getStudentLendingStatus({ bearerToken: token });
      if (statusRes.json?.activeHold) {
        tracker.trackHold({
          holdId: statusRes.json.activeHold.holdId,
          studentCode,
          bearerToken: token,
        });
      }

      const replayConfirm = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assertProblemDetailSchema(
        replayConfirm,
        409,
        "INVALID_STATE_TRANSITION",
        "replayed AI action confirm",
      );
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("handles out-of-stock TQB-T4 gracefully without 5xx and recommends an available alternative", async () => {
    const { token } = await createAuthenticatedStudent(client, "F16OOS");
    const res = await client.aiChat(
      { message: "Giu pin o quay TQB-T4 giup toi", language: "vi" },
      { bearerToken: token },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json?.pendingAction, null);
    const reply = res.json?.reply ?? "";
    assert.ok(reply.trim().length > 0);
    const mentionsValidAlternative =
      /(TQB-T3|D9-T1|TC-T1|D4-T1|TQB.*(?:tầng\s*3|tang\s*3|floor\s*3|3階))/i.test(reply);
    assert.equal(
      mentionsValidAlternative,
      true,
      `Expected alternative counter suggestion in reply: ${reply}`,
    );
  });

  await it("rejects AI check-in on CENTER_NO_OUTLET desk cleanly (direct refusal or 409 NO_FREE_PORTS)", async () => {
    const { token } = await createAuthenticatedStudent(client, "F16NO");
    const chatRes = await client.aiChat(
      { message: "Check-in ban CENTER_NO_OUTLET tai D9-306" },
      { bearerToken: token },
    );
    assert.equal(chatRes.status, 200);
    const pending = chatRes.json?.pendingAction ?? null;
    if (pending === null) {
      assert.equal((chatRes.json?.stateChanged ?? []).length, 0);
      assert.ok((chatRes.json?.reply ?? "").trim().length > 0);
      const activeDesk = await client.getStudentActiveDesk({ bearerToken: token });
      assert.equal(activeDesk.status, 204);
    } else {
      assert.ok(pending.actionId.trim().length > 0 && pending.tool.trim().length > 0);
      const confirmRes = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
      assertProblemDetailSchema(confirmRes, 409, "NO_FREE_PORTS", "AI CENTER_NO_OUTLET check-in");
    }
  });

  await it("rejects AI loan extension when maxExtensions (2) is already reached (direct refusal or 409)", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await createAuthenticatedStudent(client, "F16MX");
    const staffToken = await obtainStaffToken(client);
    const d9 = await findCounterByCode(client, "D9-T1");

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      const loanId = checkout.json?.loanId ?? 0;
      tracker.trackLoan({ loanId, counterId: d9.id });

      const ext1 = await client.extendLoan(
        loanId,
        { studentCode, extendMinutes: 30 },
        { bearerToken: token },
      );
      const ext2 = await client.extendLoan(
        loanId,
        { studentCode, extendMinutes: 30 },
        { bearerToken: token },
      );
      assert.equal(ext1.status, 200);
      assert.equal(ext2.status, 200);

      const chatRes = await client.aiChat(
        { message: "Gia han pin them 30 phut" },
        { bearerToken: token },
      );
      assert.equal(chatRes.status, 200);
      const pending = chatRes.json?.pendingAction ?? null;
      if (pending === null) {
        assert.equal((chatRes.json?.stateChanged ?? []).length, 0);
        assert.ok((chatRes.json?.reply ?? "").trim().length > 0);
        const statusAfter = await client.getStudentLendingStatus({ bearerToken: token });
        assert.equal(statusAfter.status, 200);
        assert.equal(statusAfter.json?.activeLoan?.extensionCount, 2);
      } else {
        assert.ok(pending.actionId.trim().length > 0 && pending.tool.trim().length > 0);
        const confirmRes = await client.aiConfirmAction(pending.actionId, { bearerToken: token });
        assertProblemDetailSchema(
          confirmRes,
          409,
          "INVALID_STATE_TRANSITION",
          "AI max extensions reached",
        );
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("blocks AI student mutations while Google account has mustSetPassword=true", async (t) => {
    const providers = await client.getAuthProviders();
    if (providers.json?.googleMode !== "sandbox") {
      t.skip(`Google provider is in ${providers.json?.googleMode ?? "unknown"} mode; sandbox test skipped`);
      return;
    }
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const gLogin = await client.googleAuth({
      sandboxEmail: `f16.msp.${suffix}@sis.hust.edu.vn`,
      sandboxName: "F16 Google Student",
      sandboxSub: `f16-sub-${suffix}`,
    });
    assert.equal(gLogin.status, 200);
    assert.equal(gLogin.json?.user.mustSetPassword, true);
    const token = gLogin.json?.token ?? "";

    const holdChat = await client.aiChat(
      { message: "Giu pin 100W o quay D9-T1" },
      { bearerToken: token },
    );
    assert.equal(holdChat.status, 200);
    assert.equal(holdChat.json?.pendingAction, null);
    assert.equal((holdChat.json?.stateChanged ?? []).length, 0);
  });

  await it("returns clean 400/401 error without hanging when SSE stream request fails", async () => {
    const { token: stuToken } = await createAuthenticatedStudent(client, "F16SSE");
    const [badStream, unauthStream] = await Promise.all([
      client.aiChatStream({ message: "   ", stream: true }, { bearerToken: stuToken }),
      client.aiChatStream(
        { message: "Hello", stream: true },
        { bearerToken: "tampered.jwt.token" },
      ),
    ]);

    assert.equal(badStream.status, 400);
    assert.equal(badStream.problem?.code, "VALIDATION_ERROR");

    assert.equal(unauthStream.status, 401);
    assert.equal(unauthStream.problem?.code, "UNAUTHORIZED_STAFF");
  });
});
