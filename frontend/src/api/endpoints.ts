import { loadAppConfig } from '../config/env';
import { apiClient, type ApiClient } from './client';
import { ApiError } from './problemDetail';
import type {
  AdminBuildingPatchRequest,
  AdminBuildingsResponse,
  AdminBuildingView,
  AdminCameraToggleRequest,
  AdminCameraToggleResponse,
  AdminLendingSettingsView,
  AdminOverviewResponse,
  AdminReportPatchRequest,
  AdminReportsResponse,
  AdminReportView,
  AdminUserCreateRequest,
  AdminUserPatchRequest,
  AdminUsersResponse,
  AdminUserView,
  AuthProvidersResponse,
  AuthResponse,
  BatteryUnitDto,
  BatteryUnitStatus,
  BuildingSummary,
  ChangePasswordRequest,
  CounterSummary,
  CurrentShiftsResponse,
  DeskNode,
  DeskSessionResponse,
  FloorMapResponse,
  ForgotPasswordRequest,
  ForgotPasswordResponse,
  HealthResponse,
  HoldResponse,
  LendingPolicyResponse,
  LendingStatusResponse,
  LoanResponse,
  LoanStatus,
  LoginRequest,
  LoginResponse,
  MeResponse,
  RawBuildingSummary,
  RegisterRequest,
  RegisterResponse,
  ReportableDeskStatus,
  ReportTriageStatus,
  ResendVerificationRequest,
  ResendVerificationResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
  ReturnedUnitStatus,
  RoomCameraMetadata,
  RoomMapDetail,
  RoomsEnvelopeResponse,
  RoomsQueryParams,
  RoomsQueryResult,
  RoomSummary,
  SessionProbeResponse,
  SetupPasswordRequest,
  ShiftCode,
  StaffCheckoutPreview,
  StaffHoldView,
  StaffLendingSettingsView,
  StaffLoanLookupView,
  StaffLoginResponse,
  UpdateProfileRequest,
  VerifyEmailRequest,
  VerifyEmailResponse,
} from './types';

export const STUDENT_CODE_REGEX = /^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$/;
export const HUST_STUDENT_CODE_REGEX = /^20[1-3][0-9]{5}$/;
export const DEFAULT_ALLOWED_HUST_EMAIL_DOMAINS: readonly string[] = ['sis.hust.edu.vn'];

export function isValidStudentCode(value: string): boolean {
  return STUDENT_CODE_REGEX.test(value.trim());
}

export function isValidHustStudentCode(value: string): boolean {
  return HUST_STUDENT_CODE_REGEX.test(value.trim());
}

export function isEmailLocalPartMatchingStudentCode(
  email: string,
  studentCode: string,
): boolean {
  const normalizedCode = studentCode.trim();
  if (!HUST_STUDENT_CODE_REGEX.test(normalizedCode)) {
    return false;
  }
  const normalizedEmail = email.trim();
  const atIndex = normalizedEmail.indexOf('@');
  if (
    atIndex <= 0 ||
    atIndex >= normalizedEmail.length - 1 ||
    normalizedEmail.indexOf('@', atIndex + 1) !== -1
  ) {
    return false;
  }
  const localPart = normalizedEmail.slice(0, atIndex).trim().toLowerCase();
  const plusIndex = localPart.indexOf('+');
  // Strip Exchange Online +tag subaddressing so attacker+235768@... cannot spoof another student.
  const baseLocalPart = plusIndex >= 0 ? localPart.slice(0, plusIndex) : localPart;
  const lastSix = normalizedCode.slice(2);
  return baseLocalPart.includes(lastSix);
}

export function isAllowedHustEmailDomain(
  email: string,
  allowedDomains?: readonly string[],
): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.includes('#ext#')) {
    return false;
  }
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0 || atIndex >= normalized.length - 1 || normalized.indexOf('@', atIndex + 1) !== -1) {
    return false;
  }
  const domain = normalized.slice(atIndex + 1);
  const candidates =
    allowedDomains && allowedDomains.length > 0
      ? allowedDomains
      : DEFAULT_ALLOWED_HUST_EMAIL_DOMAINS;
  return candidates.some((allowed) => allowed.trim().toLowerCase() === domain);
}

