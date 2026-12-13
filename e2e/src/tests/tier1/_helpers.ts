import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  decodeJwtParts,
  extractRefreshCookie,
  extractSessionCookie,
  generateSyntheticStudentCode,
  type DecodedJwt,
  type HttpClient,
  type HttpResult,
} from "../../client.js";
import { type CounterStaffUsernames, loadConfig, resolveDefaultTestPassword } from "../../config.js";
import type {
  AiSseEvent,
  AiUsageMetadata,
  AuthUserView,
  CounterSummary,
  DeskNode,
  ProblemDetail,
} from "../../types.js";

export const EMOJI_PATTERN = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
export const STUDENT_CODE_REGEX = /^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$/;

const STACK_TRACE_LEAK_MARKERS: readonly string[] = [
  "org.springframework",
  "java.lang.",
  "SQLState",
  "at vn.edu.hust",
  "BCrypt",
  "POSTGRES_PASSWORD",
  "STAFF_PASSWORD",
  "stackTrace",
  "NullPointerException",
];

export function assertNoEmoji(text: string, context: string): void {
  assert.equal(
    EMOJI_PATTERN.test(text),
    false,
    `Unexpected emoji detected in ${context}`,
  );
}

export function assertNoStackTraceLeak(text: string, context: string): void {
  for (const marker of STACK_TRACE_LEAK_MARKERS) {
    assert.equal(
      text.includes(marker),
      false,
      `Sensitive or internal trace marker "${marker}" leaked in ${context}`,
    );
  }
}

export function assertValidIsoTimestamp(value: string | undefined, context: string): void {
  assert.ok(value && value.trim().length > 0, `Missing ISO timestamp in ${context}`);
  const parsed = Date.parse(value);
  assert.ok(Number.isFinite(parsed), `Invalid ISO timestamp "${value}" in ${context}`);
}

export function assertProblemDetailSchema(
  res: HttpResult<unknown>,
  expectedStatus: number,
  expectedCodes: string | readonly string[],
  context: string,
): ProblemDetail {
  assert.equal(
    res.status,
    expectedStatus,
    `Expected HTTP ${expectedStatus} in ${context}, got ${res.status} (${res.rawText})`,
  );
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  assert.ok(
    contentType.includes("application/problem+json") || contentType.includes("application/json"),
    `Expected JSON/ProblemDetail content-type in ${context}, got "${contentType}"`,
  );
  assert.ok(res.problem, `Expected ProblemDetail payload in ${context}`);
  const problem = res.problem;
  assert.equal(problem.status, expectedStatus, `ProblemDetail.status mismatch in ${context}`);
  assert.ok(problem.title && problem.title.trim().length > 0, `Missing ProblemDetail.title in ${context}`);
  assert.ok(problem.detail && problem.detail.trim().length > 0, `Missing ProblemDetail.detail in ${context}`);
  assert.ok(problem.instance && problem.instance.startsWith("/"), `Missing ProblemDetail.instance in ${context}`);
  assertValidIsoTimestamp(problem.timestamp, `${context}.timestamp`);

  const allowed = Array.isArray(expectedCodes) ? expectedCodes : [expectedCodes];
  assert.ok(
    problem.code !== undefined && allowed.includes(problem.code),
    `Expected ProblemDetail.code in [${allowed.join(", ")}] for ${context}, got "${String(problem.code)}"`,
  );
  assertNoStackTraceLeak(res.rawText, context);
  return problem;
}

export function assertSecurityHeaders(
  headers: Headers,
  context: string,
  requireCspSelfDirectives = false,
): void {
  assert.equal(
    headers.get("x-content-type-options")?.toLowerCase(),
    "nosniff",
    `Missing X-Content-Type-Options: nosniff on ${context}`,
  );
  assert.equal(
    headers.get("x-frame-options")?.toUpperCase(),
    "DENY",
    `Missing X-Frame-Options: DENY on ${context}`,
  );
  const referrerPolicy = headers.get("referrer-policy") ?? "";
  assert.ok(referrerPolicy.length > 0, `Missing Referrer-Policy on ${context}`);
  const permissionsPolicy = (headers.get("permissions-policy") ?? "").toLowerCase();
  assert.ok(permissionsPolicy.length > 0, `Missing Permissions-Policy on ${context}`);
  assert.ok(
    permissionsPolicy.includes("camera=(self)"),
    `Expected camera=(self) in Permissions-Policy on ${context}, got "${permissionsPolicy}"`,
  );
  assert.ok(
    permissionsPolicy.includes("microphone=()"),
    `Expected microphone=() in Permissions-Policy on ${context}, got "${permissionsPolicy}"`,
  );
  assert.ok(
    permissionsPolicy.includes("geolocation=()"),
    `Expected geolocation=() in Permissions-Policy on ${context}, got "${permissionsPolicy}"`,
  );
  assert.equal(
    permissionsPolicy.includes("camera=()"),
    false,
    `Legacy camera=() must not remain in Permissions-Policy on ${context}`,
  );
  const csp = headers.get("content-security-policy") ?? "";
  assert.ok(csp.length > 0, `Missing Content-Security-Policy on ${context}`);
  if (requireCspSelfDirectives) {
    assert.ok(csp.includes("default-src 'self'"), `CSP missing default-src 'self' on ${context}`);
    assert.ok(csp.includes("font-src 'self'"), `CSP missing font-src 'self' on ${context}`);
    assert.ok(csp.includes("connect-src 'self'"), `CSP missing connect-src 'self' on ${context}`);
  }
}

export interface DiscoveredHtmlAssets {
  scripts: string[];
  stylesheets: string[];
  svgLinks: string[];
}

