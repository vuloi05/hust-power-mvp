import { loadAppConfig } from '../config/env';
import { translateProblemError, type TranslationDictionary } from '../i18n';
import { apiClient, isAbortError, type ApiClient } from './client';
import { getAuthMe } from './endpoints';
import {
  ApiError,
  PROBLEM_CODES,
  isJsonContentType,
  parseApiError,
  type AuthRefreshStatus,
  type ProblemCode,
} from './problemDetail';
import type {
  AiActionConfirmRequest,
  AiActionConfirmResponse,
  AiAdminConfig,
  AiAdminConfigUpdateRequest,
  AiChatRequest,
  AiChatResponse,
  AiHealthResponse,
  AiHistoryResponse,
  AiHoldQrCard,
  AiLink,
  AiLoanTimerCard,
  AiPendingAction,
  AiRichCard,
  AiRouterStatusResponse,
  AiSseDeltaEvent,
  AiSseMetaEvent,
  AiSseStatusEvent,
  AiUsageAnalyticsResponse,
  AiUsageRange,
} from './types';

const SAFE_AI_ORIGIN = 'https://powerlink.local';
const SAFE_AI_ROUTE_PREFIXES = ['/map', '/lending', '/staff', '/admin'] as const;
const AI_DOT_SEGMENT_PATTERN = /(^|\/)\.\.?(\/|$)/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) {
      return true;
    }
  }
  return false;
}

