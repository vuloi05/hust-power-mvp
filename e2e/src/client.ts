import { randomInt } from "node:crypto";
import type { E2EConfig } from "./config.js";
import type {
  ActuatorHealthResponse,
  AdminBuildingPatchRequest,
  AdminBuildingView,
  AdminBuildingsResponse,
  AdminCameraToggleRequest,
  AdminCameraToggleResponse,
  AdminLendingSettingsPatchRequest,
  AdminLendingSettingsView,
  AdminOverviewResponse,
  AdminReportPatchRequest,
  AdminReportView,
  AdminReportsResponse,
  AdminUserCreateRequest,
  AdminUserPatchRequest,
  AdminUserView,
  AdminUsersResponse,
  AiActionConfirmResponse,
  AiAdminConfig,
  AiChatRequest,
  AiChatResponse,
  AiHealthResponse,
  AiHistoryResponse,
  AiRouterStatusResponse,
  AiSseEvent,
  AiUsageAnalyticsResponse,
  AuthProvidersResponse,
  AuthResponse,
  BatteryUnitDto,
  BatteryUnitStatus,
  BuildingSummary,
  ChangePasswordRequest,
  CounterSummary,
  DeskCheckInRequest,
  DeskLeaveRequest,
  DeskNode,
  DeskReportRequest,
  DeskSessionResponse,
  FloorMapResponse,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  HealthResponse,
  HoldRequest,
  HoldResponse,
  JwtClaims,
  JwtHeader,
  LendingPolicyResponse,
  LendingStatusResponse,
  LoanExtendRequest,
  LoanResponse,
  LoginRequest,
  LoginResponse,
  MeResponse,
  ProblemDetail,
  RefreshRequest,
  RegisterRequest,
  RegisterResponse,
  ReportTriageStatus,
  ResendVerificationRequest,
  ResendVerificationResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
  RoomCameraInfoResponse,
  RoomMapDetail,
  RoomQueryParams,
  RoomsApiPayload,
  RoomSearchResponse,
  RoomSummary,
  SessionProbeResponse,
  SetupPasswordRequest,
  ShiftStatusResponse,
  StaffCheckoutRequest,
  StaffLoansQueryParams,
  StaffHoldView,
  StaffLendingSettingsView,
  StaffLoanLookupView,
  StaffLoginRequest,
  StaffLoginResponse,
  StaffRestockRequest,
  StaffReturnRequest,
  StaffSwapRequest,
  UpdateProfileRequest,
  VerifyEmailRequest,
  VerifyEmailResponse,
} from "./types.js";

export type TargetKind = "api" | "base" | "ai";

export interface AiStreamResult {
  status: number;
  headers: Headers;
  rawText: string;
  events: AiSseEvent[];
  problem: ProblemDetail | null;
}

export interface RequestOptions {
  target?: TargetKind;
  headers?: Record<string, string>;
  studentCode?: string;
  bearerToken?: string;
  cookie?: string;
  locale?: string;
  ifNoneMatch?: string;
  acceptGzip?: boolean;
  redirect?: RequestRedirect;
  timeoutMs?: number;
  body?: unknown;
}

export interface HttpResult<T> {
  status: number;
  headers: Headers;
  rawText: string;
  json: T | null;
  problem: ProblemDetail | null;
}

const HUST_STUDENT_CODE_REGEX = /^20[1-3][0-9]{5}$/;
const SYNTHETIC_RING_SIZE = 200_000;
const SYNTHETIC_PROCESS_BASE = randomInt(0, SYNTHETIC_RING_SIZE);
let syntheticCounter = 0;

export function generateSyntheticStudentCode(prefix = "E2E"): string {
  void prefix;
  syntheticCounter += 1;
  const idx = (SYNTHETIC_PROCESS_BASE + syntheticCounter) % SYNTHETIC_RING_SIZE;
  const cohort = idx < 100_000 ? "201" : "203";
  const tail = idx % 100_000;
  const candidate = `${cohort}${String(tail).padStart(5, "0")}`;
  if (!HUST_STUDENT_CODE_REGEX.test(candidate)) {
    throw new Error(`Generated synthetic student code failed regex: ${candidate}`);
  }
  return candidate;
}