export function discoverHtmlAssets(html: string): DiscoveredHtmlAssets {
  const scripts: string[] = [];
  const stylesheets: string[] = [];
  const svgLinks: string[] = [];

  const scriptRegex = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(scriptRegex)) {
    const src = match[1];
    if (src && src.startsWith("/")) {
      scripts.push(src);
    }
  }

  const linkRegex = /<link\b[^>]*>/gi;
  for (const match of html.matchAll(linkRegex)) {
    const tag = match[0];
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(tag);
    const href = hrefMatch?.[1];
    if (!href || !href.startsWith("/")) {
      continue;
    }
    if (/\brel=["'][^"']*stylesheet[^"']*["']/i.test(tag) || href.endsWith(".css")) {
      stylesheets.push(href);
    }
    if (href.toLowerCase().endsWith(".svg")) {
      svgLinks.push(href);
    }
  }

  return { scripts, stylesheets, svgLinks };
}

export function discoverFontUrlsFromCss(css: string, cssPath: string): string[] {
  const urls: string[] = [];
  const urlRegex = /url\(\s*["']?([^"')]+?\.woff2(?:\?[^"')]+)?)["']?\s*\)/gi;
  for (const match of css.matchAll(urlRegex)) {
    const raw = match[1];
    if (!raw || raw.toLowerCase().startsWith("data:")) {
      continue;
    }
    const resolved = new URL(raw, `http://hust-power.local${cssPath}`).pathname;
    if (!urls.includes(resolved)) {
      urls.push(resolved);
    }
  }
  return urls;
}

export async function findCounterByCode(
  client: HttpClient,
  counterCode: string,
): Promise<CounterSummary> {
  const res = await client.getCounters();
  assert.equal(res.status, 200, `GET /api/v1/counters failed with ${res.status}`);
  const counter = res.json?.find((item) => item.code === counterCode);
  assert.ok(counter, `Expected counter ${counterCode} to exist`);
  return counter;
}

export async function findAvailableDesk(
  client: HttpClient,
  roomCode: string,
): Promise<{ desk: DeskNode; initialFreePorts: number }> {
  const mapRes = await client.getRoomMap(roomCode);
  assert.equal(mapRes.status, 200, `Expected 200 on GET /api/v1/rooms/${roomCode}/map`);
  const desk = mapRes.json?.desks.find(
    (item) => item.hasOutlet && item.status === "AVAILABLE" && item.freePorts >= 1,
  );
  assert.ok(desk, `Expected an AVAILABLE desk with free ports in ${roomCode}`);
  return { desk, initialFreePorts: desk.freePorts };
}

const cachedStaffTokens = new Map<string, string>();
const cachedAdminTokens = new Map<string, string>();
const cachedReadOnlyStudentTokens = new Map<string, string>();

export async function obtainStaffToken(client: HttpClient): Promise<string> {
  const apiUrl = client.apiUrl;
  const cached = cachedStaffTokens.get(apiUrl);
  if (cached) {
    return cached;
  }
  const shared = process.env["E2E_SHARED_STAFF_TOKEN"];
  if (shared && process.env["E2E_SHARED_TOKEN_API_URL"] === apiUrl) {
    cachedStaffTokens.set(apiUrl, shared);
    return shared;
  }
  const login = await client.staffLogin();
  assert.equal(login.status, 200, `Staff login failed with status ${login.status}`);
  assert.equal(login.json?.role, "ROLE_STAFF");
  const token = login.json?.token ?? "";
  assert.ok(token.length > 0, "Expected non-empty staff Bearer token");
  cachedStaffTokens.set(apiUrl, token);
  return token;
}

const cachedCounterStaffTokens = new Map<string, string>();

export async function obtainStaffTokenForCounter(
  client: HttpClient,
  counterCode: keyof CounterStaffUsernames,
): Promise<string> {
  if (counterCode === "D9-T1") {
    return obtainStaffToken(client);
  }
  const cfg = loadConfig();
  const username = cfg.counterStaffUsernames[counterCode];
  const cacheKey = `${client.apiUrl}::${counterCode}::${username}`;
  const cached = cachedCounterStaffTokens.get(cacheKey);
  if (cached) {
    return cached;
  }
  const login = await client.staffLogin({
    username,
    password: cfg.staffPassword,
  });
  assert.equal(login.status, 200, `Counter staff login (${counterCode}/${username}) failed (${login.status}): ${login.rawText}`);
  assert.equal(login.json?.role, "ROLE_STAFF");
  const token = login.json?.token ?? "";
  assert.ok(token.length > 0, `Expected non-empty staff Bearer token for ${counterCode}`);
  cachedCounterStaffTokens.set(cacheKey, token);
  return token;
}

