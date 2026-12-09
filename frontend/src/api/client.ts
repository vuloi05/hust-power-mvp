import { loadAppConfig } from '../config/env';
import {
  ApiError,
  isJsonContentType,
  parseApiError,
  type AuthRefreshStatus,
} from './problemDetail';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type QueryValue =
  | string
  | number
  | boolean
  | readonly string[]
  | undefined;

export interface ApiRequestOptions {
  readonly method?: HttpMethod;
  readonly query?: Record<string, QueryValue>;
  readonly body?: unknown;
  readonly studentCode?: string | null;
  readonly studentToken?: string;
  readonly staffAuth?: boolean;
  readonly keepalive?: boolean;
  readonly cache?: RequestCache;
  readonly skipAuthRefresh?: boolean;
  readonly signal?: AbortSignal;
}

export interface ApiClientConfig {
  readonly basePath?: string;
  readonly getLanguage?: () => string;
  readonly getAuthToken?: () => string | null;
  readonly getStaffToken?: () => string | null;
  readonly getStudentToken?: () => string | null;
  readonly refreshAuth?: () => Promise<string | null | undefined>;
  readonly onUnauthorized?: (path: string) => void;
  readonly nowMs?: () => number;
  readonly fetchImpl?: typeof fetch;
}

const NON_REFRESHABLE_AUTH_PATHS = new Set<string>([
  '/v1/auth/login',
  '/v1/auth/register',
  '/v1/auth/verify-email',
  '/v1/auth/resend-verification',
  '/v1/auth/session',
  '/v1/auth/refresh',
  '/v1/auth/logout',
  '/v1/auth/providers',
  '/v1/auth/staff-login',
  '/v1/auth/forgot-password',
  '/v1/auth/reset-password',
]);

function cloneApiErrorWithAuth(
  error: ApiError,
  authRefreshStatus: AuthRefreshStatus,
  authUnauthorizedDispatched: boolean,
): ApiError {
  return new ApiError({
    status: error.status,
    code: error.code,
    detail: error.detail,
    violations: error.violations,
    suggestedAlternatives: error.suggestedAlternatives,
    retryAfterSeconds: error.retryAfterSeconds,
    rateLimitRemaining: error.rateLimitRemaining,
    authRefreshStatus,
    authUnauthorizedDispatched,
  });
}

