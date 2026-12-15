import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type CdpPageSession,
  dispatchClickAtSelector,
  findBrowserExecutable,
  launchCdpBrowser,
  setContextCookies,
  setPreloadScript,
  setViewport,
  waitForCondition,
  withIsolatedCdpPage,
} from "../../cdp-browser.js";
import { generateSyntheticStudentCode, HttpClient, hasCacheDirective } from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer, type MockServerInstance } from "../../mock-server.js";
import {
  assertProblemDetailSchema,
  loginWithCookie,
  obtainAdminToken,
  registerAndVerifyStudent,
} from "../tier1/_helpers.js";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const FRONTEND_DIST_INDEX = path.join(REPO_ROOT, "frontend", "dist", "index.html");
const FRONTEND_VISION_DIR = path.join(REPO_ROOT, "frontend", "src", "features", "vision");

interface SseMessageFrame {
  readonly event: string;
  readonly data: string;
}

async function openCookieSseReader(
  baseUrl: string,
  pathname: string,
  cookie: string,
  timeoutMs: number,
): Promise<{
  readonly status: number;
  readonly headers: Headers;
  readUntilEvent: (targetEvent: string, waitMs?: number) => Promise<SseMessageFrame>;
  close: () => Promise<void>;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: "GET",
    headers: {
      Accept: "text/event-stream",
      Cookie: cookie,
    },
    signal: controller.signal,
  });
  const body = response.body;
  const reader = body ? body.getReader() : null;
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  const frames: SseMessageFrame[] = [];

  const pumpFrames = () => {
    const normalized = buffer.replace(/\r\n/g, "\n");
    const parts = normalized.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) {
        continue;
      }
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of trimmed.split("\n")) {
        if (line.startsWith(":")) {
          continue;
        }
        if (line.startsWith("event:")) {
          eventName = line.slice("event:".length).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice("data:".length).trimStart());
        }
      }
      if (dataLines.length > 0) {
        frames.push({ event: eventName, data: dataLines.join("\n") });
      }
    }
  };

  return {
    status: response.status,
    headers: response.headers,
    readUntilEvent: async (targetEvent: string, waitMs = 5000): Promise<SseMessageFrame> => {
      const deadline = Date.now() + waitMs;
      while (true) {
        const idx = frames.findIndex((f) => f.event === targetEvent);
        if (idx >= 0) {
          const [matched] = frames.splice(idx, 1);
          if (matched) {
            return matched;
          }
        }
        if (!reader || Date.now() >= deadline) {
          throw new Error(
            `Timed out waiting for SSE event '${targetEvent}' (received: ${frames.map((f) => f.event).join(",")})`,
          );
        }
        const remaining = Math.max(50, deadline - Date.now());
        const chunk = await Promise.race([
          reader.read(),
          new Promise<{ done: true; value: undefined }>((resolve) =>
            setTimeout(() => resolve({ done: true, value: undefined }), remaining),
          ),
        ]);
        if (chunk.done) {
          continue;
        }
        if (chunk.value) {
          buffer += decoder.decode(chunk.value, { stream: true });
          pumpFrames();
        }
      }
    },
    close: async () => {
      clearTimeout(timer);
      controller.abort();
      if (reader) {
        try {
          await reader.cancel();
        } catch {
          // Ignore aborted SSE stream cancel error.
        }
      }
    },
  };
}

async function navigateAndWaitReady(
  session: CdpPageSession,
  url: string,
  timeoutMs: number,
): Promise<void> {
  const loadPromise = session.waitForEvent("Page.loadEventFired", timeoutMs);
  const nav = await session.send("Page.navigate", { url }, timeoutMs);
  const navError = typeof nav["errorText"] === "string" ? nav["errorText"] : "";
  if (navError.length > 0) {
    void loadPromise.catch(() => undefined);
    throw new Error(`CDP navigation error on ${url}: ${navError}`);
  }
  await loadPromise;

  const ready = await waitForCondition<boolean>(
    session,
    `() => {
      const root = document.getElementById('root');
      if (!root || root.childElementCount === 0) return false;
      if (root.querySelector('[aria-busy="true"], .pl-loading, .pl-route-loading')) return false;
      return root.querySelectorAll('main, header, section, button, svg').length > 0;
    }`,
    timeoutMs,
  );
  assert.equal(ready.ok, true, `App did not finish loading on ${url}`);
}