export async function registerAndVerifyStudent(
  client: HttpClient,
  params: {
    studentCode: string;
    displayName: string;
    email: string;
    password: string;
    target?: "api" | "base";
  },
): Promise<{
  studentCode: string;
  token: string;
  sessionCookie: string;
  refreshCookie: string;
  user: AuthUserView;
}> {
  const target = params.target ?? "api";
  const regRes = await client.register(
    {
      studentCode: params.studentCode,
      displayName: params.displayName,
      email: params.email,
      password: params.password,
    },
    { target },
  );
  if (regRes.status === 201) {
    assert.equal(regRes.json?.pendingVerification, true, "Expected pendingVerification: true on register");
    const previewToken = regRes.json?.sandboxPreviewToken ?? "";
    if (previewToken.length > 0) {
      const verifyRes = await client.verifyEmail({ token: previewToken }, { target });
      assert.equal(verifyRes.status, 200, `Email verify failed (${verifyRes.status}): ${verifyRes.rawText}`);
      assert.equal(verifyRes.json?.verified, true);
    }
  }
  let loginRes = await client.login(
    { username: params.studentCode, password: params.password },
    { target },
  );
  if (loginRes.status === 403 && loginRes.problem?.code === "EMAIL_NOT_VERIFIED") {
    const resendRes = await client.resendVerification(
      { identifier: params.studentCode },
      { target },
    );
    const resendToken = resendRes.json?.sandboxPreviewToken ?? "";
    if (resendToken.length > 0) {
      await client.verifyEmail({ token: resendToken }, { target });
    }
    loginRes = await client.login(
      { username: params.studentCode, password: params.password },
      { target },
    );
  }
  assert.equal(
    loginRes.status,
    200,
    `Student register/verify/login failed (${regRes.status}/${loginRes.status}): ${loginRes.rawText}`,
  );
  const token = loginRes.json?.token ?? "";
  assert.ok(token.length > 0, "Expected non-empty student Bearer token");
  return {
    studentCode: params.studentCode,
    token,
    sessionCookie: extractSessionCookie(loginRes.headers) ?? "",
    refreshCookie: extractRefreshCookie(loginRes.headers) ?? "",
    user: loginRes.json!.user,
  };
}

export async function createAuthenticatedStudent(
  client: HttpClient,
  prefix = "E2E",
  options: { target?: "api" | "base" } = {},
): Promise<{ studentCode: string; token: string }> {
  const target = options.target ?? "api";
  const studentCode = generateSyntheticStudentCode(prefix);
  const password = resolveDefaultTestPassword();
  const res = await registerAndVerifyStudent(client, {
    studentCode,
    displayName: `E2E Student ${studentCode}`,
    email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
    password,
    target,
  });
  return { studentCode: res.studentCode, token: res.token };
}

export async function createAdminScopedStudent(
  client: HttpClient,
  prefix = "E2E",
): Promise<{ studentCode: string; token: string }> {
  const studentCode = generateSyntheticStudentCode(prefix);
  const token = await obtainAdminToken(client);
  return { studentCode, token };
}

export type SharedStudentSlot = "RO" | "A1" | "B1" | "A2" | "B2";

const SHARED_STUDENT_CODES: Record<SharedStudentSlot, string> = {
  RO: "20239990",
  A1: "20239991",
  B1: "20239992",
  A2: "20239993",
  B2: "20239994",
};

const cachedSharedStudents = new Map<string, { studentCode: string; token: string }>();
const inFlightSharedStudents = new Map<string, Promise<{ studentCode: string; token: string }>>();

export async function obtainSharedStudent(
  client: HttpClient,
  slot: SharedStudentSlot,
): Promise<{ studentCode: string; token: string }> {
  const apiUrl = client.apiUrl;
  const cacheKey = `${apiUrl}::${slot}`;
  const cached = cachedSharedStudents.get(cacheKey);
  if (cached) {
    return cached;
  }

  const inFlight = inFlightSharedStudents.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const envToken = process.env[`E2E_SHARED_STU_${slot}_TOKEN`];
  const envCode = process.env[`E2E_SHARED_STU_${slot}_CODE`] ?? SHARED_STUDENT_CODES[slot];
  if (envToken && process.env["E2E_SHARED_TOKEN_API_URL"] === apiUrl) {
    const entry = { studentCode: envCode, token: envToken };
    cachedSharedStudents.set(cacheKey, entry);
    return entry;
  }

  if (slot === "RO") {
    const roShared = process.env["E2E_SHARED_RO_STUDENT_TOKEN"];
    if (roShared && process.env["E2E_SHARED_TOKEN_API_URL"] === apiUrl) {
      const entry = { studentCode: SHARED_STUDENT_CODES.RO, token: roShared };
      cachedSharedStudents.set(cacheKey, entry);
      return entry;
    }
  }

  const pending = (async () => {
    const studentCode = SHARED_STUDENT_CODES[slot];
    const cfg = loadConfig();
    const password = cfg.studentPassword || resolveDefaultTestPassword();
    const { token } = await registerAndVerifyStudent(client, {
      studentCode,
      displayName: `Shared Student ${slot}`,
      email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
      password,
    });
    assert.ok(token.length > 0, `Expected non-empty shared student ${slot} token`);
    const entry = { studentCode, token };
    cachedSharedStudents.set(cacheKey, entry);
    process.env[`E2E_SHARED_STU_${slot}_TOKEN`] = token;
    process.env[`E2E_SHARED_STU_${slot}_CODE`] = studentCode;
    process.env["E2E_SHARED_TOKEN_API_URL"] = apiUrl;
    return entry;
  })();

  inFlightSharedStudents.set(cacheKey, pending);
  try {
    return await pending;
  } finally {
    inFlightSharedStudents.delete(cacheKey);
  }
}

export async function obtainReadOnlyStudentToken(client: HttpClient): Promise<string> {
  const apiUrl = client.apiUrl;
  const cached = cachedReadOnlyStudentTokens.get(apiUrl);
  if (cached) {
    return cached;
  }
  const { token } = await obtainSharedStudent(client, "RO");
  cachedReadOnlyStudentTokens.set(apiUrl, token);
  process.env["E2E_SHARED_RO_STUDENT_TOKEN"] = token;
  process.env["E2E_SHARED_TOKEN_API_URL"] = apiUrl;
  return token;
}