export interface ApiClient {
  request<T>(path: string, options?: ApiRequestOptions): Promise<T>;
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function buildUrl(
  basePath: string,
  path: string,
  query?: Record<string, QueryValue>,
): string {
  const normalizedBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${normalizedBase}${normalizedPath}`;
  if (!query) {
    return url;
  }

  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      const joined = value
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
        .join(',');
      if (joined.length > 0) {
        search.set(key, joined);
      }
      continue;
    }
    if (value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `${url}?${qs}` : url;
}

export function createApiClient(config: ApiClientConfig = {}): ApiClient {
  const basePath = config.basePath ?? loadAppConfig().apiBasePath;
  const fetchFn = config.fetchImpl ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const nowFn = config.nowMs ?? (() => Date.now());
  interface SingleFlightRefreshResult {
    readonly token: string | null;
    readonly dispatchUnauthorizedOnce: (failedPath: string) => boolean;
  }
  let inFlightRefresh: Promise<SingleFlightRefreshResult> | null = null;

  // Per-client single-flight lock prevents parallel 401s from colliding on rotating refresh tokens
  // and ensures a failed refresh batch notifies onUnauthorized at most once.
  async function refreshAuthSingleFlight(): Promise<SingleFlightRefreshResult> {
    const refreshFn = config.refreshAuth;
    if (!refreshFn) {
      return {
        token: null,
        dispatchUnauthorizedOnce: () => false,
      };
    }
    if (inFlightRefresh) {
      return inFlightRefresh;
    }
    const task = (async (): Promise<SingleFlightRefreshResult> => {
      let unauthorizedDispatched = false;
      const dispatchUnauthorizedOnce = (failedPath: string): boolean => {
        if (!config.onUnauthorized) {
          return false;
        }
        if (!unauthorizedDispatched) {
          unauthorizedDispatched = true;
          config.onUnauthorized(failedPath);
        }
        return true;
      };
      try {
        const nextToken = await refreshFn();
        const normalized = nextToken && nextToken.trim().length > 0 ? nextToken : null;
        return { token: normalized, dispatchUnauthorizedOnce };
      } catch {
        return { token: null, dispatchUnauthorizedOnce };
      } finally {
        inFlightRefresh = null;
      }
    })();
    inFlightRefresh = task;
    return task;
  }

  async function executeRequest<T>(
    path: string,
    options: ApiRequestOptions,
    isRetry: boolean,
    overrideToken?: string,
    refreshSucceeded = false,
  ): Promise<T> {
    const method = options.method ?? 'GET';
    const url = buildUrl(basePath, path, options.query);
    const headers = new Headers();
    headers.set('Accept', 'application/json, application/problem+json');
    headers.set('Accept-Language', config.getLanguage?.() ?? 'vi');

    const isFormDataBody = typeof FormData !== 'undefined' && options.body instanceof FormData;
    if (options.body !== undefined && !isFormDataBody) {
      headers.set('Content-Type', 'application/json');
    }

    if (options.staffAuth) {
      const staffToken = overrideToken ?? config.getStaffToken?.() ?? config.getAuthToken?.();
      if (staffToken) {
        headers.set('Authorization', `Bearer ${staffToken}`);
      }
    } else {
      const studentToken =
        options.studentToken ??
        overrideToken ??
        config.getStudentToken?.() ??
        config.getAuthToken?.();
      if (studentToken) {
        headers.set('Authorization', `Bearer ${studentToken}`);
      }
    }

    // D8: Only attach X-Student-Code when a non-empty code is provided (never send blank "").
    const trimmedStudentCode = options.studentCode?.trim();
    if (trimmedStudentCode) {
      headers.set('X-Student-Code', trimmedStudentCode);
    }

    const requestCache = options.cache ?? (method === 'GET' ? 'no-cache' : undefined);
    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers,
        body:
          options.body === undefined
            ? undefined
            : isFormDataBody
              ? (options.body as FormData)
              : JSON.stringify(options.body),
        keepalive: options.keepalive,
        ...(requestCache !== undefined ? { cache: requestCache } : {}),
        signal: options.signal,
        credentials: 'include',
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      throw new ApiError({ status: 0, code: 'NETWORK_ERROR' });
    }

    // D6: Guard 204 No Content first, then check !response.ok before empty Content-Length.
    if (response.status === 204) {
      return undefined as T;
    }

    if (!response.ok) {
      const apiError = await parseApiError(response, nowFn());
      if (apiError.status === 401) {
        const normalizedPath = path.split('?')[0] ?? path;
        const isAiPath = normalizedPath.startsWith('/v1/ai/');
        const isWrongCurrentPassword =
          normalizedPath === '/v1/auth/change-password' &&
          apiError.code === 'CURRENT_PASSWORD_INVALID';
        const canTriggerUnauthorized =
          !isWrongCurrentPassword &&
          (!normalizedPath.startsWith('/v1/auth/') ||
            normalizedPath === '/v1/auth/setup-password');
        const canRefreshAuth =
          !isRetry &&
          !isWrongCurrentPassword &&
          !options.skipAuthRefresh &&
          !NON_REFRESHABLE_AUTH_PATHS.has(normalizedPath) &&
          !options.signal?.aborted &&
          Boolean(config.refreshAuth);

        if (canRefreshAuth) {
          const refreshResult = await refreshAuthSingleFlight();
          if (options.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          if (refreshResult.token) {
            return executeRequest<T>(path, options, true, refreshResult.token, true);
          }
          const shouldDispatchUnauthorized =
            !options.signal?.aborted &&
            canTriggerUnauthorized &&
            refreshResult.dispatchUnauthorizedOnce(path);
          throw cloneApiErrorWithAuth(apiError, 'failed', shouldDispatchUnauthorized);
        }

        if (isAiPath) {
          // On /v1/ai/*, post-refresh 401 means ai-service rejected a freshly minted JWT (secret mismatch); do not log out.
          const status: AuthRefreshStatus = refreshSucceeded ? 'succeeded' : 'skipped';
          throw cloneApiErrorWithAuth(apiError, status, false);
        }

        const shouldDispatchUnauthorized =
          !options.signal?.aborted && canTriggerUnauthorized && Boolean(config.onUnauthorized);
        if (shouldDispatchUnauthorized) {
          config.onUnauthorized?.(path);
        }
        const status: AuthRefreshStatus = refreshSucceeded ? 'succeeded' : 'skipped';
        throw cloneApiErrorWithAuth(apiError, status, shouldDispatchUnauthorized);
      }

      throw apiError;
    }

    if (response.headers.get('content-length')?.trim() === '0') {
      return undefined as T;
    }

    // D10: Reject non-JSON 200 responses (e.g., Nginx SPA HTML fallback) without leaking body/SyntaxError.
    if (!isJsonContentType(response.headers.get('content-type'))) {
      throw new ApiError({
        status: response.status,
        code: 'UNEXPECTED_RESPONSE',
      });
    }

    try {
      return (await response.json()) as T;
    } catch (error) {
      if (isAbortError(error) || options.signal?.aborted) {
        throw isAbortError(error) ? error : new DOMException('Aborted', 'AbortError');
      }
      throw new ApiError({
        status: response.status,
        code: 'UNEXPECTED_RESPONSE',
      });
    }
  }

  return {
    request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
      return executeRequest<T>(path, options, false);
    },
  };
}

export const apiClient = createApiClient();
