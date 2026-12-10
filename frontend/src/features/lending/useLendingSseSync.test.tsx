import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LendingSseEvent } from '../../api/types';
import { useLendingSseSync } from './useLendingSseSync';

function createControlledSseStream() {
  const encoder = new TextEncoder();
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
    },
  });

  return {
    stream,
    push(chunk: string) {
      controllerRef?.enqueue(encoder.encode(chunk));
    },
    close() {
      try {
        controllerRef?.close();
      } catch {
        // Ignore if stream was already closed or cancelled.
      }
    },
  };
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

async function flushMicrotasks(rounds = 4) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setDocumentHidden(false);
});

describe('useLendingSseSync', () => {
  it('does not open SSE connection when disabled', () => {
    const fetchMock = vi.fn<typeof fetch>();
    const onEvent = vi.fn();
    const onResync = vi.fn();

    const { result } = renderHook(() =>
      useLendingSseSync({
        enabled: false,
        sessionKey: 'anon',
        getAuthToken: () => null,
        onEvent,
        onResync,
        fetchImpl: fetchMock,
      }),
    );

    expect(result.current.isConnected).toBe(false);
    expect(result.current.isSuperseded).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('connects with credentials include + optional Bearer, ignores heartbeats, parses lending-updated events, and cleans up on unmount', async () => {
    const controlled = createControlledSseStream();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(controlled.stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );
    const received: LendingSseEvent[] = [];
    const onResync = vi.fn();

    const { result, unmount } = renderHook(() =>
      useLendingSseSync({
        enabled: true,
        sessionKey: 'student-1',
        getAuthToken: () => 'jwt-token-123',
        getLanguage: () => 'vi',
        onEvent: (evt) => received.push(evt),
        onResync,
        fetchImpl: fetchMock,
      }),
    );

    await act(async () => {
      await flushMicrotasks();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/me/lending/events');
    expect(init?.credentials).toBe('include');
    const headers = init?.headers as Headers;
    expect(headers.get('Accept')).toBe('text/event-stream');
    expect(headers.get('Authorization')).toBe('Bearer jwt-token-123');
    expect(result.current.isConnected).toBe(true);
    expect(result.current.isSuperseded).toBe(false);

    await act(async () => {
      controlled.push(': connected\n\n: heartbeat\n\n');
      controlled.push(
        'id: 42\nevent: lending-updated\ndata: {"eventType":"LOAN_CHECKED_OUT","studentCode":"20225678","holdId":11,"loanId":77,"counterCode":"D9-T1","batterySerial":"PL-D9-01","occurredAt":"2026-12-08T10:00:00Z"}\n\n',
      );
      await flushMicrotasks();
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      id: '42',
      eventType: 'LOAN_CHECKED_OUT',
      studentCode: '20225678',
      holdId: 11,
      loanId: 77,
      counterCode: 'D9-T1',
      batterySerial: 'PL-D9-01',
    });

    const signal = init?.signal as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
    controlled.close();
  });

  it('activates 15s slow-polling fallback on disconnect, reconnects with Last-Event-ID, and resyncs on reconnect + visibilitychange', async () => {
    vi.useFakeTimers();

    const firstStream = createControlledSseStream();
    const secondStream = createControlledSseStream();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(firstStream.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(secondStream.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );
    const onEvent = vi.fn();
    const onResync = vi.fn();

    const { result, unmount } = renderHook(() =>
      useLendingSseSync({
        enabled: true,
        sessionKey: 'cookie-only',
        getAuthToken: () => null,
        onEvent,
        onResync,
        fetchImpl: fetchMock,
        randomFn: () => 1,
      }),
    );

    await act(async () => {
      await flushMicrotasks();
    });
    expect(result.current.isConnected).toBe(true);

    await act(async () => {
      firstStream.push(
        'id: 7\nevent: lending-updated\ndata: {"eventType":"HOLD_CANCELLED","studentCode":"20225678","holdId":15,"loanId":null,"counterCode":"D9-T1","batterySerial":null,"occurredAt":"2026-12-08T10:01:00Z"}\n\n',
      );
      firstStream.close();
      await flushMicrotasks();
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(result.current.isConnected).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      await flushMicrotasks();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(secondHeaders.get('Authorization')).toBeNull();
    expect(secondHeaders.get('Last-Event-ID')).toBe('7');
    expect(result.current.isConnected).toBe(true);
    expect(onResync).toHaveBeenCalledTimes(1);

    await act(async () => {
      setDocumentHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
      await flushMicrotasks(2);
    });
    expect(onResync).toHaveBeenCalledTimes(2);

    unmount();
    secondStream.close();
  });

  it('polls every 15s while disconnected and stops polling once unmounted', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('network down'));
    const onResync = vi.fn();

    const { result, unmount } = renderHook(() =>
      useLendingSseSync({
        enabled: true,
        sessionKey: 'offline-user',
        getAuthToken: () => null,
        onEvent: vi.fn(),
        onResync,
        fetchImpl: fetchMock,
      }),
    );

    await act(async () => {
      await flushMicrotasks();
    });
    expect(result.current.isConnected).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(onResync).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it('stops 4-tab eviction ping-pong reconnect loop when oldest tab receives superseded frame', async () => {
    vi.useFakeTimers();

    const MAX_EMITTERS = 3;
    let emitterSeq = 0;
    const activeEmitters: Array<{
      id: number;
      tabIndex: number;
      stream: ReturnType<typeof createControlledSseStream>;
    }> = [];
    const fetchCallsPerTab = [0, 0, 0, 0];

    const makeTabFetch = (tabIndex: number): typeof fetch =>
      vi.fn<typeof fetch>().mockImplementation(async () => {
        fetchCallsPerTab[tabIndex]! += 1;
        const stream = createControlledSseStream();
        activeEmitters.push({ id: ++emitterSeq, tabIndex, stream });
        while (activeEmitters.length > MAX_EMITTERS) {
          const evicted = activeEmitters.shift()!;
          evicted.stream.push(
            `id: ${emitterSeq}\nevent: superseded\ndata: {"eventType":"SUPERSEDED","studentCode":"20291004","holdId":null,"loanId":null,"counterCode":null,"batterySerial":null,"occurredAt":"2026-12-09T14:00:00Z"}\n\n`,
          );
          evicted.stream.close();
        }
        return new Response(stream.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      });

    const onEvents = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const onResyncs = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];

    const hooks = [0, 1, 2, 3].map((tabIndex) =>
      renderHook(() =>
        useLendingSseSync({
          enabled: true,
          sessionKey: `student-tab-${tabIndex}`,
          getAuthToken: () => 'jwt-token',
          onEvent: onEvents[tabIndex]!,
          onResync: onResyncs[tabIndex]!,
          fetchImpl: makeTabFetch(tabIndex),
        }),
      ),
    );

    await act(async () => {
      await flushMicrotasks(6);
    });

    for (let step = 0; step < 60; step += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
        await flushMicrotasks(2);
      });
    }

    const totalConnects = fetchCallsPerTab.reduce((sum, count) => sum + count, 0);
    expect(totalConnects).toBe(4);
    expect(activeEmitters).toHaveLength(3);
    expect(hooks[0]!.result.current.isConnected).toBe(false);
    expect(hooks[0]!.result.current.isSuperseded).toBe(true);
    expect(hooks[1]!.result.current.isConnected).toBe(true);
    expect(hooks[1]!.result.current.isSuperseded).toBe(false);
    expect(hooks[2]!.result.current.isConnected).toBe(true);
    expect(hooks[3]!.result.current.isConnected).toBe(true);
    expect(onEvents[0]).not.toHaveBeenCalled();

    for (const h of hooks) {
      h.unmount();
    }
    for (const entry of activeEmitters) {
      entry.stream.close();
    }
  });

  it('manual reconnect() in superseded Tab A evicts Tab B once without triggering an auto-reconnect loop', async () => {
    vi.useFakeTimers();

    const MAX_EMITTERS = 3;
    let emitterSeq = 0;
    const activeEmitters: Array<{
      id: number;
      tabIndex: number;
      stream: ReturnType<typeof createControlledSseStream>;
    }> = [];
    const fetchCallsPerTab = [0, 0, 0, 0];

    const makeTabFetch = (tabIndex: number): typeof fetch =>
      vi.fn<typeof fetch>().mockImplementation(async () => {
        fetchCallsPerTab[tabIndex]! += 1;
        const stream = createControlledSseStream();
        activeEmitters.push({ id: ++emitterSeq, tabIndex, stream });
        while (activeEmitters.length > MAX_EMITTERS) {
          const evicted = activeEmitters.shift()!;
          evicted.stream.push(
            `id: ${emitterSeq}\nevent: superseded\ndata: {"eventType":"SUPERSEDED","studentCode":"20291004","holdId":null,"loanId":null,"counterCode":null,"batterySerial":null,"occurredAt":"2026-12-09T14:00:00Z"}\n\n`,
          );
          evicted.stream.close();
        }
        return new Response(stream.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      });

    const hooks = [0, 1, 2, 3].map((tabIndex) =>
      renderHook(() =>
        useLendingSseSync({
          enabled: true,
          sessionKey: `student-manual-reconnect-${tabIndex}`,
          getAuthToken: () => 'jwt-token',
          onEvent: vi.fn(),
          onResync: vi.fn(),
          fetchImpl: makeTabFetch(tabIndex),
        }),
      ),
    );

    await act(async () => {
      await flushMicrotasks(6);
    });

    expect(fetchCallsPerTab.reduce((sum, count) => sum + count, 0)).toBe(4);
    expect(hooks[0]!.result.current.isSuperseded).toBe(true);
    expect(hooks[0]!.result.current.isConnected).toBe(false);
    expect(hooks[1]!.result.current.isConnected).toBe(true);
    expect(hooks[1]!.result.current.isSuperseded).toBe(false);

    // Manual reconnect in Tab A (index 0) evicts Tab B (index 1) once.
    await act(async () => {
      hooks[0]!.result.current.reconnect();
      await flushMicrotasks(6);
    });

    expect(hooks[0]!.result.current.isConnected).toBe(true);
    expect(hooks[0]!.result.current.isSuperseded).toBe(false);
    expect(hooks[1]!.result.current.isConnected).toBe(false);
    expect(hooks[1]!.result.current.isSuperseded).toBe(true);
    expect(hooks[2]!.result.current.isConnected).toBe(true);
    expect(hooks[3]!.result.current.isConnected).toBe(true);

    // Advance fake timers 30,000ms to prove ZERO auto-reconnect ping-pong loop occurs.
    for (let step = 0; step < 60; step += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
        await flushMicrotasks(2);
      });
    }

    const totalConnects = fetchCallsPerTab.reduce((sum, count) => sum + count, 0);
    expect(totalConnects).toBe(5);
    expect(activeEmitters).toHaveLength(3);
    expect(hooks[0]!.result.current.isConnected).toBe(true);
    expect(hooks[0]!.result.current.isSuperseded).toBe(false);
    expect(hooks[1]!.result.current.isConnected).toBe(false);
    expect(hooks[1]!.result.current.isSuperseded).toBe(true);
    expect(hooks[2]!.result.current.isConnected).toBe(true);
    expect(hooks[3]!.result.current.isConnected).toBe(true);

    for (const h of hooks) {
      h.unmount();
    }
    for (const entry of activeEmitters) {
      entry.stream.close();
    }
  });

  it('keeps 15s polling active while superseded, ignores online reconnect, and resumes only on visibilitychange visible or manual reconnect', async () => {
    vi.useFakeTimers();

    const stream1 = createControlledSseStream();
    const stream2 = createControlledSseStream();
    const stream3 = createControlledSseStream();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(stream1.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(stream2.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(stream3.stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );

    const onEvent = vi.fn();
    const onResync = vi.fn();

    const { result, unmount } = renderHook(() =>
      useLendingSseSync({
        enabled: true,
        sessionKey: 'student-superseded',
        getAuthToken: () => 'jwt-token',
        onEvent,
        onResync,
        fetchImpl: fetchMock,
      }),
    );

    await act(async () => {
      await flushMicrotasks();
    });
    expect(result.current.isConnected).toBe(true);

    // Emit superseded frame and close stream1.
    await act(async () => {
      stream1.push(
        'id: 101\nevent: superseded\ndata: {"eventType":"SUPERSEDED","studentCode":"20225678","holdId":null,"loanId":null,"counterCode":null,"batterySerial":null,"occurredAt":"2026-12-09T14:01:00Z"}\n\n',
      );
      stream1.close();
      await flushMicrotasks();
    });

    expect(result.current.isConnected).toBe(false);
    expect(result.current.isSuperseded).toBe(true);
    expect(onEvent).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Online event while superseded resyncs state, but MUST NOT reconnect SSE.
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await flushMicrotasks();
    });
    expect(onResync).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.isSuperseded).toBe(true);

    // 15s fallback polling remains active while visible.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
      await flushMicrotasks();
    });
    expect(onResync).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Spurious visibilitychange while never hidden MUST NOT clear superseded or reconnect SSE.
    await act(async () => {
      setDocumentHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
      await flushMicrotasks();
    });
    expect(result.current.isSuperseded).toBe(true);
    expect(result.current.isConnected).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onResync).toHaveBeenCalledTimes(2);

    // Tab hidden stops polling; hidden -> visible transition calls onResync ONCE and resumes SSE cleanly.
    await act(async () => {
      setDocumentHidden(true);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(onResync).toHaveBeenCalledTimes(2);

    await act(async () => {
      setDocumentHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
      await flushMicrotasks();
    });
    expect(onResync).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.isConnected).toBe(true);
    expect(result.current.isSuperseded).toBe(false);

    // Supersede stream2, then verify manual reconnect() resumes SSE immediately.
    await act(async () => {
      stream2.push(
        'id: 102\nevent: superseded\ndata: {"eventType":"SUPERSEDED","studentCode":"20225678","holdId":null,"loanId":null,"counterCode":null,"batterySerial":null,"occurredAt":"2026-12-09T14:02:00Z"}\n\n',
      );
      stream2.close();
      await flushMicrotasks();
    });
    expect(result.current.isSuperseded).toBe(true);

    await act(async () => {
      result.current.reconnect();
      await flushMicrotasks();
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.isConnected).toBe(true);
    expect(result.current.isSuperseded).toBe(false);

    unmount();
    stream3.close();
  });

  it('applies jittered backoff and resets retry attempt only after surviving minHealthyDurationMs', async () => {
    vi.useFakeTimers();

    let currentTimeMs = 1_000;
    const streams = [
      createControlledSseStream(),
      createControlledSseStream(),
      createControlledSseStream(),
      createControlledSseStream(),
      createControlledSseStream(),
    ];
    let streamIdx = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      const next = streams[streamIdx++]!;
      return new Response(next.stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const { result, unmount } = renderHook(() =>
      useLendingSseSync({
        enabled: true,
        sessionKey: 'backoff-guard',
        getAuthToken: () => null,
        onEvent: vi.fn(),
        onResync: vi.fn(),
        fetchImpl: fetchMock,
        nowMs: () => currentTimeMs,
        randomFn: () => 0,
        minHealthyDurationMs: 10_000,
      }),
    );

    // Connection #1 opens at t=1_000 and drops after 500ms (< 10_000ms) -> attempt 0 -> jitter(0) = 500ms.
    await act(async () => {
      await flushMicrotasks();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    currentTimeMs += 500;
    await act(async () => {
      streams[0]!.close();
      await flushMicrotasks();
    });
    expect(result.current.isConnected).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(499);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await flushMicrotasks();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Connection #2 drops after 1_000ms (< 10_000ms) -> attempt NOT reset -> attempt 1 -> jitter(0) = 1_000ms.
    currentTimeMs += 1_000;
    await act(async () => {
      streams[1]!.close();
      await flushMicrotasks();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await flushMicrotasks();
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Connection #3 drops after 1_000ms -> attempt 2 -> jitter(0) = 2_000ms.
    currentTimeMs += 1_000;
    await act(async () => {
      streams[2]!.close();
      await flushMicrotasks();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_999);
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await flushMicrotasks();
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Connection #4 stays healthy for 10_000ms -> resets attempt back to 0 -> next drop waits 500ms.
    currentTimeMs += 10_000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      streams[3]!.close();
      await flushMicrotasks();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
      await flushMicrotasks();
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);

    unmount();
    streams[4]!.close();
  });

  it('maintains 1:1 LendingEventType parity between backend Java enum and frontend TypeScript union', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const repoRoot = path.resolve(currentDir, '../../../..');
    const javaPath = path.join(
      repoRoot,
      'backend/src/main/java/vn/edu/hust/powerlink/lending/LendingEventType.java',
    );
    const tsTypesPath = path.join(repoRoot, 'frontend/src/api/types.ts');

    const javaSource = fs.readFileSync(javaPath, 'utf8');
    const javaEnumMatch = /public\s+enum\s+LendingEventType\s*\{([^}]*)\}/.exec(javaSource);
    expect(javaEnumMatch).not.toBeNull();
    const backendValues = javaEnumMatch![1]!
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    const tsSource = fs.readFileSync(tsTypesPath, 'utf8');
    const tsUnionMatch = /export\s+type\s+LendingEventType\s*=([\s\S]*?);/.exec(tsSource);
    expect(tsUnionMatch).not.toBeNull();
    const frontendValues = Array.from(tsUnionMatch![1]!.matchAll(/'([A-Z0-9_]+)'/g)).map(
      (match) => match[1]!,
    );

    expect(frontendValues).toEqual(backendValues);
    expect(backendValues).toContain('SUPERSEDED');
  });
});
