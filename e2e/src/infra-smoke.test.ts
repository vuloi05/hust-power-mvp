import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { TestTracker } from "./cleanup.js";
import {
  HttpClient,
  decodeJwtParts,
  extractRefreshCookie,
  extractRooms,
  extractSessionCookie,
  generateSyntheticStudentCode,
  hasCacheDirective,
  normalizeRoomsResponse,
} from "./client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "./config.js";
import { createMockServer, type MockServerInstance } from "./mock-server.js";
import { discoverHtmlAssets } from "./tests/tier1/_helpers.js";

const EMOJI_PATTERN = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

await describe("Hust Power E2E Infrastructure Smoke Suite", async () => {
  let ownMock: MockServerInstance | null = null;
  let effectiveConfig: E2EConfig;
  let client: HttpClient;

  before(async () => {
    const config = loadConfig();
    if (config.mockMode) {
      effectiveConfig = config;
      client = new HttpClient(config);
    } else {
      const fallbackPass = resolveDefaultTestPassword();
      ownMock = await createMockServer({
        staffPassword: fallbackPass,
        adminPassword: fallbackPass,
        studentPassword: fallbackPass,
      });
      effectiveConfig = {
        ...config,
        baseUrl: ownMock.url,
        apiUrl: ownMock.url,
        aiUrl: ownMock.url,
        mockMode: true,
        staffPassword: fallbackPass,
        adminPassword: fallbackPass,
        studentPassword: fallbackPass,
      };
      client = new HttpClient(effectiveConfig);
    }
  });

  after(async () => {
    if (ownMock) {
      await ownMock.close();
      ownMock = null;
    }
  });

  await it("loads default environment configuration cleanly without leaking live secrets", () => {
    const defaults = loadConfig({});
    assert.equal(defaults.baseUrl, "http://localhost:3000");
    assert.equal(defaults.apiUrl, "http://localhost:8080");
    assert.equal(defaults.aiUrl, "http://localhost:8000");
    assert.equal(defaults.staffUsername, "staff_d9");
    assert.deepEqual(defaults.counterStaffUsernames, {
      "D9-T1": "staff_d9",
      "TC-T1": "staff_tc",
      "D4-T1": "staff_d4",
      "TQB-T3": "staff_tqb3",
      "TQB-T4": "staff_tqb4",
    });
    assert.equal(defaults.staffPassword, "");
    assert.equal(defaults.adminUsername, "admin_hust");
    assert.equal(defaults.adminPassword, "");
    assert.equal(defaults.studentUsername, "20235768");
    assert.equal(defaults.studentPassword, "");
    assert.equal(defaults.mockMode, false);

    const fallbackApi = loadConfig({
      E2E_DIRECT_BACKEND_URL: "http://127.0.0.1:8081/",
      E2E_AI_URL: "http://127.0.0.1:8000/",
      E2E_STAFF_PASSWORD: "   ",
      E2E_ADMIN_PASSWORD: "",
      E2E_STUDENT_PASSWORD: "\t",
      HUST_POWER_STAFF_PASSWORD: "EnvStaffFallback!1",
      HUST_POWER_ADMIN_PASSWORD: "EnvAdminFallback!1",
      HUST_POWER_STUDENT_PASSWORD: "EnvFallbackPass!1",
      HUST_POWER_STAFF_USERNAME: "staff_tc",
      HUST_POWER_ADMIN_USERNAME: "admin_env",
      HUST_POWER_STUDENT_CODE: "20238888",
    });
    assert.equal(fallbackApi.apiUrl, "http://127.0.0.1:8081");
    assert.equal(fallbackApi.aiUrl, "http://127.0.0.1:8000");
    assert.equal(fallbackApi.staffPassword, "EnvStaffFallback!1");
    assert.equal(fallbackApi.adminPassword, "EnvAdminFallback!1");
    assert.equal(fallbackApi.studentPassword, "EnvFallbackPass!1");
    assert.equal(fallbackApi.staffUsername, "staff_tc");
    assert.equal(fallbackApi.adminUsername, "admin_env");
    assert.equal(fallbackApi.studentUsername, "20238888");

    const studentUsernameFallback = loadConfig({
      HUST_POWER_STUDENT_USERNAME: "20237777",
      HUST_POWER_STUDENT_CODE: "20238888",
    });
    assert.equal(studentUsernameFallback.studentUsername, "20237777");
  });

  await it("verifies /api/health, /actuator/health, and /api/v1/ai/health probes", async () => {
    const [health, actuator, aiHealth] = await Promise.all([
      client.getHealth("api"),
      client.getActuatorHealth(),
      client.getAiHealth("base"),
    ]);
    assert.equal(health.status, 200);
    assert.equal(health.json?.status, "UP");
    assert.equal(health.json?.database.engine, "PostgreSQL");

    assert.equal(actuator.status, 200);
    assert.equal(actuator.json?.status, "UP");

    assert.equal(aiHealth.status, 200);
    assert.equal(aiHealth.json?.status, "UP");
    assert.equal(aiHealth.json?.service, "ai-service");
  });

  await it("verifies 14 HUST buildings with architecturalCueKeys, ETag 304, and gzip compression", async () => {
    const buildingsRes = await client.getBuildings({ acceptGzip: true });
    assert.equal(buildingsRes.status, 200);
    assert.ok(buildingsRes.json);
    assert.equal(buildingsRes.json.length, 14);

    for (const b of buildingsRes.json) {
      assert.ok(Array.isArray(b.architecturalCueKeys) && b.architecturalCueKeys.length === 2);
    }

    const activeCodes = buildingsRes.json
      .filter((b) => b.powerLinkEnabled)
      .map((b) => b.code)
      .sort();
    assert.deepEqual(activeCodes, ["D4", "D9", "TC", "TQB"]);

    const etag = buildingsRes.headers.get("etag");
    assert.ok(etag && etag.length > 0);
    assert.equal(buildingsRes.headers.get("content-encoding"), "gzip");

    const cachedRes = await client.getBuildings({ ifNoneMatch: etag });
    assert.equal(cachedRes.status, 304);
  });

  await it("verifies shift resolution including BETWEEN_SHIFTS fallback on /api/v1/rooms", async () => {
    const shiftRes = await client.getCurrentShift({ headers: { "X-Mock-Time-ICT": "09:17" } });
    assert.equal(shiftRes.status, 200);
    assert.equal(shiftRes.json?.currentShift.code, "BETWEEN_SHIFTS");
    assert.equal(shiftRes.json?.currentShift.id, 0);
    assert.equal(shiftRes.json?.currentShift.active, false);
    assert.equal(shiftRes.json?.currentShift.nextShiftCode, "CA_2");
    assert.equal(shiftRes.json?.allShifts.length, 5);

    const roomsRes = await client.getRooms(
      { buildingCode: "D9", onlyAvailable: true },
      { headers: { "X-Mock-Time-ICT": "09:17" } },
    );
    assert.equal(roomsRes.status, 200);
    assert.ok(roomsRes.json);
    const normalized = normalizeRoomsResponse(roomsRes.json);
    const rooms = extractRooms(roomsRes.json);
    assert.ok(rooms.length >= 1);
    assert.equal(normalized.previewNextShift, true);
    assert.equal(normalized.resolvedShiftCode, "CA_2");
  });

  await it("verifies room code normalization and contextual landmark guidance", async () => {
    const landmarkRooms = await client.getRooms({ query: "D3,5-201" }, { locale: "en" });
    assert.equal(landmarkRooms.status, 200);
    assert.ok(landmarkRooms.json);
    const normalized = normalizeRoomsResponse(landmarkRooms.json);
    assert.equal(normalized.contextualGuidance?.landmarkBuildingCode, "D3-5");
    assert.equal(normalized.contextualGuidance?.nearestActiveBuildingCode, "D9");
    assert.ok((normalized.contextualGuidance?.distanceMeters ?? 0) > 0);
    assert.ok((normalized.contextualGuidance?.walkMinutes ?? 0) >= 1);

    const roomMap = await client.getRoomMap("TQB-P301");
    assert.equal(roomMap.status, 200);
    assert.equal(roomMap.json?.room.code, "TQB-301");
    assert.ok((roomMap.json?.desks.length ?? 0) >= 3);
  });

  await it("enforces Auth login/me/logout cookie + Bearer, IDOR 403, and Staff/Admin RBAC", async () => {
    const unauthActive = await client.getActiveDesk("bad!", {
      headers: { "X-Student-Code": "bad!" },
    });
    assert.equal(unauthActive.status, 401);
    assert.equal(unauthActive.problem?.code, "UNAUTHORIZED_STAFF");

    const studentA = generateSyntheticStudentCode("SMKA");
    const studentB = generateSyntheticStudentCode("SMKB");
    const sessionA = await client.createStudentSession(studentA);
    assert.equal(sessionA.status, 200);
    assert.equal(hasCacheDirective(sessionA.headers.get("cache-control"), "no-store"), true);
    const tokenA = sessionA.json?.token ?? "";
    assert.ok(tokenA.length > 0);

    const badStudent = await client.getActiveDesk("bad!", {
      bearerToken: tokenA,
      headers: { "X-Student-Code": "bad!" },
    });
    assert.equal(badStudent.status, 400);
    assert.equal(badStudent.problem?.code, "VALIDATION_ERROR");

    const idor = await client.getLendingStatus(studentB, {
      bearerToken: tokenA,
      studentCode: studentA,
    });
    assert.equal(idor.status, 403);
    assert.equal(idor.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

    const noAuthStaffLoans = await client.getStaffLoans("");
    assert.equal(noAuthStaffLoans.status, 401);
    assert.equal(noAuthStaffLoans.problem?.code, "UNAUTHORIZED_STAFF");

    const wrongRoleStaff = await client.getStaffLoans(tokenA);
    assert.equal(wrongRoleStaff.status, 403);
    assert.equal(wrongRoleStaff.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

    const wrongRoleAdmin = await client.adminGetOverview(tokenA);
    assert.equal(wrongRoleAdmin.status, 403);
    assert.equal(wrongRoleAdmin.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

    const staffLogin = await client.staffLogin();
    assert.equal(staffLogin.status, 200);
    assert.equal(hasCacheDirective(staffLogin.headers.get("cache-control"), "no-store"), true);
    assert.equal(staffLogin.json?.role, "ROLE_STAFF");
    const staffToken = staffLogin.json?.token ?? "";
    const staffJwt = decodeJwtParts(staffToken);
    assert.equal(staffJwt.header.alg, "HS256");
    assert.equal(staffJwt.claims.iss, "hust-power");
    assert.equal(staffJwt.claims.role, "ROLE_STAFF");
    assert.equal(staffJwt.claims.type, "access");

    const staffLoans = await client.getStaffLoans(staffToken);
    assert.equal(staffLoans.status, 200);
    assert.equal(hasCacheDirective(staffLoans.headers.get("cache-control"), "no-store"), true);
    assert.ok(Array.isArray(staffLoans.json));

    const staffOnAdmin = await client.adminGetOverview(staffToken);
    assert.equal(staffOnAdmin.status, 403);
    assert.equal(staffOnAdmin.problem?.code, "FORBIDDEN_STUDENT_SCOPE");

    const adminLogin = await client.login({
      username: effectiveConfig.adminUsername,
      password: effectiveConfig.adminPassword,
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(hasCacheDirective(adminLogin.headers.get("cache-control"), "no-store"), true);
    assert.equal(adminLogin.json?.user.role, "ADMIN");
    const adminJwt = decodeJwtParts(adminLogin.json?.token ?? "");
    assert.equal(adminJwt.claims.role, "ROLE_ADMIN");
    assert.equal(adminJwt.claims.type, "access");
    const adminSessionCookie = extractSessionCookie(adminLogin.headers);
    assert.ok(adminSessionCookie && adminSessionCookie.startsWith("HUST_POWER_SESSION="));
    const adminRefreshCookie = extractRefreshCookie(adminLogin.headers);
    assert.ok(adminRefreshCookie && adminRefreshCookie.startsWith("HUST_POWER_REFRESH="));

    const adminMeRes = await client.getMe({ cookie: adminSessionCookie });
    assert.equal(adminMeRes.status, 200);
    assert.equal(adminMeRes.json?.user.username, effectiveConfig.adminUsername);
    assert.equal(adminMeRes.json?.user.role, "ADMIN");

    const overviewRes = await client.adminGetOverview("", { cookie: adminSessionCookie });
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.json?.totalBuildings, 14);
    assert.ok((overviewRes.json?.openReportsCount ?? 0) >= 0);

    // Use a dedicated freshly-registered student for /logout verification so E2E_SHARED_ADMIN_TOKEN stays valid.
    const logoutStudentCode = generateSyntheticStudentCode("SMKLO");
    const regLogoutRes = await client.register({
      studentCode: logoutStudentCode,
      displayName: "Smoke Logout Student",
      email: `${logoutStudentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: "SmokeLogout!2026",
    });
    assert.equal(regLogoutRes.status, 201);
    assert.equal(hasCacheDirective(regLogoutRes.headers.get("cache-control"), "no-store"), true);
    const sessionCookie = extractSessionCookie(regLogoutRes.headers);
    assert.ok(sessionCookie && sessionCookie.startsWith("HUST_POWER_SESSION="));
    const refreshCookie = extractRefreshCookie(regLogoutRes.headers);
    assert.ok(refreshCookie && refreshCookie.startsWith("HUST_POWER_REFRESH="));

    const meRes = await client.getMe({ cookie: sessionCookie });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json?.user.username, logoutStudentCode);
    assert.equal(meRes.json?.user.role, "STUDENT");

    const logoutRes = await client.logout({ cookie: `${sessionCookie}; ${refreshCookie}` });
    assert.equal(logoutRes.status, 204);
    assert.equal(hasCacheDirective(logoutRes.headers.get("cache-control"), "no-store"), true);

    const postLogoutMe = await client.getMe({ cookie: sessionCookie });
    assert.equal(postLogoutMe.status, 401);
  });

  await it("executes desk check-in, hold, checkout, staff loans listing, and TestTracker cleanup", async () => {
    const tracker = new TestTracker();
    const studentCode = generateSyntheticStudentCode("TRK");
    const session = await client.createStudentSession(studentCode);
    assert.equal(session.status, 200);
    const studentToken = session.json?.token ?? "";
    assert.ok(studentToken.length > 0);

    const login = await client.staffLogin();
    assert.equal(login.status, 200);
    const staffToken = login.json?.token ?? "";

    const initialCounters = await client.getCounters();
    assert.equal(initialCounters.status, 200);
    const d9Counter = initialCounters.json?.find((c) => c.code === "D9-T1");
    assert.ok(d9Counter);
    const tqbT4 = initialCounters.json?.find((c) => c.code === "TQB-T4");
    assert.equal(tqbT4?.availableBatteries, 0);
    assert.equal(tqbT4?.nearestAvailableCounter?.counterCode, "TQB-T3");

    const mapRes = await client.getRoomMap("D9-306");
    assert.equal(mapRes.status, 200);
    const freeDesk = mapRes.json?.desks.find((d) => d.freePorts > 0 && d.status === "AVAILABLE");
    assert.ok(freeDesk);

    try {
      const checkIn = await client.checkInDesk(
        freeDesk.id,
        { studentCode, portCount: 1 },
        { bearerToken: studentToken },
      );
      assert.equal(checkIn.status, 201);
      if (checkIn.json) {
        tracker.trackDeskSession({
          deskId: checkIn.json.deskId,
          studentCode,
          sessionId: checkIn.json.sessionId,
          bearerToken: studentToken,
        });
      }

      const hold = await client.createHold(
        {
          counterId: d9Counter.id,
          studentCode,
          needExtensionCord: true,
          laptopBatteryPercent: 12,
        },
        { bearerToken: studentToken },
      );
      assert.equal(hold.status, 201);
      assert.ok(hold.json);
      tracker.trackHold({ holdId: hold.json.holdId, studentCode, bearerToken: studentToken });

      const checkout = await client.staffCheckout(staffToken, {
        studentCodeOrQr: studentCode,
        counterId: d9Counter.id,
        holdId: hold.json.holdId,
      });
      assert.equal(checkout.status, 201);
      assert.ok(checkout.json);
      tracker.trackLoan({ loanId: checkout.json.loanId, counterId: d9Counter.id });

      const activeStaffLoans = await client.getStaffLoans(staffToken, {
        counterId: d9Counter.id,
        status: "ACTIVE",
      });
      assert.equal(activeStaffLoans.status, 200);
      assert.ok(activeStaffLoans.json?.some((item) => item.loanId === checkout.json?.loanId));
    } finally {
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0);
      assert.equal(cleanup.returnedLoans, 1);
      assert.equal(cleanup.leftDesks, 1);
    }

    const afterCounters = await client.getCounters("D9");
    const restoredD9 = afterCounters.json?.find((c) => c.code === "D9-T1");
    assert.equal(restoredD9?.availableBatteries, d9Counter.availableBatteries);
    assert.equal(restoredD9?.availableExtensionCords, d9Counter.availableExtensionCords);
  });

  await it("prevents oversell under 50 concurrent hold requests for the last 100W battery", async () => {
    const fallbackPass = resolveDefaultTestPassword();
    const isolated = await createMockServer({
      staffPassword: fallbackPass,
      adminPassword: fallbackPass,
      studentPassword: fallbackPass,
    });
    try {
      const isolatedClient = new HttpClient({
        ...effectiveConfig,
        baseUrl: isolated.url,
        apiUrl: isolated.url,
        aiUrl: isolated.url,
        staffUsername: "staff_d9",
        staffPassword: fallbackPass,
        adminUsername: "admin_hust",
        adminPassword: fallbackPass,
        studentUsername: "20235768",
        studentPassword: fallbackPass,
        mockMode: true,
        requestTimeoutMs: 10_000,
      });

      const counters = await isolatedClient.getCounters("D9");
      const d9 = counters.json?.[0];
      assert.ok(d9);

      // Drain 9 of 10 batteries cleanly so strictly 1 battery remains before the 50-way race.
      for (let i = 0; i < d9.availableBatteries - 1; i += 1) {
        const drainerCode = generateSyntheticStudentCode("DRAIN");
        const drainerSession = await isolatedClient.createStudentSession(drainerCode);
        assert.equal(drainerSession.status, 200);
        const drainerToken = drainerSession.json?.token ?? "";
        const res = await isolatedClient.createHold(
          {
            counterId: d9.id,
            studentCode: drainerCode,
            needExtensionCord: false,
          },
          { bearerToken: drainerToken },
        );
        assert.equal(res.status, 201);
      }

      const contenderSessions = await Promise.all(
        Array.from({ length: 50 }, async () => {
          const code = generateSyntheticStudentCode("RACE");
          const session = await isolatedClient.createStudentSession(code);
          assert.equal(session.status, 200);
          return { code, token: session.json?.token ?? "" };
        }),
      );

      const contenders = contenderSessions.map(({ code, token }) =>
        isolatedClient.createHold(
          {
            counterId: d9.id,
            studentCode: code,
            needExtensionCord: false,
          },
          { bearerToken: token },
        ),
      );
      const results = await Promise.all(contenders);
      const createdCount = results.filter((r) => r.status === 201).length;
      const conflictCount = results.filter((r) => r.status === 409).length;
      assert.equal(createdCount, 1);
      assert.equal(conflictCount, 49);

      const postRaceCounters = await isolatedClient.getCounters("D9");
      assert.equal(postRaceCounters.json?.[0]?.availableBatteries, 0);
    } finally {
      await isolated.close();
    }
  });

  await it("verifies Nginx SPA shell, OWASP headers, self-hosted assets, and zero emojis", async () => {
    const htmlRes = await client.getText("/", { target: "base" });
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.rawText.includes('<div id="root">'));
    const htmlCache = htmlRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(htmlCache, "no-cache"), true);
    assert.equal(hasCacheDirective(htmlCache, "immutable"), false);
    assert.equal(htmlRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(htmlRes.headers.get("x-frame-options"), "DENY");
    assert.ok(htmlRes.headers.get("referrer-policy"));
    const permissionsPolicy = (htmlRes.headers.get("permissions-policy") ?? "").toLowerCase();
    assert.ok(permissionsPolicy.includes("camera=(self)"), `Expected camera=(self) in Permissions-Policy, got: ${permissionsPolicy}`);
    assert.ok(permissionsPolicy.includes("microphone=()"));
    assert.ok(permissionsPolicy.includes("geolocation=()"));
    assert.equal(permissionsPolicy.includes("camera=()"), false);
    const csp = htmlRes.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("font-src 'self'"));
    assert.equal(htmlRes.rawText.includes("fonts.googleapis.com"), false);
    assert.equal(EMOJI_PATTERN.test(htmlRes.rawText), false);
    const htmlEtag = htmlRes.headers.get("etag");
    assert.ok(htmlEtag && htmlEtag.length > 0);

    const htmlCachedRes = await client.getText("/", { target: "base", ifNoneMatch: htmlEtag });
    assert.equal(htmlCachedRes.status, 304);

    const assets = discoverHtmlAssets(htmlRes.rawText);
    const jsPath =
      assets.scripts.find((p) => p.startsWith("/assets/")) ??
      assets.scripts[0] ??
      "/assets/app.js";

    const jsRes = await client.getText(jsPath, { target: "base", acceptGzip: true });
    assert.equal(jsRes.status, 200);
    assert.ok((jsRes.headers.get("content-type") ?? "").toLowerCase().includes("javascript"));
    const assetCache = jsRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(assetCache, "max-age=31536000"), true);
    assert.equal(hasCacheDirective(assetCache, "immutable"), true);
    assert.equal(jsRes.headers.get("content-encoding"), "gzip");
    assert.equal(EMOJI_PATTERN.test(jsRes.rawText), false);
    const jsEtag = jsRes.headers.get("etag");
    assert.ok(jsEtag && jsEtag.length > 0);

    const jsCachedRes = await client.getText(jsPath, {
      target: "base",
      acceptGzip: true,
      ifNoneMatch: jsEtag,
    });
    assert.equal(jsCachedRes.status, 304);

    const cssPath = assets.stylesheets.find((p) => p.startsWith("/assets/"));
    assert.ok(cssPath, "Expected at least one /assets/*.css stylesheet link in HTML shell");
    const cssRes = await client.getText(cssPath, { target: "base", acceptGzip: true });
    assert.equal(cssRes.status, 200);
    assert.ok((cssRes.headers.get("content-type") ?? "").toLowerCase().includes("text/css"));
    const cssCache = cssRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(cssCache, "max-age=31536000"), true);
    assert.equal(hasCacheDirective(cssCache, "immutable"), true);
    assert.equal(cssRes.headers.get("content-encoding"), "gzip");
    assert.equal(EMOJI_PATTERN.test(cssRes.rawText), false);
    const cssEtag = cssRes.headers.get("etag");
    assert.ok(cssEtag && cssEtag.length > 0);

    const cssCachedRes = await client.getText(cssPath, {
      target: "base",
      acceptGzip: true,
      ifNoneMatch: cssEtag,
    });
    assert.equal(cssCachedRes.status, 304);

    const missingAssetRes = await client.getText("/assets/__missing_e2e_asset__.js", {
      target: "base",
    });
    assert.equal(missingAssetRes.status, 404);
    assert.equal(missingAssetRes.rawText.includes('<div id="root">'), false);
    assert.equal(
      hasCacheDirective(missingAssetRes.headers.get("cache-control"), "immutable"),
      false,
    );
  });
});
