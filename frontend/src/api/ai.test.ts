import { describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';
import {
  confirmAiAction,
  createApiClient,
  getAiAdminConfig,
  getAiHealth,
  getAiHistory,
  getAiRouterStatus,
  getAiUsageAnalytics,
  isAiAuthSecret503,
  resolveAiRequestError,
  sanitizeAiRichCards,
  sendAiChat,
  streamAiChat,
  updateAiAdminConfig,
} from './index';
import { ApiError } from './problemDetail';
import type { AiChatResponse } from './types';

function sseStreamFromChunks(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('AI Service API client', () => {
  it('streams SSE meta, status, delta (CRLF + multiline), action, and done events sequentially', async () => {
    const donePayload: AiChatResponse = {
      conversationId: 'conv-101',
      role: 'ROLE_STUDENT',
      reply: 'Line 1\nLine 2',
      toolsUsed: ['search_available_rooms'],
      pendingAction: {
        actionId: 'act-1',
        tool: 'create_quick_hold',
        summary: 'Hold 100W battery at D9-T1',
        params: { counterId: 1 },
        status: 'PENDING',
      },
      stateChanged: ['lending'],
      links: [{ label: 'Open Lending', to: '/lending' }],
      usage: {
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        promptTokens: 120,
        completionTokens: 45,
        totalTokens: 165,
        latencyMs: 320,
      },
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        sseStreamFromChunks([
          'event: meta\r\ndata: {"conversationId":"conv-101","role":"ROLE_STUDENT"}\r\n\r\n',
          'event: status\r\ndata: {"step":1,"tool":"search_available_rooms","label":"Checking D9"}\r\n\r\n',
          'event: delta\r\ndata: {"text":"Line 1"}\r\n\r\n',
          'event: action\r\ndata: {"actionId":"act-1","tool":"create_quick_hold","summary":"Hold 100W battery at D9-T1","params":{"counterId":1},"status":"PENDING"}\r\n\r\n',
          `event: done\r\ndata: ${JSON.stringify(donePayload)}\r\n\r\n`,
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        },
      ),
    );

    const events: string[] = [];
    const result = await streamAiChat({
      request: { message: 'Check D9 outlets', language: 'en', stream: true },
      basePath: '/api',
      getLanguage: () => 'en',
      getAuthToken: () => 'jwt-student',
      fetchImpl: fetchMock,
      onMeta: (m) => events.push(`meta:${m.conversationId}`),
      onStatus: (s) => events.push(`status:${s.tool}`),
      onDelta: (d) => events.push(`delta:${d.text}`),
      onAction: (a) => events.push(`action:${a.actionId}`),
      onDone: (r) => events.push(`done:${r.usage.totalTokens}`),
    });

    expect(result?.conversationId).toBe('conv-101');
    expect(events).toEqual([
      'meta:conv-101',
      'status:search_available_rooms',
      'delta:Line 1',
      'action:act-1',
      'done:165',
    ]);

    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe('/api/v1/ai/chat');
    expect(init?.credentials).toBe('include');
    expect((init?.headers as Headers).get('Authorization')).toBe('Bearer jwt-student');
  });

  it('handles JSON fallback response when stream=true returns application/json', async () => {
    const payload: AiChatResponse = {
      conversationId: 'conv-json',
      role: 'ANONYMOUS',
      reply: 'D9-306 has 4 free ports.',
      toolsUsed: [],
      pendingAction: null,
      stateChanged: [],
      links: [],
      usage: {
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        promptTokens: 50,
        completionTokens: 20,
        totalTokens: 70,
        latencyMs: 110,
      },
    };

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    let doneCalled = false;
    const res = await streamAiChat({
      request: { message: 'D9 free outlets?' },
      fetchImpl: fetchMock,
      onDone: () => {
        doneCalled = true;
      },
    });

    expect(doneCalled).toBe(true);
    expect(res?.reply).toBe('D9-306 has 4 free ports.');
  });

  it('surfaces SSE error event as typed ApiError (PROVIDER_UNAVAILABLE / FORBIDDEN_GUEST_CHAT)', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        sseStreamFromChunks([
          'event: error\ndata: {"status":503,"code":"PROVIDER_UNAVAILABLE","detail":"All providers busy"}\n\n',
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        },
      ),
    );

    await expect(
      streamAiChat({
        request: { message: 'Hello' },
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 503,
      code: 'PROVIDER_UNAVAILABLE',
    });
  });

  it('Item 1: refreshes once and retries streamAiChat on 401 before onError, and never refreshes on 403', async () => {
    const refreshAuth = vi.fn(async () => 'fresh-token');
    const onUnauthorized = vi.fn();
    const onError = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          sseStreamFromChunks([
            'event: meta\ndata: {"conversationId":"conv-refreshed","role":"ROLE_STUDENT"}\n\n',
            'event: done\ndata: {"conversationId":"conv-refreshed","role":"ROLE_STUDENT","reply":"Refreshed stream OK","toolsUsed":[],"pendingAction":null,"stateChanged":[],"links":[],"usage":{"provider":"groq","model":"openai/gpt-oss-120b","promptTokens":10,"completionTokens":5,"totalTokens":15,"latencyMs":50}}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 403, code: 'FORBIDDEN_GUEST_CHAT' }), {
          status: 403,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
      );

    const res = await streamAiChat({
      request: { message: '401 test' },
      getAuthToken: () => 'expired-token',
      refreshAuth,
      onUnauthorized,
      onError,
      fetchImpl: fetchMock,
    });

    expect(res?.reply).toBe('Refreshed stream OK');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect((fetchMock.mock.calls[1]?.[1]?.headers as Headers).get('Authorization')).toBe(
      'Bearer fresh-token',
    );

    try {
      await streamAiChat({
        request: { message: 'Guest disabled' },
        refreshAuth,
        onUnauthorized,
        fetchImpl: fetchMock,
      });
      expect.unreachable('Expected ApiError');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe('FORBIDDEN_GUEST_CHAT');
    }
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('calls all JSON REST AI endpoints with proper paths, queries, and staffAuth tokens', async () => {
    const calls: Array<{ url: string; method: string; auth: string | null }> = [];
    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        const headers = new Headers(init?.headers);
        calls.push({
          url,
          method: init?.method ?? 'GET',
          auth: headers.get('Authorization'),
        });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    await getAiHealth(client);
    await getAiHistory('conv-9', client);
    await confirmAiAction({ actionId: 'act-9', conversationId: 'conv-9' }, client);
    await getAiAdminConfig(client);
    await updateAiAdminConfig({ temperature: 0.3 }, client);
    await getAiRouterStatus(client);
    await getAiUsageAnalytics('7d', client);

    expect(calls).toEqual([
      { url: '/api/v1/ai/health', method: 'GET', auth: null },
      { url: '/api/v1/ai/history?conversationId=conv-9', method: 'GET', auth: null },
      { url: '/api/v1/ai/actions/confirm', method: 'POST', auth: null },
      { url: '/api/v1/ai/admin/config', method: 'GET', auth: 'Bearer admin-jwt' },
      { url: '/api/v1/ai/admin/config', method: 'PUT', auth: 'Bearer admin-jwt' },
      { url: '/api/v1/ai/admin/router-status', method: 'GET', auth: 'Bearer admin-jwt' },
      { url: '/api/v1/ai/admin/usage?range=7d', method: 'GET', auth: 'Bearer admin-jwt' },
    ]);
  });

  it('throws AbortError and skips onUnauthorized/onError when aborted during fetch or JSON parse', async () => {
    const controller = new AbortController();
    const onUnauthorized = vi.fn();
    const onError = vi.fn();

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => {
        controller.abort();
        throw new DOMException('Aborted', 'AbortError');
      })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: () => Promise.reject(new DOMException('Aborted', 'AbortError')),
      } as unknown as Response);

    await expect(
      streamAiChat({
        request: { message: 'Abort during fetch' },
        signal: controller.signal,
        onUnauthorized,
        onError,
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    await expect(
      streamAiChat({
        request: { message: 'Abort during json parse' },
        onUnauthorized,
        onError,
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(onError).not.toHaveBeenCalled();
  });

  it('Item 1: streamAiChat handles post-refresh 401 secret mismatch without logout, failed refresh with single logout, and 503 detail', async () => {
    const onUnauthorized = vi.fn();
    const refreshAuth = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce('fresh-jwt')
      .mockResolvedValueOnce(null);
    const onError = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      // Case A: initial 401 -> refresh succeeds -> retry STILL 401 -> authRefreshStatus: 'succeeded', no logout
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'AI HMAC mismatch' }),
          { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'AI HMAC mismatch' }),
          { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      )
      // Case B: initial 401 -> refresh returns null -> authRefreshStatus: 'failed', onUnauthorized once
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'Token expired' }),
          { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      )
      // Case C: 503 HUST_POWER_AUTH_SECRET
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            detail: 'HUST_POWER_AUTH_SECRET is not configured',
          }),
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      );

    await expect(
      streamAiChat({
        request: { message: 'Where is D9?' },
        getAuthToken: () => 'valid-user-jwt',
        refreshAuth,
        onUnauthorized,
        onError,
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      status: 401,
      authRefreshStatus: 'succeeded',
      authUnauthorizedDispatched: false,
    });
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);

    await expect(
      streamAiChat({
        request: { message: 'Expired session' },
        getAuthToken: () => 'expired-user-jwt',
        refreshAuth,
        onUnauthorized,
        onError,
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      status: 401,
      authRefreshStatus: 'failed',
      authUnauthorizedDispatched: true,
    });
    expect(refreshAuth).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(2);

    await expect(
      streamAiChat({
        request: { message: 'Check secret 503' },
        getAuthToken: () => 'valid-user-jwt',
        refreshAuth,
        onUnauthorized,
        onError,
        fetchImpl: fetchMock,
      }),
    ).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      detail: 'HUST_POWER_AUTH_SECRET is not configured',
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('Item 1: resolveAiRequestError and isAiAuthSecret503 handle 503, failed-refresh 401, succeeded-refresh 401, and fallback /v1/auth/me probe', async () => {
    expect(
      isAiAuthSecret503(
        new ApiError({
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
          detail: 'HUST_POWER_AUTH_SECRET missing',
        }),
      ),
    ).toBe(true);
    expect(isAiAuthSecret503(new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE' }))).toBe(
      false,
    );

    const onUnauthorized = vi.fn();
    let meStatus = 200;
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return meStatus === 200
            ? new Response(JSON.stringify({ user: { id: 1, username: 'u', role: 'STUDENT' } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
              })
            : new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
                status: 401,
                headers: { 'Content-Type': 'application/problem+json' },
              });
        }
        return new Response(null, { status: 404 });
      },
    });

    // 1. 503 secret mismatch -> secret-mismatch, no logout
    const res503 = await resolveAiRequestError({
      error: new ApiError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        detail: 'HUST_POWER_AUTH_SECRET missing',
      }),
      apiClient: client,
      t: en,
      onUnauthorized,
    });
    expect(res503).toEqual({
      kind: 'secret-mismatch',
      message: en.ai.authSecretMismatchDiagnostic,
    });
    expect(onUnauthorized).not.toHaveBeenCalled();

    // 2. 401 authRefreshStatus === 'failed' & already dispatched -> unauthorized, NEVER secret mismatch, no duplicate logout
    const resFailedDispatched = await resolveAiRequestError({
      error: new ApiError({
        status: 401,
        code: 'UNAUTHORIZED_STAFF',
        authRefreshStatus: 'failed',
        authUnauthorizedDispatched: true,
      }),
      apiClient: client,
      t: en,
      onUnauthorized,
    });
    expect(resFailedDispatched.kind).toBe('unauthorized');
    expect(resFailedDispatched.message).not.toContain('HUST_POWER_AUTH_SECRET');
    expect(onUnauthorized).not.toHaveBeenCalled();

    // 3. 401 authRefreshStatus === 'failed' & NOT dispatched -> calls onUnauthorized once
    const resFailedNotDispatched = await resolveAiRequestError({
      error: new ApiError({
        status: 401,
        code: 'UNAUTHORIZED_STAFF',
        authRefreshStatus: 'failed',
        authUnauthorizedDispatched: false,
      }),
      apiClient: client,
      t: en,
      onUnauthorized,
    });
    expect(resFailedNotDispatched.kind).toBe('unauthorized');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    // 4. 401 authRefreshStatus === 'succeeded' -> secret-mismatch, NO logout
    const resSucceeded = await resolveAiRequestError({
      error: new ApiError({
        status: 401,
        code: 'UNAUTHORIZED_STAFF',
        authRefreshStatus: 'succeeded',
      }),
      apiClient: client,
      t: en,
      onUnauthorized,
    });
    expect(resSucceeded).toEqual({
      kind: 'secret-mismatch',
      message: en.ai.authSecretMismatchDiagnostic,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    // 5. Fallback 401 (no authRefreshStatus) -> probes /v1/auth/me (200 -> secret-mismatch; 401 -> unauthorized + logout once)
    meStatus = 200;
    const resFallback200 = await resolveAiRequestError({
      error: new ApiError({ status: 401, code: 'UNAUTHORIZED_STAFF' }),
      apiClient: client,
      t: en,
      onUnauthorized,
    });
    expect(resFallback200).toEqual({
      kind: 'secret-mismatch',
      message: en.ai.authSecretMismatchDiagnostic,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    meStatus = 401;
    const resFallback401 = await resolveAiRequestError({
      error: new ApiError({ status: 401, code: 'UNAUTHORIZED_STAFF' }),
      apiClient: client,
      t: en,
      onUnauthorized,
    });
    expect(resFallback401.kind).toBe('unauthorized');
    expect(resFallback401.message).not.toContain('HUST_POWER_AUTH_SECRET');
    expect(onUnauthorized).toHaveBeenCalledTimes(2);
  });

  it('T6 security: sanitizeAiRichCards strips injected QR secrets/tokens across sendAiChat, SSE done, getAiHistory, and confirmAiAction', async () => {
    const poisonedCards = [
      {
        type: 'HOLD_QR',
        holdId: 77,
        pickupCode: 'PL-0077',
        counterCode: 'd9-t1',
        counterName: 'D9 Floor 1 Counter',
        status: 'held',
        needExtensionCord: true,
        requestedLoanMinutes: 120,
        heldAt: '2026-12-10T08:00:00Z',
        expiresAt: '2026-12-10T08:05:00Z',
        qrPayload: 'powerlink://hold/PL-0077/SECRET_SHOULD_STRIP',
        qr_payload: 'powerlink://hold/PL-0077/SECRET_SHOULD_STRIP',
        hmac: 'deadbeef',
        token: 'jwt-secret',
        secret: 's3cr3t',
        rawToken: 'raw-secret',
      },
      {
        type: 'LOAN_TIMER',
        loanId: 88,
        counterCode: 'tqb-t3',
        counterName: 'TQB Floor 3 Counter',
        batterySerial: 'PB-100W-08',
        batteryChargePercent: 95,
        hasExtensionCord: false,
        status: 'active',
        checkedOutAt: '2026-12-10T08:00:00Z',
        dueAt: '2026-12-10T10:00:00Z',
        extensionCount: 0,
        maxExtensions: 2,
        accessToken: 'should-strip',
      },
      { type: 'HOLD_QR', holdId: 0, pickupCode: 'INVALID' },
      { type: 'UNKNOWN_CARD', holdId: 12 },
    ];

    const directCards = sanitizeAiRichCards(poisonedCards);
    expect(directCards).toHaveLength(2);
    expect(directCards[0]).toEqual({
      type: 'HOLD_QR',
      holdId: 77,
      pickupCode: 'PL-0077',
      counterCode: 'D9-T1',
      counterName: 'D9 Floor 1 Counter',
      status: 'HELD',
      needExtensionCord: true,
      requestedLoanMinutes: 120,
      heldAt: '2026-12-10T08:00:00Z',
      expiresAt: '2026-12-10T08:05:00Z',
    });
    expect(JSON.stringify(directCards)).not.toMatch(
      /qrPayload|qr_payload|SECRET_SHOULD_STRIP|deadbeef|jwt-secret|s3cr3t|raw-secret|should-strip/,
    );

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/v1/ai/chat')) {
          return new Response(
            JSON.stringify({
              conversationId: 'c1',
              role: 'ROLE_STUDENT',
              reply: 'Hold ready.',
              toolsUsed: ['create_hold_5m'],
              pendingAction: null,
              stateChanged: [],
              links: [
                { label: 'Lending', to: '/lending' },
                { label: 'Bad', to: '//evil.com' },
              ],
              cards: poisonedCards,
              usage: {
                provider: 'mock',
                model: 'mock',
                promptTokens: 1,
                completionTokens: 1,
                totalTokens: 2,
                latencyMs: 1,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/v1/ai/history')) {
          return new Response(
            JSON.stringify({
              conversationId: 'c1',
              conversations: [],
              messages: [
                {
                  id: 1,
                  role: 'assistant',
                  content: 'History hold.',
                  links: [{ label: 'Bad', to: 'https://evil.com' }],
                  cards: poisonedCards,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            executed: true,
            tool: 'create_hold_5m',
            result: { holdId: 77 },
            message: 'Confirmed.',
            stateChanged: ['lending'],
            links: [{ label: 'Open Lending', to: '/lending' }],
            cards: [poisonedCards[0]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const chatRes = await sendAiChat({ message: 'hold' }, client);
    expect(chatRes.cards).toHaveLength(2);
    expect(chatRes.links).toEqual([{ label: 'Lending', to: '/lending' }]);
    expect('qrPayload' in (chatRes.cards?.[0] ?? {})).toBe(false);

    const histRes = await getAiHistory('c1', client);
    expect(histRes.messages[0]?.cards).toHaveLength(2);
    expect(histRes.messages[0]?.links).toEqual([]);
    expect('qrPayload' in (histRes.messages[0]?.cards?.[0] ?? {})).toBe(false);

    const confirmRes = await confirmAiAction({ actionId: 'a1' }, client);
    expect(confirmRes.cards).toHaveLength(1);
    expect('qrPayload' in (confirmRes.cards?.[0] ?? {})).toBe(false);

    const sseRes = await streamAiChat({
      request: { message: 'stream' },
      fetchImpl: async () =>
        new Response(
          sseStreamFromChunks([
            `event: done\ndata: ${JSON.stringify({
              conversationId: 'c2',
              role: 'ROLE_STUDENT',
              reply: 'Done.',
              toolsUsed: [],
              pendingAction: null,
              stateChanged: [],
              links: [{ label: 'Evil', to: '//evil.com' }],
              cards: poisonedCards,
              usage: {
                provider: 'mock',
                model: 'mock',
                promptTokens: 1,
                completionTokens: 1,
                totalTokens: 2,
                latencyMs: 1,
              },
            })}\n\n`,
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
    });
    expect(sseRes?.cards).toHaveLength(2);
    expect(sseRes?.links).toEqual([]);
    expect('qrPayload' in (sseRes?.cards?.[0] ?? {})).toBe(false);
  });
});
