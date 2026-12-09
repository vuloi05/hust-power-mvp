export const PROBLEM_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED_STAFF',
  'INVALID_CREDENTIALS',
  'INVALID_RESET_CODE',
  'FORBIDDEN_STUDENT_SCOPE',
  'FORBIDDEN_WALK_IN_DISABLED',
  'FORBIDDEN_COUNTER_SCOPE',
  'FORBIDDEN_GUEST_CHAT',
  'RESOURCE_NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'NOT_ACCEPTABLE',
  'UNSUPPORTED_MEDIA_TYPE',
  'OUT_OF_STOCK',
  'NO_FREE_PORTS',
  'ACTIVE_LIMIT_REACHED',
  'EXTENSION_WINDOW_NOT_OPEN',
  'HOLD_EXPIRED',
  'INVALID_STATE_TRANSITION',
  'CONFLICT_WRONG_COUNTER',
  'DUPLICATE_USER',
  'CURRENT_PASSWORD_INVALID',
  'PASSWORD_REUSE',
  'PASSWORD_TOO_WEAK',
  'PASSWORD_SETUP_REQUIRED',
  'EMAIL_NOT_VERIFIED',
  'EMAIL_VERIFICATION_INVALID',
  'INVALID_HUST_EMAIL_DOMAIN',
  'EMAIL_STUDENT_CODE_MISMATCH',
  'STUDENT_CODE_CONFLICT',
  'MEDIA_UPLOAD_NOT_CONFIGURED',
  'MEDIA_UPLOAD_FAILED',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMIT_EXCEEDED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  'PROVIDER_UNAVAILABLE',
  'MAIL_DELIVERY_FAILED',
  'NETWORK_ERROR',
  'UNEXPECTED_RESPONSE',
] as const;

export type ProblemCode = (typeof PROBLEM_CODES)[number];

export interface ProblemViolation {
  readonly field: string;
  readonly message: string;
}

export interface SuggestedCounter {
  readonly counterId: number;
  readonly counterCode: string;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly availableBatteries: number;
  readonly availableExtensionCords: number;
}

export type AuthRefreshStatus = 'succeeded' | 'failed' | 'skipped';

export interface ApiErrorOptions {
  readonly status: number;
  readonly code: ProblemCode;
  readonly detail?: string;
  readonly violations?: readonly ProblemViolation[];
  readonly suggestedAlternatives?: readonly SuggestedCounter[];
  readonly retryAfterSeconds?: number;
  readonly rateLimitRemaining?: number;
  readonly authRefreshStatus?: AuthRefreshStatus;
  readonly authUnauthorizedDispatched?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ProblemCode;
  readonly detail?: string;
  readonly violations: readonly ProblemViolation[];
  readonly suggestedAlternatives: readonly SuggestedCounter[];
  readonly retryAfterSeconds?: number;
  readonly rateLimitRemaining?: number;
  readonly authRefreshStatus?: AuthRefreshStatus;
  readonly authUnauthorizedDispatched?: boolean;

  constructor(options: ApiErrorOptions) {
    super(options.detail ?? options.code);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code;
    this.detail = options.detail;
    this.violations = options.violations ?? [];
    this.suggestedAlternatives = options.suggestedAlternatives ?? [];
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.rateLimitRemaining = options.rateLimitRemaining;
    this.authRefreshStatus = options.authRefreshStatus;
    this.authUnauthorizedDispatched = options.authUnauthorizedDispatched;
  }
}

export function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  const normalized = contentType.toLowerCase().split(';')[0]?.trim() ?? '';
  return (
    normalized === 'application/json' ||
    normalized === 'application/problem+json' ||
    normalized.endsWith('+json')
  );
}

export function parseRetryAfter(
  headerValue: string | null,
  nowMsValue = Date.now(),
): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isFinite(seconds) && seconds > 0 ? Math.max(1, seconds) : undefined;
  }
  // Reject decimal/signed numeric strings and non-letter values before Date.parse (V8 parses '45.5' as year 2045).
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed) || !/[a-zA-Z]/.test(trimmed)) {
    return undefined;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const diffSeconds = Math.ceil((parsedDateMs - nowMsValue) / 1000);
    return diffSeconds > 0 ? Math.max(1, diffSeconds) : undefined;
  }
  return undefined;
}

