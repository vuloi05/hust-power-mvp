import { loadAppConfig } from '../config/env';
import { ApiError, isJsonContentType, parseApiError } from './problemDetail';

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
  '/v1/auth/google',
  '/v1/auth/refresh',
  '/v1/auth/logout',
  '/v1/auth/me',
  '/v1/auth/providers',
  '/v1/auth/staff-login',
  '/v1/auth/student-session',
  '/v1/auth/forgot-password',
  '/v1/auth/reset-password',
]);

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

  async function executeRequest<T>(
    path: string,
    options: ApiRequestOptions,
    isRetry: boolean,
    overrideToken?: string,
  ): Promise<T> {
    const method = options.method ?? 'GET';
    const url = buildUrl(basePath, path, options.query);
    const headers = new Headers();
    headers.set('Accept', 'application/json, application/problem+json');
    headers.set('Accept-Language', config.getLanguage?.() ?? 'vi');

    if (options.body !== undefined) {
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

    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        keepalive: options.keepalive,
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
      if (
        apiError.status === 401 &&
        !isRetry &&
        !NON_REFRESHABLE_AUTH_PATHS.has(path) &&
        !options.signal?.aborted &&
        config.refreshAuth
      ) {
        const nextToken = await config.refreshAuth();
        if (options.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (nextToken) {
          return executeRequest<T>(path, options, true, nextToken);
        }
      }

      if (
        !options.signal?.aborted &&
        apiError.status === 401 &&
        (!path.startsWith('/v1/auth/') || path === '/v1/auth/setup-password')
      ) {
        config.onUnauthorized?.(path);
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
