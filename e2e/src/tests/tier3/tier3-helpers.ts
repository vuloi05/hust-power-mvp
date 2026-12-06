import assert from "node:assert/strict";
import { TestTracker } from "../../cleanup.js";
import {
  HttpClient,
  generateSyntheticStudentCode,
  hasCacheDirective,
  type HttpResult,
} from "../../client.js";
import { loadConfig, resolveDefaultTestPassword, type E2EConfig } from "../../config.js";
import { createMockServer, type MockServerInstance } from "../../mock-server.js";
import type {
  BuildingSummary,
  CounterSummary,
  DeskNode,
  ProblemDetail,
  RoomMapDetail,
} from "../../types.js";

export const VIETNAMESE_CHAR_PATTERN =
  /[\u00C0-\u024F\u1E00-\u1EFF]/;
export const JAPANESE_CHAR_PATTERN =
  /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

export {
  EMOJI_PATTERN,
  assertNoEmoji,
  createAdminScopedStudent,
  createAuthenticatedStudent,
  findCounterByCode,
  obtainSharedStudent,
  obtainStaffTokenForCounter,
  type SharedStudentSlot,
} from "../tier1/_helpers.js";

const LEAK_PATTERNS = [
  /org\.springframework/i,
  /jakarta\.persistence/i,
  /java\.lang\.[A-Za-z]*Exception/,
  /\bSQLState\b/i,
  /\bPSQLException\b/i,
  /\bat\s+vn\.edu\.hust\./,
];

export interface TargetSession {
  config: E2EConfig;
  client: HttpClient;
  close: () => Promise<void>;
}

export function hasExplicitTargetEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env["E2E_BASE_URL"]?.trim() ||
      env["E2E_API_URL"]?.trim() ||
      env["E2E_DIRECT_BACKEND_URL"]?.trim(),
  );
}

/**
 * Supports all 3 execution modes:
 * 1) Direct node --test with E2E_MOCK_MODE=1 and no explicit URL -> creates local mock server.
 * 2) run-e2e.mjs --mock (E2E_MOCK_MODE=1 + explicit URLs) -> targets shared mock server.
 * 3) Live Docker stack (E2E_MOCK_MODE unset/false) -> targets E2E_BASE_URL / E2E_API_URL.
 */
export async function createTargetSession(): Promise<TargetSession> {
  const config = loadConfig();
  if (config.mockMode && !hasExplicitTargetEnv()) {
    const fallbackPass = resolveDefaultTestPassword();
    const ownMock: MockServerInstance = await createMockServer({
      staffPassword: config.staffPassword || fallbackPass,
      adminPassword: config.adminPassword || fallbackPass,
      studentPassword: config.studentPassword || fallbackPass,
    });
    const effectiveConfig: E2EConfig = {
      ...config,
      baseUrl: ownMock.url,
      apiUrl: ownMock.url,
      aiUrl: ownMock.url,
      mockMode: true,
      staffPassword: config.staffPassword || fallbackPass,
      adminPassword: config.adminPassword || fallbackPass,
      studentPassword: config.studentPassword || fallbackPass,
    };
    return {
      config: effectiveConfig,
      client: new HttpClient(effectiveConfig),
      close: () => ownMock.close(),
    };
  }

  return {
    config,
    client: new HttpClient(config),
    close: () => Promise.resolve(),
  };
}

export function assertPresent<T>(value: T | null | undefined, message: string): T {
  assert.ok(value !== null && value !== undefined, message);
  return value;
}

export function assertNoInternalLeak(problem: ProblemDetail | null, context: string): void {
  const detail = problem?.detail ?? "";
  const title = problem?.title ?? "";
  const combined = `${title} ${detail}`;
  for (const pattern of LEAK_PATTERNS) {
    assert.equal(
      pattern.test(combined),
      false,
      `Potential internal stack/SQL leak in ${context}: ${combined}`,
    );
  }
}