// D9: Omit synthetic 'BETWEEN_SHIFTS' or blank shift codes before sending query/body to backend.
export function sanitizeShiftCode(shiftCode?: string | null): ShiftCode | undefined {
  if (!shiftCode) {
    return undefined;
  }
  const trimmed = shiftCode.trim();
  if (trimmed.length === 0 || trimmed === 'BETWEEN_SHIFTS') {
    return undefined;
  }
  if (
    trimmed === 'CA_1' ||
    trimmed === 'CA_2' ||
    trimmed === 'CA_3' ||
    trimmed === 'CA_4' ||
    trimmed === 'SELF_STUDY'
  ) {
    return trimmed;
  }
  return undefined;
}

// D3: Normalize architecturalCues (string | string[] | null | undefined) and floors/floorCount differences.
export function normalizeBuilding(raw: RawBuildingSummary): BuildingSummary {
  const rawCues: unknown = raw.architecturalCues;
  const architecturalCues =
    typeof rawCues === 'string'
      ? rawCues
          .split(/[;\n]+/)
          .map((cue) => cue.trim())
          .filter((cue) => cue.length > 0)
      : Array.isArray(rawCues)
        ? rawCues
            .filter((cue): cue is string => typeof cue === 'string')
            .map((cue) => cue.trim())
            .filter((cue) => cue.length > 0)
        : [];

  const rawCueKeys: unknown = raw.architecturalCueKeys;
  const architecturalCueKeys = Array.isArray(rawCueKeys)
    ? rawCueKeys
        .filter((key): key is string => typeof key === 'string')
        .map((key) => key.trim())
        .filter((key) => key.length > 0)
    : [];

  return {
    code: raw.code,
    nameVi: raw.nameVi,
    nameEn: raw.nameEn,
    nameJa: raw.nameJa,
    zone: raw.zone,
    powerLinkEnabled: raw.powerLinkEnabled,
    viewOnly: raw.viewOnly ?? !raw.powerLinkEnabled,
    floors: raw.floors ?? raw.floorCount ?? 1,
    mapX: raw.mapX,
    mapZ: raw.mapZ,
    footprintW: raw.footprintW,
    footprintD: raw.footprintD,
    height: raw.height,
    silhouetteType: raw.silhouetteType,
    architecturalCues,
    architecturalCueKeys,
    totalDesks: raw.totalDesks,
    availablePortsCount: raw.availablePortsCount,
    nearbyCountersCount: raw.nearbyCountersCount,
    floorFunctions: Array.isArray(raw.floorFunctions) ? raw.floorFunctions : [],
  };
}