export function isSafeAiLink(to: string): boolean {
  const trimmed = to.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    hasControlChars(trimmed) ||
    /%5c|%00/i.test(trimmed)
  ) {
    return false;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return false;
  }

  if (
    !decoded.startsWith('/') ||
    decoded.startsWith('//') ||
    decoded.includes('\\') ||
    hasControlChars(decoded)
  ) {
    return false;
  }

  // Reject raw, single-encoded (%2e), and double/multi-encoded (%252e) dot-segment traversal.
  const rawPath = trimmed.split(/[?#]/, 1)[0] ?? '';
  const decodedPath = decoded.split(/[?#]/, 1)[0] ?? '';
  if (
    AI_DOT_SEGMENT_PATTERN.test(rawPath) ||
    AI_DOT_SEGMENT_PATTERN.test(decodedPath) ||
    /%2e/i.test(rawPath) ||
    /%2e/i.test(decodedPath)
  ) {
    return false;
  }

  let probePath = decodedPath;
  for (let pass = 0; pass < 2 && /%[0-9a-f]{2}/i.test(probePath); pass += 1) {
    try {
      const next = decodeURIComponent(probePath);
      if (next === probePath) {
        break;
      }
      probePath = next;
    } catch {
      return false;
    }
    if (
      AI_DOT_SEGMENT_PATTERN.test(probePath) ||
      /%2e/i.test(probePath) ||
      probePath.includes('\\')
    ) {
      return false;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, SAFE_AI_ORIGIN);
  } catch {
    return false;
  }

  if (parsed.origin !== SAFE_AI_ORIGIN) {
    return false;
  }

  const normalizedPath = parsed.pathname;
  if (AI_DOT_SEGMENT_PATTERN.test(normalizedPath) || /%2e/i.test(normalizedPath)) {
    return false;
  }

  return SAFE_AI_ROUTE_PREFIXES.some(
    (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`),
  );
}

function readOptionalTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readPositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
    }
  }
  return null;
}

function readNonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
    }
  }
  return null;
}

/**
 * Whitelist card fields exclusively at the client boundary so QR secrets or tokens
 * are never retained or forwarded even if an upstream response injects extra properties.
 */
export function sanitizeAiRichCards(rawCards: unknown): readonly AiRichCard[] {
  if (!Array.isArray(rawCards)) {
    return [];
  }

  const out: AiRichCard[] = [];
  for (const item of rawCards) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    const cardType = typeof obj.type === 'string' ? obj.type.trim().toUpperCase() : '';

    if (cardType === 'HOLD_QR') {
      const holdId = readPositiveInt(obj.holdId);
      if (holdId === null) {
        continue;
      }
      const counterCode = (readOptionalTrimmedString(obj.counterCode) ?? '').toUpperCase();
      const counterName = readOptionalTrimmedString(obj.counterName) ?? counterCode;
      const pickupCode = readOptionalTrimmedString(obj.pickupCode) ?? '';
      const status = (readOptionalTrimmedString(obj.status) ?? 'HELD').toUpperCase();
      const requestedLoanMinutes = readPositiveInt(obj.requestedLoanMinutes);
      const card: AiHoldQrCard = {
        type: 'HOLD_QR',
        holdId,
        pickupCode,
        counterCode,
        counterName,
        status,
        needExtensionCord: Boolean(obj.needExtensionCord),
        ...(requestedLoanMinutes !== null ? { requestedLoanMinutes } : {}),
        heldAt: readOptionalTrimmedString(obj.heldAt),
        expiresAt: readOptionalTrimmedString(obj.expiresAt),
      };
      out.push(card);
      continue;
    }

    if (cardType === 'LOAN_TIMER') {
      const loanId = readPositiveInt(obj.loanId);
      if (loanId === null) {
        continue;
      }
      const counterCode = (readOptionalTrimmedString(obj.counterCode) ?? '').toUpperCase();
      const counterName = readOptionalTrimmedString(obj.counterName) ?? counterCode;
      const status = (readOptionalTrimmedString(obj.status) ?? 'ACTIVE').toUpperCase();
      const batteryChargePercent = readNonNegativeInt(obj.batteryChargePercent);
      const extensionCount = readNonNegativeInt(obj.extensionCount) ?? 0;
      const maxExtensions = readNonNegativeInt(obj.maxExtensions) ?? 2;
      const card: AiLoanTimerCard = {
        type: 'LOAN_TIMER',
        loanId,
        counterCode,
        counterName,
        batterySerial: readOptionalTrimmedString(obj.batterySerial),
        batteryChargePercent,
        hasExtensionCord: Boolean(obj.hasExtensionCord),
        status,
        checkedOutAt: readOptionalTrimmedString(obj.checkedOutAt),
        dueAt: readOptionalTrimmedString(obj.dueAt),
        extensionCount,
        maxExtensions,
      };
      out.push(card);
    }
  }

  return out;
}

function sanitizeAiLinks(rawLinks: unknown): readonly AiLink[] {
  if (!Array.isArray(rawLinks)) {
    return [];
  }
  const out: AiLink[] = [];
  for (const item of rawLinks) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    if (typeof obj.label === 'string' && typeof obj.to === 'string' && isSafeAiLink(obj.to)) {
      out.push({ label: obj.label, to: obj.to.trim() });
    }
  }
  return out;
}

function sanitizeAiChatResponse(response: AiChatResponse): AiChatResponse {
  return {
    ...response,
    links: sanitizeAiLinks(response.links),
    cards: sanitizeAiRichCards(response.cards),
  };
}

function sanitizeAiHistoryResponse(response: AiHistoryResponse): AiHistoryResponse {
  if (!Array.isArray(response.messages)) {
    return response;
  }
  return {
    ...response,
    messages: response.messages.map((msg) => ({
      ...msg,
      links: sanitizeAiLinks(msg.links),
      cards: sanitizeAiRichCards(msg.cards),
    })),
  };
}

function sanitizeAiActionConfirmResponse(
  response: AiActionConfirmResponse,
): AiActionConfirmResponse {
  if (!response || typeof response !== 'object') {
    return response;
  }
  return {
    ...response,
    ...(Array.isArray(response.links) ? { links: sanitizeAiLinks(response.links) } : {}),
    cards: sanitizeAiRichCards(response.cards),
  };
}

export interface StreamAiChatOptions {
  readonly request: AiChatRequest;
  readonly basePath?: string;
  readonly getLanguage?: () => string;
  readonly getAuthToken?: () => string | null;
  readonly refreshAuth?: () => Promise<string | null | undefined>;
  readonly onUnauthorized?: (path: string) => void;
  readonly nowMs?: () => number;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly onMeta?: (meta: AiSseMetaEvent) => void;
  readonly onStatus?: (status: AiSseStatusEvent) => void;
  readonly onDelta?: (delta: AiSseDeltaEvent) => void;
  readonly onAction?: (action: AiPendingAction) => void;
  readonly onDone?: (response: AiChatResponse) => void;
  readonly onError?: (error: ApiError) => void;
}

function isSseContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  const normalized = contentType.toLowerCase().split(';')[0]?.trim() ?? '';
  return normalized === 'text/event-stream';
}

function isKnownProblemCode(value: unknown): value is ProblemCode {
  return typeof value === 'string' && (PROBLEM_CODES as readonly string[]).includes(value);
}

function parseSseProblemError(rawPayload: unknown): ApiError {
  if (typeof rawPayload === 'object' && rawPayload !== null) {
    const obj = rawPayload as Record<string, unknown>;
    const status = typeof obj.status === 'number' ? obj.status : 503;
    const code = isKnownProblemCode(obj.code)
      ? obj.code
      : status === 429
        ? 'RATE_LIMIT_EXCEEDED'
        : status === 401
          ? 'UNAUTHORIZED_STAFF'
          : status === 403
            ? 'FORBIDDEN_STUDENT_SCOPE'
            : 'PROVIDER_UNAVAILABLE';
    const detail = typeof obj.detail === 'string' ? obj.detail : undefined;
    return new ApiError({ status, code, detail });
  }
  return new ApiError({ status: 503, code: 'PROVIDER_UNAVAILABLE' });
}

interface ParsedSseBlock {
  readonly event: string;
  readonly data: string;
}

function parseSseBlock(rawBlock: string): ParsedSseBlock | null {
  const lines = rawBlock.split('\n');
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) {
      continue;
    }
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim() || 'message';
      continue;
    }
    if (line.startsWith('data:')) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  }

  if (dataLines.length === 0) {
    return null;
  }
  return {
    event: eventName,
    data: dataLines.join('\n'),
  };
}

export function getAiHealth(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiHealthResponse> {
  return client.request<AiHealthResponse>('/v1/ai/health', { signal });
}

export async function sendAiChat(
  payload: AiChatRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiChatResponse> {
  const response = await client.request<AiChatResponse>('/v1/ai/chat', {
    method: 'POST',
    body: { ...payload, stream: false },
    signal,
  });
  return sanitizeAiChatResponse(response);
}

export async function getAiHistory(
  conversationId?: string,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiHistoryResponse> {
  const response = await client.request<AiHistoryResponse>('/v1/ai/history', {
    query: conversationId ? { conversationId } : undefined,
    signal,
  });
  return sanitizeAiHistoryResponse(response);
}

export async function confirmAiAction(
  payload: AiActionConfirmRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiActionConfirmResponse> {
  const response = await client.request<AiActionConfirmResponse>('/v1/ai/actions/confirm', {
    method: 'POST',
    body: payload,
    signal,
  });
  return sanitizeAiActionConfirmResponse(response);
}

export function getAiAdminConfig(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiAdminConfig> {
  return client.request<AiAdminConfig>('/v1/ai/admin/config', {
    staffAuth: true,
    signal,
  });
}

export function updateAiAdminConfig(
  payload: AiAdminConfigUpdateRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiAdminConfig> {
  return client.request<AiAdminConfig>('/v1/ai/admin/config', {
    method: 'PUT',
    body: payload,
    staffAuth: true,
    signal,
  });
}

export function getAiRouterStatus(
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiRouterStatusResponse> {
  return client.request<AiRouterStatusResponse>('/v1/ai/admin/router-status', {
    staffAuth: true,
    signal,
  });
}

export function getAiUsageAnalytics(
  range: AiUsageRange = '24h',
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiUsageAnalyticsResponse> {
  return client.request<AiUsageAnalyticsResponse>('/v1/ai/admin/usage', {
    query: { range },
    staffAuth: true,
    signal,
  });
}

export interface AiErrorResolution {
  readonly message: string;
  readonly kind: 'secret-mismatch' | 'unauthorized' | 'generic';
}

export function isAiAuthSecret503(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    Number((error as { status: unknown }).status) === 503 &&
    'detail' in error &&
    typeof (error as { detail?: unknown }).detail === 'string' &&
    (error as { detail: string }).detail.includes('HUST_POWER_AUTH_SECRET')
  );
}

function extractErrorStatus(error: unknown): number | null {
  if (error instanceof ApiError) {
    return error.status;
  }
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const parsed = Number((error as { status: unknown }).status);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function cloneAiStreamAuthError(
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

export async function resolveAiRequestError(params: {
  readonly error: unknown;
  readonly apiClient: ApiClient;
  readonly t: TranslationDictionary;
  readonly signal?: AbortSignal;
  readonly onUnauthorized?: () => void;
}): Promise<AiErrorResolution> {
  const { error, apiClient: client, t, signal, onUnauthorized } = params;

  if (isAiAuthSecret503(error)) {
    return {
      kind: 'secret-mismatch',
      message: t.ai.authSecretMismatchDiagnostic,
    };
  }

  const status = extractErrorStatus(error);
  if (status === 401) {
    if (error instanceof ApiError && error.authRefreshStatus === 'failed') {
      if (!error.authUnauthorizedDispatched) {
        onUnauthorized?.();
      }
      return {
        kind: 'unauthorized',
        message: translateProblemError(t, error),
      };
    }

    if (error instanceof ApiError && error.authRefreshStatus === 'succeeded') {
      return {
        kind: 'secret-mismatch',
        message: t.ai.authSecretMismatchDiagnostic,
      };
    }

    try {
      await getAuthMe(client, signal);
      return {
        kind: 'secret-mismatch',
        message: t.ai.authSecretMismatchDiagnostic,
      };
    } catch (meError) {
      if (isAbortError(meError) || signal?.aborted) {
        return {
          kind: 'generic',
          message: translateProblemError(t, error),
        };
      }
      const meStatus = extractErrorStatus(meError);
      if (meStatus === 401) {
        if (!(meError instanceof ApiError && meError.authUnauthorizedDispatched)) {
          onUnauthorized?.();
        }
        return {
          kind: 'unauthorized',
          message: translateProblemError(t, meError),
        };
      }
      return {
        kind: 'generic',
        message: translateProblemError(t, error),
      };
    }
  }

  return {
    kind: 'generic',
    message: translateProblemError(t, error),
  };
}

export async function streamAiChat(
  options: StreamAiChatOptions,
): Promise<AiChatResponse | null> {
  const basePath = options.basePath ?? loadAppConfig().apiBasePath;
  const normalizedBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
  const url = `${normalizedBase}/v1/ai/chat`;
  const fetchFn =
    options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const nowFn = options.nowMs ?? (() => Date.now());

  async function executeStream(
    retried: boolean,
    overrideToken?: string,
    refreshSucceeded = false,
  ): Promise<AiChatResponse | null> {
    const headers = new Headers();
    headers.set('Accept', 'text/event-stream, application/json, application/problem+json');
    headers.set('Accept-Language', options.getLanguage?.() ?? 'vi');
    headers.set('Content-Type', 'application/json');

    const token = overrideToken ?? options.getAuthToken?.();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...options.request, stream: true }),
        signal: options.signal,
        credentials: 'include',
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      const netErr = new ApiError({ status: 0, code: 'NETWORK_ERROR' });
      options.onError?.(netErr);
      throw netErr;
    }

    if (!response.ok) {
      const apiError = await parseApiError(response, nowFn());
      if (
        apiError.status === 401 &&
        !retried &&
        !options.signal?.aborted &&
        options.refreshAuth
      ) {
        let freshToken: string | null | undefined;
        try {
          freshToken = await options.refreshAuth();
        } catch {
          freshToken = null;
        }
        if (options.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const normalizedFresh = freshToken?.trim();
        if (normalizedFresh) {
          return executeStream(true, normalizedFresh, true);
        }
        const dispatched = Boolean(options.onUnauthorized);
        if (dispatched) {
          options.onUnauthorized?.('/v1/ai/chat');
        }
        const failedError = cloneAiStreamAuthError(apiError, 'failed', dispatched);
        options.onError?.(failedError);
        throw failedError;
      }

      const finalError =
        apiError.status === 401
          ? cloneAiStreamAuthError(apiError, refreshSucceeded ? 'succeeded' : 'skipped', false)
          : apiError;
      options.onError?.(finalError);
      throw finalError;
    }

    const contentType = response.headers.get('content-type');
    if (isJsonContentType(contentType)) {
      let data: AiChatResponse;
      try {
        data = sanitizeAiChatResponse((await response.json()) as AiChatResponse);
      } catch (error) {
        if (isAbortError(error) || options.signal?.aborted) {
          throw isAbortError(error) ? error : new DOMException('Aborted', 'AbortError');
        }
        const parseErr = new ApiError({ status: response.status, code: 'UNEXPECTED_RESPONSE' });
        options.onError?.(parseErr);
        throw parseErr;
      }
      options.onMeta?.({ conversationId: data.conversationId, role: data.role });
      if (data.pendingAction) {
        options.onAction?.(data.pendingAction);
      }
      options.onDone?.(data);
      return data;
    }

    if (!isSseContentType(contentType)) {
      const unexpected = new ApiError({ status: response.status, code: 'UNEXPECTED_RESPONSE' });
      options.onError?.(unexpected);
      throw unexpected;
    }

    let finalResponse: AiChatResponse | null = null;
    let buffer = '';

    const handleParsedBlock = (block: ParsedSseBlock) => {
      let parsedData: unknown;
      try {
        parsedData = JSON.parse(block.data);
      } catch {
        return;
      }

      switch (block.event) {
        case 'meta':
          if (typeof parsedData === 'object' && parsedData !== null) {
            options.onMeta?.(parsedData as AiSseMetaEvent);
          }
          break;
        case 'status':
          if (typeof parsedData === 'object' && parsedData !== null) {
            options.onStatus?.(parsedData as AiSseStatusEvent);
          }
          break;
        case 'delta':
          if (typeof parsedData === 'object' && parsedData !== null) {
            options.onDelta?.(parsedData as AiSseDeltaEvent);
          }
          break;
        case 'action':
          if (typeof parsedData === 'object' && parsedData !== null) {
            options.onAction?.(parsedData as AiPendingAction);
          }
          break;
        case 'done':
          if (typeof parsedData === 'object' && parsedData !== null) {
            finalResponse = sanitizeAiChatResponse(parsedData as AiChatResponse);
            options.onDone?.(finalResponse);
          }
          break;
        case 'error': {
          const sseError = parseSseProblemError(parsedData);
          options.onError?.(sseError);
          throw sseError;
        }
        default:
          break;
      }
    };

    const processBuffer = (flushAll: boolean) => {
      buffer = buffer.replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const rawBlock = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseSseBlock(rawBlock);
        if (parsed) {
          handleParsedBlock(parsed);
        }
        boundary = buffer.indexOf('\n\n');
      }
      if (flushAll && buffer.trim().length > 0) {
        const parsed = parseSseBlock(buffer);
        buffer = '';
        if (parsed) {
          handleParsedBlock(parsed);
        }
      }
    };

    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            buffer += decoder.decode();
            processBuffer(true);
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          processBuffer(false);
        }
      } catch (error) {
        if (isAbortError(error) || error instanceof ApiError) {
          throw error;
        }
        const streamErr = new ApiError({ status: 0, code: 'NETWORK_ERROR' });
        options.onError?.(streamErr);
        throw streamErr;
      } finally {
        reader.releaseLock();
      }
    } else {
      buffer = await response.text();
      processBuffer(true);
    }

    return finalResponse;
  }

  return executeStream(false);
}