export function updateSharedAdminToken(apiUrl: string, token: string): void {
  const cfg = loadConfig();
  const cacheKey = `${apiUrl}::${cfg.adminUsername}`;
  cachedAdminTokens.set(cacheKey, token);
  if (process.env["E2E_SHARED_TOKEN_API_URL"] === apiUrl || !process.env["E2E_SHARED_TOKEN_API_URL"]) {
    process.env["E2E_SHARED_ADMIN_TOKEN"] = token;
    process.env["E2E_SHARED_TOKEN_API_URL"] = apiUrl;
  }
}

export async function obtainAdminToken(client: HttpClient): Promise<string> {
  const cfg = loadConfig();
  const cacheKey = `${client.apiUrl}::${cfg.adminUsername}`;
  const cached = cachedAdminTokens.get(cacheKey);
  if (cached) {
    const probe = await client.getMe({ bearerToken: cached });
    if (probe.status === 200) {
      return cached;
    }
    cachedAdminTokens.delete(cacheKey);
  }
  const shared = process.env["E2E_SHARED_ADMIN_TOKEN"];
  const isDefaultAdmin = cfg.adminUsername === (process.env["E2E_ADMIN_USERNAME"] ?? cfg.adminUsername);
  if (
    shared &&
    process.env["E2E_SHARED_TOKEN_API_URL"] === client.apiUrl &&
    isDefaultAdmin
  ) {
    const probe = await client.getMe({ bearerToken: shared });
    if (probe.status === 200) {
      cachedAdminTokens.set(cacheKey, shared);
      return shared;
    }
  }
  const login = await client.login({
    username: cfg.adminUsername,
    password: cfg.adminPassword,
  });
  assert.equal(login.status, 200, `Admin login failed with status ${login.status}: ${login.rawText}`);
  assert.equal(login.json?.user.role, "ADMIN");
  const token = login.json?.token ?? "";
  assert.ok(token.length > 0, "Expected non-empty admin Bearer token");
  cachedAdminTokens.set(cacheKey, token);
  if (isDefaultAdmin) {
    updateSharedAdminToken(client.apiUrl, token);
  }
  return token;
}

export function resolveEnvExamplePath(): string {
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(cursor, ".env.example");
    if (existsSync(candidate) && existsSync(path.join(cursor, "e2e"))) {
      return candidate;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      break;
    }
    cursor = parent;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", ".env.example");
}

export interface ComposeFilePaths {
  composePath: string;
  composeProdPath: string;
}

export function resolveComposePaths(): ComposeFilePaths {
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const composeCandidate = path.join(cursor, "compose.yaml");
    if (existsSync(composeCandidate) && existsSync(path.join(cursor, "e2e"))) {
      return {
        composePath: composeCandidate,
        composeProdPath: path.join(cursor, "compose.prod.yaml"),
      };
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      break;
    }
    cursor = parent;
  }
  const rootFallback = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  return {
    composePath: path.join(rootFallback, "compose.yaml"),
    composeProdPath: path.join(rootFallback, "compose.prod.yaml"),
  };
}

export async function loginWithCookie(
  client: HttpClient,
  username: string,
  password: string,
): Promise<{ token: string; cookie: string; refreshCookie: string; user: AuthUserView }> {
  const res = await client.login({ username, password });
  assert.equal(res.status, 200, `Login failed for ${username} (${res.status}): ${res.rawText}`);
  assert.ok(res.json);
  const cookie = extractSessionCookie(res.headers);
  assert.ok(cookie && cookie.startsWith("HUST_POWER_SESSION="), "Expected HUST_POWER_SESSION Set-Cookie");
  const refreshCookie = extractRefreshCookie(res.headers) ?? "";
  assert.ok(refreshCookie.startsWith("HUST_POWER_REFRESH="), "Expected HUST_POWER_REFRESH Set-Cookie");
  return {
    token: res.json.token,
    cookie,
    refreshCookie,
    user: res.json.user,
  };
}

export function assertValidJwt(
  token: string,
  expectedType: "access" | "refresh",
  expectedRole?: string,
  expectedIssuer = "hust-power",
): DecodedJwt {
  const decoded = decodeJwtParts(token);
  assert.equal(decoded.header.alg, "HS256", "Expected HS256 JWT header");
  assert.equal(decoded.header.typ, "JWT", "Expected JWT typ header");
  assert.equal(decoded.claims.iss, expectedIssuer, "Unexpected JWT iss claim");
  assert.ok(decoded.claims.sub.trim().length > 0, "Expected non-empty JWT sub claim");
  assert.ok(Number.isInteger(decoded.claims.iat) && decoded.claims.iat > 0, "Expected positive iat");
  assert.ok(
    Number.isInteger(decoded.claims.exp) && decoded.claims.exp > decoded.claims.iat,
    "Expected exp > iat",
  );
  assert.ok(decoded.claims.jti.trim().length > 0, "Expected non-empty jti claim");
  assert.ok(Number.isInteger(decoded.claims.ver) && decoded.claims.ver >= 1, "Expected ver >= 1");
  assert.equal(decoded.claims.type, expectedType, `Expected JWT type=${expectedType}`);
  if (expectedRole !== undefined) {
    assert.equal(decoded.claims.role, expectedRole, `Expected JWT role=${expectedRole}`);
  }
  return decoded;
}