function parseRateLimitRemaining(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  return Number.parseInt(trimmed, 10);
}

function mapStatusToDefaultCode(status: number): ProblemCode {
  switch (status) {
    case 400:
    case 422:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHORIZED_STAFF';
    case 403:
      return 'FORBIDDEN_STUDENT_SCOPE';
    case 404:
      return 'RESOURCE_NOT_FOUND';
    case 405:
      return 'METHOD_NOT_ALLOWED';
    case 406:
      return 'NOT_ACCEPTABLE';
    case 409:
      return 'INVALID_STATE_TRANSITION';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE';
    case 429:
      return 'RATE_LIMIT_EXCEEDED';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'UNEXPECTED_RESPONSE';
  }
}

function isProblemCode(value: unknown): value is ProblemCode {
  return typeof value === 'string' && (PROBLEM_CODES as readonly string[]).includes(value);
}

function parseViolations(raw: unknown): readonly ProblemViolation[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(
      (item): item is { field: unknown; message: unknown } =>
        typeof item === 'object' && item !== null,
    )
    .map((item) => ({
      field: typeof item.field === 'string' ? item.field : '',
      message: typeof item.message === 'string' ? item.message : '',
    }))
    .filter((item) => item.field.length > 0 || item.message.length > 0);
}

function parseSuggestedAlternatives(raw: unknown): readonly SuggestedCounter[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).counterId === 'number' &&
        typeof (item as Record<string, unknown>).counterCode === 'string',
    )
    .map((item) => ({
      counterId: item.counterId as number,
      counterCode: item.counterCode as string,
      buildingCode: typeof item.buildingCode === 'string' ? item.buildingCode : '',
      floorNumber: typeof item.floorNumber === 'number' ? item.floorNumber : 1,
      availableBatteries:
        typeof item.availableBatteries === 'number' ? item.availableBatteries : 0,
      availableExtensionCords:
        typeof item.availableExtensionCords === 'number' ? item.availableExtensionCords : 0,
    }));
}

export async function parseApiError(
  response: Response,
  nowMsValue = Date.now(),
): Promise<ApiError> {
  const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'), nowMsValue);
  const rateLimitRemaining = parseRateLimitRemaining(
    response.headers.get('x-ratelimit-remaining'),
  );
  const fallbackCode = mapStatusToDefaultCode(response.status);

  // D10: Never read or expose HTML/text gateway bodies (e.g. 502 Bad Gateway) into Error/detail.
  if (!isJsonContentType(response.headers.get('content-type'))) {
    return new ApiError({
      status: response.status,
      code: response.status >= 500 && response.status !== 503 ? 'UNEXPECTED_RESPONSE' : fallbackCode,
      retryAfterSeconds,
      rateLimitRemaining,
    });
  }

  if (response.headers.get('content-length')?.trim() === '0') {
    return new ApiError({
      status: response.status,
      code: fallbackCode,
      retryAfterSeconds,
      rateLimitRemaining,
    });
  }

  try {
    const payload = (await response.json()) as Record<string, unknown>;
    const code = isProblemCode(payload.code) ? payload.code : fallbackCode;
    const detail = typeof payload.detail === 'string' ? payload.detail : undefined;
    return new ApiError({
      status: response.status,
      code,
      detail,
      violations: parseViolations(payload.violations),
      suggestedAlternatives: parseSuggestedAlternatives(payload.suggestedAlternatives),
      retryAfterSeconds,
      rateLimitRemaining,
    });
  } catch (error) {
    if (
      (error instanceof DOMException && error.name === 'AbortError') ||
      (error instanceof Error && error.name === 'AbortError')
    ) {
      throw error;
    }
    return new ApiError({
      status: response.status,
      code: 'UNEXPECTED_RESPONSE',
      retryAfterSeconds,
      rateLimitRemaining,
    });
  }
}