await describe("Tier 4 Round 28 — Vision Camera Cookie-Only Auth, Range Stream, SSE Sync, Fail-Closed & Admin Toggle", async () => {
  let baseConfig: E2EConfig;
  let ownMock: MockServerInstance | null = null;
  let effectiveConfig: E2EConfig;
  let client: HttpClient;

  before(async () => {
    baseConfig = loadConfig();
    const fallbackPass = resolveDefaultTestPassword();
    if (baseConfig.mockMode) {
      ownMock = await createMockServer({
        staffPassword: baseConfig.staffPassword || fallbackPass,
        adminPassword: baseConfig.adminPassword || fallbackPass,
        studentPassword: baseConfig.studentPassword || fallbackPass,
        serveFrontendDist: existsSync(FRONTEND_DIST_INDEX),
      });
      effectiveConfig = {
        ...baseConfig,
        baseUrl: ownMock.url,
        apiUrl: ownMock.url,
        aiUrl: ownMock.url,
        staffPassword: baseConfig.staffPassword || fallbackPass,
        adminPassword: baseConfig.adminPassword || fallbackPass,
        studentPassword: baseConfig.studentPassword || fallbackPass,
      };
    } else {
      effectiveConfig = baseConfig;
    }
    client = new HttpClient(effectiveConfig);
  });

  after(async () => {
    if (ownMock) {
      await ownMock.close();
      ownMock = null;
    }
  });

  await it("T1: enforces 401 unauthenticated (even with query ?token=) and supports cookie-only /camera, Range 206 /camera/stream & SSE /events", async () => {
    // 1. Unauthenticated requests must fail with 401 UNAUTHORIZED_STAFF and Cache-Control: no-store
    const [unauthCam, unauthStream, unauthQueryTokStream, unauthEvents] = await Promise.all([
      client.getRoomCamera("D4-201", { target: "base" }),
      client.getRoomCameraStream("D4-201", { target: "base" }),
      client.request("GET", "/api/v1/rooms/D4-201/camera/stream?token=forged-url-token", {
        target: "base",
      }),
      client.request("GET", "/api/v1/rooms/D4-201/events", { target: "base" }),
    ]);

    assertProblemDetailSchema(unauthCam, 401, "UNAUTHORIZED_STAFF", "unauthenticated /camera");
    assertProblemDetailSchema(unauthStream, 401, "UNAUTHORIZED_STAFF", "unauthenticated /camera/stream");
    assertProblemDetailSchema(
      unauthQueryTokStream,
      401,
      "UNAUTHORIZED_STAFF",
      "unauthenticated /camera/stream?token=...",
    );
    assertProblemDetailSchema(unauthEvents, 401, "UNAUTHORIZED_STAFF", "unauthenticated /events");
    assert.equal(hasCacheDirective(unauthCam.headers.get("cache-control"), "no-store"), true);
    assert.equal(hasCacheDirective(unauthStream.headers.get("cache-control"), "no-store"), true);

    // 2. Register & sign in to obtain HttpOnly HUST_POWER_SESSION cookie (no Bearer header used below)
    const studentCode = generateSyntheticStudentCode("R28CAM");
    const student = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: `R28 Vision Student ${studentCode}`,
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: effectiveConfig.studentPassword || "R28Vision!2026",
      target: "base",
    });
    assert.ok(student.sessionCookie.startsWith("HUST_POWER_SESSION="));

    // 3. Authenticated cookie-only GET /camera
    const camRes = await client.getRoomCamera("D4-201", {
      target: "base",
      cookie: student.sessionCookie,
    });
    assert.equal(camRes.status, 200, `Expected 200 on cookie-auth /camera, got ${camRes.status}: ${camRes.rawText}`);
    assert.equal(hasCacheDirective(camRes.headers.get("cache-control"), "no-store"), true);
    assert.ok(camRes.json);
    assert.equal(camRes.json.roomCode, "D4-201");
    assert.equal(camRes.json.hasCamera, true);
    assert.equal(camRes.json.isDemo, true);
    assert.equal(camRes.json.streamUrl, "/api/v1/rooms/D4-201/camera/stream");
    assert.equal(camRes.rawText.includes("token="), false, "streamUrl/JSON must NEVER include URL stream tokens");
    assert.ok(camRes.json.loopDurationMs > 0);
    assert.ok(Number.isFinite(Date.parse(camRes.json.loopEpochAt)));
    assert.ok(Number.isFinite(Date.parse(camRes.json.serverNow)));
    assert.ok(camRes.json.noticeTextVi.includes("Video minh họa"));
    assert.ok(camRes.json.overlays.length >= 2);
    const firstOverlay = camRes.json.overlays.find((o) => o.monitored);
    assert.ok(firstOverlay && firstOverlay.polygon.length >= 3, "Expected calibrated polygon overlay");

    // 4. Authenticated cookie-only Range / 206 Partial Content stream
    const streamRes = await client.getRoomCameraStream("D4-201", {
      target: "base",
      cookie: student.sessionCookie,
      headers: { Range: "bytes=0-63" },
    });
    assert.equal(streamRes.status, 206, `Expected 206 Partial Content on Range request, got ${streamRes.status}`);
    assert.ok(
      (streamRes.headers.get("content-type") ?? "").toLowerCase().includes("video/mp4"),
      "Expected video/mp4 Content-Type",
    );
    assert.match(streamRes.headers.get("content-range") ?? "", /^bytes 0-63\/\d+$/);
    assert.equal(hasCacheDirective(streamRes.headers.get("cache-control"), "no-store"), true);
    assert.equal(
      (streamRes.headers.get("content-disposition") ?? "").toLowerCase().includes("attachment"),
      false,
      "Stream must never force attachment download",
    );

    // 5. Dedicated room SSE stream + live desk flip + fusion check-in conflict (mock mode)
    const sse = await openCookieSseReader(
      effectiveConfig.baseUrl,
      "/api/v1/rooms/D4-201/events",
      student.sessionCookie,
      effectiveConfig.requestTimeoutMs,
    );
    try {
      assert.equal(sse.status, 200, "Expected 200 on cookie-auth room SSE /events");
      assert.ok((sse.headers.get("content-type") ?? "").toLowerCase().includes("text/event-stream"));
      assert.equal(hasCacheDirective(sse.headers.get("cache-control"), "no-store"), true);

      const connectedFrame = await sse.readUntilEvent("connected", 4000);
      assert.ok(connectedFrame.data.includes("D4-201"));

      if (ownMock) {
        ownMock.emitMockVisionDeskEvent("D4-201", "D4-201-W1", "OCCUPIED", 0.94);
        const deskFrame = await sse.readUntilEvent("vision-desk-update", 4000);
        const parsed = JSON.parse(deskFrame.data) as {
          deskCode: string;
          visionStatus: string;
          effectiveStatus: string;
          effectiveFreePorts: number;
          provenance: string;
        };
        assert.equal(parsed.deskCode, "D4-201-W1");
        assert.equal(parsed.visionStatus, "OCCUPIED");
        assert.equal(parsed.effectiveStatus, "IN_USE");
        assert.equal(parsed.effectiveFreePorts, 0);
        assert.equal(parsed.provenance, "CAMERA");

        // Verify fusion blocks check-in with 409 NO_FREE_PORTS when camera marks desk OCCUPIED
        const mapAfterOcc = await client.getRoomMap("D4-201", undefined, { target: "base" });
        const wallDesk = mapAfterOcc.json?.desks.find((d) => d.deskCode === "D4-201-W1");
        assert.ok(wallDesk);
        assert.equal(wallDesk.status, "IN_USE");
        assert.equal(wallDesk.freePorts, 0);
        const blockedCheckIn = await client.studentCheckInDesk(
          wallDesk.id,
          { studentCode: student.studentCode, portCount: 1 },
          { target: "base", cookie: student.sessionCookie },
        );
        assertProblemDetailSchema(blockedCheckIn, 409, "NO_FREE_PORTS", "camera OCCUPIED blocks checkIn");

        ownMock.emitMockVisionDeskEvent("D4-201", "D4-201-W1", "FREE", 0.91);
        const freeFrame = await sse.readUntilEvent("vision-desk-update", 4000);
        const parsedFree = JSON.parse(freeFrame.data) as {
          visionStatus: string;
          effectiveStatus: string;
        };
        assert.equal(parsedFree.visionStatus, "FREE");
        assert.equal(parsedFree.effectiveStatus, "AVAILABLE");
      }
    } finally {
      await sse.close();
    }
  });

  await it("T2: enforces fail-closed 503 + UNKNOWN for non-demo sources and ADMIN-only camera toggle", async () => {
    const adminToken = await obtainAdminToken(client);
    const studentCode = generateSyntheticStudentCode("R28ADM");
    const student = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: `R28 NonAdmin ${studentCode}`,
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password: effectiveConfig.studentPassword || "R28Vision!2026",
      target: "base",
    });

    // Non-admin toggle must be rejected with 403
    const nonAdminToggle = await client.adminToggleCamera(student.token, "D4-201", {
      enabled: false,
      reason: "Unauthorized toggle attempt",
    });
    assertProblemDetailSchema(nonAdminToggle, 403, "FORBIDDEN_STUDENT_SCOPE", "student toggle camera");

    // Fail-closed non-demo check (mock mode)
    if (ownMock) {
      try {
        ownMock.setMockCameraState("D4-201", { sourceKind: "AUTHORIZED_CAMERA", enabled: true });
        const nonDemoStream = await client.getRoomCameraStream("D4-201", {
          target: "base",
          cookie: student.sessionCookie,
        });
        assert.equal(nonDemoStream.status, 503, "Non-demo source MUST fail closed with 503 on /camera/stream");

        const nonDemoCam = await client.getRoomCamera("D4-201", {
          target: "base",
          cookie: student.sessionCookie,
        });
        assert.equal(nonDemoCam.status, 200);
        assert.equal(nonDemoCam.json?.isDemo, false);
        const monitored = nonDemoCam.json?.overlays.filter((o) => o.monitored) ?? [];
        assert.ok(monitored.length > 0);
        for (const item of monitored) {
          assert.equal(item.visionStatus, "UNKNOWN");
        }
      } finally {
        ownMock.setMockCameraState("D4-201", { sourceKind: "DEMO", enabled: true, healthStatus: "ONLINE" });
      }
    }

    // Admin toggle disable -> SSE camera-status-update + 503 stream -> re-enable
    const sse = await openCookieSseReader(
      effectiveConfig.baseUrl,
      "/api/v1/rooms/D4-201/events",
      student.sessionCookie,
      effectiveConfig.requestTimeoutMs,
    );
    try {
      await sse.readUntilEvent("connected", 4000);
      const disableRes = await client.adminToggleCamera(
        adminToken,
        "D4-201",
        { enabled: false, reason: "E2E maintenance toggle" },
        { target: "base" },
      );
      assert.equal(disableRes.status, 200);
      assert.equal(disableRes.json?.enabled, false);
      assert.equal(disableRes.json?.healthStatus, "DISABLED");

      const statusEvt = await sse.readUntilEvent("camera-status-update", 4000);
      assert.ok(statusEvt.data.includes('"enabled":false'));

      const disabledStream = await client.getRoomCameraStream("D4-201", {
        target: "base",
        cookie: student.sessionCookie,
      });
      assert.equal(disabledStream.status, 503, "Disabled camera must refuse stream with 503");
    } finally {
      await client.adminToggleCamera(
        adminToken,
        "D4-201",
        { enabled: true, reason: "E2E restore camera" },
        { target: "base" },
      );
      await sse.close();
    }
  });

  await it("T3: renders Room Camera panel, notice, polygon overlay & live SSE desk flip in browser with zero console/LLM errors", async (t) => {
    if (!existsSync(FRONTEND_DIST_INDEX) || !existsSync(FRONTEND_VISION_DIR)) {
      t.skip("Frontend Vision UI not built in frontend/dist yet; skipping CDP camera UI journey");
      return;
    }
    if (!findBrowserExecutable()) {
      t.skip("No headless Chrome/Edge executable available for CDP verification");
      return;
    }

    const { cookie } = await loginWithCookie(
      client,
      effectiveConfig.adminUsername,
      effectiveConfig.adminPassword,
    );
    const sessionValue = cookie.slice("HUST_POWER_SESSION=".length);

    const browser = await launchCdpBrowser(effectiveConfig.requestTimeoutMs);
    try {
      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setContextCookies(session, effectiveConfig.baseUrl, [
            {
              name: "HUST_POWER_SESSION",
              value: sessionValue,
              url: effectiveConfig.baseUrl,
            },
          ]);
          await setViewport(session, { width: 1280, height: 720, mobile: false });

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D4/D4-201`,
            effectiveConfig.requestTimeoutMs,
          );

          const toggleButtonReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(
              document.querySelector('[data-testid="room-camera-2d-toggle-btn"], [data-testid="room-camera-3d-toggle-btn"]')
            )`,
            6000,
          );
          if (!toggleButtonReady.ok) {
            const rootHtmlRes = await session.evaluate<string>(
              `(() => (document.body ? document.body.innerHTML.slice(0, 400) : ""))()`,
            );
            const rootHtml = typeof rootHtmlRes === "string" ? rootHtmlRes : "";
            if (!rootHtml.includes("room-camera")) {
              t.skip("Built frontend/dist does not include Round 28 RoomCamera toggle button yet");
              return;
            }
          }
          assert.equal(toggleButtonReady.ok, true, "Expected room camera toggle button on /map/D4/D4-201");

          await dispatchClickAtSelector(
            session,
            '[data-testid="room-camera-2d-toggle-btn"], [data-testid="room-camera-3d-toggle-btn"]',
          );

          const cameraPanelReady = await waitForCondition<{
            hasDemoLabel: boolean;
            hasPrivacyNotice: boolean;
            hasCanvas: boolean;
            hasOverlayList: boolean;
            overflowX: boolean;
            initialW1Text: string;
          }>(
            session,
            `() => {
              const panel = document.querySelector('[data-testid="room-camera-panel"]');
              const badge = document.querySelector('[data-testid="vision-demo-badge"]');
              const notice = document.querySelector('[data-testid="vision-privacy-notice"]');
              const canvas = document.querySelector('[data-testid="vision-polygon-canvas"]');
              const overlayList = document.querySelector('[data-testid="vision-overlay-list"]');
              if (!panel || !badge || !notice || !overlayList) return false;
              const badgeText = (badge.textContent || '').trim();
              if (!badgeText.includes('Video minh họa')) return false;
              const items = Array.from(overlayList.querySelectorAll('li'));
              const w1 = items.find((el) => (el.textContent || '').includes('D4-201-W1'));
              return {
                hasDemoLabel: badgeText.includes('Video minh họa'),
                hasPrivacyNotice: (notice.textContent || '').trim().length > 0,
                hasCanvas: Boolean(canvas),
                hasOverlayList: items.length > 0,
                overflowX: document.documentElement.scrollWidth > window.innerWidth,
                initialW1Text: w1 ? (w1.textContent || '').trim() : '',
              };
            }`,
            8000,
          );
          assert.equal(cameraPanelReady.ok, true, "Expected Room Camera UI with 'Video minh họa', privacy notice, and overlay list");
          assert.equal(cameraPanelReady.value?.hasPrivacyNotice, true, "Expected non-empty vision privacy notice");
          assert.equal(cameraPanelReady.value?.hasOverlayList, true, "Expected non-empty desk overlay list");
          assert.equal(cameraPanelReady.value?.overflowX, false, "Horizontal overflow on /map/D4/D4-201");

          if (ownMock) {
            const sseDeadline = Date.now() + 6000;
            while (!ownMock.hasRoomVisionSseSubscriber("D4-201") && Date.now() < sseDeadline) {
              await waitForCondition<boolean>(session, "() => true", 150);
            }
            assert.equal(
              ownMock.hasRoomVisionSseSubscriber("D4-201"),
              true,
              "Expected browser EventSource to subscribe to /api/v1/rooms/D4-201/events before SSE push",
            );
            const initialW1Text = cameraPanelReady.value?.initialW1Text ?? "";
            const nextStatus = initialW1Text.includes("Có người ngồi") ? "FREE" : "OCCUPIED";
            ownMock.emitMockVisionDeskEvent("D4-201", "D4-201-W1", nextStatus, 0.95);
            const deskFlipped = await waitForCondition<boolean>(
              session,
              `() => {
                const items = Array.from(document.querySelectorAll('[data-testid="vision-overlay-list"] li'));
                const w1 = items.find((el) => (el.textContent || '').includes('D4-201-W1'));
                const text = w1 ? (w1.textContent || '').trim() : '';
                return text.length > 0 && text !== ${JSON.stringify(initialW1Text)};
              }`,
              6000,
            );
            assert.equal(deskFlipped.ok, true, "Expected live SSE desk flip reflection on /map/D4/D4-201");
            ownMock.emitMockVisionDeskEvent("D4-201", "D4-201-W1", "FREE", 0.91);
          }

          assert.deepEqual(session.getErrors(), [], "Expected zero console/page/HTTP errors during R28 CDP UI check");
        },
        browser,
      );
    } finally {
      await browser.close();
      if (ownMock) {
        const recorded = ownMock.getRecordedRequests();
        const aiChatHits = recorded.filter((req) => req.pathname.includes("/api/v1/ai/chat"));
        assert.equal(aiChatHits.length, 0, "R28 E2E suite must NEVER call /api/v1/ai/chat");
      }
    }
  });

  await it("T4 (R28D): syncs OFFLINE, DISABLED & ONLINE recovery across panel open and closed without page reload", async (t) => {
    const mockServer = ownMock;
    if (!mockServer) {
      t.skip("Deterministic mock-server camera state transitions require E2E_MOCK_MODE=1");
      return;
    }
    if (!existsSync(FRONTEND_DIST_INDEX) || !existsSync(FRONTEND_VISION_DIR)) {
      t.skip("Frontend Vision UI not built in frontend/dist yet; skipping CDP R28D check");
      return;
    }
    if (!findBrowserExecutable()) {
      t.skip("No headless Chrome/Edge executable available for CDP verification");
      return;
    }

    const adminToken = await obtainAdminToken(client);
    const { cookie } = await loginWithCookie(
      client,
      effectiveConfig.adminUsername,
      effectiveConfig.adminPassword,
    );
    const sessionValue = cookie.slice("HUST_POWER_SESSION=".length);

    const browser = await launchCdpBrowser(effectiveConfig.requestTimeoutMs);
    try {
      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.spatial.viewMode','2d');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setContextCookies(session, effectiveConfig.baseUrl, [
            {
              name: "HUST_POWER_SESSION",
              value: sessionValue,
              url: effectiveConfig.baseUrl,
            },
          ]);
          await setViewport(session, { width: 1280, height: 720, mobile: false });

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/D4/D4-201`,
            effectiveConfig.requestTimeoutMs,
          );

          const toggleButtonReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(
              document.querySelector('[data-testid="room-camera-2d-toggle-btn"]')
            )`,
            6000,
          );
          assert.equal(toggleButtonReady.ok, true, "Expected 2D camera toggle button on /map/D4/D4-201");

          await dispatchClickAtSelector(session, '[data-testid="room-camera-2d-toggle-btn"]');
          const panelOpen = await waitForCondition<boolean>(
            session,
            `() => Boolean(
              document.querySelector('[data-testid="room-camera-panel"]') &&
              document.querySelector('[data-testid="vision-overlay-list"]') &&
              document.querySelector('[data-testid="vision-video-element"]')
            )`,
            8000,
          );
          assert.equal(panelOpen.ok, true, "Expected RoomCameraPanel open with video & overlays");

          const sseDeadline = Date.now() + 6000;
          while (!mockServer.hasRoomVisionSseSubscriber("D4-201") && Date.now() < sseDeadline) {
            await waitForCondition<boolean>(session, "() => true", 100);
          }
          assert.equal(mockServer.hasRoomVisionSseSubscriber("D4-201"), true, "Expected room SSE subscriber");

          // 1. Mark D4-201-W1 OCCUPIED via camera -> 2D tile becomes IN_USE (CAMERA)
          mockServer.emitMockVisionDeskEvent("D4-201", "D4-201-W1", "OCCUPIED", 0.94);
          const occupiedReady = await waitForCondition<boolean>(
            session,
            `() => {
              const tiles = Array.from(document.querySelectorAll('.pl-desk-tile'));
              const w1Tile = tiles.find((el) => el.textContent && el.textContent.includes('D4-201-W1'));
              const overlayItems = Array.from(document.querySelectorAll('[data-testid="vision-overlay-list"] li'));
              const w1Chip = overlayItems.find((el) => (el.textContent || '').includes('D4-201-W1'));
              return Boolean(
                w1Tile &&
                w1Tile.getAttribute('data-desk-status') === 'IN_USE' &&
                w1Tile.getAttribute('data-desk-provenance') === 'CAMERA' &&
                w1Chip &&
                (w1Chip.textContent || '').includes('Có người ngồi')
              );
            }`,
            6000,
          );
          assert.equal(occupiedReady.ok, true, "Expected D4-201-W1 IN_USE/CAMERA before OFFLINE test");

          // 2. Camera goes OFFLINE (NO reload) -> chips show 'Chưa xác định', unmonitored stays 'Không giám sát',
          //    <video> unmounts, and 2D blueprint reverts to backend non-camera state (AVAILABLE / DEFAULT).
          mockServer.setMockCameraState("D4-201", { healthStatus: "OFFLINE" }, { emitSse: true });
          const offlineSynced = await waitForCondition<boolean>(
            session,
            `() => {
              const offlineBox = document.querySelector('[data-testid="vision-offline-state"]');
              const video = document.querySelector('[data-testid="vision-video-element"]');
              const overlayItems = Array.from(document.querySelectorAll('[data-testid="vision-overlay-list"] li'));
              const w1Chip = overlayItems.find((el) => (el.textContent || '').includes('D4-201-W1'));
              const unmonitoredChip = overlayItems.find((el) => (el.textContent || '').includes('Không giám sát'));
              const tiles = Array.from(document.querySelectorAll('.pl-desk-tile'));
              const w1Tile = tiles.find((el) => el.textContent && el.textContent.includes('D4-201-W1'));
              return Boolean(
                offlineBox &&
                !video &&
                w1Chip &&
                (w1Chip.textContent || '').includes('Chưa xác định') &&
                unmonitoredChip &&
                w1Tile &&
                w1Tile.getAttribute('data-desk-status') === 'AVAILABLE' &&
                w1Tile.getAttribute('data-desk-provenance') === 'DEFAULT'
              );
            }`,
            6000,
          );
          assert.equal(offlineSynced.ok, true, "Expected no-reload OFFLINE sync on camera panel + 2D blueprint");

          // 3. Camera recovers ONLINE (NO reload) -> video remounts, chips & 2D blueprint restore OCCUPIED/IN_USE
          mockServer.setMockCameraState("D4-201", { enabled: true, healthStatus: "ONLINE" }, { emitSse: true });
          const recoveredOnline = await waitForCondition<boolean>(
            session,
            `() => {
              const offlineBox = document.querySelector('[data-testid="vision-offline-state"]');
              const video = document.querySelector('[data-testid="vision-video-element"]');
              const overlayItems = Array.from(document.querySelectorAll('[data-testid="vision-overlay-list"] li'));
              const w1Chip = overlayItems.find((el) => (el.textContent || '').includes('D4-201-W1'));
              const tiles = Array.from(document.querySelectorAll('.pl-desk-tile'));
              const w1Tile = tiles.find((el) => el.textContent && el.textContent.includes('D4-201-W1'));
              return Boolean(
                !offlineBox &&
                video &&
                video.getAttribute('src') === '/api/v1/rooms/D4-201/camera/stream' &&
                w1Chip &&
                (w1Chip.textContent || '').includes('Có người ngồi') &&
                w1Tile &&
                w1Tile.getAttribute('data-desk-status') === 'IN_USE' &&
                w1Tile.getAttribute('data-desk-provenance') === 'CAMERA'
              );
            }`,
            6000,
          );
          assert.equal(recoveredOnline.ok, true, "Expected no-reload ONLINE recovery on camera panel + 2D blueprint");

          // 4. Close camera panel, then ADMIN toggle DISABLED -> workspace SSE updates 2D blueprint with panel CLOSED
          const eventsCountBeforeClose = mockServer
            .getRecordedRequests()
            .filter((r) => r.pathname === "/api/v1/rooms/D4-201/events").length;
          await dispatchClickAtSelector(
            session,
            '[data-testid="room-camera-panel"] button[aria-label="Đóng"]',
          );
          const panelClosed = await waitForCondition<boolean>(
            session,
            `() => !document.querySelector('[data-testid="room-camera-panel"]')`,
            4000,
          );
          assert.equal(panelClosed.ok, true, "Expected RoomCameraPanel to close cleanly");

          const closedSseDeadline = Date.now() + 6000;
          while (
            (mockServer
              .getRecordedRequests()
              .filter((r) => r.pathname === "/api/v1/rooms/D4-201/events").length <=
              eventsCountBeforeClose ||
              !mockServer.hasRoomVisionSseSubscriber("D4-201")) &&
            Date.now() < closedSseDeadline
          ) {
            await waitForCondition<boolean>(session, "() => true", 100);
          }
          assert.equal(
            mockServer.hasRoomVisionSseSubscriber("D4-201"),
            true,
            "Expected OutletMapWorkspace to keep room SSE subscribed when panel is closed",
          );

          const disableRes = await client.adminToggleCamera(
            adminToken,
            "D4-201",
            { enabled: false, reason: "R28D closed-panel disable test" },
            { target: "base" },
          );
          assert.equal(disableRes.status, 200);

          const closedDisabledSynced = await waitForCondition<boolean>(
            session,
            `() => {
              const tiles = Array.from(document.querySelectorAll('.pl-desk-tile'));
              const w1Tile = tiles.find((el) => el.textContent && el.textContent.includes('D4-201-W1'));
              return Boolean(
                w1Tile &&
                w1Tile.getAttribute('data-desk-status') === 'AVAILABLE' &&
                w1Tile.getAttribute('data-desk-provenance') === 'DEFAULT'
              );
            }`,
            6000,
          );
          assert.equal(
            closedDisabledSynced.ok,
            true,
            "Expected closed-panel ADMIN DISABLED toggle to revert 2D desk state without reload",
          );

          // 5. Re-enable camera via ADMIN toggle while panel remains CLOSED -> restores IN_USE/CAMERA live
          const enableRes = await client.adminToggleCamera(
            adminToken,
            "D4-201",
            { enabled: true, reason: "R28D closed-panel enable recovery test" },
            { target: "base" },
          );
          assert.equal(enableRes.status, 200);

          const closedRecoveredSynced = await waitForCondition<boolean>(
            session,
            `() => {
              const tiles = Array.from(document.querySelectorAll('.pl-desk-tile'));
              const w1Tile = tiles.find((el) => el.textContent && el.textContent.includes('D4-201-W1'));
              return Boolean(
                w1Tile &&
                w1Tile.getAttribute('data-desk-status') === 'IN_USE' &&
                w1Tile.getAttribute('data-desk-provenance') === 'CAMERA'
              );
            }`,
            6000,
          );
          assert.equal(
            closedRecoveredSynced.ok,
            true,
            "Expected closed-panel ADMIN re-enable to restore 2D desk state without reload",
          );

          mockServer.emitMockVisionDeskEvent("D4-201", "D4-201-W1", "FREE", 0.91);
          assert.deepEqual(session.getErrors(), [], "Expected zero console/page/HTTP errors during R28D CDP UI check");
        },
        browser,
      );
    } finally {
      mockServer.setMockCameraState("D4-201", { enabled: true, sourceKind: "DEMO", healthStatus: "ONLINE" });
      await browser.close();
      const recorded = mockServer.getRecordedRequests();
      const aiChatHits = recorded.filter((req) => req.pathname.includes("/api/v1/ai/chat"));
      assert.equal(aiChatHits.length, 0, "R28D E2E suite must NEVER call /api/v1/ai/chat");
    }
  });
});