export function getHealth(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<HealthResponse> {
  return client.request<HealthResponse>('/health', { signal });
}

export function login(
  payload: LoginRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LoginResponse> {
  return client.request<LoginResponse>('/v1/auth/login', {
    method: 'POST',
    body: {
      username: payload.username.trim(),
      password: payload.password,
    },
    signal,
  });
}

export function logout(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<void> {
  return client.request<void>('/v1/auth/logout', {
    method: 'POST',
    keepalive: true,
    signal,
  });
}

export function getAuthSession(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<SessionProbeResponse> {
  return client.request<SessionProbeResponse>('/v1/auth/session', {
    signal,
    skipAuthRefresh: true,
  });
}

export function getAuthMe(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<MeResponse> {
  return client.request<MeResponse>('/v1/auth/me', { signal });
}

export function updateProfile(
  payload: UpdateProfileRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<MeResponse> {
  return client.request<MeResponse>('/v1/auth/me', {
    method: 'PATCH',
    body: { displayName: payload.displayName.trim() },
    signal,
  });
}

export function changePassword(
  payload: ChangePasswordRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AuthResponse> {
  return client.request<AuthResponse>('/v1/auth/change-password', {
    method: 'POST',
    body: {
      currentPassword: payload.currentPassword,
      newPassword: payload.newPassword,
    },
    signal,
  });
}

export function uploadAvatar(
  file: Blob,
  filename = 'avatar.jpg',
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<MeResponse> {
  const formData = new FormData();
  formData.append('file', file, filename);
  return client.request<MeResponse>('/v1/auth/me/avatar', {
    method: 'POST',
    body: formData,
    signal,
  });
}

export function deleteAvatar(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<MeResponse> {
  return client.request<MeResponse>('/v1/auth/me/avatar', {
    method: 'DELETE',
    signal,
  });
}

export function getAuthProviders(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AuthProvidersResponse> {
  return client.request<AuthProvidersResponse>('/v1/auth/providers', { signal });
}

export function registerAccount(
  payload: RegisterRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<RegisterResponse> {
  const username = payload.username?.trim();
  const studentCode = payload.studentCode?.trim();
  const email = payload.email.trim();
  return client.request<RegisterResponse>('/v1/auth/register', {
    method: 'POST',
    body: {
      ...(username ? { username } : {}),
      ...(studentCode ? { studentCode } : {}),
      displayName: payload.displayName.trim(),
      email,
      password: payload.password,
    },
    signal,
  });
}

export function verifyEmail(
  payload: VerifyEmailRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<VerifyEmailResponse> {
  return client.request<VerifyEmailResponse>('/v1/auth/verify-email', {
    method: 'POST',
    body: {
      token: payload.token.trim(),
    },
    signal,
  });
}

export function resendVerification(
  payload: ResendVerificationRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<ResendVerificationResponse> {
  return client.request<ResendVerificationResponse>('/v1/auth/resend-verification', {
    method: 'POST',
    body: {
      identifier: payload.identifier.trim(),
    },
    signal,
  });
}

export function setupPassword(
  payload: SetupPasswordRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AuthResponse> {
  return client.request<AuthResponse>('/v1/auth/setup-password', {
    method: 'POST',
    body: { newPassword: payload.newPassword },
    signal,
  });
}

export function forgotPassword(
  payload: ForgotPasswordRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<ForgotPasswordResponse> {
  return client.request<ForgotPasswordResponse>('/v1/auth/forgot-password', {
    method: 'POST',
    body: {
      identifier: payload.identifier.trim(),
    },
    signal,
  });
}

export function resetPassword(
  payload: ResetPasswordRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<ResetPasswordResponse> {
  return client.request<ResetPasswordResponse>('/v1/auth/reset-password', {
    method: 'POST',
    body: {
      identifier: payload.identifier.trim(),
      code: payload.code.trim(),
      // Preserve leading/trailing spaces to match backend PasswordResetService.
      newPassword: payload.newPassword,
    },
    signal,
  });
}

export function refreshAuthSession(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AuthResponse> {
  return client.request<AuthResponse>('/v1/auth/refresh', {
    method: 'POST',
    signal,
  });
}

export function staffLogin(
  payload: { readonly username: string; readonly password: string },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<StaffLoginResponse> {
  return client.request<StaffLoginResponse>('/v1/auth/staff-login', {
    method: 'POST',
    body: payload,
    signal,
  });
}

export function getCurrentShifts(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<CurrentShiftsResponse> {
  return client.request<CurrentShiftsResponse>('/v1/shifts/current', { signal });
}

export async function getBuildings(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<readonly BuildingSummary[]> {
  const rawList = await client.request<readonly RawBuildingSummary[]>('/v1/topology/buildings', {
    signal,
  });
  if (!Array.isArray(rawList)) {
    throw new ApiError({
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
      detail: 'Invalid buildings payload',
    });
  }
  return rawList.map(normalizeBuilding);
}

// D1: Accept both bare RoomSummary[] and envelope { rooms, resolvedShiftCode, previewNextShift, contextualGuidance }.
export async function getRooms(
  params: RoomsQueryParams = {},
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<RoomsQueryResult> {
  const payload = await client.request<readonly RoomSummary[] | RoomsEnvelopeResponse>(
    '/v1/rooms',
    {
      query: {
        buildingCode: params.buildingCode,
        shiftCode: sanitizeShiftCode(params.shiftCode),
        onlyAvailable: params.onlyAvailable,
        minFreePorts: params.minFreePorts,
        outletType: params.outletType,
        query: params.query?.trim() || undefined,
      },
      signal,
    },
  );

  if (Array.isArray(payload)) {
    return {
      rooms: payload,
      previewNextShift: false,
      contextualGuidance: null,
      excludedViewOnlyCount: 0,
    };
  }

  if (
    payload === null ||
    typeof payload !== 'object' ||
    !Array.isArray((payload as RoomsEnvelopeResponse).rooms)
  ) {
    throw new ApiError({
      status: 200,
      code: 'UNEXPECTED_RESPONSE',
      detail: 'Invalid rooms payload',
    });
  }

  const envelope = payload as RoomsEnvelopeResponse;
  return {
    rooms: envelope.rooms,
    resolvedShiftCode: envelope.resolvedShiftCode,
    previewNextShift: Boolean(envelope.previewNextShift),
    contextualGuidance: envelope.contextualGuidance ?? null,
    excludedViewOnlyCount:
      typeof envelope.excludedViewOnlyCount === 'number' &&
      Number.isFinite(envelope.excludedViewOnlyCount)
        ? envelope.excludedViewOnlyCount
        : 0,
  };
}

export function getRoomMap(
  roomCode: string,
  shiftCode?: string | null,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<RoomMapDetail> {
  return client.request<RoomMapDetail>(`/v1/rooms/${encodeURIComponent(roomCode)}/map`, {
    query: {
      shiftCode: sanitizeShiftCode(shiftCode),
    },
    signal,
  });
}

export function getFloorMap(
  buildingCode: string,
  floorNumber: number,
  shiftCode?: string | null,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<FloorMapResponse> {
  return client.request<FloorMapResponse>('/v1/rooms/floor-map', {
    query: {
      buildingCode,
      floorNumber,
      shiftCode: sanitizeShiftCode(shiftCode),
    },
    signal,
  });
}

function normalizeOptionalStudentCode(studentCode?: string | null): string | undefined {
  if (!studentCode) {
    return undefined;
  }
  const trimmed = studentCode.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function checkInDesk(
  deskId: number,
  payload: {
    readonly studentCode?: string | null;
    readonly shiftCode?: string | null;
    readonly portCount?: number;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<DeskSessionResponse> {
  const normalizedCode = normalizeOptionalStudentCode(payload.studentCode);
  const safeShiftCode = sanitizeShiftCode(payload.shiftCode);
  return client.request<DeskSessionResponse>(`/v1/desks/${deskId}/check-in`, {
    method: 'POST',
    studentCode: normalizedCode,
    body: {
      ...(normalizedCode ? { studentCode: normalizedCode } : {}),
      ...(safeShiftCode ? { shiftCode: safeShiftCode } : {}),
      ...(payload.portCount !== undefined ? { portCount: payload.portCount } : {}),
    },
    signal,
  });
}

export function leaveDesk(
  deskId: number,
  payload: { readonly studentCode?: string | null; readonly sessionId?: number },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<DeskSessionResponse> {
  const normalizedCode = normalizeOptionalStudentCode(payload.studentCode);
  return client.request<DeskSessionResponse>(`/v1/desks/${deskId}/leave`, {
    method: 'POST',
    studentCode: normalizedCode,
    body: {
      ...(normalizedCode ? { studentCode: normalizedCode } : {}),
      ...(payload.sessionId !== undefined ? { sessionId: payload.sessionId } : {}),
    },
    signal,
  });
}

export function reportDesk(
  deskId: number,
  payload: {
    readonly studentCode?: string | null;
    readonly reportedStatus: ReportableDeskStatus;
    readonly note?: string;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<DeskNode> {
  const normalizedCode = normalizeOptionalStudentCode(payload.studentCode);
  return client.request<DeskNode>(`/v1/desks/${deskId}/report`, {
    method: 'POST',
    studentCode: normalizedCode,
    body: {
      ...(normalizedCode ? { studentCode: normalizedCode } : {}),
      reportedStatus: payload.reportedStatus,
      ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
    },
    signal,
  });
}

// D6: Map 204 No Content (undefined) cleanly to null.
export async function getActiveDesk(
  studentCode?: string | null,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<DeskSessionResponse | null> {
  const normalizedCode = normalizeOptionalStudentCode(studentCode);
  const path = normalizedCode
    ? `/v1/students/${encodeURIComponent(normalizedCode)}/active-desk`
    : '/v1/student/active-desk';
  const result = await client.request<DeskSessionResponse | undefined>(path, {
    studentCode: normalizedCode,
    signal,
  });
  return result ?? null;
}

export function getCounters(
  buildingCode?: string,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<readonly CounterSummary[]> {
  return client.request<readonly CounterSummary[]>('/v1/counters', {
    query: { buildingCode },
    signal,
  });
}

export function getLendingPolicy(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LendingPolicyResponse> {
  return client.request<LendingPolicyResponse>('/v1/lending/policy', { signal });
}

export function createHold(
  payload: {
    readonly counterId: number;
    readonly studentCode?: string | null;
    readonly needExtensionCord: boolean;
    readonly laptopBatteryPercent?: number;
    readonly requestedLoanMinutes?: number;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<HoldResponse> {
  const normalizedCode = normalizeOptionalStudentCode(payload.studentCode);
  return client.request<HoldResponse>('/v1/holds', {
    method: 'POST',
    studentCode: normalizedCode,
    body: {
      counterId: payload.counterId,
      ...(normalizedCode ? { studentCode: normalizedCode } : {}),
      needExtensionCord: payload.needExtensionCord,
      ...(payload.laptopBatteryPercent !== undefined
        ? { laptopBatteryPercent: payload.laptopBatteryPercent }
        : {}),
      ...(payload.requestedLoanMinutes !== undefined
        ? { requestedLoanMinutes: payload.requestedLoanMinutes }
        : {}),
    },
    signal,
  });
}

export function cancelHold(
  holdId: number,
  studentCode?: string | null,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<HoldResponse> {
  const normalizedCode = normalizeOptionalStudentCode(studentCode);
  return client.request<HoldResponse>(`/v1/holds/${holdId}`, {
    method: 'DELETE',
    query: normalizedCode ? { studentCode: normalizedCode } : undefined,
    studentCode: normalizedCode,
    signal,
  });
}

export function extendLoan(
  loanId: number,
  payload: { readonly studentCode?: string | null; readonly extendMinutes: 30 | 60 },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LoanResponse> {
  const normalizedCode = normalizeOptionalStudentCode(payload.studentCode);
  return client.request<LoanResponse>(`/v1/loans/${loanId}/extend`, {
    method: 'POST',
    studentCode: normalizedCode,
    body: {
      ...(normalizedCode ? { studentCode: normalizedCode } : {}),
      extendMinutes: payload.extendMinutes,
    },
    signal,
  });
}

export function getLendingStatus(
  studentCode?: string | null,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LendingStatusResponse> {
  const normalizedCode = normalizeOptionalStudentCode(studentCode);
  const path = normalizedCode
    ? `/v1/students/${encodeURIComponent(normalizedCode)}/lending-status`
    : '/v1/student/lending-status';
  return client.request<LendingStatusResponse>(path, {
    studentCode: normalizedCode,
    signal,
  });
}

// D2: Fallback to null only on 404/405 if staff loan listing endpoint is unavailable; preserve auth/rate-limit errors.
export async function getStaffLoans(
  params: {
    readonly counterId?: number;
    readonly status?: LoanStatus | readonly LoanStatus[];
    readonly studentCode?: string;
  } = {},
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<readonly LoanResponse[] | null> {
  try {
    return await client.request<readonly LoanResponse[]>('/v1/staff/loans', {
      staffAuth: true,
      query: {
        counterId: params.counterId,
        status: params.status,
        studentCode: params.studentCode?.trim() || undefined,
      },
      signal,
    });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return null;
    }
    throw error;
  }
}

export function lookupStaffLoans(
  query: { readonly studentCode?: string; readonly loanQr?: string },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<readonly StaffLoanLookupView[]> {
  return client.request<readonly StaffLoanLookupView[]>('/v1/staff/loans/lookup', {
    staffAuth: true,
    query: {
      studentCode: query.studentCode?.trim() || undefined,
      loanQr: query.loanQr?.trim() || undefined,
    },
    signal,
  });
}

export function getStaffCheckoutPreview(
  params: {
    readonly counterId: number;
    readonly studentCodeOrQr: string;
    readonly holdId?: number;
    readonly needExtensionCord?: boolean;
    readonly requestedLoanMinutes?: number;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<StaffCheckoutPreview> {
  return client.request<StaffCheckoutPreview>('/v1/staff/checkout-preview', {
    staffAuth: true,
    query: {
      counterId: params.counterId,
      studentCodeOrQr: params.studentCodeOrQr.trim(),
      holdId: params.holdId,
      needExtensionCord: params.needExtensionCord,
      requestedLoanMinutes: params.requestedLoanMinutes,
    },
    signal,
  });
}

export function staffCancelHold(
  holdId: number,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<HoldResponse> {
  return client.request<HoldResponse>(`/v1/staff/holds/${holdId}/cancel`, {
    method: 'POST',
    staffAuth: true,
    signal,
  });
}

export function staffCheckoutLoan(
  payload: {
    readonly studentCodeOrQr: string;
    readonly counterId: number;
    readonly holdId?: number;
    readonly needExtensionCord?: boolean;
    readonly requestedLoanMinutes?: number;
    readonly expectedBatteryUnitId?: number;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LoanResponse> {
  return client.request<LoanResponse>('/v1/staff/loans/checkout', {
    method: 'POST',
    staffAuth: true,
    body: payload,
    signal,
  });
}

export function staffReturnLoan(
  loanId: number,
  payload: {
    readonly counterId: number;
    readonly conditionNote?: string;
    readonly returnedUnitStatus?: ReturnedUnitStatus;
    readonly returnedChargePercent?: number;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LoanResponse> {
  return client.request<LoanResponse>(`/v1/staff/loans/${loanId}/return`, {
    method: 'POST',
    staffAuth: true,
    body: payload,
    signal,
  });
}

export function staffSwapLoan(
  loanId: number,
  payload: {
    readonly counterId: number;
    readonly returnedUnitStatus?: ReturnedUnitStatus;
    readonly returnedChargePercent?: number;
  },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<LoanResponse> {
  return client.request<LoanResponse>(`/v1/staff/loans/${loanId}/swap`, {
    method: 'POST',
    staffAuth: true,
    body: payload,
    signal,
  });
}

export async function getStaffHolds(
  params: {
    readonly counterId?: number;
    readonly studentCode?: string;
    readonly status?: string;
  } = {},
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<readonly StaffHoldView[] | null> {
  try {
    const res = await client.request<readonly StaffHoldView[]>('/v1/staff/holds', {
      staffAuth: true,
      query: {
        counterId: params.counterId,
        studentCode: params.studentCode?.trim() || undefined,
        status: params.status,
      },
      signal,
    });
    return Array.isArray(res) ? res : null;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return null;
    }
    throw error;
  }
}

export async function getStaffCounterUnits(
  counterId: number,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<readonly BatteryUnitDto[] | null> {
  try {
    const res = await client.request<readonly BatteryUnitDto[]>(
      `/v1/staff/counters/${counterId}/units`,
      {
        staffAuth: true,
        signal,
      },
    );
    return Array.isArray(res) ? res : null;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return null;
    }
    throw error;
  }
}

export function patchStaffCounterUnit(
  counterId: number,
  unitId: number,
  payload: { readonly status: BatteryUnitStatus; readonly chargePercent?: number },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<BatteryUnitDto> {
  return client.request<BatteryUnitDto>(`/v1/staff/counters/${counterId}/units/${unitId}`, {
    method: 'PATCH',
    staffAuth: true,
    body: payload,
    signal,
  });
}

export async function getStaffLendingSettings(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<StaffLendingSettingsView | null> {
  try {
    const res = await client.request<StaffLendingSettingsView>('/v1/staff/lending-settings', {
      staffAuth: true,
      signal,
    });
    return res && typeof res.allowWalkInUnregisteredCheckout === 'boolean' ? res : null;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return null;
    }
    throw error;
  }
}

export async function getAdminLendingSettings(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminLendingSettingsView | null> {
  try {
    const res = await client.request<AdminLendingSettingsView>('/v1/admin/lending-settings', {
      staffAuth: true,
      signal,
    });
    return res && typeof res.allowWalkInUnregisteredCheckout === 'boolean' ? res : null;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return null;
    }
    throw error;
  }
}

export function patchAdminLendingSettings(
  payload: { readonly allowWalkInUnregisteredCheckout: boolean },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminLendingSettingsView> {
  return client.request<AdminLendingSettingsView>('/v1/admin/lending-settings', {
    method: 'PATCH',
    staffAuth: true,
    body: payload,
    signal,
  });
}

export function staffRestockCounter(
  counterId: number,
  payload: { readonly addedBatteries?: number; readonly addedExtensionCords?: number },
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<CounterSummary> {
  return client.request<CounterSummary>(`/v1/staff/counters/${counterId}/restock`, {
    method: 'POST',
    staffAuth: true,
    body: payload,
    signal,
  });
}

export function getAdminOverview(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminOverviewResponse> {
  return client.request<AdminOverviewResponse>('/v1/admin/overview', { signal });
}

export function getAdminBuildings(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminBuildingsResponse> {
  return client.request<AdminBuildingsResponse>('/v1/admin/buildings', { signal });
}

export function patchAdminBuilding(
  buildingCode: string,
  payload: AdminBuildingPatchRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminBuildingView> {
  return client.request<AdminBuildingView>(
    `/v1/admin/buildings/${encodeURIComponent(buildingCode)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  );
}

export function getAdminUsers(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminUsersResponse> {
  return client.request<AdminUsersResponse>('/v1/admin/users', { signal });
}

export function createAdminUser(
  payload: AdminUserCreateRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminUserView> {
  return client.request<AdminUserView>('/v1/admin/users', {
    method: 'POST',
    body: payload,
    signal,
  });
}

export function patchAdminUser(
  id: number,
  payload: AdminUserPatchRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminUserView> {
  return client.request<AdminUserView>(`/v1/admin/users/${id}`, {
    method: 'PATCH',
    body: payload,
    signal,
  });
}

export function getAdminReports(
  status?: ReportTriageStatus,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminReportsResponse> {
  return client.request<AdminReportsResponse>('/v1/admin/reports', {
    query: status ? { status } : undefined,
    signal,
  });
}

export function triageAdminReport(
  id: number,
  payload: AdminReportPatchRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminReportView> {
  return client.request<AdminReportView>(`/v1/admin/reports/${id}`, {
    method: 'PATCH',
    body: payload,
    signal,
  });
}

function normalizeVisionBasePath(basePath?: string): string {
  const raw = basePath ?? loadAppConfig().apiBasePath;
  return raw.endsWith('/') ? raw.slice(0, -1) : raw;
}

export function getRoomCamera(
  roomCode: string,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
  options?: { readonly skipAuthRefresh?: boolean },
): Promise<RoomCameraMetadata> {
  return client.request<RoomCameraMetadata>(
    `/v1/rooms/${encodeURIComponent(roomCode)}/camera`,
    {
      cache: 'no-store',
      signal,
      skipAuthRefresh: options?.skipAuthRefresh,
    },
  );
}

// Cookie-only auth (HUST_POWER_SESSION): never append stream tokens to URLs.
export function getRoomCameraStreamUrl(roomCode: string, basePath?: string): string {
  return `${normalizeVisionBasePath(basePath)}/v1/rooms/${encodeURIComponent(roomCode)}/camera/stream`;
}

// Dedicated room-scoped SSE URL (RoomVisionEventBroker), authenticated via credentials: include.
export function getRoomVisionEventsUrl(roomCode: string, basePath?: string): string {
  return `${normalizeVisionBasePath(basePath)}/v1/rooms/${encodeURIComponent(roomCode)}/events`;
}

export function toggleAdminRoomCamera(
  roomCode: string,
  payload: AdminCameraToggleRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AdminCameraToggleResponse> {
  const trimmedReason = payload.reason?.trim();
  return client.request<AdminCameraToggleResponse>(
    `/v1/admin/cameras/${encodeURIComponent(roomCode)}/toggle`,
    {
      method: 'POST',
      body: {
        enabled: payload.enabled,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
      },
      signal,
    },
  );
}
