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
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/me/lending/events');
    expect(init?.credentials).toBe('include');
    const headers = init?.headers as Headers;
    expect(headers.get('Accept')).toBe('text/event-stream');
    expect(headers.get('Authorization')).toBe('Bearer jwt-token-123');
    expect(result.current.isConnected).toBe(true);

    await act(async () => {
      controlled.push(': connected\n\n: heartbeat\n\n');
      controlled.push(
        'id: 42\nevent: lending-updated\ndata: {"eventType":"LOAN_CHECKED_OUT","studentCode":"20225678","holdId":11,"loanId":77,"counterCode":"D9-T1","batterySerial":"PL-D9-01","occurredAt":"2026-12-08T10:00:00Z"}\n\n',
      );
      await Promise.resolve();
      await Promise.resolve();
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
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.isConnected).toBe(true);

    // Emit event with id=7 then close first stream to simulate disconnect.
    await act(async () => {
      firstStream.push(
        'id: 7\nevent: lending-updated\ndata: {"eventType":"HOLD_CANCELLED","studentCode":"20225678","holdId":15,"loanId":null,"counterCode":"D9-T1","batterySerial":null,"occurredAt":"2026-12-08T10:01:00Z"}\n\n',
      );
      firstStream.close();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(result.current.isConnected).toBe(false);

    // Exponential backoff reconnect at 1000ms sends Last-Event-ID and triggers immediate resync.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(secondHeaders.get('Authorization')).toBeNull();
    expect(secondHeaders.get('Last-Event-ID')).toBe('7');
    expect(result.current.isConnected).toBe(true);
    expect(onResync).toHaveBeenCalledTimes(1);

    // Document becoming visible triggers resync as well.
    await act(async () => {
      setDocumentHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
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
      await Promise.resolve();
      await Promise.resolve();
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
});