export function extractAllSetCookies(headers: Headers): string[] {
  const headerWithGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  const rawList =
    typeof headerWithGetSetCookie.getSetCookie === "function"
      ? headerWithGetSetCookie.getSetCookie()
      : [];
  if (rawList.length > 0) {
    return rawList;
  }
  const fallback = headers.get("set-cookie");
  return fallback ? [fallback] : [];
}

export function extractSessionCookie(
  headers: Headers,
  cookieName = "HUST_POWER_SESSION",
): string | null {
  const candidates = extractAllSetCookies(headers);
  for (const item of candidates) {
    const firstPair = item.split(";")[0]?.trim() ?? "";
    if (firstPair.startsWith(`${cookieName}=`)) {
      return firstPair;
    }
  }
  return null;
}

export function extractRefreshCookie(
  headers: Headers,
  cookieName = "HUST_POWER_REFRESH",
): string | null {
  return extractSessionCookie(headers, cookieName);
}

export interface DecodedJwt {
  header: JwtHeader;
  claims: JwtClaims;
  signature: string;
}

export function decodeJwtParts(token: string): DecodedJwt {
  const segments = token.split(".");
  if (segments.length !== 3) {
    throw new Error(`Expected 3-part JWT, got ${segments.length} segments`);
  }
  const [headerPart, payloadPart, signature] = segments;
  if (!headerPart || !payloadPart || !signature) {
    throw new Error("JWT contains an empty segment");
  }
  const headerJson = Buffer.from(headerPart, "base64url").toString("utf8");
  const payloadJson = Buffer.from(payloadPart, "base64url").toString("utf8");
  return {
    header: JSON.parse(headerJson) as JwtHeader,
    claims: JSON.parse(payloadJson) as JwtClaims,
    signature,
  };
}

export function hasCacheDirective(cacheControl: string | null, directive: string): boolean {
  if (!cacheControl) {
    return false;
  }
  const target = directive.trim().toLowerCase();
  return cacheControl
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .some((part) => part === target);
}

export function extractRooms(payload: RoomsApiPayload): RoomSummary[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return payload.rooms;
}

export function normalizeRoomsResponse(payload: RoomsApiPayload): RoomSearchResponse {
  if (Array.isArray(payload)) {
    return {
      rooms: payload,
      previewNextShift: payload.some((room) => room.previewNextShift === true),
      resolvedShiftCode: payload.find((room) => room.resolvedShiftCode !== undefined)?.resolvedShiftCode,
    };
  }
  return payload;
}

function isProblemDetailCandidate(value: unknown, status: number): value is ProblemDetail {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (status >= 400) {
    return true;
  }
  const record = value as Record<string, unknown>;
  return typeof record["code"] === "string" && typeof record["status"] === "number";
}

function buildQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs.length > 0 ? `?${qs}` : "";
}

export class HttpClient {
  private readonly config: E2EConfig;

  constructor(config: E2EConfig) {
    this.config = config;
  }

  public get apiUrl(): string {
    return this.config.apiUrl;
  }

  public get baseUrl(): string {
    return this.config.baseUrl;
  }

  public get aiUrl(): string {
    return this.config.aiUrl;
  }

  private resolveUrl(path: string, target: TargetKind): string {
    const base =
      target === "base"
        ? this.config.baseUrl
        : target === "ai"
          ? this.config.aiUrl
          : this.config.apiUrl;
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    return `${base}${normalizedPath}`;
  }

