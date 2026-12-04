import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import { HttpClient } from "../../client.js";
import { loadConfig } from "../../config.js";
import {
  createAuthenticatedStudent,
  findAvailableDesk,
  findCounterByCode,
  obtainAdminToken,
  obtainSharedStudent,
  obtainStaffToken,
} from "../tier1/_helpers.js";

await describe("Tier 2 Feature #12 — Gate Mathematical Invariants & State Preservation", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("enforces counter stock mathematical invariants and nearestAvailableCounter iff 0 stock", async () => {
    const res = await client.getCounters();
    assert.equal(res.status, 200);
    assert.ok(res.json);
    assert.equal(res.json.length, 5);

    for (const counter of res.json) {
      assert.ok(counter.availableBatteries >= 0);
      assert.ok(counter.availableBatteries <= counter.totalBatteries);
      assert.ok(counter.availableExtensionCords >= 0);
      assert.ok(counter.availableExtensionCords <= counter.totalExtensionCords);
      assert.equal(counter.spec.wattage, 100);
      if (counter.availableBatteries === 0) {
        assert.ok(counter.nearestAvailableCounter !== null);
        assert.ok(counter.nearestAvailableCounter.availableBatteries > 0);
      } else {
        assert.equal(counter.nearestAvailableCounter, null);
      }
    }
  });

  await it("enforces Admin overview and user payload invariants without leaking passwordHash", async () => {
    const adminToken = await obtainAdminToken(client);
    const [overviewRes, usersRes] = await Promise.all([
      client.adminGetOverview(adminToken),
      client.adminGetUsers(adminToken),
    ]);

    assert.equal(overviewRes.status, 200);
    assert.ok(overviewRes.json);
    assert.equal(overviewRes.json.totalBuildings, 14);
    assert.ok(overviewRes.json.enabledBuildings >= 0 && overviewRes.json.enabledBuildings <= 14);
    assert.ok(overviewRes.json.freeOutletPorts <= overviewRes.json.totalOutletPorts);
    assert.ok(overviewRes.json.availableBatteries <= overviewRes.json.totalBatteries);
    assert.ok(overviewRes.json.availableExtensionCords <= overviewRes.json.totalExtensionCords);
    assert.equal(overviewRes.json.counters.length, 5);

    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.rawText.includes("passwordHash"), false);
  });

  await it("enforces desk port invariants and privacy-masked activeHolderMasked during check-in", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const { desk } = await findAvailableDesk(client, "D9-306");

    try {
      const checkIn = await client.checkInDesk(
        desk.id,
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

      const mapRes = await client.getRoomMap("D9-306");
      assert.equal(mapRes.status, 200);
      for (const item of mapRes.json?.desks ?? []) {
        assert.ok(item.freePorts >= 0);
        assert.ok(item.freePorts <= item.totalPorts);
        if (!item.hasOutlet) {
          assert.equal(item.totalPorts, 0);
          assert.equal(item.freePorts, 0);
        }
        if (item.activeHolderMasked !== null) {
          assert.equal(item.activeHolderMasked.includes(studentCode), false);
          assert.ok(item.activeHolderMasked.includes("*"));
        }
      }
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("confirms clean initial state for a fresh synthetic student (204 active-desk & empty lending-status)", async () => {
    const { studentCode, token } = await createAuthenticatedStudent(client, "T2FRSH");
    const [activeDesk, lendingStatus] = await Promise.all([
      client.getActiveDesk(studentCode, { bearerToken: token }),
      client.getLendingStatus(studentCode, { bearerToken: token }),
    ]);

    assert.equal(activeDesk.status, 204);
    assert.equal(activeDesk.rawText, "");
    assert.equal(lendingStatus.status, 200);
    assert.equal(lendingStatus.json?.activeHold, null);
    assert.equal(lendingStatus.json?.activeLoan, null);
    assert.deepEqual(lendingStatus.json?.history, []);
  });

  await it("enforces 5-minute hold TTL and 120-minute loan TTL within 2000ms tolerance", async () => {
    const tracker = new TestTracker();
    const [{ studentCode, token }, staffToken, d9] = await Promise.all([
      obtainSharedStudent(client, "B1"),
      obtainStaffToken(client),
      findCounterByCode(client, "D9-T1"),
    ]);

    try {
      const hold = await client.createHold(
        {
          counterId: d9.id,
          studentCode,
          needExtensionCord: false,
        },
        { bearerToken: token },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({ holdId: hold.json.holdId, studentCode, bearerToken: token });

      const holdTtl = Date.parse(hold.json.expiresAt) - Date.parse(hold.json.heldAt);
      assert.ok(Math.abs(holdTtl - 5 * 60_000) <= 2000, `Unexpected hold TTL ${holdTtl}`);

      const loan = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9.id,
        holdId: hold.json.holdId,
      });
      assert.equal(loan.status, 201);
      assert.ok(loan.json);
      tracker.trackLoan({ loanId: loan.json.loanId, counterId: d9.id });

      const loanTtl = Date.parse(loan.json.dueAt) - Date.parse(loan.json.checkedOutAt);
      assert.ok(Math.abs(loanTtl - 120 * 60_000) <= 2000, `Unexpected loan TTL ${loanTtl}`);
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
    }
  });

  await it("preserves counter stock and desk freePorts unchanged across failing 400/403/404/409 mutations", async () => {
    const [studentA, studentB, countersBefore, mapBefore] = await Promise.all([
      obtainSharedStudent(client, "A1"),
      obtainSharedStudent(client, "B1"),
      client.getCounters(),
      client.getRoomMap("D9-306"),
    ]);
    assert.equal(countersBefore.status, 200);
    assert.equal(mapBefore.status, 200);

    const tqbT4 = countersBefore.json?.find((c) => c.code === "TQB-T4");
    const availDesk = mapBefore.json?.desks.find((d) => d.status === "AVAILABLE");
    assert.ok(tqbT4 && availDesk);

    await Promise.all([
      client.createHold(
        { counterId: tqbT4.id, studentCode: studentA.studentCode, needExtensionCord: false },
        { bearerToken: studentA.token },
      ),
      client.createHold(
        { counterId: 999999, studentCode: studentA.studentCode, needExtensionCord: false },
        { bearerToken: studentA.token },
      ),
      client.checkInDesk(
        availDesk.id,
        { studentCode: studentB.studentCode, portCount: 1 },
        { bearerToken: studentA.token, studentCode: studentA.studentCode },
      ),
      client.checkInDesk(
        availDesk.id,
        { studentCode: studentA.studentCode, portCount: 0 },
        { bearerToken: studentA.token },
      ),
      client.leaveDesk(
        availDesk.id,
        { studentCode: studentA.studentCode },
        { bearerToken: studentA.token },
      ),
    ]);

    const [countersAfter, mapAfter] = await Promise.all([
      client.getCounters(),
      client.getRoomMap("D9-306"),
    ]);
    assert.equal(countersAfter.status, 200);
    assert.equal(mapAfter.status, 200);

    assert.deepEqual(
      countersAfter.json?.map((c) => [c.code, c.availableBatteries, c.availableExtensionCords]),
      countersBefore.json?.map((c) => [c.code, c.availableBatteries, c.availableExtensionCords]),
    );
    assert.deepEqual(
      mapAfter.json?.desks.map((d) => [d.deskCode, d.freePorts, d.status]),
      mapBefore.json?.desks.map((d) => [d.deskCode, d.freePorts, d.status]),
    );
  });

  await it("never leaks passwordHash, googleSub, or internal JWT secret material across auth or admin responses", async () => {
    const adminToken = await obtainAdminToken(client);
    const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const [providersRes, usersRes, regRes, googleRes] = await Promise.all([
      client.getAuthProviders(),
      client.adminGetUsers(adminToken),
      client.register({
        studentCode: `INV_${suffix.slice(0, 12)}`,
        displayName: "Invariant Check Student",
        email: `inv.${suffix}@sis.hust.edu.vn`,
        password: "ValidPassword!123",
      }),
      client.googleAuth({
        sandboxEmail: `gg.inv.${suffix}@sis.hust.edu.vn`,
        sandboxName: "Google Invariant",
        sandboxSub: `sub-secret-marker-${suffix}`,
      }),
    ]);

    assert.equal(providersRes.status, 200);
    assert.equal(usersRes.status, 200);
    assert.equal(regRes.status, 201);
    const expectedGoogleStatus = providersRes.json?.googleMode === "sandbox" ? 200 : 403;
    assert.equal(googleRes.status, expectedGoogleStatus);

    for (const [label, raw] of [
      ["adminGetUsers", usersRes.rawText],
      ["register", regRes.rawText],
      ["google", googleRes.rawText],
    ] as const) {
      assert.equal(raw.includes("passwordHash"), false, `${label} leaked passwordHash`);
      assert.equal(raw.includes("$2a$"), false, `${label} leaked BCrypt hash`);
      assert.equal(raw.includes("googleSub"), false, `${label} leaked googleSub`);
      assert.equal(raw.includes("jwtSecret"), false, `${label} leaked jwtSecret`);
    }
  });
});