export function assertProblemHeader(headers: Headers, context: string): void {
  const contentType = headers.get("content-type")?.toLowerCase() ?? "";
  assert.ok(
    contentType.includes("application/problem+json"),
    `${context}: expected application/problem+json, got ${contentType}`,
  );
}

export function assertOwaspHeaders(
  headers: Headers,
  context: string,
  options: { requireCspSelfDirectives?: boolean } = {},
): void {
  assert.equal(
    headers.get("x-content-type-options")?.toLowerCase(),
    "nosniff",
    `${context}: missing nosniff`,
  );
  assert.equal(
    headers.get("x-frame-options")?.toUpperCase(),
    "DENY",
    `${context}: missing X-Frame-Options: DENY`,
  );
  const referrer = headers.get("referrer-policy") ?? "";
  assert.ok(
    referrer.toLowerCase().includes("strict-origin-when-cross-origin"),
    `${context}: unexpected Referrer-Policy: ${referrer}`,
  );
  const permissions = (headers.get("permissions-policy") ?? "").toLowerCase();
  assert.ok(permissions.trim().length > 0, `${context}: missing Permissions-Policy`);
  assert.ok(
    permissions.includes("camera=(self)"),
    `${context}: expected camera=(self) in Permissions-Policy, got "${permissions}"`,
  );
  assert.ok(
    permissions.includes("microphone=()"),
    `${context}: expected microphone=() in Permissions-Policy, got "${permissions}"`,
  );
  assert.ok(
    permissions.includes("geolocation=()"),
    `${context}: expected geolocation=() in Permissions-Policy, got "${permissions}"`,
  );
  assert.equal(
    permissions.includes("camera=()"),
    false,
    `${context}: legacy camera=() must not remain in Permissions-Policy`,
  );

  const csp = headers.get("content-security-policy") ?? "";
  assert.ok(csp.trim().length > 0, `${context}: missing Content-Security-Policy`);
  if (options.requireCspSelfDirectives) {
    assert.ok(csp.includes("default-src 'self'"), `${context}: CSP missing default-src 'self'`);
    assert.ok(csp.includes("font-src 'self'"), `${context}: CSP missing font-src 'self'`);
    assert.ok(csp.includes("connect-src 'self'"), `${context}: CSP missing connect-src 'self'`);
  }
}

const cachedTier3StaffTokens = new Map<string, string>();
const cachedTier3AdminTokens = new Map<string, string>();

export async function requireStaffToken(client: HttpClient): Promise<string> {
  const apiUrl = client.apiUrl;
  const cached = cachedTier3StaffTokens.get(apiUrl);
  if (cached) {
    return cached;
  }
  const shared = process.env["E2E_SHARED_STAFF_TOKEN"];
  if (shared && process.env["E2E_SHARED_TOKEN_API_URL"] === apiUrl) {
    cachedTier3StaffTokens.set(apiUrl, shared);
    return shared;
  }
  const login = await client.staffLogin();
  assert.equal(login.status, 200, `Staff login failed with ${login.status}: ${login.rawText}`);
  assert.equal(hasCacheDirective(login.headers.get("cache-control"), "no-store"), true);
  const payload = assertPresent(login.json, "Staff login returned empty JSON");
  assert.equal(payload.role, "ROLE_STAFF");
  assert.ok(payload.token.length > 0, "Staff login returned empty token");
  cachedTier3StaffTokens.set(apiUrl, payload.token);
  return payload.token;
}