const REQUIRED_ENV_EXAMPLE_KEYS: readonly string[] = [
  "POSTGRES_DB",
  "POSTGRES_USER",
  "POSTGRES_PASSWORD",
  "POSTGRES_PORT",
  "BACKEND_PORT",
  "BACKEND_DEV_PORT",
  "FRONTEND_PORT",
  "FRONTEND_DEV_PORT",
  "SPRING_PROFILES_ACTIVE",
  "HUST_POWER_PUBLIC_URL",
  "HUST_POWER_CORS_ALLOWED_ORIGINS",
  "HUST_POWER_FORWARDED_STRATEGY",
  "HUST_POWER_INTERNAL_PROXIES",
  "HUST_POWER_AUTH_SECRET",
  "HUST_POWER_JWT_ISSUER",
  "HUST_POWER_JWT_ACCESS_TTL_MINUTES",
  "HUST_POWER_JWT_REFRESH_TTL_DAYS",
  "HUST_POWER_COOKIE_SECURE",
  "HUST_POWER_COOKIE_SAME_SITE",
  "HUST_POWER_ALLOWED_EMAIL_DOMAINS",
  "HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS",
  "HUST_POWER_STUDENT_PASSWORD",
  "HUST_POWER_STAFF_PASSWORD",
  "HUST_POWER_ADMIN_PASSWORD",
  "HUST_POWER_DEMO_SEED_AUTH_ENABLED",
  "HUST_POWER_SCHEDULER_ENABLED",
  "HUST_POWER_RATE_LIMIT_ENABLED",
  "HUST_POWER_MAX_RESTOCK_DELTA",
  "HUST_POWER_MAIL_MODE",
  "HUST_POWER_SMTP_HOST",
  "HUST_POWER_SMTP_PORT",
  "HUST_POWER_SMTP_USERNAME",
  "HUST_POWER_SMTP_PASSWORD",
  "HUST_POWER_SMTP_FROM",
  "HUST_POWER_SMTP_STARTTLS",
  "HUST_POWER_SMTP_TLS",
  "HUST_POWER_DOMAIN",
  "HUST_POWER_PROD_PUBLIC_URL",
  "HUST_POWER_PROD_CORS_ALLOWED_ORIGINS",
  "HUST_POWER_PROD_MAIL_MODE",
  "AI_SERVICE_PORT",
  "AI_SERVICE_DEV_PORT",
  "GROQ_MODEL",
  "GROQ_MODEL_FALLBACK",
  "OPENROUTER_MODEL",
  "OPENROUTER_MODEL_FALLBACK",
  "OPENROUTER_API_URL",
  "ORCAROUTER_MODEL",
  "ORCAROUTER_MODEL_FALLBACK",
  "ORCAROUTER_API_URL",
  "GROQ_REASONING_EFFORT_DEFAULT",
  "GROQ_API_KEY",
  "GROQ_API_KEYS",
  "OPENROUTER_API_KEY",
  "OPENROUTER_API_KEYS",
  "ORCAROUTER_API_KEY",
  "ORCAROUTER_API_KEYS",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "VISION_SERVICE_PORT",
  "VISION_SERVICE_DEV_PORT",
  "HUST_POWER_VISION_ENABLED",
  "HUST_POWER_VISION_SECRET",
  "VISION_SOURCE_KIND",
  "VISION_DEMO_VIDEO_PATH",
  "VISION_MODEL_PATH",
  "VISION_CALIBRATION_PATH",
];

const BASE_AI_KEY_NAMES = [
  "GROQ_API_KEY",
  "GROQ_API_KEYS",
  "OPENROUTER_API_KEY",
  "OPENROUTER_API_KEYS",
  "ORCAROUTER_API_KEY",
  "ORCAROUTER_API_KEYS",
] as const;
const FORBIDDEN_NUMBERED_AI_KEY_REGEX = /^(GROQ|OPENROUTER|ORCAROUTER)_API_KEY_\d+$/;
const COMPOSE_NUMBERED_AI_KEY_LINE_REGEX =
  /^\s*(?:-\s*)?(GROQ|OPENROUTER|ORCAROUTER)_API_KEY_\d+\s*(?::|=)/;

export function parseDotEnvKeys(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!match) {
      continue;
    }
    const key = match[1] ?? "";
    const val = (match[2] ?? "").trim();
    map.set(key, val);
  }
  return map;
}

