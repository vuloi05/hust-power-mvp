export type CounterStaffUsernames = Record<
  "D9-T1" | "TC-T1" | "D4-T1" | "TQB-T3" | "TQB-T4",
  string
>;

export interface E2EConfig {
  baseUrl: string;
  apiUrl: string;
  aiUrl: string;
  staffUsername: string;
  staffPassword: string;
  counterStaffUsernames: CounterStaffUsernames;
  adminUsername: string;
  adminPassword: string;
  studentUsername: string;
  studentPassword: string;
  mockMode: boolean;
  requestTimeoutMs: number;
}

const DEFAULT_BASE_URL = "http://localhost:3000";
const DEFAULT_API_URL = "http://localhost:8080";
const DEFAULT_AI_URL = "http://localhost:8000";
const DEFAULT_STAFF_USERNAME = "staff_d9";
const DEFAULT_STAFF_D9_USERNAME = "staff_d9";
const DEFAULT_STAFF_TC_USERNAME = "staff_tc";
const DEFAULT_STAFF_D4_USERNAME = "staff_d4";
const DEFAULT_STAFF_TQB3_USERNAME = "staff_tqb3";
const DEFAULT_STAFF_TQB4_USERNAME = "staff_tqb4";
const DEFAULT_ADMIN_USERNAME = "admin_hust";
const DEFAULT_STUDENT_USERNAME = "20235768";
const DEFAULT_TIMEOUT_MS = 10_000;
const SYNTHETIC_MOCK_TEST_PASSWORD = "MockE2eOnly!2026";

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, "");
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function isTruthyFlag(raw: string | undefined): boolean {
  const normalized = raw?.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

export function isMockModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isTruthyFlag(env["E2E_MOCK_MODE"]);
}

export function resolveDefaultTestPassword(env: NodeJS.ProcessEnv = process.env): string {
  return env["E2E_DEFAULT_TEST_PASSWORD"]?.trim() || SYNTHETIC_MOCK_TEST_PASSWORD;
}

function resolveRolePassword(
  env: NodeJS.ProcessEnv,
  e2eKey: string,
  hustPowerKey: string,
  allowDefaultFallback: boolean,
  defaultPassword: string,
): string {
  const explicit = env[e2eKey]?.trim() || env[hustPowerKey]?.trim() || "";
  if (explicit.length > 0) {
    return explicit;
  }
  return allowDefaultFallback ? defaultPassword : "";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): E2EConfig {
  const mockMode = isMockModeEnabled(env);
  const useDefaultTestPassword = mockMode || isTruthyFlag(env["E2E_USE_DEFAULT_TEST_PASSWORD"]);
  const defaultTestPassword = resolveDefaultTestPassword(env);

  const rawBaseUrl = env["E2E_BASE_URL"]?.trim() || DEFAULT_BASE_URL;
  const rawApiUrl =
    env["E2E_API_URL"]?.trim() ||
    env["E2E_DIRECT_BACKEND_URL"]?.trim() ||
    DEFAULT_API_URL;
  const rawAiUrl = env["E2E_AI_URL"]?.trim() || DEFAULT_AI_URL;

  const staffUsername =
    env["E2E_STAFF_USERNAME"]?.trim() ||
    env["HUST_POWER_STAFF_USERNAME"]?.trim() ||
    DEFAULT_STAFF_USERNAME;
  const counterStaffUsernames: CounterStaffUsernames = {
    "D9-T1": env["E2E_STAFF_D9_USERNAME"]?.trim() || DEFAULT_STAFF_D9_USERNAME,
    "TC-T1": env["E2E_STAFF_TC_USERNAME"]?.trim() || DEFAULT_STAFF_TC_USERNAME,
    "D4-T1": env["E2E_STAFF_D4_USERNAME"]?.trim() || DEFAULT_STAFF_D4_USERNAME,
    "TQB-T3": env["E2E_STAFF_TQB3_USERNAME"]?.trim() || DEFAULT_STAFF_TQB3_USERNAME,
    "TQB-T4": env["E2E_STAFF_TQB4_USERNAME"]?.trim() || DEFAULT_STAFF_TQB4_USERNAME,
  };
  const adminUsername =
    env["E2E_ADMIN_USERNAME"]?.trim() ||
    env["HUST_POWER_ADMIN_USERNAME"]?.trim() ||
    DEFAULT_ADMIN_USERNAME;
  const studentUsername =
    env["E2E_STUDENT_USERNAME"]?.trim() ||
    env["HUST_POWER_STUDENT_USERNAME"]?.trim() ||
    env["HUST_POWER_STUDENT_CODE"]?.trim() ||
    DEFAULT_STUDENT_USERNAME;

  const staffPassword = resolveRolePassword(
    env,
    "E2E_STAFF_PASSWORD",
    "HUST_POWER_STAFF_PASSWORD",
    useDefaultTestPassword,
    defaultTestPassword,
  );
  const adminPassword = resolveRolePassword(
    env,
    "E2E_ADMIN_PASSWORD",
    "HUST_POWER_ADMIN_PASSWORD",
    useDefaultTestPassword,
    defaultTestPassword,
  );
  const studentPassword = resolveRolePassword(
    env,
    "E2E_STUDENT_PASSWORD",
    "HUST_POWER_STUDENT_PASSWORD",
    useDefaultTestPassword,
    defaultTestPassword,
  );

  return {
    baseUrl: normalizeBaseUrl(rawBaseUrl),
    apiUrl: normalizeBaseUrl(rawApiUrl),
    aiUrl: normalizeBaseUrl(rawAiUrl),
    staffUsername,
    staffPassword,
    counterStaffUsernames,
    adminUsername,
    adminPassword,
    studentUsername,
    studentPassword,
    mockMode,
    requestTimeoutMs: parsePositiveInt(env["E2E_REQUEST_TIMEOUT_MS"], DEFAULT_TIMEOUT_MS),
  };
}