export async function requireAdminToken(
  client: HttpClient,
  config: E2EConfig = loadConfig(),
): Promise<string> {
  const cacheKey = `${client.apiUrl}::${config.adminUsername}`;
  const cached = cachedTier3AdminTokens.get(cacheKey);
  if (cached) {
    const probe = await client.getMe({ bearerToken: cached });
    if (probe.status === 200) {
      return cached;
    }
    cachedTier3AdminTokens.delete(cacheKey);
  }
  const shared = process.env["E2E_SHARED_ADMIN_TOKEN"];
  const isDefaultAdmin = config.adminUsername === loadConfig().adminUsername;
  if (
    shared &&
    process.env["E2E_SHARED_TOKEN_API_URL"] === client.apiUrl &&
    isDefaultAdmin
  ) {
    const probe = await client.getMe({ bearerToken: shared });
    if (probe.status === 200) {
      cachedTier3AdminTokens.set(cacheKey, shared);
      return shared;
    }
  }
  const login = await client.login({
    username: config.adminUsername,
    password: config.adminPassword,
  });
  assert.equal(login.status, 200, `Admin login failed with ${login.status}: ${login.rawText}`);
  assert.equal(hasCacheDirective(login.headers.get("cache-control"), "no-store"), true);
  const payload = assertPresent(login.json, "Admin login returned empty JSON");
  assert.equal(payload.user.role, "ADMIN");
  assert.ok(payload.token.length > 0, "Admin login returned empty token");
  cachedTier3AdminTokens.set(cacheKey, payload.token);
  if (isDefaultAdmin) {
    updateTier3SharedAdminToken(client.apiUrl, payload.token, config);
  }
  return payload.token;
}

export function updateTier3SharedAdminToken(
  apiUrl: string,
  token: string,
  config: E2EConfig = loadConfig(),
): void {
  const cacheKey = `${apiUrl}::${config.adminUsername}`;
  cachedTier3AdminTokens.set(cacheKey, token);
  if (process.env["E2E_SHARED_TOKEN_API_URL"] === apiUrl || !process.env["E2E_SHARED_TOKEN_API_URL"]) {
    process.env["E2E_SHARED_ADMIN_TOKEN"] = token;
    process.env["E2E_SHARED_TOKEN_API_URL"] = apiUrl;
  }
}

export async function findLowestStockedCounter(
  client: HttpClient,
  excludeCodes: readonly string[] = ["TQB-T4"],
): Promise<CounterSummary> {
  const res = await client.getCounters();
  assert.equal(res.status, 200);
  const counters = assertPresent(res.json, "Counters JSON missing");
  const eligible = counters
    .filter((c) => !excludeCodes.includes(c.code) && c.availableBatteries > 0)
    .sort((a, b) => a.availableBatteries - b.availableBatteries);
  return assertPresent(eligible[0], "No stocked counter available");
}

export async function findBuildingByCode(
  client: HttpClient,
  buildingCode: string,
): Promise<BuildingSummary> {
  const res = await client.getBuildings();
  assert.equal(res.status, 200);
  const buildings = assertPresent(res.json, "Buildings JSON missing");
  const found = buildings.find((b) => b.code === buildingCode);
  return assertPresent(found, `Building ${buildingCode} not found`);
}

export async function getRoomMapOrThrow(
  client: HttpClient,
  roomCode: string,
): Promise<RoomMapDetail> {
  const res = await client.getRoomMap(roomCode);
  assert.equal(res.status, 200, `GET /api/v1/rooms/${roomCode}/map failed with ${res.status}`);
  return assertPresent(res.json, `RoomMapDetail missing for ${roomCode}`);
}

export function findFreeDesk(
  map: RoomMapDetail,
  minFreePorts = 1,
  requiredOutletType?: "TWO_PIN" | "THREE_PIN" | "USB_C",
): DeskNode {
  const desk = map.desks.find(
    (d) =>
      d.hasOutlet &&
      d.status === "AVAILABLE" &&
      d.freePorts >= minFreePorts &&
      (requiredOutletType === undefined || d.outletTypes.includes(requiredOutletType)),
  );
  return assertPresent(
    desk,
    `No AVAILABLE desk with >= ${minFreePorts} free ports in ${map.room.code}`,
  );
}

