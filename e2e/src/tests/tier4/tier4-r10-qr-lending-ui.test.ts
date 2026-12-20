import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import {
  type CdpPageSession,
  dispatchClickAtSelector,
  dispatchEscapeKey,
  dispatchInputText,
  findBrowserExecutable,
  launchCdpBrowser,
  setContextCookies,
  setPreloadScript,
  setViewport,
  waitForCondition,
  withIsolatedCdpPage,
} from "../../cdp-browser.js";
import { TestTracker } from "../../cleanup.js";
import { generateSyntheticStudentCode, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import { createMockServer, type MockServerInstance } from "../../mock-server.js";
import {
  assertProblemDetailSchema,
  findCounterByCode,
  loginWithCookie,
  obtainStaffToken,
  obtainStaffTokenForCounter,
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
const QR_ENCODER_DIST = path.join(REPO_ROOT, "packages", "qr-encoder", "dist", "index.js");
const QR_DECODER_DIST = path.join(REPO_ROOT, "packages", "qr-decoder", "dist", "index.js");
const AUTHORIZED_SAMPLE_IMAGE = path.join(REPO_ROOT, "Server", "1c4eff571bc89b96c2d9.jpg");

interface QrMatrixLike {
  readonly version: number;
  readonly size: number;
  readonly modules: Uint8Array;
}

interface QrImageDataLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

interface QrEncoderModule {
  encodeQrMatrix: (
    text: string,
    options?: { readonly ecLevel?: "L" | "M" | "Q" | "H"; readonly quietZone?: number },
  ) => QrMatrixLike;
  renderQrToImageData: (matrix: QrMatrixLike, modulePx?: number) => QrImageDataLike;
}

interface QrDecodeResultLike {
  readonly text: string;
}

interface QrDecoderModule {
  decodeImageDataSync: (
    imageData: QrImageDataLike,
    options?: { readonly preferNative?: boolean },
  ) => QrDecodeResultLike | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function loadQrWorkspacePackages(): Promise<{
  encoder: QrEncoderModule;
  decoder: QrDecoderModule;
}> {
  assert.equal(
    existsSync(QR_ENCODER_DIST),
    true,
    `Missing built @hust-power/qr-encoder at ${QR_ENCODER_DIST}`,
  );
  assert.equal(
    existsSync(QR_DECODER_DIST),
    true,
    `Missing built @hust-power/qr-decoder at ${QR_DECODER_DIST}`,
  );

  const encRaw: unknown = await import(pathToFileURL(QR_ENCODER_DIST).href);
  const decRaw: unknown = await import(pathToFileURL(QR_DECODER_DIST).href);

  if (
    !isRecord(encRaw) ||
    typeof encRaw["encodeQrMatrix"] !== "function" ||
    typeof encRaw["renderQrToImageData"] !== "function"
  ) {
    throw new Error("Invalid @hust-power/qr-encoder module exports");
  }
  if (!isRecord(decRaw) || typeof decRaw["decodeImageDataSync"] !== "function") {
    throw new Error("Invalid @hust-power/qr-decoder module exports");
  }

  return {
    encoder: {
      encodeQrMatrix: encRaw["encodeQrMatrix"] as QrEncoderModule["encodeQrMatrix"],
      renderQrToImageData: encRaw["renderQrToImageData"] as QrEncoderModule["renderQrToImageData"],
    },
    decoder: {
      decodeImageDataSync: decRaw["decodeImageDataSync"] as QrDecoderModule["decodeImageDataSync"],
    },
  };
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    const idx = (c ^ b) & 0xff;
    c = (CRC32_TABLE[idx] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function encodeRgbaToPng(image: QrImageDataLike): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(image.width, 0);
  ihdr.writeUInt32BE(image.height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = image.width * 4;
  const rawScanlines = Buffer.allocUnsafe((stride + 1) * image.height);
  for (let y = 0; y < image.height; y += 1) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0; // filter type None
    const srcStart = y * stride;
    for (let x = 0; x < stride; x += 1) {
      rawScanlines[rowStart + 1 + x] = image.data[srcStart + x] ?? 255;
    }
  }

  const compressed = deflateSync(rawScanlines);
  return Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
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

async function uploadFileViaCdp(
  session: CdpPageSession,
  selector: string,
  filePath: string,
): Promise<void> {
  await session.send("DOM.enable");
  const doc = await session.send("DOM.getDocument", { depth: -1 });
  const rootObj = doc["root"];
  const rootNodeId =
    isRecord(rootObj) && typeof rootObj["nodeId"] === "number" ? rootObj["nodeId"] : 0;
  assert.ok(rootNodeId > 0, "Failed resolving DOM document root nodeId");

  const queryRes = await session.send("DOM.querySelector", {
    nodeId: rootNodeId,
    selector,
  });
  const nodeId = typeof queryRes["nodeId"] === "number" ? queryRes["nodeId"] : 0;
  assert.ok(nodeId > 0, `File input not found for selector: ${selector}`);

  await session.send("DOM.setFileInputFiles", {
    nodeId,
    files: [filePath],
  });
}

await describe("Tier 4 Round 10 — Real ISO QR Encode/Decode, Staff Scanner UX & Spatial Counter Jump", async () => {
  let baseConfig: E2EConfig;
  let ownDistMock: MockServerInstance | null = null;
  let effectiveConfig: E2EConfig;
  let client: HttpClient;
  let staffToken: string;

  before(async () => {
    baseConfig = loadConfig();
    if (baseConfig.mockMode) {
      const fallbackPass = resolveDefaultTestPassword();
      ownDistMock = await createMockServer({
        staffPassword: baseConfig.staffPassword || fallbackPass,
        adminPassword: baseConfig.adminPassword || fallbackPass,
        studentPassword: baseConfig.studentPassword || fallbackPass,
        serveFrontendDist: existsSync(FRONTEND_DIST_INDEX),
      });
      effectiveConfig = {
        ...baseConfig,
        baseUrl: ownDistMock.url,
        apiUrl: ownDistMock.url,
        aiUrl: ownDistMock.url,
        staffPassword: baseConfig.staffPassword || fallbackPass,
        adminPassword: baseConfig.adminPassword || fallbackPass,
        studentPassword: baseConfig.studentPassword || fallbackPass,
      };
    } else {
      effectiveConfig = baseConfig;
    }
    client = new HttpClient(effectiveConfig);
    staffToken = await obtainStaffToken(client);
  });

  after(async () => {
    if (ownDistMock) {
      await ownDistMock.close();
      ownDistMock = null;
    }
  });

  await it("enforces Permissions-Policy camera=(self) and PL-9999 400 rejection without walk-in loan", async () => {
    const [rootRes, d9] = await Promise.all([
      client.getText("/", { target: "base" }),
      findCounterByCode(client, "D9-T1"),
    ]);
    assert.equal(rootRes.status, 200);
    const permissions = (rootRes.headers.get("permissions-policy") ?? "").toLowerCase();
    assert.ok(permissions.includes("camera=(self)"), `Unexpected Permissions-Policy: ${permissions}`);
    assert.equal(permissions.includes("camera=()"), false);

    const rejectRes = await client.staffCheckout(staffToken, {
      studentCodeOrQr: "PL-9999",
      counterId: d9.id,
    });
    assertProblemDetailSchema(
      rejectRes,
      400,
      "VALIDATION_ERROR",
      "PL-9999 checkout must fail with 400 VALIDATION_ERROR",
    );

    const loansCheck = await client.getStaffLoans(staffToken, { studentCode: "PL-9999" });
    assert.equal(loansCheck.status, 200);
    assert.equal(loansCheck.json?.length ?? 0, 0, "PL-9999 must not create a walk-in loan");
  });

  await it("verifies Level-2 2D counter jump, real Hold QR SVG decode, /staff/terminal upload/checkout/cross-counter return & 1c4eff571bc89b96c2d9.jpg", async (t) => {
    if (effectiveConfig.mockMode && !existsSync(FRONTEND_DIST_INDEX)) {
      t.skip("frontend/dist/index.html is not built; skipping real-SPA CDP UI verification");
      return;
    }
    if (!findBrowserExecutable()) {
      t.skip("No headless Chrome/Edge executable available for CDP verification");
      return;
    }

    const { encoder, decoder } = await loadQrWorkspacePackages();
    const tracker = new TestTracker();
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "hust-power-r10-qr-"));
    const browser = await launchCdpBrowser(effectiveConfig.requestTimeoutMs);

    const studentCode = generateSyntheticStudentCode("R10QR");
    const studentPass = "Round10QrTest!2026";
    const { token: studentToken, sessionCookie: studentCookieFull } = await registerAndVerifyStudent(
      client,
      {
        studentCode,
        displayName: "Round10 QR Student",
        email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
        password: studentPass,
      },
    );
    assert.ok(studentToken.length > 0);
    const studentCookieVal = studentCookieFull.slice("HUST_POWER_SESSION=".length);

    const staffSessionRes = await loginWithCookie(
      client,
      effectiveConfig.staffUsername,
      effectiveConfig.staffPassword,
    );
    const staffCookieVal = staffSessionRes.cookie.slice("HUST_POWER_SESSION=".length);

    try {
      // 1. Level-2 Building 2D counter pill click -> /lending with counter pre-selected + Hold QR SVG decode
      let expectedHoldQrPayload = "";
      let expectedPickupCode = "";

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
          await setViewport(session, { width: 1280, height: 800, mobile: false });
          await setContextCookies(session, effectiveConfig.baseUrl, [
            { name: "HUST_POWER_SESSION", value: studentCookieVal, url: effectiveConfig.baseUrl },
          ]);

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/map/TQB`,
            effectiveConfig.requestTimeoutMs,
          );

          const counterPillReady = await waitForCondition<{ counterId: string; text: string }>(
            session,
            `() => {
              if (document.querySelector('.pl-spatial-breadcrumbs .pl-chip-loading')) return false;
              const pill = document.querySelector('button.pl-spatial-counter-pill[data-counter-id]');
              if (!pill) return false;
              const id = pill.getAttribute('data-counter-id') ?? '';
              const rect = pill.getBoundingClientRect();
              if (!id || rect.width <= 0 || rect.height <= 0) return false;
              return { counterId: id, text: (pill.textContent ?? '').trim() };
            }`,
            8000,
          );
          assert.equal(
            counterPillReady.ok,
            true,
            "Expected Level-2 Building 2D button.pl-spatial-counter-pill[data-counter-id] on /map/TQB",
          );
          const clickedCounterId = Number(counterPillReady.value?.counterId ?? "0");
          assert.ok(clickedCounterId > 0);
          const countersRes = await client.getCounters();
          const expectedCounter = countersRes.json?.find((c) => c.id === clickedCounterId);
          assert.ok(expectedCounter, `Expected counter id=${clickedCounterId} in /api/v1/counters`);

          await dispatchClickAtSelector(
            session,
            `button.pl-spatial-counter-pill[data-counter-id="${clickedCounterId}"]`,
          );

          const jumpedToLending = await waitForCondition<{
            pathname: string;
            hasCountersGrid: boolean;
            hasLegacySideHoldPanel: boolean;
          }>(
            session,
            `() => {
              if (window.location.pathname !== '/lending') return false;
              const counterBtns = document.querySelectorAll('.pl-ws-counter-select-btn, .pl-ws-counter-card');
              if (counterBtns.length === 0) return false;
              return {
                pathname: window.location.pathname,
                hasCountersGrid: true,
                hasLegacySideHoldPanel: Boolean(document.querySelector('.pl-ws-hold-panel')),
              };
            }`,
            6000,
          );
          if (!jumpedToLending.ok) {
            const diag = await session.evaluate<string>(`JSON.stringify({
              pathname: window.location.pathname,
              pillCount: document.querySelectorAll('button.pl-spatial-counter-pill').length,
              counterCards: document.querySelectorAll('.pl-ws-counter-card').length,
              h1: document.querySelector('h1, h2')?.textContent ?? null,
              errors: ${JSON.stringify(session.getErrors())},
            })`);
            assert.fail(`Clicking Level-2 counter pill did not navigate to /lending: ${diag}`);
          }
          assert.equal(
            jumpedToLending.value?.hasLegacySideHoldPanel,
            false,
            `Legacy right-hand .pl-ws-hold-panel must be removed on /lending (expected ${expectedCounter.code} popup flow)`,
          );

          // Dismiss any auto-opened counter modal before selecting D9-T1 (guaranteed stocked counter).
          const hadDialogOpen = await session.evaluate<boolean>(
            `Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))`,
          );
          if (hadDialogOpen) {
            await dispatchEscapeKey(session);
            await waitForCondition<boolean>(
              session,
              `() => !document.querySelector('[role="dialog"][aria-modal="true"]')`,
              3000,
            );
          }

          // Click D9-T1 ready counter card to open QuickHoldModal popup and submit hold
          const d9Clicked = await session.evaluate<boolean>(`(() => {
            const buttons = Array.from(document.querySelectorAll('.pl-ws-counter-select-btn, .pl-ws-counter-card button'));
            const d9Btn = buttons.find((b) => (b.textContent ?? '').includes('D9-T1'));
            if (!d9Btn) return false;
            d9Btn.click();
            return true;
          })()`);
          assert.equal(d9Clicked, true, "Expected D9-T1 counter button on /lending");

          const holdModalReady = await waitForCondition<boolean>(
            session,
            `() => {
              const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
              if (!dialog) return false;
              const txt = dialog.textContent ?? '';
              const submit = dialog.querySelector('[data-testid="quick-hold-modal-submit"], button[type="submit"]');
              return Boolean(txt.includes('D9-T1') && submit);
            }`,
            4000,
          );
          assert.equal(holdModalReady.ok, true, "Expected QuickHoldModal popup for D9-T1");

          await dispatchClickAtSelector(
            session,
            '[role="dialog"][aria-modal="true"] [data-testid="quick-hold-modal-submit"]',
          );

          const compactHoldReady = await waitForCondition<{
            pickupCode: string;
            hasViewQrBtn: boolean;
            inlineQrCount: number;
          }>(
            session,
            `() => {
              if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false;
              const card = document.querySelector('.pl-ws-active-hold-card');
              const pickupEl = card ? card.querySelector('.pl-ws-pickup-code') : null;
              const viewQrBtn = card ? card.querySelector('[data-testid="hold-view-qr-btn"]') : null;
              if (!card || !pickupEl || !viewQrBtn) return false;
              return {
                pickupCode: (pickupEl.textContent ?? '').trim(),
                hasViewQrBtn: true,
                inlineQrCount: card.querySelectorAll('svg.pl-qr-matrix').length,
              };
            }`,
            8000,
          );
          assert.equal(compactHoldReady.ok, true, "Active Hold compact card did not render on /lending");
          assert.equal(compactHoldReady.value?.inlineQrCount, 0, "Compact hold card must not render inline QR SVG");

          await dispatchClickAtSelector(session, '[data-testid="hold-view-qr-btn"]');

          const qrReady = await waitForCondition<{
            pickupCode: string;
            qrVersion: number;
            qrModules: number;
            viewBox: string;
            rectFill: string;
            pathFill: string;
            hasSaveBtn: boolean;
            hasBrightnessHint: boolean;
            outerHtml: string;
          }>(
            session,
            `() => {
              const modal = document.querySelector('[data-testid="hold-qr-modal"]');
              const svg = modal ? modal.querySelector('svg.pl-qr-matrix') : null;
              const pickupEl = modal ? modal.querySelector('.pl-ws-pickup-code') : null;
              const saveBtn = modal ? modal.querySelector('[data-testid="hold-save-qr-btn"]') : null;
              const hint = modal ? modal.querySelector('[data-testid="hold-qr-brightness-hint"]') : null;
              if (!modal || !svg || !pickupEl || !saveBtn || !hint) return false;
              const rect = svg.querySelector('rect');
              const path = svg.querySelector('path');
              if (!rect || !path) return false;
              const qrVersion = Number(svg.getAttribute('data-qr-version') || '0');
              const qrModules = Number(svg.getAttribute('data-qr-modules') || '0');
              if (qrVersion < 1 || qrModules < 21) return false;
              return {
                pickupCode: (pickupEl.textContent ?? '').trim(),
                qrVersion,
                qrModules,
                viewBox: svg.getAttribute('viewBox') ?? '',
                rectFill: getComputedStyle(rect).fill,
                pathFill: getComputedStyle(path).fill,
                hasSaveBtn: (saveBtn.textContent ?? '').includes('Lưu mã QR'),
                hasBrightnessHint: (hint.textContent ?? '').trim().length > 0,
                outerHtml: svg.outerHTML,
              };
            }`,
            8000,
          );
          assert.equal(qrReady.ok, true, "HoldQrModal QrMatrixSvg did not render on /lending");
          assert.ok(qrReady.value);
          assert.equal(qrReady.value.hasSaveBtn, true, "Expected 'Lưu mã QR' button inside HoldQrModal");
          assert.equal(qrReady.value.hasBrightnessHint, true, "Expected brightness hint inside HoldQrModal");

          const statusRes = await client.getStudentLendingStatus({ bearerToken: studentToken });
          assert.equal(statusRes.status, 200);
          const activeHold = statusRes.json?.activeHold;
          assert.ok(activeHold, "Expected activeHold in /api/v1/student/lending-status");
          tracker.trackHold({
            holdId: activeHold.holdId,
            studentCode,
            bearerToken: studentToken,
          });

          expectedPickupCode = activeHold.pickupCode;
          expectedHoldQrPayload = activeHold.qrPayload;
          assert.equal(qrReady.value.pickupCode, expectedPickupCode);
          assert.equal(
            expectedHoldQrPayload,
            `powerlink://hold/${expectedPickupCode}/${studentCode}`,
          );

          const vbParts = qrReady.value.viewBox.split(/\s+/).map(Number);
          assert.equal(vbParts.length, 4);
          const vbSize = vbParts[2] ?? 0;
          assert.equal(vbParts[3], vbSize);
          assert.equal(qrReady.value.qrModules, 4 * qrReady.value.qrVersion + 17);
          assert.ok(
            vbSize >= qrReady.value.qrModules + 8 && vbSize >= 29,
            `Expected viewBox >= modules + 8 (>=29), got ${qrReady.value.viewBox} for modules=${qrReady.value.qrModules}`,
          );
          assert.equal(qrReady.value.rectFill, "rgb(255, 255, 255)");
          assert.equal(qrReady.value.pathFill, "rgb(17, 24, 39)");

          // Rasterize the rendered DOM SVG onto an in-page <canvas> and decode with @hust-power/qr-decoder
          const rasterSize = vbSize * 8;
          const rasterPixels = await session.evaluate<number[]>(`(async () => {
            const svg = document.querySelector('[data-testid="hold-qr-modal"] svg.pl-qr-matrix');
            if (!svg) throw new Error('Missing QR SVG');
            const rect = svg.querySelector('rect');
            const path = svg.querySelector('path');
            const bgColor = rect ? getComputedStyle(rect).fill : '#ffffff';
            const fgColor = path ? getComputedStyle(path).fill : '#111827';
            const cloned = svg.cloneNode(true);
            cloned.setAttribute('width', '${rasterSize}');
            cloned.setAttribute('height', '${rasterSize}');
            const clonedRect = cloned.querySelector('rect');
            const clonedPath = cloned.querySelector('path');
            if (clonedRect) clonedRect.setAttribute('fill', bgColor);
            if (clonedPath) clonedPath.setAttribute('fill', fgColor);
            const xml = new XMLSerializer().serializeToString(cloned);
            const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
            const img = new Image();
            await new Promise((resolve, reject) => {
              img.onload = () => resolve(true);
              img.onerror = () => reject(new Error('Failed rasterizing QR SVG'));
              img.src = dataUrl;
            });
            const canvas = document.createElement('canvas');
            canvas.width = ${rasterSize};
            canvas.height = ${rasterSize};
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('2D context unavailable');
            ctx.drawImage(img, 0, 0, ${rasterSize}, ${rasterSize});
            const imgData = ctx.getImageData(0, 0, ${rasterSize}, ${rasterSize});
            return Array.from(imgData.data);
          })()`);

          const decodedHold = decoder.decodeImageDataSync(
            {
              width: rasterSize,
              height: rasterSize,
              data: new Uint8ClampedArray(rasterPixels),
            },
            { preferNative: false },
          );
          assert.ok(decodedHold, "Expected @hust-power/qr-decoder to decode DOM Hold QR SVG");
          assert.equal(decodedHold.text, expectedHoldQrPayload);

          // Close HoldQrModal, toggle Dark Mode via Account menu, reopen HoldQrModal, and verify light/dark polarity
          await dispatchClickAtSelector(session, '[data-testid="hold-qr-close-btn"]');
          const modalClosed = await waitForCondition<boolean>(
            session,
            `() => document.querySelector('[data-testid="hold-qr-modal"]') === null`,
            3000,
          );
          assert.equal(modalClosed.ok, true, "Expected HoldQrModal to close cleanly");

          await dispatchClickAtSelector(session, 'button.pl-ws-account-trigger');
          const accountMenuCheck = await waitForCondition<{
            hasMenu: boolean;
            hasThemeSwitch: boolean;
            themeAttr: string | null;
          }>(
            session,
            `() => {
              const menu = document.querySelector('[role="menu"]');
              if (!menu) return false;
              return {
                hasMenu: true,
                hasThemeSwitch: document.querySelector('[data-testid="header-menu-theme-switch"]') !== null,
                themeAttr: document.documentElement.getAttribute('data-theme'),
              };
            }`,
            3000,
          );
          assert.equal(accountMenuCheck.ok, true, "Expected account menu to open");
          assert.equal(
            accountMenuCheck.value?.hasThemeSwitch,
            false,
            "Expected dark-mode theme switch to be omitted in streamlined Light-only UI",
          );
          assert.equal(
            accountMenuCheck.value?.themeAttr,
            "light",
            "Expected data-theme to remain locked to light mode",
          );
          await dispatchClickAtSelector(session, 'button.pl-ws-account-trigger');

          await dispatchClickAtSelector(session, '[data-testid="hold-view-qr-btn"]');
          const lightPolarityOk = await waitForCondition<{ rectFill: string; pathFill: string }>(
            session,
            `() => {
              if (document.documentElement.getAttribute('data-theme') !== 'light') return false;
              const svg = document.querySelector('[data-testid="hold-qr-modal"] svg.pl-qr-matrix');
              const rect = svg?.querySelector('rect');
              const path = svg?.querySelector('path');
              if (!rect || !path) return false;
              return { rectFill: getComputedStyle(rect).fill, pathFill: getComputedStyle(path).fill };
            }`,
            3000,
          );
          assert.equal(lightPolarityOk.ok, true);
          assert.equal(lightPolarityOk.value?.rectFill, "rgb(255, 255, 255)");
          assert.equal(lightPolarityOk.value?.pathFill, "rgb(17, 24, 39)");

          await dispatchClickAtSelector(session, '[data-testid="hold-qr-close-btn"]');
          const modalClosedLight = await waitForCondition<boolean>(
            session,
            `() => document.querySelector('[data-testid="hold-qr-modal"]') === null`,
            3000,
          );
          assert.equal(modalClosedLight.ok, true, "Expected HoldQrModal to close cleanly after light mode check");

          assert.equal(
            session.getErrors().length,
            0,
            `Unexpected console/page errors on /map + /lending: ${session.getErrors().join(" | ")}`,
          );
        },
        browser,
      );

      // 2. /staff/terminal QR Scanner Modal -> camera fallback -> invalid upload -> Hold QR upload -> checkout -> cross-counter lookup -> return
      const invalidPngPath = path.join(tempDir, "invalid.png");
      const validHoldPngPath = path.join(tempDir, "hold-qr.png");
      const solidGray = new Uint8ClampedArray(64 * 64 * 4);
      for (let i = 0; i < solidGray.length; i += 4) {
        solidGray[i] = 160;
        solidGray[i + 1] = 160;
        solidGray[i + 2] = 160;
        solidGray[i + 3] = 255;
      }
      writeFileSync(invalidPngPath, encodeRgbaToPng({ width: 64, height: 64, data: solidGray }));

      const holdMatrix = encoder.encodeQrMatrix(expectedHoldQrPayload, {
        ecLevel: "M",
        quietZone: 4,
      });
      const holdRaster = encoder.renderQrToImageData(holdMatrix, 8);
      writeFileSync(validHoldPngPath, encodeRgbaToPng(holdRaster));

      const d9Counter = await findCounterByCode(client, "D9-T1");

      await withIsolatedCdpPage(
        effectiveConfig.requestTimeoutMs,
        async ({ session }) => {
          await setPreloadScript(
            session,
            [
              "sessionStorage.setItem('hust_power.intro_splash.seen','1');",
              "localStorage.setItem('powerlink.onboarding.dismissed','1');",
              "localStorage.setItem('powerlink.language','vi');",
              "localStorage.setItem('powerlink.theme','light');",
            ].join("\n"),
          );
          await setViewport(session, { width: 1280, height: 800, mobile: false });
          await setContextCookies(session, effectiveConfig.baseUrl, [
            { name: "HUST_POWER_SESSION", value: staffCookieVal, url: effectiveConfig.baseUrl },
          ]);

          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/staff/terminal`,
            effectiveConfig.requestTimeoutMs,
          );

          const scanBtnReady = await waitForCondition<{
            hasScanBtn: boolean;
            hasSelect: boolean;
            lockText: string;
          }>(
            session,
            `() => {
              const scanBtn = document.querySelector('[data-testid="staff-scan-qr-checkout"]');
              const lockBadge = document.querySelector('[data-testid="staff-assigned-counter-lock"]');
              if (!scanBtn || !lockBadge) return false;
              return {
                hasScanBtn: true,
                hasSelect: Boolean(document.querySelector('.pl-ws-staff-counter-control select')),
                lockText: (lockBadge.textContent ?? '').trim(),
              };
            }`,
            8000,
          );
          assert.equal(scanBtnReady.ok, true, "Expected staff-scan-qr-checkout and A4 counter lock badge on /staff/terminal");
          assert.equal(scanBtnReady.value?.hasSelect, false, "A4: ROLE_STAFF must NOT see interactive counter <select>");
          assert.ok(scanBtnReady.value?.lockText.includes("D9-T1"));

          // Verify dynamic @hust-power/qr-decoder import via direct checkout image upload
          await uploadFileViaCdp(session, '[data-testid="staff-upload-qr-checkout-input"]', validHoldPngPath);
          const directUploadOk = await waitForCondition<{ inputVal: string; previewText: string }>(
            session,
            `() => {
              const input = document.querySelector('section[aria-labelledby="pl-staff-checkout-heading"] input[type="text"]');
              const preview = document.querySelector('[data-testid="staff-checkout-qr-preview"]');
              if (!(input instanceof HTMLInputElement) || !preview) return false;
              if (!input.value.trim()) return false;
              return { inputVal: input.value, previewText: (preview.textContent ?? '').trim() };
            }`,
            8000,
          );
          assert.equal(
            directUploadOk.ok,
            true,
            "Expected direct upload via dynamic @hust-power/qr-decoder import to populate checkout input",
          );
          assert.equal(directUploadOk.value?.inputVal, expectedHoldQrPayload);

          // Open lazy-loaded QR Scanner Modal and confirm camera fallback renders cleanly when webcam unavailable
          await dispatchClickAtSelector(session, '[data-testid="staff-scan-qr-checkout"]');
          const fallbackVisible = await waitForCondition<string>(
            session,
            `() => {
              const modal = document.querySelector('[data-testid="qr-scanner-modal"]');
              const notice = document.querySelector('[data-testid="qr-modal-camera-fallback"]');
              if (!modal || !notice) return false;
              const txt = (notice.textContent ?? '').trim();
              return txt.length > 0 ? txt : false;
            }`,
            8000,
          );
          assert.equal(
            fallbackVisible.ok,
            true,
            "Expected [data-testid=\"qr-modal-camera-fallback\"] when camera is unavailable",
          );

          // Upload invalid PNG -> decode error alert shows and modal stays open
          await uploadFileViaCdp(session, '[data-testid="qr-modal-file-input"]', invalidPngPath);
          const decodeErrVisible = await waitForCondition<boolean>(
            session,
            `() => {
              const modal = document.querySelector('[data-testid="qr-scanner-modal"]');
              const err = document.querySelector('[data-testid="qr-modal-decode-error"]');
              return Boolean(modal && err && (err.textContent ?? '').trim().length > 0);
            }`,
            5000,
          );
          assert.equal(
            decodeErrVisible.ok,
            true,
            "Expected [data-testid=\"qr-modal-decode-error\"] while modal remains open on invalid image",
          );

          // Upload valid Hold QR PNG -> modal closes, checkout input & preview populate
          await uploadFileViaCdp(session, '[data-testid="qr-modal-file-input"]', validHoldPngPath);
          const checkoutPopulated = await waitForCondition<{
            inputVal: string;
            previewText: string;
          }>(
            session,
            `() => {
              if (document.querySelector('[data-testid="qr-scanner-modal"]')) return false;
              const input = document.querySelector('section[aria-labelledby="pl-staff-checkout-heading"] input[type="text"]');
              const preview = document.querySelector('[data-testid="staff-checkout-qr-preview"]');
              if (!(input instanceof HTMLInputElement) || !preview) return false;
              if (!input.value.trim()) return false;
              return { inputVal: input.value, previewText: (preview.textContent ?? '').trim() };
            }`,
            5000,
          );
          assert.equal(
            checkoutPopulated.ok,
            true,
            "Expected modal close + populated checkout input + preview chip after valid Hold QR upload",
          );
          assert.equal(checkoutPopulated.value?.inputVal, expectedHoldQrPayload);
          assert.ok(checkoutPopulated.value?.previewText.includes(expectedPickupCode));
          assert.ok(checkoutPopulated.value?.previewText.includes(studentCode));

          // Click Checkout submit -> opens StaffCheckoutConfirmModal -> confirm issues loan at D9-T1
          await dispatchClickAtSelector(session, '[data-testid="staff-checkout-submit"]');
          const confirmModalReady = await waitForCondition<{
            studentCode: string;
            holdCode: string;
            batterySerial: string;
          }>(
            session,
            `() => {
              const modal = document.querySelector('[data-testid="staff-checkout-confirm-modal"]');
              if (!modal) return false;
              const studentCodeEl = modal.querySelector('[data-testid="staff-confirm-student-code"]');
              const holdCodeEl = modal.querySelector('[data-testid="staff-confirm-hold-code"]');
              const batteryEl = modal.querySelector('[data-testid="staff-confirm-battery-serial"]');
              if (!studentCodeEl || !holdCodeEl || !batteryEl) return false;
              return {
                studentCode: (studentCodeEl.textContent ?? '').trim(),
                holdCode: (holdCodeEl.textContent ?? '').trim(),
                batterySerial: (batteryEl.textContent ?? '').trim(),
              };
            }`,
            5000,
          );
          assert.equal(
            confirmModalReady.ok,
            true,
            "Expected StaffCheckoutConfirmModal to open before checkout",
          );
          assert.equal(confirmModalReady.value?.studentCode, studentCode);
          assert.equal(confirmModalReady.value?.holdCode, expectedPickupCode);
          assert.ok(confirmModalReady.value?.batterySerial.length > 0);

          await dispatchClickAtSelector(session, '[data-testid="staff-confirm-checkout-submit"]');
          const checkedOutOk = await waitForCondition<string>(
            session,
            `() => {
              if (document.querySelector('[data-testid="staff-checkout-confirm-modal"]')) return false;
              const banner = document.querySelector('.pl-ws-staff-header-panel .pl-chip-up[role="status"]');
              if (!banner) return false;
              const txt = (banner.textContent ?? '').trim();
              return txt.includes('#') ? txt : false;
            }`,
            6000,
          );
          assert.equal(checkedOutOk.ok, true, "Expected checkout success status chip on /staff/terminal");

          const activeLoansRes = await client.getStaffLoans(staffToken, {
            studentCode,
            status: "ACTIVE",
          });
          assert.equal(activeLoansRes.status, 200);
          const issuedLoan = activeLoansRes.json?.[0];
          assert.ok(issuedLoan, `Expected ACTIVE loan for ${studentCode}`);
          tracker.trackLoan({ loanId: issuedLoan.loanId, counterId: d9Counter.id });

          // Verify A4 cross-counter narrow loan lookup works for ROLE_STAFF at a different counter (TC-T1)
          const tcStaffToken = await obtainStaffTokenForCounter(client, "TC-T1");
          const crossLookupByQr = await client.lookupStaffLoans(tcStaffToken, {
            loanQr: expectedHoldQrPayload,
          });
          assert.equal(crossLookupByQr.status, 200);
          assert.ok(
            crossLookupByQr.json?.some(
              (l) => l.loanId === issuedLoan.loanId && l.counterCode === "D9-T1",
            ),
            "Expected ROLE_STAFF at TC-T1 to match D9-T1 loan via /api/v1/staff/loans/lookup",
          );
          const crossLookupByStudent = await client.lookupStaffLoans(tcStaffToken, {
            studentCode,
          });
          assert.equal(crossLookupByStudent.status, 200);
          assert.ok(
            crossLookupByStudent.json?.some((l) => l.loanId === issuedLoan.loanId),
            "Expected studentCode narrow lookup for ROLE_STAFF",
          );

          // R15 Item 4: bare pickup codes, legacy hold payloads, battery serials, and loanIds must return 400 VALIDATION_ERROR
          for (const rejectedLoanQr of [
            expectedPickupCode,
            `POWERLINK:HOLD:1:${expectedPickupCode}`,
            `powerlink:hold:${expectedPickupCode}`,
            issuedLoan.batterySerial,
            String(issuedLoan.loanId),
          ]) {
            const rejectedLookup = await client.lookupStaffLoans(tcStaffToken, {
              loanQr: rejectedLoanQr,
            });
            assertProblemDetailSchema(
              rejectedLookup,
              400,
              "VALIDATION_ERROR",
              `Expected /api/v1/staff/loans/lookup?loanQr=${rejectedLoanQr} to fail with 400 VALIDATION_ERROR`,
            );
          }

          // Switch session cookie to ADMIN to verify interactive counter <select> switcher + cross-counter lookup & return at TC-T1
          const adminSessionRes = await loginWithCookie(
            client,
            effectiveConfig.adminUsername,
            effectiveConfig.adminPassword,
          );
          const adminCookieVal = adminSessionRes.cookie.slice("HUST_POWER_SESSION=".length);
          await setContextCookies(session, effectiveConfig.baseUrl, [
            { name: "HUST_POWER_SESSION", value: adminCookieVal, url: effectiveConfig.baseUrl },
          ]);
          await navigateAndWaitReady(
            session,
            `${effectiveConfig.baseUrl}/staff/terminal`,
            effectiveConfig.requestTimeoutMs,
          );
          const adminSelectReady = await waitForCondition<boolean>(
            session,
            `() => Boolean(document.querySelector('[data-testid="staff-active-counter-select"]'))`,
            8000,
          );
          assert.equal(adminSelectReady.ok, true, "Expected ROLE_ADMIN counter switcher combobox on /staff/terminal");

          await dispatchClickAtSelector(session, '[data-testid="staff-active-counter-select"]');
          const tcOptionReady = await waitForCondition<boolean>(
            session,
            `() => {
              const listbox = document.querySelector('[role="listbox"][data-pl-select-open="true"]');
              if (!listbox) return false;
              const opt = Array.from(listbox.querySelectorAll('[role="option"]')).find((el) =>
                (el.textContent ?? '').includes('TC-T1'),
              );
              if (!(opt instanceof HTMLElement)) return false;
              opt.click();
              return true;
            }`,
            4000,
          );
          assert.equal(tcOptionReady.ok, true, "Failed switching terminal counter select to TC-T1");

          // R15 Item 4 UI guard: bare pickup code must show localized role="alert" without matching loan
          await dispatchInputText(
            session,
            '[data-testid="staff-return-lookup-input"]',
            expectedPickupCode,
          );
          await dispatchClickAtSelector(session, '[data-testid="staff-return-lookup-submit"]');
          const barePickupAlert = await waitForCondition<string>(
            session,
            `() => {
              const section = document.querySelector('section[aria-labelledby="pl-staff-return-heading"]');
              const alertEl = section ? section.querySelector('[role="alert"]') : null;
              if (!alertEl) return false;
              const txt = (alertEl.textContent ?? '').trim();
              return txt.length > 0 ? txt : false;
            }`,
            5000,
          );
          assert.equal(
            barePickupAlert.ok,
            true,
            "Expected inline role=\"alert\" when submitting bare pickup code in return lookup",
          );
          const matchedBannerAfterBare = await session.evaluate<boolean>(
            `Boolean(document.querySelector('[data-testid="staff-matched-loan-banner"]'))`,
          );
          assert.equal(matchedBannerAfterBare, false, "Bare pickup code must NOT match any loan");

          await dispatchInputText(
            session,
            '[data-testid="staff-return-lookup-input"]',
            expectedHoldQrPayload,
          );
          await dispatchClickAtSelector(session, '[data-testid="staff-return-lookup-submit"]');

          const matchedBanner = await waitForCondition<string>(
            session,
            `() => {
              const banner = document.querySelector('[data-testid="staff-matched-loan-banner"]');
              if (!banner) return false;
              const txt = (banner.textContent ?? '').trim();
              return txt.includes('#${issuedLoan.loanId}') ? txt : false;
            }`,
            6000,
          );
          assert.equal(
            matchedBanner.ok,
            true,
            "Expected [data-testid=\"staff-matched-loan-banner\"] for cross-counter loan lookup",
          );
          assert.ok(matchedBanner.value?.includes(studentCode));
          assert.ok(matchedBanner.value?.includes(issuedLoan.batterySerial));
          assert.ok(matchedBanner.value?.includes("D9-T1"));

          // Return the loan cleanly and verify banner + loanIdDraft clear
          await dispatchClickAtSelector(
            session,
            'section[aria-labelledby="pl-staff-return-heading"] .pl-ws-staff-btn-pair button.pl-btn-primary',
          );
          const returnedCleared = await waitForCondition<boolean>(
            session,
            `() => {
              if (document.querySelector('[data-testid="staff-matched-loan-banner"]')) return false;
              const loanInput = document.querySelector('section[aria-labelledby="pl-staff-return-heading"] input[type="number"]');
              return loanInput instanceof HTMLInputElement && loanInput.value === '';
            }`,
            6000,
          );
          assert.equal(
            returnedCleared.ok,
            true,
            "Expected matched loan banner and loanId input to clear after return",
          );
          tracker.untrackLoan(issuedLoan.loanId);

          const postReturnLoans = await client.getStaffLoans(staffToken, {
            studentCode,
          });
          assert.equal(postReturnLoans.status, 200);
          const remainingActive = (postReturnLoans.json ?? []).filter(
            (l) => l.status === "ACTIVE" || l.status === "OVERDUE",
          );
          assert.equal(remainingActive.length, 0);

          // Guarded local verification with Server/1c4eff571bc89b96c2d9.jpg -> "20235776"
          if (existsSync(AUTHORIZED_SAMPLE_IMAGE)) {
            // Switch counter back to D9-T1 and ensure no dangling active loan blocks 20235776
            await dispatchClickAtSelector(session, '[data-testid="staff-active-counter-select"]');
            await waitForCondition<boolean>(
              session,
              `() => {
                const listbox = document.querySelector('[role="listbox"][data-pl-select-open="true"]');
                if (!listbox) return false;
                const opt = Array.from(listbox.querySelectorAll('[role="option"]')).find((el) =>
                  (el.textContent ?? '').includes('D9-T1'),
                );
                if (!(opt instanceof HTMLElement)) return false;
                opt.click();
                return true;
              }`,
              4000,
            );

            const existing20235776 = await client.getStaffLoans(staffToken, {
              studentCode: "20235776",
            });
            const active20235776 = (existing20235776.json ?? []).filter(
              (l) => l.status === "ACTIVE" || l.status === "OVERDUE",
            );
            if (existing20235776.status === 200 && active20235776.length === 0) {
              // Ensure sample QR student 20235776 is registered and verified since A4 disables unregistered walk-ins by default.
              const sampleReg = await client.register({
                studentCode: "20235776",
                displayName: "Sample Student 20235776",
                email: "20235776@sis.hust.edu.vn",
                password: studentPass,
              });
              if (sampleReg.status === 201 && sampleReg.json?.sandboxPreviewToken) {
                await client.verifyEmail({ token: sampleReg.json.sandboxPreviewToken });
              }
              await dispatchClickAtSelector(session, '[data-testid="staff-scan-qr-checkout"]');
              const modalOpen = await waitForCondition<boolean>(
                session,
                `() => Boolean(document.querySelector('[data-testid="qr-modal-file-input"]'))`,
                8000,
              );
              assert.equal(modalOpen.ok, true);

              await uploadFileViaCdp(
                session,
                '[data-testid="qr-modal-file-input"]',
                AUTHORIZED_SAMPLE_IMAGE,
              );
              const decodedSample = await waitForCondition<{
                inputVal: string;
                previewText: string;
              }>(
                session,
                `() => {
                  if (document.querySelector('[data-testid="qr-scanner-modal"]')) return false;
                  const input = document.querySelector('section[aria-labelledby="pl-staff-checkout-heading"] input[type="text"]');
                  const preview = document.querySelector('[data-testid="staff-checkout-qr-preview"]');
                  if (!(input instanceof HTMLInputElement) || !preview) return false;
                  return input.value === '20235776'
                    ? { inputVal: input.value, previewText: (preview.textContent ?? '').trim() }
                    : false;
                }`,
                6000,
              );
              assert.equal(
                decodedSample.ok,
                true,
                "Expected Server/1c4eff571bc89b96c2d9.jpg to decode to 20235776",
              );
              assert.ok(decodedSample.value?.previewText.includes("20235776"));

              await dispatchClickAtSelector(session, '[data-testid="staff-checkout-submit"]');
              const sampleConfirmReady = await waitForCondition<boolean>(
                session,
                `() => {
                  const modal = document.querySelector('[data-testid="staff-checkout-confirm-modal"]');
                  const codeEl = modal?.querySelector('[data-testid="staff-confirm-student-code"]');
                  return Boolean(modal && codeEl && (codeEl.textContent ?? '').trim() === '20235776');
                }`,
                5000,
              );
              assert.equal(
                sampleConfirmReady.ok,
                true,
                "Expected StaffCheckoutConfirmModal for walk-in student 20235776",
              );
              await dispatchClickAtSelector(session, '[data-testid="staff-confirm-checkout-submit"]');
              const sampleCheckedOut = await waitForCondition<boolean>(
                session,
                `() => {
                  if (document.querySelector('[data-testid="staff-checkout-confirm-modal"]')) return false;
                  const banner = document.querySelector('.pl-ws-staff-header-panel .pl-chip-up[role="status"]');
                  return Boolean(banner && (banner.textContent ?? '').includes('#'));
                }`,
                6000,
              );
              assert.equal(sampleCheckedOut.ok, true);

              const loans20235776 = await client.getStaffLoans(staffToken, {
                studentCode: "20235776",
                status: "ACTIVE",
              });
              const sampleLoan = loans20235776.json?.[0];
              assert.ok(sampleLoan, "Expected ACTIVE walk-in loan for 20235776");
              tracker.trackLoan({ loanId: sampleLoan.loanId, counterId: d9Counter.id });

              await dispatchInputText(
                session,
                '[data-testid="staff-return-lookup-input"]',
                "20235776",
              );
              await dispatchClickAtSelector(session, '[data-testid="staff-return-lookup-submit"]');
              const sampleBanner = await waitForCondition<boolean>(
                session,
                `() => {
                  const banner = document.querySelector('[data-testid="staff-matched-loan-banner"]');
                  return Boolean(banner && (banner.textContent ?? '').includes('#${sampleLoan.loanId}'));
                }`,
                6000,
              );
              assert.equal(sampleBanner.ok, true);

              await dispatchClickAtSelector(
                session,
                'section[aria-labelledby="pl-staff-return-heading"] .pl-ws-staff-btn-pair button.pl-btn-primary',
              );
              const sampleReturned = await waitForCondition<boolean>(
                session,
                `() => !document.querySelector('[data-testid="staff-matched-loan-banner"]')`,
                6000,
              );
              assert.equal(sampleReturned.ok, true);
              tracker.untrackLoan(sampleLoan.loanId);
            }
          }

          assert.equal(
            session.getErrors().length,
            0,
            `Unexpected console/page errors on /staff/terminal: ${session.getErrors().join(" | ")}`,
          );
        },
        browser,
      );
    } finally {
      await browser.close();
      rmSync(tempDir, { recursive: true, force: true });
      const cleanup = await tracker.cleanupAll(client, staffToken);
      assert.equal(cleanup.errors.length, 0, `Cleanup errors: ${JSON.stringify(cleanup.errors)}`);
    }
  });
});
