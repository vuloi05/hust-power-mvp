import { loadAppConfig } from '../config/env';
import { apiClient, isAbortError, type ApiClient } from './client';
import {
  ApiError,
  PROBLEM_CODES,
  isJsonContentType,
  parseApiError,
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
  AiPendingAction,
  AiRouterStatusResponse,
  AiSseDeltaEvent,
  AiSseMetaEvent,
  AiSseStatusEvent,
  AiUsageAnalyticsResponse,
  AiUsageRange,
} from './types';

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

export function sendAiChat(
  payload: AiChatRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiChatResponse> {
  return client.request<AiChatResponse>('/v1/ai/chat', {
    method: 'POST',
    body: { ...payload, stream: false },
    signal,
  });
}

export function getAiHistory(
  conversationId?: string,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiHistoryResponse> {
  return client.request<AiHistoryResponse>('/v1/ai/history', {
    query: conversationId ? { conversationId } : undefined,
    signal,
  });
}

export function confirmAiAction(
  payload: AiActionConfirmRequest,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<AiActionConfirmResponse> {
  return client.request<AiActionConfirmResponse>('/v1/ai/actions/confirm', {
    method: 'POST',
    body: payload,
    signal,
  });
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
    isRetry: boolean,
    overrideToken?: string,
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
        !isRetry &&
        !options.signal?.aborted &&
        options.refreshAuth
      ) {
        const nextToken = await options.refreshAuth();
        if (options.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (nextToken) {
          return executeStream(true, nextToken);
        }
      }

      if (!options.signal?.aborted && apiError.status === 401) {
        options.onUnauthorized?.('/v1/ai/chat');
      }
      options.onError?.(apiError);
      throw apiError;
    }

    const contentType = response.headers.get('content-type');
    if (isJsonContentType(contentType)) {
      let data: AiChatResponse;
      try {
        data = (await response.json()) as AiChatResponse;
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
            finalResponse = parsedData as AiChatResponse;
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