  private buildHeaders(options: RequestOptions): Record<string, string> {
    const headers: Record<string, string> = {};
    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        headers[key] = value;
      }
    }
    const hasHeader = (name: string): boolean => {
      const target = name.toLowerCase();
      return Object.keys(headers).some((key) => key.toLowerCase() === target);
    };
    if (options.studentCode !== undefined && !hasHeader("x-student-code")) {
      headers["X-Student-Code"] = options.studentCode;
    }
    // Avoid emitting an empty `Bearer ` header when a caller passes an empty token alongside a session cookie.
    if (
      options.bearerToken !== undefined &&
      options.bearerToken.trim().length > 0 &&
      !hasHeader("authorization")
    ) {
      headers["Authorization"] = `Bearer ${options.bearerToken}`;
    }
    if (options.cookie !== undefined && !hasHeader("cookie")) {
      headers["Cookie"] = options.cookie;
    }
    if (options.locale !== undefined && !hasHeader("accept-language")) {
      headers["Accept-Language"] = options.locale;
    }
    if (options.ifNoneMatch !== undefined && !hasHeader("if-none-match")) {
      headers["If-None-Match"] = options.ifNoneMatch;
    }
    if (options.acceptGzip && !hasHeader("accept-encoding")) {
      headers["Accept-Encoding"] = "gzip";
    }
    if (options.body !== undefined && !(options.body instanceof FormData) && !hasHeader("content-type")) {
      headers["Content-Type"] = "application/json";
    }
    return headers;
  }

  async request<T>(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<T>> {
    const target = options.target ?? "api";
    const url = this.resolveUrl(path, target);
    const headers = this.buildHeaders(options);
    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? this.config.requestTimeoutMs),
      ...(options.redirect !== undefined ? { redirect: options.redirect } : {}),
    };
    if (options.body !== undefined) {
      if (options.body instanceof FormData || typeof options.body === "string") {
        init.body = options.body;
      } else {
        init.body = JSON.stringify(options.body);
      }
    }

    const response = await fetch(url, init);
    const rawText = await response.text();
    let parsed: unknown = null;
    if (rawText.trim().length > 0) {
      const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
      if (
        contentType.includes("json") ||
        rawText.trimStart().startsWith("{") ||
        rawText.trimStart().startsWith("[")
      ) {
        try {
          parsed = JSON.parse(rawText) as unknown;
        } catch {
          parsed = null;
        }
      }
    }

    const problem = isProblemDetailCandidate(parsed, response.status) ? parsed : null;
    const json = response.status < 400 && parsed !== null ? (parsed as T) : null;
    return {
      status: response.status,
      headers: response.headers,
      rawText,
      json,
      problem,
    };
  }

  getText(path: string, options: RequestOptions = {}): Promise<HttpResult<never>> {
    return this.request<never>("GET", path, {
      ...options,
      target: options.target ?? "base",
    });
  }

  getHealth(target: TargetKind = "api"): Promise<HttpResult<HealthResponse>> {
    return this.request<HealthResponse>("GET", "/api/health", { target });
  }

  getActuatorHealth(): Promise<HttpResult<ActuatorHealthResponse>> {
    return this.request<ActuatorHealthResponse>("GET", "/actuator/health", { target: "api" });
  }

  login(
    payload: LoginRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoginResponse>> {
    return this.request<LoginResponse>("POST", "/api/v1/auth/login", {
      ...options,
      body: payload,
    });
  }

  logout(options: RequestOptions = {}): Promise<HttpResult<never>> {
    return this.request<never>("POST", "/api/v1/auth/logout", options);
  }

  getMe(options: RequestOptions = {}): Promise<HttpResult<MeResponse>> {
    return this.request<MeResponse>("GET", "/api/v1/auth/me", options);
  }

  getAuthSession(options: RequestOptions = {}): Promise<HttpResult<SessionProbeResponse>> {
    return this.request<SessionProbeResponse>("GET", "/api/v1/auth/session", options);
  }

  updateMe(
    payload: UpdateProfileRequest | Record<string, unknown>,
    options: RequestOptions = {},
  ): Promise<HttpResult<MeResponse>> {
    return this.request<MeResponse>("PATCH", "/api/v1/auth/me", {
      ...options,
      body: payload,
    });
  }

  changePassword(
    payload: ChangePasswordRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoginResponse>> {
    return this.request<LoginResponse>("POST", "/api/v1/auth/change-password", {
      ...options,
      body: payload,
    });
  }

  uploadAvatar(
    fileBytes: Uint8Array,
    filename = "avatar.png",
    mimeType = "image/png",
    options: RequestOptions = {},
  ): Promise<HttpResult<MeResponse>> {
    const formData = new FormData();
    const copy = new Uint8Array(fileBytes.byteLength);
    copy.set(fileBytes);
    formData.append("file", new Blob([copy], { type: mimeType }), filename);
    return this.request<MeResponse>("POST", "/api/v1/auth/me/avatar", {
      ...options,
      body: formData,
    });
  }

  deleteAvatar(options: RequestOptions = {}): Promise<HttpResult<MeResponse>> {
    return this.request<MeResponse>("DELETE", "/api/v1/auth/me/avatar", options);
  }

  register(
    payload: RegisterRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<RegisterResponse>> {
    return this.request<RegisterResponse>("POST", "/api/v1/auth/register", {
      ...options,
      body: payload,
    });
  }

  verifyEmail(
    payload: VerifyEmailRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<VerifyEmailResponse>> {
    return this.request<VerifyEmailResponse>("POST", "/api/v1/auth/verify-email", {
      ...options,
      body: payload,
    });
  }

  resendVerification(
    payload: ResendVerificationRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<ResendVerificationResponse>> {
    return this.request<ResendVerificationResponse>("POST", "/api/v1/auth/resend-verification", {
      ...options,
      body: payload,
    });
  }

  getAuthProviders(options: RequestOptions = {}): Promise<HttpResult<AuthProvidersResponse>> {
    return this.request<AuthProvidersResponse>("GET", "/api/v1/auth/providers", options);
  }

  setupPassword(
    payload: SetupPasswordRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AuthResponse>> {
    return this.request<AuthResponse>("POST", "/api/v1/auth/setup-password", {
      ...options,
      body: payload,
    });
  }

  forgotPassword(
    payload: ForgotPasswordRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<ForgotPasswordResponse>> {
    return this.request<ForgotPasswordResponse>("POST", "/api/v1/auth/forgot-password", {
      ...options,
      body: payload,
    });
  }

  resetPassword(
    payload: ResetPasswordRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<ResetPasswordResponse>> {
    return this.request<ResetPasswordResponse>("POST", "/api/v1/auth/reset-password", {
      ...options,
      body: payload,
    });
  }

  refreshSession(
    payload?: RefreshRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AuthResponse>> {
    return this.request<AuthResponse>("POST", "/api/v1/auth/refresh", {
      ...options,
      ...(payload !== undefined ? { body: payload } : {}),
    });
  }

  preflightCors(
    path: string,
    origin: string,
    requestMethod = "POST",
    requestHeaders = "Content-Type, Authorization",
    options: RequestOptions = {},
  ): Promise<HttpResult<never>> {
    return this.request<never>("OPTIONS", path, {
      ...options,
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": requestMethod,
        "Access-Control-Request-Headers": requestHeaders,
        ...(options.headers ?? {}),
      },
    });
  }

  staffLogin(
    payload: StaffLoginRequest = {
      username: this.config.staffUsername,
      password: this.config.staffPassword,
    },
    options: RequestOptions = {},
  ): Promise<HttpResult<StaffLoginResponse>> {
    return this.request<StaffLoginResponse>("POST", "/api/v1/auth/staff-login", {
      ...options,
      body: payload,
    });
  }

  getCurrentShift(options: RequestOptions = {}): Promise<HttpResult<ShiftStatusResponse>> {
    return this.request<ShiftStatusResponse>("GET", "/api/v1/shifts/current", options);
  }

  getBuildings(options: RequestOptions = {}): Promise<HttpResult<BuildingSummary[]>> {
    return this.request<BuildingSummary[]>("GET", "/api/v1/topology/buildings", options);
  }

  getRooms(
    params: RoomQueryParams = {},
    options: RequestOptions = {},
  ): Promise<HttpResult<RoomsApiPayload>> {
    const qs = buildQueryString({
      buildingCode: params.buildingCode,
      shiftCode: params.shiftCode,
      onlyAvailable: params.onlyAvailable,
      minFreePorts: params.minFreePorts,
      outletType: params.outletType,
      query: params.query,
    });
    return this.request<RoomsApiPayload>("GET", `/api/v1/rooms${qs}`, options);
  }

  getRoomMap(
    roomCode: string,
    shiftCode?: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<RoomMapDetail>> {
    const qs = buildQueryString({ shiftCode });
    return this.request<RoomMapDetail>(
      "GET",
      `/api/v1/rooms/${encodeURIComponent(roomCode)}/map${qs}`,
      options,
    );
  }

  getFloorMap(
    params: { buildingCode: string; floorNumber: number; shiftCode?: string },
    options: RequestOptions = {},
  ): Promise<HttpResult<FloorMapResponse>> {
    const qs = buildQueryString({
      buildingCode: params.buildingCode,
      floorNumber: params.floorNumber,
      shiftCode: params.shiftCode,
    });
    return this.request<FloorMapResponse>("GET", `/api/v1/rooms/floor-map${qs}`, options);
  }

  getRoomCamera(
    roomCode: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<RoomCameraInfoResponse>> {
    return this.request<RoomCameraInfoResponse>(
      "GET",
      `/api/v1/rooms/${encodeURIComponent(roomCode)}/camera`,
      options,
    );
  }

  getRoomCameraStream(
    roomCode: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<never>> {
    return this.request<never>(
      "GET",
      `/api/v1/rooms/${encodeURIComponent(roomCode)}/camera/stream`,
      options,
    );
  }

  adminToggleCamera(
    adminToken: string,
    roomCode: string,
    payload: AdminCameraToggleRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminCameraToggleResponse>> {
    return this.request<AdminCameraToggleResponse>(
      "POST",
      `/api/v1/admin/cameras/${encodeURIComponent(roomCode)}/toggle`,
      {
        ...(adminToken ? { bearerToken: adminToken } : {}),
        ...options,
        body: payload,
      },
    );
  }

  checkInDesk(
    deskId: number,
    payload: DeskCheckInRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskSessionResponse>> {
    return this.request<DeskSessionResponse>("POST", `/api/v1/desks/${deskId}/check-in`, {
      ...(payload.studentCode !== undefined ? { studentCode: payload.studentCode } : {}),
      ...options,
      body: payload,
    });
  }

  studentCheckInDesk(
    deskId: number,
    payload: DeskCheckInRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskSessionResponse>> {
    return this.request<DeskSessionResponse>("POST", `/api/v1/student/desks/${deskId}/check-in`, {
      ...options,
      body: payload,
    });
  }

  leaveDesk(
    deskId: number,
    payload: DeskLeaveRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskSessionResponse>> {
    return this.request<DeskSessionResponse>("POST", `/api/v1/desks/${deskId}/leave`, {
      ...(payload.studentCode !== undefined ? { studentCode: payload.studentCode } : {}),
      ...options,
      body: payload,
    });
  }

  studentLeaveDesk(
    deskId: number,
    payload: DeskLeaveRequest = {},
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskSessionResponse>> {
    return this.request<DeskSessionResponse>("POST", `/api/v1/student/desks/${deskId}/leave`, {
      ...options,
      body: payload,
    });
  }

  reportDesk(
    deskId: number,
    payload: DeskReportRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskNode>> {
    return this.request<DeskNode>("POST", `/api/v1/desks/${deskId}/report`, {
      ...(payload.studentCode !== undefined ? { studentCode: payload.studentCode } : {}),
      ...options,
      body: payload,
    });
  }

  studentReportDesk(
    deskId: number,
    payload: DeskReportRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskNode>> {
    return this.request<DeskNode>("POST", `/api/v1/student/desks/${deskId}/report`, {
      ...options,
      body: payload,
    });
  }

  getActiveDesk(
    studentCode: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<DeskSessionResponse>> {
    return this.request<DeskSessionResponse>(
      "GET",
      `/api/v1/students/${encodeURIComponent(studentCode)}/active-desk`,
      {
        studentCode,
        ...options,
      },
    );
  }

  getStudentActiveDesk(
    options: RequestOptions = {},
    studentCode?: string,
  ): Promise<HttpResult<DeskSessionResponse>> {
    const qs = buildQueryString({ studentCode });
    return this.request<DeskSessionResponse>("GET", `/api/v1/student/active-desk${qs}`, options);
  }

  getCounters(
    buildingCode?: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<CounterSummary[]>> {
    const qs = buildQueryString({ buildingCode });
    return this.request<CounterSummary[]>("GET", `/api/v1/counters${qs}`, options);
  }

  getLendingPolicy(options: RequestOptions = {}): Promise<HttpResult<LendingPolicyResponse>> {
    return this.request<LendingPolicyResponse>("GET", "/api/v1/lending/policy", options);
  }

  createHold(
    payload: HoldRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<HoldResponse>> {
    return this.request<HoldResponse>("POST", "/api/v1/holds", {
      ...(payload.studentCode !== undefined ? { studentCode: payload.studentCode } : {}),
      ...options,
      body: payload,
    });
  }

  studentCreateHold(
    payload: HoldRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<HoldResponse>> {
    return this.request<HoldResponse>("POST", "/api/v1/student/holds", {
      ...options,
      body: payload,
    });
  }

  cancelHold(
    holdId: number,
    studentCode: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<HoldResponse>> {
    const qs = buildQueryString({ studentCode });
    return this.request<HoldResponse>("DELETE", `/api/v1/holds/${holdId}${qs}`, {
      studentCode,
      ...options,
    });
  }

  studentCancelHold(
    holdId: number,
    options: RequestOptions = {},
  ): Promise<HttpResult<HoldResponse>> {
    return this.request<HoldResponse>("DELETE", `/api/v1/student/holds/${holdId}`, options);
  }

  extendLoan(
    loanId: number,
    payload: LoanExtendRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoanResponse>> {
    return this.request<LoanResponse>("POST", `/api/v1/loans/${loanId}/extend`, {
      ...(payload.studentCode !== undefined ? { studentCode: payload.studentCode } : {}),
      ...options,
      body: payload,
    });
  }

  studentExtendLoan(
    loanId: number,
    payload: LoanExtendRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoanResponse>> {
    return this.request<LoanResponse>("POST", `/api/v1/student/loans/${loanId}/extend`, {
      ...options,
      body: payload,
    });
  }

  getLendingStatus(
    studentCode: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<LendingStatusResponse>> {
    return this.request<LendingStatusResponse>(
      "GET",
      `/api/v1/students/${encodeURIComponent(studentCode)}/lending-status`,
      {
        studentCode,
        ...options,
      },
    );
  }

  getStudentLendingStatus(
    options: RequestOptions = {},
    studentCode?: string,
  ): Promise<HttpResult<LendingStatusResponse>> {
    const qs = buildQueryString({ studentCode });
    return this.request<LendingStatusResponse>(
      "GET",
      `/api/v1/student/lending-status${qs}`,
      options,
    );
  }

  getStaffLoans(
    staffToken: string,
    params: StaffLoansQueryParams = {},
    options: RequestOptions = {},
  ): Promise<HttpResult<LoanResponse[]>> {
    const qs = buildQueryString({
      counterId: params.counterId,
      status: params.status,
      studentCode: params.studentCode,
    });
    return this.request<LoanResponse[]>("GET", `/api/v1/staff/loans${qs}`, {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
    });
  }

  lookupStaffLoans(
    staffToken: string,
    params: { studentCode?: string; loanQr?: string },
    options: RequestOptions = {},
  ): Promise<HttpResult<StaffLoanLookupView[]>> {
    const qs = buildQueryString({
      studentCode: params.studentCode,
      loanQr: params.loanQr,
    });
    return this.request<StaffLoanLookupView[]>("GET", `/api/v1/staff/loans/lookup${qs}`, {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
    });
  }

  staffCheckout(
    staffToken: string,
    payload: StaffCheckoutRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoanResponse>> {
    return this.request<LoanResponse>("POST", "/api/v1/staff/loans/checkout", {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
      body: payload,
    });
  }

  staffReturn(
    staffToken: string,
    loanId: number,
    payload: StaffReturnRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoanResponse>> {
    return this.request<LoanResponse>("POST", `/api/v1/staff/loans/${loanId}/return`, {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
      body: payload,
    });
  }

  staffSwap(
    staffToken: string,
    loanId: number,
    payload: StaffSwapRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<LoanResponse>> {
    return this.request<LoanResponse>("POST", `/api/v1/staff/loans/${loanId}/swap`, {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
      body: payload,
    });
  }

  staffRestock(
    staffToken: string,
    counterId: number,
    payload: StaffRestockRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<CounterSummary>> {
    return this.request<CounterSummary>(
      "POST",
      `/api/v1/staff/counters/${counterId}/restock`,
      {
        ...(staffToken ? { bearerToken: staffToken } : {}),
        ...options,
        body: payload,
      },
    );
  }

  getStaffHolds(
    staffToken: string,
    params: { counterId?: number; studentCode?: string; status?: string } = {},
    options: RequestOptions = {},
  ): Promise<HttpResult<StaffHoldView[]>> {
    const qs = buildQueryString(params);
    return this.request<StaffHoldView[]>("GET", `/api/v1/staff/holds${qs}`, {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
    });
  }

  getStaffCounterUnits(
    staffToken: string,
    counterId: number,
    options: RequestOptions = {},
  ): Promise<HttpResult<BatteryUnitDto[]>> {
    return this.request<BatteryUnitDto[]>("GET", `/api/v1/staff/counters/${counterId}/units`, {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
    });
  }

  patchStaffCounterUnit(
    staffToken: string,
    counterId: number,
    unitId: number,
    payload: { status: BatteryUnitStatus; chargePercent?: number },
    options: RequestOptions = {},
  ): Promise<HttpResult<BatteryUnitDto>> {
    return this.request<BatteryUnitDto>(
      "PATCH",
      `/api/v1/staff/counters/${counterId}/units/${unitId}`,
      {
        ...(staffToken ? { bearerToken: staffToken } : {}),
        ...options,
        body: payload,
      },
    );
  }

  getStaffLendingSettings(
    staffToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<StaffLendingSettingsView>> {
    return this.request<StaffLendingSettingsView>("GET", "/api/v1/staff/lending-settings", {
      ...(staffToken ? { bearerToken: staffToken } : {}),
      ...options,
    });
  }

  adminGetLendingSettings(
    adminToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminLendingSettingsView>> {
    return this.request<AdminLendingSettingsView>("GET", "/api/v1/admin/lending-settings", {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminPatchLendingSettings(
    adminToken: string,
    payload: AdminLendingSettingsPatchRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminLendingSettingsView>> {
    return this.request<AdminLendingSettingsView>("PATCH", "/api/v1/admin/lending-settings", {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
      body: payload,
    });
  }

  adminGetOverview(
    adminToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminOverviewResponse>> {
    return this.request<AdminOverviewResponse>("GET", "/api/v1/admin/overview", {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminGetBuildings(
    adminToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminBuildingsResponse>> {
    return this.request<AdminBuildingsResponse>("GET", "/api/v1/admin/buildings", {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminPatchBuilding(
    adminToken: string,
    buildingCode: string,
    payload: AdminBuildingPatchRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminBuildingView>> {
    return this.request<AdminBuildingView>(
      "PATCH",
      `/api/v1/admin/buildings/${encodeURIComponent(buildingCode)}`,
      {
        ...(adminToken ? { bearerToken: adminToken } : {}),
        ...options,
        body: payload,
      },
    );
  }

  adminGetUsers(
    adminToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminUsersResponse>> {
    return this.request<AdminUsersResponse>("GET", "/api/v1/admin/users", {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminCreateUser(
    adminToken: string,
    payload: AdminUserCreateRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminUserView>> {
    return this.request<AdminUserView>("POST", "/api/v1/admin/users", {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
      body: payload,
    });
  }

  adminPatchUser(
    adminToken: string,
    userId: number,
    payload: AdminUserPatchRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminUserView>> {
    return this.request<AdminUserView>("PATCH", `/api/v1/admin/users/${userId}`, {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
      body: payload,
    });
  }

  adminGetReports(
    adminToken: string,
    status?: ReportTriageStatus,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminReportsResponse>> {
    const qs = buildQueryString({ status });
    return this.request<AdminReportsResponse>("GET", `/api/v1/admin/reports${qs}`, {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminTriageReport(
    adminToken: string,
    reportId: number,
    payload: AdminReportPatchRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AdminReportView>> {
    return this.request<AdminReportView>("PATCH", `/api/v1/admin/reports/${reportId}`, {
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
      body: payload,
    });
  }

  getAiHealth(
    target: TargetKind = "base",
    options: RequestOptions = {},
  ): Promise<HttpResult<AiHealthResponse>> {
    return this.request<AiHealthResponse>("GET", "/api/v1/ai/health", {
      ...options,
      target,
    });
  }

  private resolveAiChatTimeoutMs(overrideMs?: number): number {
    if (overrideMs !== undefined) {
      return overrideMs;
    }
    // Live AI turns can span up to a 28s orchestrator budget plus multi-provider failover and synthesis.
    const aiFloorMs = this.config.mockMode ? 25_000 : 60_000;
    return Math.max(this.config.requestTimeoutMs, aiFloorMs);
  }

  aiChat(
    payload: AiChatRequest,
    options: RequestOptions = {},
  ): Promise<HttpResult<AiChatResponse>> {
    return this.request<AiChatResponse>("POST", "/api/v1/ai/chat", {
      target: options.target ?? "base",
      ...options,
      timeoutMs: this.resolveAiChatTimeoutMs(options.timeoutMs),
      body: payload,
    });
  }

  async aiChatStream(
    payload: AiChatRequest,
    options: RequestOptions = {},
  ): Promise<AiStreamResult> {
    const target = options.target ?? "base";
    const url = this.resolveUrl("/api/v1/ai/chat", target);
    const headers = this.buildHeaders({
      ...options,
      body: { ...payload, stream: true },
    });
    if (!Object.keys(headers).some((key) => key.toLowerCase() === "accept")) {
      headers["Accept"] = "text/event-stream";
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...payload, stream: true }),
      signal: AbortSignal.timeout(this.resolveAiChatTimeoutMs(options.timeoutMs)),
    });

    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (response.status >= 400 && !contentType.includes("text/event-stream")) {
      const rawText = await response.text();
      let problem: ProblemDetail | null = null;
      try {
        const parsed = JSON.parse(rawText) as unknown;
        if (isProblemDetailCandidate(parsed, response.status)) {
          problem = parsed;
        }
      } catch {
        problem = null;
      }
      return {
        status: response.status,
        headers: response.headers,
        rawText,
        events: [],
        problem,
      };
    }

    let rawText = "";
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value) {
            rawText += decoder.decode(value, { stream: true });
          }
        }
        rawText += decoder.decode();
      } finally {
        reader.releaseLock();
      }
    } else {
      rawText = await response.text();
    }

    const events: AiSseEvent[] = [];
    const normalized = rawText.replace(/\r\n/g, "\n");
    for (const block of normalized.split("\n\n")) {
      const trimmed = block.trim();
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
      if (dataLines.length === 0) {
        continue;
      }
      const rawData = dataLines.join("\n");
      let parsedData: unknown = rawData;
      try {
        parsedData = JSON.parse(rawData) as unknown;
      } catch {
        parsedData = rawData;
      }
      events.push({
        event: eventName,
        data: parsedData,
        rawData,
      });
    }

    return {
      status: response.status,
      headers: response.headers,
      rawText,
      events,
      problem: null,
    };
  }

  aiHistory(
    conversationId?: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AiHistoryResponse>> {
    const qs = buildQueryString({ conversationId });
    return this.request<AiHistoryResponse>("GET", `/api/v1/ai/history${qs}`, {
      target: options.target ?? "base",
      ...options,
    });
  }

  aiConfirmAction(
    actionId: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AiActionConfirmResponse>> {
    return this.request<AiActionConfirmResponse>("POST", "/api/v1/ai/actions/confirm", {
      target: options.target ?? "base",
      ...options,
      body: { actionId },
    });
  }

  adminGetAiConfig(
    adminToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AiAdminConfig>> {
    return this.request<AiAdminConfig>("GET", "/api/v1/ai/admin/config", {
      target: options.target ?? "base",
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminUpdateAiConfig(
    adminToken: string,
    payload: Partial<AiAdminConfig>,
    options: RequestOptions = {},
  ): Promise<HttpResult<AiAdminConfig>> {
    return this.request<AiAdminConfig>("PUT", "/api/v1/ai/admin/config", {
      target: options.target ?? "base",
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
      body: payload,
    });
  }

  adminGetAiRouterStatus(
    adminToken: string,
    options: RequestOptions = {},
  ): Promise<HttpResult<AiRouterStatusResponse>> {
    return this.request<AiRouterStatusResponse>("GET", "/api/v1/ai/admin/router-status", {
      target: options.target ?? "base",
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }

  adminGetAiUsage(
    adminToken: string,
    range = "24h",
    options: RequestOptions = {},
  ): Promise<HttpResult<AiUsageAnalyticsResponse>> {
    const qs = buildQueryString({ range });
    return this.request<AiUsageAnalyticsResponse>("GET", `/api/v1/ai/admin/usage${qs}`, {
      target: options.target ?? "base",
      ...(adminToken ? { bearerToken: adminToken } : {}),
      ...options,
    });
  }
}
