import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { TestTracker } from "../../cleanup.js";
import {
  extractRooms,
  generateSyntheticStudentCode,
  HttpClient,
  normalizeRoomsResponse,
} from "../../client.js";
import { loadConfig } from "../../config.js";
import type { RoomSummary } from "../../types.js";
import {
  createAuthenticatedStudent,
  findAvailableDesk,
  findCounterByCode,
  obtainSharedStudent,
  obtainStaffToken,
  STUDENT_CODE_REGEX,
} from "./_helpers.js";

await describe("Tier 1 Feature #11 — Opaque-Box E2E Suite Execution & Determinism", async () => {
  let client: HttpClient;

  before(() => {
    client = new HttpClient(loadConfig());
  });

  await it("generates unique synthetic student codes matching HUST/QR regex", () => {
    const generated: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      generated.push(generateSyntheticStudentCode("T1"));
    }

    assert.equal(new Set(generated).size, 25);
    for (const code of generated) {
      assert.match(code, STUDENT_CODE_REGEX);
      assert.ok(code.length >= 6 && code.length <= 20);
      assert.notEqual(code, "20225678");
    }
  });

  await it("normalizes both RoomSummary[] and RoomSearchResponse payloads deterministically", async () => {
    const sampleRoom: RoomSummary = {
      code: "D9-306",
      nameVi: "Phòng D9-306",
      nameEn: "Room D9-306",
      nameJa: "D9-306講義室",
      buildingCode: "D9",
      floorNumber: 3,
      roomProfile: "LECTURE_TIERED",
      capacitySeats: 144,
      layoutWidth: 10,
      layoutHeight: 8,
      noiseLevel: "MODERATE",
      hasNearWindow: true,
      resolvedShiftCode: "CA_2",
      previewNextShift: true,
    };

    const arrayExtracted = extractRooms([sampleRoom]);
    assert.equal(arrayExtracted.length, 1);
    const arrayNormalized = normalizeRoomsResponse([sampleRoom]);
    assert.equal(arrayNormalized.previewNextShift, true);
    assert.equal(arrayNormalized.resolvedShiftCode, "CA_2");

    const liveRes = await client.getRooms({ buildingCode: "D9" });
    assert.equal(liveRes.status, 200);
    assert.ok(liveRes.json);
    const liveRooms = extractRooms(liveRes.json);
    const liveNorm = normalizeRoomsResponse(liveRes.json);
    assert.equal(liveRooms.length, liveNorm.rooms.length);
    assert.ok(liveRooms.length >= 1);
  });

  await it("TestTracker cleans up hold and desk session atomically using stored student bearerToken", async () => {
    const tracker = new TestTracker();
    const { studentCode, token } = await obtainSharedStudent(client, "A1");
    const d9Before = await findCounterByCode(client, "D9-T1");
    const { desk, initialFreePorts } = await findAvailableDesk(client, "D9-306");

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

      const hold = await client.createHold(
        {
          counterId: d9Before.id,
          studentCode,
          needExtensionCord: false,
        },
        { bearerToken: token },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({ holdId: hold.json.holdId, studentCode, bearerToken: token });
    } finally {
      const cleanup = await tracker.cleanupAll(client);
      assert.equal(cleanup.errors.length, 0);
      assert.equal(cleanup.cancelledHolds, 1);
      assert.equal(cleanup.leftDesks, 1);
      assert.equal(cleanup.returnedLoans, 0);
    }

    const d9After = await findCounterByCode(client, "D9-T1");
    assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
    const mapAfter = await client.getRoomMap("D9-306");
    const deskAfter = mapAfter.json?.desks.find((d) => d.id === desk.id);
    assert.equal(deskAfter?.freePorts, initialFreePorts);
  });

  await it("TestTracker preserves tracked loans when cleanupAll runs without staffToken and cleans when provided", async () => {
    const tracker = new TestTracker();
    const { studentCode } = await createAuthenticatedStudent(client, "T1TRK");
    const staffToken = await obtainStaffToken(client);
    const d9Before = await findCounterByCode(client, "D9-T1");

    try {
      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9Before.id,
        needExtensionCord: false,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9Before.id });

      const noTokenCleanup = await tracker.cleanupAll(client);
      assert.equal(noTokenCleanup.returnedLoans, 0);
      assert.equal(noTokenCleanup.errors.length, 1);
      assert.equal(noTokenCleanup.errors[0]?.kind, "loan");
      assert.equal(noTokenCleanup.errors[0]?.id, checkout.json.loanId);
    } finally {
      const withTokenCleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(withTokenCleanup.errors.length, 0);
      assert.equal(withTokenCleanup.returnedLoans, 1);
    }

    const d9After = await findCounterByCode(client, "D9-T1");
    assert.equal(d9After.availableBatteries, d9Before.availableBatteries);
  });

  await it("resolves distinct baseUrl vs apiUrl targets cleanly via loadConfig", async () => {
    const custom = loadConfig({
      E2E_BASE_URL: "http://127.0.0.1:3000///",
      E2E_DIRECT_BACKEND_URL: "http://127.0.0.1:8081/",
      E2E_REQUEST_TIMEOUT_MS: "5000",
    });
    assert.equal(custom.baseUrl, "http://127.0.0.1:3000");
    assert.equal(custom.apiUrl, "http://127.0.0.1:8081");
    assert.equal(custom.requestTimeoutMs, 5000);

    const [baseHealth, apiHealth] = await Promise.all([
      client.getHealth("base"),
      client.getHealth("api"),
    ]);
    assert.equal(baseHealth.status, 200);
    assert.equal(baseHealth.json?.status, "UP");
    assert.equal(apiHealth.status, 200);
    assert.equal(apiHealth.json?.status, "UP");
  });
});