export function extractComposeServiceBlock(yamlContent: string, serviceName: string): string {
  const lines = yamlContent.split(/\r?\n/);
  let inServices = false;
  let serviceIndent: string | null = null;
  let capturing = false;
  const captured: string[] = [];

  for (const line of lines) {
    if (!inServices) {
      if (/^services\s*:\s*(?:#.*)?$/.test(line)) {
        inServices = true;
      }
      continue;
    }

    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      if (capturing) {
        captured.push(line);
      }
      continue;
    }

    // Any top-level non-comment line ends the services: section.
    if (!/^\s/.test(line)) {
      break;
    }

    const serviceHeaderMatch = /^(\s+)([A-Za-z0-9_-]+)\s*:\s*(?:#.*)?$/.exec(line);
    if (serviceHeaderMatch) {
      const indent = serviceHeaderMatch[1] ?? "";
      const name = serviceHeaderMatch[2] ?? "";
      if (serviceIndent === null) {
        serviceIndent = indent;
      }
      if (indent === serviceIndent) {
        if (capturing) {
          break;
        }
        if (name === serviceName) {
          capturing = true;
          captured.push(line);
        }
        continue;
      }
    }

    if (capturing) {
      captured.push(line);
    }
  }

  return captured.join("\n");
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? "";
    if (!inDouble && ch === "'" && line[i - 1] !== "\\") {
      inSingle = !inSingle;
    } else if (!inSingle && ch === '"' && line[i - 1] !== "\\") {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble && ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function extractServiceSubSection(serviceBlock: string, keyName: string): string {
  const lines = serviceBlock.split(/\r?\n/);
  let sectionIndent: number | null = null;
  const collected: string[] = [];
  const keyPattern = new RegExp(`^(\\s+)${keyName}\\s*:(.*)$`);

  for (const rawLine of lines) {
    const cleanLine = stripYamlComment(rawLine);
    const trimmed = cleanLine.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (sectionIndent === null) {
      const match = keyPattern.exec(cleanLine);
      if (match) {
        sectionIndent = (match[1] ?? "").length;
        collected.push(cleanLine);
      }
      continue;
    }

    const indentMatch = /^(\s*)/.exec(cleanLine);
    const currentIndent = (indentMatch?.[1] ?? "").length;
    if (currentIndent <= sectionIndent && !trimmed.startsWith("-")) {
      break;
    }
    collected.push(cleanLine);
  }

  return collected.join("\n");
}

function extractTopLevelExtensionBlocks(yamlContent: string): string {
  const lines = yamlContent.split(/\r?\n/);
  let capturing = false;
  const captured: string[] = [];

  for (const line of lines) {
    const cleanLine = stripYamlComment(line);
    const trimmed = cleanLine.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (!/^\s/.test(line)) {
      if (/^x-[A-Za-z0-9_-]+\s*:/.test(trimmed)) {
        capturing = true;
        captured.push(cleanLine);
      } else {
        capturing = false;
      }
      continue;
    }
    if (capturing) {
      captured.push(cleanLine);
    }
  }

  return captured.join("\n");
}

export function assertComposeParity(
  composeContent: string,
  composeProdContent: string | null,
  context: string,
): void {
  const dbBlock = extractComposeServiceBlock(composeContent, "db");
  assert.ok(dbBlock.length > 0, `${context}: compose.yaml missing db service`);
  const dbPorts = extractServiceSubSection(dbBlock, "ports");
  assert.match(
    dbPorts,
    /-\s*["']?127\.0\.0\.1:\$\{POSTGRES_PORT:-5432\}:5432["']?/,
    `${context}: compose.yaml db service must bind 127.0.0.1:\${POSTGRES_PORT:-5432}:5432`,
  );

  for (const boundService of [
    "db",
    "backend",
    "backend-dev",
    "frontend",
    "frontend-dev",
    "ai-service",
    "ai-service-dev",
    "vision-service",
    "vision-service-dev",
  ] as const) {
    const svcBlock = extractComposeServiceBlock(composeContent, boundService);
    if (!svcBlock) {
      continue;
    }
    const portsSection = extractServiceSubSection(svcBlock, "ports");
    if (!portsSection || /ports\s*:\s*!reset\s*\[\s*\]/.test(portsSection)) {
      continue;
    }
    for (const rawLine of portsSection.split(/\r?\n/)) {
      const cleanLine = stripYamlComment(rawLine).trim();
      if (!cleanLine.startsWith("-")) {
        continue;
      }
      assert.match(
        cleanLine,
        /^-\s*["']?127\.0\.0\.1:/,
        `${context}: ${boundService} port mapping must bind 127.0.0.1 (${cleanLine})`,
      );
    }
  }

  const extensionBlocks = extractTopLevelExtensionBlocks(composeContent);
  for (const rawLine of extensionBlocks.split(/\r?\n/)) {
    const cleanLine = stripYamlComment(rawLine);
    assert.equal(
      COMPOSE_NUMBERED_AI_KEY_LINE_REGEX.test(cleanLine),
      false,
      `${context}: top-level x- extension anchor must not hardcode numbered AI key slot (${cleanLine.trim()})`,
    );
  }

  for (const serviceName of ["ai-service", "ai-service-dev"] as const) {
    const block = extractComposeServiceBlock(composeContent, serviceName);
    assert.ok(block.length > 0, `${context}: compose.yaml missing ${serviceName} service`);
    const envFileSection = extractServiceSubSection(block, "env_file");
    assert.equal(
      envFileSection.length > 0,
      false,
      `${context}: ${serviceName} must NOT mount .env via env_file (use explicit compose environment forwarding)`,
    );
    for (const rawLine of block.split(/\r?\n/)) {
      const cleanLine = stripYamlComment(rawLine);
      assert.equal(
        COMPOSE_NUMBERED_AI_KEY_LINE_REGEX.test(cleanLine),
        false,
        `${context}: ${serviceName} must not hardcode numbered AI key slot (${cleanLine.trim()})`,
      );
    }
  }

  const aiCombinedEnv = `${extensionBlocks}\n${extractComposeServiceBlock(composeContent, "ai-service")}\n${extractComposeServiceBlock(composeContent, "ai-service-dev")}`;
  for (const keysVar of ["GROQ_API_KEYS", "OPENROUTER_API_KEYS", "ORCAROUTER_API_KEYS"] as const) {
    assert.ok(
      aiCombinedEnv.includes(`${keysVar}:`),
      `${context}: compose AI environment must explicitly forward ${keysVar}`,
    );
  }

  if (composeProdContent !== null) {
    const prodDbBlock = extractComposeServiceBlock(composeProdContent, "db");
    assert.ok(prodDbBlock.length > 0, `${context}: compose.prod.yaml missing db service`);
    const prodDbPorts = extractServiceSubSection(prodDbBlock, "ports");
    assert.match(
      prodDbPorts,
      /ports\s*:\s*!reset\s*\[\s*\]/,
      `${context}: compose.prod.yaml db service must reset ports with !reset []`,
    );
    const prodDbExpose = extractServiceSubSection(prodDbBlock, "expose");
    assert.match(
      prodDbExpose,
      /(?:-\s*["']?5432["']?(?:\s|$)|expose\s*:\s*\[(?:[^\]]*,\s*)?["']?5432["']?(?:\s*,[^\]]*)?\s*\])/,
      `${context}: compose.prod.yaml db service must expose 5432`,
    );
    const composeVisionBlock = extractComposeServiceBlock(composeContent, "vision-service");
    if (composeVisionBlock) {
      const prodVisionBlock = extractComposeServiceBlock(composeProdContent, "vision-service");
      assert.ok(prodVisionBlock.length > 0, `${context}: compose.prod.yaml missing vision-service profile overlay`);
      const prodVisionPorts = extractServiceSubSection(prodVisionBlock, "ports");
      assert.match(
        prodVisionPorts,
        /ports\s*:\s*!reset\s*\[\s*\]/,
        `${context}: compose.prod.yaml vision-service must reset ports with !reset []`,
      );
      const prodVisionProfiles = extractServiceSubSection(prodVisionBlock, "profiles");
      assert.match(
        prodVisionProfiles,
        /vision/,
        `${context}: compose.prod.yaml vision-service must stay under profiles: ["vision"]`,
      );
    }
  }
}

export function assertEnvExampleParity(content: string, context: string): void {
  const vars = parseDotEnvKeys(content);
  for (const key of REQUIRED_ENV_EXAMPLE_KEYS) {
    assert.ok(vars.has(key), `${context}: missing required key ${key}`);
  }
  for (const baseKey of BASE_AI_KEY_NAMES) {
    assert.equal(
      vars.get(baseKey),
      "",
      `${context}: ${baseKey} must remain empty string in .env.example`,
    );
  }
  for (const cloudKey of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const) {
    assert.equal(
      vars.get(cloudKey),
      "",
      `${context}: ${cloudKey} must remain empty string in .env.example`,
    );
  }
  for (const key of vars.keys()) {
    assert.equal(key.startsWith("POWERLINK_"), false, `${context}: legacy key ${key} present`);
    assert.equal(
      FORBIDDEN_NUMBERED_AI_KEY_REGEX.test(key),
      false,
      `${context}: hardcoded numbered AI key slot ${key} must not exist in .env.example`,
    );
  }
  assert.equal(vars.get("POSTGRES_DB"), "hust_power", `${context}: POSTGRES_DB must be hust_power`);
  assert.equal(
    vars.get("POSTGRES_USER"),
    "hust_power",
    `${context}: POSTGRES_USER must be hust_power`,
  );
  assert.equal(vars.get("POSTGRES_PORT"), "5432", `${context}: POSTGRES_PORT must be 5432`);
  assert.equal(vars.get("BACKEND_PORT"), "8080", `${context}: BACKEND_PORT must be 8080`);
  assert.equal(vars.get("BACKEND_DEV_PORT"), "8081", `${context}: BACKEND_DEV_PORT must be 8081`);
  assert.equal(vars.get("FRONTEND_PORT"), "3000", `${context}: FRONTEND_PORT must be 3000`);
  assert.equal(vars.get("FRONTEND_DEV_PORT"), "5173", `${context}: FRONTEND_DEV_PORT must be 5173`);
  assert.equal(
    vars.get("HUST_POWER_JWT_ISSUER"),
    "hust-power",
    `${context}: HUST_POWER_JWT_ISSUER must be hust-power`,
  );
  assert.equal(
    vars.get("HUST_POWER_DEMO_SEED_AUTH_ENABLED"),
    "false",
    `${context}: HUST_POWER_DEMO_SEED_AUTH_ENABLED must default to false`,
  );
  assert.equal(
    vars.get("HUST_POWER_MAIL_MODE"),
    "disabled",
    `${context}: HUST_POWER_MAIL_MODE must default to disabled`,
  );
  assert.equal(
    vars.get("HUST_POWER_SMTP_PORT"),
    "587",
    `${context}: HUST_POWER_SMTP_PORT must default to 587`,
  );
  assert.equal(
    vars.get("HUST_POWER_SMTP_FROM"),
    "no-reply@hustpower.id.vn",
    `${context}: HUST_POWER_SMTP_FROM must default to no-reply@hustpower.id.vn`,
  );
  assert.equal(
    vars.get("HUST_POWER_SMTP_STARTTLS"),
    "true",
    `${context}: HUST_POWER_SMTP_STARTTLS must default to true`,
  );
  assert.equal(
    vars.get("HUST_POWER_SMTP_TLS"),
    "false",
    `${context}: HUST_POWER_SMTP_TLS must default to false`,
  );
  for (const legacyPort of ["13000", "18080", "18081", "18084", "18085", "15173", "55732", "55432", "8084"]) {
    assert.equal(content.includes(legacyPort), false, `${context}: legacy port ${legacyPort} leaked`);
  }

  // Validate M1/M4 AI microservice, unified auth placeholder, and dual local/VPS domain variables.
  assert.equal(vars.get("HUST_POWER_STUDENT_PASSWORD"), "", `${context}: HUST_POWER_STUDENT_PASSWORD must stay empty in .env.example`);
  assert.equal(vars.get("HUST_POWER_STAFF_PASSWORD"), "", `${context}: HUST_POWER_STAFF_PASSWORD must stay empty in .env.example`);
  assert.equal(vars.get("HUST_POWER_ADMIN_PASSWORD"), "", `${context}: HUST_POWER_ADMIN_PASSWORD must stay empty in .env.example`);
  for (const aiPortKey of ["AI_SERVICE_PORT", "AI_SERVICE_DEV_PORT"]) {
    const portVal = vars.get(aiPortKey) ?? "";
    assert.match(portVal, /^\d+$/, `${context}: ${aiPortKey} must be numeric`);
  }
  assert.equal(vars.get("AI_SERVICE_PORT"), "8000", `${context}: AI_SERVICE_PORT must be 8000`);
  assert.equal(vars.get("AI_SERVICE_DEV_PORT"), "8001", `${context}: AI_SERVICE_DEV_PORT must be 8001`);
  assert.equal(vars.get("VISION_SERVICE_PORT"), "8002", `${context}: VISION_SERVICE_PORT must be 8002`);
  assert.equal(vars.get("VISION_SERVICE_DEV_PORT"), "8003", `${context}: VISION_SERVICE_DEV_PORT must be 8003`);
  assert.equal(
    vars.get("HUST_POWER_VISION_ENABLED"),
    "false",
    `${context}: HUST_POWER_VISION_ENABLED must default to false in .env.example`,
  );
  assert.equal(
    vars.get("HUST_POWER_VISION_SECRET"),
    "",
    `${context}: HUST_POWER_VISION_SECRET must stay empty in .env.example`,
  );
  const domainVal = vars.get("HUST_POWER_DOMAIN") ?? "";
  assert.ok(domainVal.length > 0 && !/\s/.test(domainVal), `${context}: HUST_POWER_DOMAIN must be non-empty without whitespace`);
  assert.ok((vars.get("GROQ_MODEL") ?? "").trim().length > 0, `${context}: GROQ_MODEL must be non-empty`);
  assert.ok((vars.get("OPENROUTER_MODEL") ?? "").trim().length > 0, `${context}: OPENROUTER_MODEL must be non-empty`);
  assert.ok((vars.get("ORCAROUTER_MODEL") ?? "").trim().length > 0, `${context}: ORCAROUTER_MODEL must be non-empty`);
  for (const [k, v] of vars.entries()) {
    if (/^(GROQ|OPENROUTER|ORCAROUTER)_(?:API_)?KEYS?(?:_\d+)?$/.test(k) && v.length > 0) {
      for (const token of v.split(/[\s,;]+/)) {
        const trimmedToken = token.trim().replace(/^["']|["']$/g, "");
        if (trimmedToken.length > 0) {
          assert.equal(
            /^(gsk_|sk-or-v1-|sk-orca-)/i.test(trimmedToken),
            false,
            `${context}: real API key leaked in ${k}`,
          );
        }
      }
    }
  }
  for (const legacy of buildLegacyPasswords()) {
    assert.equal(content.includes(legacy), false, `${context}: legacy password literal present`);
  }
}

export function buildLegacyPasswords(): readonly string[] {
  const year = String(2026);
  return [
    ["Student", year].join("@"),
    ["Staff", `D9${year}`].join("@"),
    ["Admin", `Hust${year}`].join("@"),
  ];
}

const COT_AND_TOOL_LEAK_MARKERS: readonly string[] = [
  "<thought>",
  "</thought>",
  "<subconscious_stream>",
  "</subconscious_stream>",
  "<tool_call>",
  "<function=",
];

export function assertNoCotOrToolLeak(text: string, context: string): void {
  const lower = text.toLowerCase();
  for (const marker of COT_AND_TOOL_LEAK_MARKERS) {
    assert.equal(
      lower.includes(marker),
      false,
      `Raw reasoning/tool marker "${marker}" leaked in ${context}`,
    );
  }
  assert.equal(/gsk_[A-Za-z0-9]{16,}/.test(text), false, `Raw Groq API key leaked in ${context}`);
  assert.equal(/sk-or-v1-[A-Za-z0-9]{16,}/.test(text), false, `Raw OpenRouter API key leaked in ${context}`);
}

export function assertAiUsagePayload(usage: AiUsageMetadata | undefined, context: string): void {
  assert.ok(usage, `Missing AI usage payload in ${context}`);
  assert.ok(usage.provider.trim().length > 0, `Empty usage.provider in ${context}`);
  assert.ok(usage.model.trim().length > 0, `Empty usage.model in ${context}`);
  assert.ok(usage.promptTokens >= 0, `Negative promptTokens in ${context}`);
  assert.ok(usage.completionTokens >= 0, `Negative completionTokens in ${context}`);
  assert.ok(usage.totalTokens >= 0, `Negative totalTokens in ${context}`);
  assert.ok(usage.latencyMs >= 0, `Negative latencyMs in ${context}`);
}

export function assertSseStreamSequence(
  events: readonly AiSseEvent[],
  context: string,
  options: { requireAction?: boolean } = {},
): void {
  assert.ok(events.length >= 2, `Expected >= 2 SSE events in ${context}, got ${events.length}`);
  const names = events.map((e) => e.event);
  assert.ok(names.includes("meta"), `Expected SSE meta event in ${context}: ${names.join(",")}`);
  assert.ok(names.includes("delta"), `Expected SSE delta event in ${context}: ${names.join(",")}`);
  assert.ok(names.includes("done"), `Expected SSE done event in ${context}: ${names.join(",")}`);
  assert.equal(names[names.length - 1], "done", `Expected final SSE event to be done in ${context}`);
  if (options.requireAction) {
    assert.ok(names.includes("action"), `Expected SSE action event in ${context}`);
  }
}

export function assertValidCueKeys(keys: readonly string[], buildingCode: string): void {
  assert.ok(
    keys.length >= 2,
    `Expected >= 2 architecturalCueKeys on ${buildingCode}, got ${JSON.stringify(keys)}`,
  );
  for (const key of keys) {
    assert.match(key, /^building\.[a-z0-9_]+\.[a-z0-9_]+$/);
  }
}