export async function drainCounterToRemaining(
  client: HttpClient,
  tracker: TestTracker,
  counterId: number,
  targetRemaining: number,
  prefix: string,
  adminToken?: string,
): Promise<number> {
  const effectiveAdminToken = adminToken ?? (await requireAdminToken(client));
  const countersRes = await client.getCounters();
  assert.equal(countersRes.status, 200);
  const counters = assertPresent(countersRes.json, "Counters missing during drain");
  const current = assertPresent(
    counters.find((c) => c.id === counterId),
    `Counter ${counterId} missing during drain`,
  );

  const toDrain = Math.max(0, current.availableBatteries - targetRemaining);
  for (let i = 0; i < toDrain; i += 1) {
    const drainerCode = generateSyntheticStudentCode(prefix);
    const holdRes = await client.createHold(
      {
        counterId,
        studentCode: drainerCode,
        needExtensionCord: false,
      },
      { bearerToken: effectiveAdminToken },
    );
    assert.equal(
      holdRes.status,
      201,
      `Drain hold ${i + 1}/${toDrain} failed with ${holdRes.status}: ${holdRes.rawText}`,
    );
    const hold = assertPresent(holdRes.json, "Drain hold JSON missing");
    tracker.trackHold({
      holdId: hold.holdId,
      studentCode: drainerCode,
      bearerToken: effectiveAdminToken,
    });
  }
  return toDrain;
}

export async function assertCleanTrackerCleanup(
  tracker: TestTracker,
  client: HttpClient,
  staffToken?: string,
  fallbackAuthToken?: string,
): Promise<void> {
  const summary = await tracker.cleanupAll(client, staffToken, fallbackAuthToken);
  assert.equal(
    summary.errors.length,
    0,
    `TestTracker cleanup errors: ${JSON.stringify(summary.errors)}`,
  );
}

export interface DiscoveredAssets {
  jsPaths: string[];
  cssPaths: string[];
}

export function extractAssetsFromHtml(html: string): DiscoveredAssets {
  const jsPaths: string[] = [];
  const cssPaths: string[] = [];

  const scriptRegex = /<script[^>]*\bsrc="(\/assets\/[^"]+\.js)"[^>]*>/gi;
  for (const match of html.matchAll(scriptRegex)) {
    const assetPath = match[1];
    if (assetPath && !jsPaths.includes(assetPath)) {
      jsPaths.push(assetPath);
    }
  }

  const linkRegex = /<link[^>]*\bhref="(\/assets\/[^"]+\.css)"[^>]*>/gi;
  for (const match of html.matchAll(linkRegex)) {
    const assetPath = match[1];
    if (assetPath && !cssPaths.includes(assetPath)) {
      cssPaths.push(assetPath);
    }
  }

  return { jsPaths, cssPaths };
}

export function extractWoff2PathsFromCss(css: string): string[] {
  const paths: string[] = [];
  const fontRegex = /url\((?:"|')?(\/assets\/[^)"'\s]+\.woff2)(?:"|')?\)/gi;
  for (const match of css.matchAll(fontRegex)) {
    const fontPath = match[1];
    if (fontPath && !paths.includes(fontPath)) {
      paths.push(fontPath);
    }
  }
  return paths;
}

export function assertImmutableAssetHeaders(
  res: HttpResult<never>,
  assetPath: string,
  mockMode: boolean,
): void {
  assert.equal(res.status, 200, `Asset ${assetPath} returned ${res.status}`);
  const cacheControl = res.headers.get("cache-control");
  assert.equal(
    hasCacheDirective(cacheControl, "immutable") &&
      hasCacheDirective(cacheControl, "max-age=31536000"),
    true,
    `Asset ${assetPath} missing immutable cache-control: ${cacheControl ?? ""}`,
  );
  if (mockMode || res.rawText.length >= 1024) {
    assert.equal(
      res.headers.get("content-encoding"),
      "gzip",
      `Text asset ${assetPath} expected gzip encoding`,
    );
  }
}
