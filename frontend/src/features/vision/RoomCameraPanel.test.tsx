import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type {
  AdminBuildingView,
  AdminCameraToggleResponse,
  DeskStatus,
  RoomCameraMetadata,
  RoomCameraOverlayItem,
} from '../../api/types';
import { MotionShell } from '../../components/Layout';
import { ClockProvider } from '../../config/clock';
import { I18nProvider, useI18n } from '../../i18n';
import { RouterProvider } from '../../router';
import { AdminBuildingsPage } from '../admin/AdminBuildingsPage';
import { DeskInspectorDrawer } from '../outlet-map/DeskInspectorDrawer';
import { SpatialStage, type DeskItem, type RoomDetailItem } from '../spatial';
import { RoomBlueprint2D } from '../spatial/RoomBlueprint2D';
import {
  RoomCameraPanel,
  VISION_POLL_FALLBACK_INTERVAL_MS,
  computeClockOffsetMs,
  computeExpectedLoopSec,
  computeLoopDriftSec,
  type EventSourceFactory,
  type EventSourceLike,
} from './index';

class MockEventSource implements EventSourceLike {
  readonly url: string;
  readonly withCredentials: boolean;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  constructor(url: string, init: EventSourceInit) {
    this.url = url;
    this.withCredentials = Boolean(init.withCredentials);
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    const existing = this.listeners.get(type) ?? new Set();
    existing.add(listener);
    this.listeners.set(type, existing);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.closed = true;
  }

  emitOpen(): void {
    this.onopen?.(new Event('open'));
  }

  emitError(): void {
    this.onerror?.(new Event('error'));
  }

  emitNamedEvent(type: string, payload: unknown): void {
    const evt = new MessageEvent(type, { data: JSON.stringify(payload) });
    for (const listener of this.listeners.get(type) ?? []) {
      if (typeof listener === 'function') {
        listener(evt);
      } else {
        listener.handleEvent(evt);
      }
    }
  }
}

const SAMPLE_ROOM: RoomDetailItem = {
  code: 'D4-201',
  nameVi: 'Phòng học D4-201',
  nameEn: 'Classroom D4-201',
  nameJa: 'D4-201 教室',
  buildingCode: 'D4',
  floorNumber: 2,
  roomProfile: 'CLASSROOM_COMPACT',
  capacitySeats: 40,
  layoutWidth: 4,
  layoutHeight: 4,
  noiseLevel: 'MODERATE',
  hasNearWindow: true,
  hasCamera: true,
};

const SAMPLE_DESK: DeskItem = {
  id: 201,
  deskCode: 'A1',
  gridX: 1,
  gridY: 1,
  elevationLevel: 0,
  zone: 'WALL_OUTLET',
  hasOutlet: true,
  status: 'IN_USE',
  totalPorts: 2,
  freePorts: 0,
  outletTypes: ['TWO_PIN'],
  extensionCordRecommended: false,
  activeHolderMasked: null,
  lastVerifiedAt: '2026-12-12T06:00:00Z',
  ports: [
    { id: 1, portIndex: 1, outletType: 'TWO_PIN', status: 'IN_USE' },
    { id: 2, portIndex: 2, outletType: 'TWO_PIN', status: 'IN_USE' },
  ],
  provenance: 'CAMERA',
  visionStatus: 'OCCUPIED',
  visionObservedAt: '2026-12-12T06:05:00Z',
  advisoryFlag: 'CHECKED_IN_EMPTY_LONG',
};

function makeCameraMetadata(
  overrides: Partial<RoomCameraMetadata> = {},
): RoomCameraMetadata {
  return {
    roomCode: 'D4-201',
    cameraCode: 'CAM-D4-201',
    hasCamera: true,
    sourceKind: 'DEMO',
    isDemo: true,
    enabled: true,
    healthStatus: 'ONLINE',
    blurEnforced: true,
    noticeTextVi: 'Camera chỉ phân tích bàn trống, không lưu hình ảnh cá nhân.',
    noticeTextEn: 'Camera analyzes desk occupancy only; no images stored.',
    noticeTextJa: '空席検知専用カメラです。映像は保存されません。',
    streamUrl: '/api/v1/rooms/D4-201/camera/stream',
    loopEpochAt: '2026-12-12T06:00:00.000Z',
    loopDurationMs: 32_000,
    serverNow: '2026-12-12T06:00:10.000Z',
    overlays: [
      {
        deskId: 201,
        deskCode: 'A1',
        monitored: true,
        visionStatus: 'OCCUPIED',
        effectiveStatus: 'IN_USE',
        provenance: 'CAMERA',
        confidence: 0.91,
        observedAt: '2026-12-12T06:00:10.000Z',
        polygon: [
          [0.1, 0.2],
          [0.4, 0.2],
          [0.4, 0.6],
          [0.1, 0.6],
        ],
      },
      {
        deskId: 202,
        deskCode: 'A2',
        monitored: true,
        visionStatus: 'FREE',
        effectiveStatus: 'AVAILABLE',
        provenance: 'CAMERA',
        confidence: 0.87,
        observedAt: '2026-12-12T06:00:10.000Z',
        polygon: [
          [0.5, 0.2],
          [0.8, 0.2],
          [0.8, 0.6],
          [0.5, 0.6],
        ],
      },
    ],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.lang = 'vi';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Vision Camera Sync, SSE, States & 4-Channel Encoding', () => {
  it('computes server clock offset, loop position, and circular drift deterministically', () => {
    const clientNowMs = Date.parse('2026-12-12T06:00:08.000Z');
    const serverNowIso = '2026-12-12T06:00:10.000Z';
    const offsetMs = computeClockOffsetMs(serverNowIso, clientNowMs);
    expect(offsetMs).toBe(2000);

    const expectedSec = computeExpectedLoopSec({
      clientNowMs,
      clockOffsetMs: offsetMs,
      loopEpochMs: Date.parse('2026-12-12T06:00:00.000Z'),
      loopDurationMs: 32_000,
    });
    expect(expectedSec).toBe(10);

    // Circular wrap-around near 32s boundary: 31.9s vs 0.1s is 0.2s drift (<= 0.5s)
    expect(computeLoopDriftSec(31.9, 0.1, 32)).toBeCloseTo(0.2, 5);
    expect(computeLoopDriftSec(9.7, 10.0, 32)).toBeCloseTo(0.3, 5);
    expect(computeLoopDriftSec(9.2, 10.0, 32)).toBeCloseTo(0.8, 5);
  });

  it('seeks <video> to server loop time on open, ignores <= 0.5s drift, resyncs > 0.5s drift, and aligns canvas polygon overlay', async () => {
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
    const loadSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const canvasCalls: Array<{ op: string; args: unknown[] }> = [];
    const mockCtx = {
      clearRect: (...args: unknown[]) => canvasCalls.push({ op: 'clearRect', args }),
      save: () => canvasCalls.push({ op: 'save', args: [] }),
      restore: () => canvasCalls.push({ op: 'restore', args: [] }),
      beginPath: () => canvasCalls.push({ op: 'beginPath', args: [] }),
      closePath: () => canvasCalls.push({ op: 'closePath', args: [] }),
      moveTo: (...args: unknown[]) => canvasCalls.push({ op: 'moveTo', args }),
      lineTo: (...args: unknown[]) => canvasCalls.push({ op: 'lineTo', args }),
      setLineDash: (...args: unknown[]) => canvasCalls.push({ op: 'setLineDash', args }),
      fill: () => canvasCalls.push({ op: 'fill', args: [] }),
      stroke: () => canvasCalls.push({ op: 'stroke', args: [] }),
      clip: () => canvasCalls.push({ op: 'clip', args: [] }),
      rect: (...args: unknown[]) => canvasCalls.push({ op: 'rect', args }),
      measureText: (text: string) => ({ width: text.length * 7 }),
      fillText: (...args: unknown[]) => canvasCalls.push({ op: 'fillText', args }),
      lineWidth: 1,
      strokeStyle: '',
      fillStyle: '',
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    let fakeNowMs = Date.parse('2026-12-12T06:00:08.000Z');
    const nowProvider = () => fakeNowMs;

    const metadata = makeCameraMetadata({
      loopEpochAt: '2026-12-12T06:00:00.000Z',
      loopDurationMs: 32_000,
      serverNow: '2026-12-12T06:00:10.000Z', // offset = +2000ms -> expectedSec = 10.0s
    });

    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify(metadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const createdSources: MockEventSource[] = [];
    const esFactory: EventSourceFactory = (url, init) => {
      const es = new MockEventSource(url, init);
      createdSources.push(es);
      return es;
    };

    const onOverlaysUpdate = vi.fn();
    const { unmount } = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <ClockProvider nowMs={nowProvider}>
            <RoomCameraPanel
              roomCode="D4-201"
              apiClient={client}
              nowMs={nowProvider}
              eventSourceFactory={esFactory}
              onClose={vi.fn()}
              onOverlaysUpdate={onOverlaysUpdate}
            />
          </ClockProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const video = (await screen.findByTestId('vision-video-element')) as HTMLVideoElement;
    expect(screen.getByTestId('vision-demo-badge').textContent).toBe('Video minh họa');
    expect(screen.getByTestId('vision-privacy-notice').textContent).toContain(
      metadata.noticeTextVi,
    );
    // Cookie-only: zero ?token= in video src or SSE URL, zero native download controls
    expect(video.getAttribute('src')).toBe('/api/v1/rooms/D4-201/camera/stream');
    expect(video.getAttribute('src')).not.toContain('token=');
    expect(video.hasAttribute('controls')).toBe(false);
    expect(video.getAttribute('controlsList')).toContain('nodownload');

    await waitFor(() => {
      expect(createdSources).toHaveLength(1);
    });
    expect(createdSources[0]?.url).toBe('/api/v1/rooms/D4-201/events');
    expect(createdSources[0]?.withCredentials).toBe(true);

    // Initial seek lands at server loop position 10.0s
    await waitFor(() => {
      expect(video.currentTime).toBeCloseTo(10.0, 2);
      expect(screen.getByTestId('vision-clock-sync-chip').textContent).toContain('10.0s');
    });

    // Polygon overlay rendered desk codes & statuses onto canvas matching on-screen state
    const drawnTexts = canvasCalls
      .filter((c) => c.op === 'fillText')
      .map((c) => String(c.args[0]));
    expect(drawnTexts).toContain('A1 · Có người ngồi');
    expect(drawnTexts).toContain('A2 · Bàn trống');
    expect(onOverlaysUpdate).toHaveBeenCalledWith(metadata.overlays);

    // <= 0.5s drift (advance clock by 0.3s -> expected 10.3s, currentTime 10.0s => 0.3s drift) MUST NOT seek
    let seekWriteCount = 0;
    let trackedTime = 10.0;
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => trackedTime,
      set: (val: number) => {
        seekWriteCount += 1;
        trackedTime = val;
      },
    });

    fakeNowMs += 300;
    act(() => {
      fireEvent(video, new Event('timeupdate'));
    });
    expect(seekWriteCount).toBe(0);
    expect(trackedTime).toBe(10.0);

    // > 0.5s drift (advance clock by +800ms -> expected 11.1s, currentTime 10.0s => 1.1s drift) MUST seek immediately
    fakeNowMs += 800;
    act(() => {
      fireEvent(video, new Event('timeupdate'));
    });
    expect(seekWriteCount).toBe(1);
    expect(trackedTime).toBeCloseTo(11.1, 2);
    expect(screen.getByTestId('vision-clock-sync-chip').textContent).toContain('11.1s');

    // Clean disposal on unmount: EventSource closed + video src cleared
    unmount();
    expect(createdSources[0]?.closed).toBe(true);
    expect(pauseSpy).toHaveBeenCalled();
    expect(video.getAttribute('src')).toBeNull();
    expect(loadSpy).toHaveBeenCalled();
  });

  it('subscribes to room SSE events, switches to 10s polling fallback on disconnect, and reconnects cleanly', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    let fetchCount = 0;
    const metadata = makeCameraMetadata();
    const client = createApiClient({
      fetchImpl: async () => {
        fetchCount += 1;
        return new Response(JSON.stringify(metadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const createdSources: MockEventSource[] = [];
    const esFactory: EventSourceFactory = (url, init) => {
      const es = new MockEventSource(url, init);
      createdSources.push(es);
      return es;
    };
    const onOverlaysUpdate = vi.fn();
    const onPollFallback = vi.fn();

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel
            roomCode="D4-201"
            apiClient={client}
            eventSourceFactory={esFactory}
            onClose={vi.fn()}
            onOverlaysUpdate={onOverlaysUpdate}
            onPollFallback={onPollFallback}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(createdSources).toHaveLength(1);
    act(() => {
      createdSources[0]!.emitOpen();
    });
    expect(screen.getByTestId('vision-sse-status-chip').textContent).toBe('Live SSE connected');

    // Incoming vision-desk-update updates overlays immediately
    const updatedOverlays: readonly RoomCameraOverlayItem[] = [
      {
        deskId: 201,
        deskCode: 'A1',
        monitored: true,
        visionStatus: 'FREE',
        effectiveStatus: 'AVAILABLE' as DeskStatus,
        provenance: 'CAMERA',
        confidence: 0.94,
        observedAt: '2026-12-12T06:00:14.000Z',
      },
    ];
    act(() => {
      createdSources[0]!.emitNamedEvent('vision-desk-update', {
        roomCode: 'D4-201',
        overlays: updatedOverlays,
      });
    });
    expect(onOverlaysUpdate).toHaveBeenLastCalledWith(updatedOverlays);

    // SSE error closes source, enters 10s fallback polling, and schedules reconnect
    act(() => {
      createdSources[0]!.emitError();
    });
    expect(createdSources[0]!.closed).toBe(true);
    expect(screen.getByTestId('vision-sse-status-chip').textContent).toBe(
      '10s polling fallback active',
    );

    const callsBeforePoll = fetchCount;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(VISION_POLL_FALLBACK_INTERVAL_MS);
    });
    expect(onPollFallback).toHaveBeenCalledTimes(1);
    expect(fetchCount).toBeGreaterThan(callsBeforePoll);
    expect(createdSources.length).toBeGreaterThanOrEqual(2);
  });

  it('renders 401 Login Required, 503 Unavailable, OFFLINE, DISABLED, LIVE, and fail-closed non-demo states', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});

    // 1. 401 Login Required
    const client401 = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
    });
    const r401 = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel roomCode="D4-201" apiClient={client401} onClose={vi.fn()} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId('vision-auth-required')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in to view' })).toBeTruthy();
    r401.unmount();

    // 2. 503 Unavailable
    const client503 = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', status: 503 }), {
          status: 503,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
    });
    const r503 = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel roomCode="D4-201" apiClient={client503} onClose={vi.fn()} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId('vision-unavailable-state')).toBeTruthy();
    r503.unmount();

    // 3. DISABLED state
    const clientDisabled = createApiClient({
      fetchImpl: async () =>
        new Response(
          JSON.stringify(
            makeCameraMetadata({ enabled: false, healthStatus: 'DISABLED' }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const rDisabled = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel roomCode="D4-201" apiClient={clientDisabled} onClose={vi.fn()} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId('vision-disabled-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    rDisabled.unmount();

    // 4. OFFLINE state
    const clientOffline = createApiClient({
      fetchImpl: async () =>
        new Response(
          JSON.stringify(makeCameraMetadata({ healthStatus: 'OFFLINE' })),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const rOffline = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel roomCode="D4-201" apiClient={clientOffline} onClose={vi.fn()} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId('vision-offline-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    rOffline.unmount();

    // 5. LIVE authorized camera with blurEnforced=true renders LIVE badge and falls back to 503 when stream errors
    const clientLive = createApiClient({
      fetchImpl: async () =>
        new Response(
          JSON.stringify(
            makeCameraMetadata({
              isDemo: false,
              sourceKind: 'AUTHORIZED_CAMERA',
              healthStatus: 'ONLINE',
              blurEnforced: true,
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    const rLive = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel roomCode="D4-201" apiClient={clientLive} onClose={vi.fn()} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect((await screen.findByTestId('vision-health-badge')).textContent).toBe('LIVE');
    expect(screen.queryByTestId('vision-demo-badge')).toBeNull();
    const liveVideo = screen.getByTestId('vision-video-element');
    fireEvent.error(liveVideo);
    expect(await screen.findByTestId('vision-stream-error')).toBeTruthy();
    rLive.unmount();

    // 6. Fail-closed when non-demo AND blurEnforced=false
    const clientUnblurred = createApiClient({
      fetchImpl: async () =>
        new Response(
          JSON.stringify(
            makeCameraMetadata({
              isDemo: false,
              sourceKind: 'AUTHORIZED_CAMERA',
              healthStatus: 'ONLINE',
              blurEnforced: false,
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });
    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel roomCode="D4-201" apiClient={clientUnblurred} onClose={vi.fn()} />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId('vision-nondemo-refused')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
  });

  it('shows camera button ONLY when hasCamera === true in 2D and 3D room views and renders 4-channel camera encoding & advisory', () => {
    const onToggleCamera = vi.fn();

    // 1. 2D view with hasCamera=false hides camera button
    const rNoCam = render(
      <I18nProvider initialLanguage="vi">
        <RoomBlueprint2D
          mode="2d"
          selectedRoom={{ ...SAMPLE_ROOM, hasCamera: false }}
          desks={[SAMPLE_DESK]}
          selectedDeskId={null}
          activeUserDeskId={null}
          onSelectDesk={vi.fn()}
          onToggleCamera={onToggleCamera}
          ariaLabel="Room"
        />
      </I18nProvider>,
    );
    expect(screen.queryByTestId('room-camera-2d-toggle-btn')).toBeNull();
    rNoCam.unmount();

    // 2. 2D view with hasCamera=true shows camera button + 4-channel camera badge + CHECKED_IN_EMPTY_LONG advisory
    const rWithCam = render(
      <I18nProvider initialLanguage="vi">
        <RoomBlueprint2D
          mode="2d"
          selectedRoom={SAMPLE_ROOM}
          desks={[SAMPLE_DESK]}
          selectedDeskId={null}
          activeUserDeskId={null}
          onSelectDesk={vi.fn()}
          onToggleCamera={onToggleCamera}
          ariaLabel="Room"
        />
      </I18nProvider>,
    );
    const camBtn2d = screen.getByTestId('room-camera-2d-toggle-btn');
    fireEvent.click(camBtn2d);
    expect(onToggleCamera).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('desk-camera-badge-A1').textContent).toContain('Camera phát hiện');
    expect(screen.getByTestId('desk-advisory-badge-A1').textContent).toContain('> 120 giây');
    rWithCam.unmount();

    // 3. SpatialStage with !hasCamera hides camera button
    const rStageNoCam = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <SpatialStage
            level="room"
            viewMode="2d"
            onViewModeChange={vi.fn()}
            buildings={[]}
            selectedBuildingCode="D4"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={2}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={{ ...SAMPLE_ROOM, hasCamera: false }}
            desks={[SAMPLE_DESK]}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            onBackToCampus={vi.fn()}
            onBackToBuilding={vi.fn()}
            onJumpToNearestActive={vi.fn()}
            onToggleCamera={onToggleCamera}
          />
        </MotionShell>
      </I18nProvider>,
    );
    expect(screen.queryByTestId('room-camera-2d-toggle-btn')).toBeNull();
    expect(screen.queryByTestId('room-camera-3d-toggle-btn')).toBeNull();
    rStageNoCam.unmount();

    // 4. DeskInspectorDrawer shows camera provenance, timestamp, and CHECKED_IN_EMPTY_LONG advisory
    render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <RouterProvider>
            <DeskInspectorDrawer
              desk={SAMPLE_DESK}
              roomCode="D4-201"
              activeUserDeskId={null}
              onClose={vi.fn()}
              onCheckIn={vi.fn().mockResolvedValue(undefined)}
              onLeaveDesk={vi.fn().mockResolvedValue(undefined)}
              onReport={vi.fn().mockResolvedValue(undefined)}
              onJumpToLending={vi.fn()}
              isCheckingIn={false}
              isLeaving={false}
              isReporting={false}
              reportSuccess={false}
              rateLimitRemainingSeconds={0}
            />
          </RouterProvider>
        </MotionShell>
      </I18nProvider>,
    );
    expect(screen.getByTestId('inspector-desk-provenance').textContent).toContain(
      'Camera phát hiện',
    );
    expect(screen.getByTestId('inspector-advisory-empty-long').textContent).toContain('> 120 giây');
    expect(screen.getByTestId('inspector-vision-observed')).toBeTruthy();
  });

  it('allows ROLE_ADMIN to enable/disable room camera with audit reason on AdminBuildingsPage', async () => {
    const toggleCalls: Array<{ url: string; body: unknown }> = [];
    const buildings: AdminBuildingView[] = [
      {
        id: 1,
        code: 'D4',
        nameVi: 'Tòa D4',
        nameEn: 'Building D4',
        nameJa: 'D4棟',
        zone: 'WEST_LECTURE',
        powerLinkEnabled: true,
        floors: 5,
        totalDesks: 40,
        freePorts: 20,
        totalPorts: 40,
        nearbyCountersCount: 1,
        architecturalCues: null,
        architecturalCueKeys: [],
      },
    ];
    let cameraMeta = makeCameraMetadata();

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.includes('/v1/admin/buildings')) {
          return new Response(JSON.stringify({ buildings }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/v1/rooms/D4-201/camera')) {
          return new Response(JSON.stringify(cameraMeta), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/v1/rooms')) {
          return new Response(
            JSON.stringify({
              rooms: [{ ...SAMPLE_ROOM, hasCamera: true }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/v1/admin/cameras/D4-201/toggle') && init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body)) as { enabled: boolean; reason?: string };
          toggleCalls.push({ url, body: parsed });
          cameraMeta = {
            ...cameraMeta,
            enabled: parsed.enabled,
            healthStatus: parsed.enabled ? 'ONLINE' : 'DISABLED',
          };
          const response: AdminCameraToggleResponse = {
            roomCode: 'D4-201',
            cameraCode: 'CAM-D4-201',
            enabled: parsed.enabled,
            healthStatus: parsed.enabled ? 'ONLINE' : 'DISABLED',
            reason: parsed.reason ?? null,
          };
          return new Response(JSON.stringify(response), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <AdminBuildingsPage apiClient={client} />
      </I18nProvider>,
    );

    const toggleBtn = await screen.findByTestId('admin-camera-toggle-D4-201');
    expect(toggleBtn.textContent).toBe('Disable Camera');
    fireEvent.click(toggleBtn);

    const reasonInput = await screen.findByLabelText(/Audit reason/i);
    fireEvent.change(reasonInput, { target: { value: 'Exam privacy window' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Toggle' }));

    await waitFor(() => {
      expect(toggleCalls).toHaveLength(1);
    });
    expect(toggleCalls[0]?.body).toEqual({
      enabled: false,
      reason: 'Exam privacy window',
    });
    expect(await screen.findByText('Disabled vision camera for room D4-201.')).toBeTruthy();
    expect(screen.getByTestId('admin-camera-toggle-D4-201').textContent).toBe('Enable Camera');
  });

  it('renders trilingual privacy and attribution notice across vi, en, and ja language switches', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const metadata = makeCameraMetadata({
      noticeTextVi:
        'Video minh họa (không phải camera HUST — dùng theo sự đồng ý của tác giả theo báo cáo của chủ dự án): Van Anh Nguyen Thi, Tu Chu Pham Dinh, Son Le Hoang; AIRC-SMARTCLASS, CC BY 4.0.',
      noticeTextEn:
        'Sample footage only (NOT a HUST camera — used by permission as reported by the owner): Van Anh Nguyen Thi, Tu Chu Pham Dinh, Son Le Hoang; AIRC-SMARTCLASS, CC BY 4.0.',
      noticeTextJa:
        '参考デモ映像（HUSTのカメラではありません — プロジェクト所有者の報告に基づく許諾使用）：Van Anh Nguyen Thi, Tu Chu Pham Dinh, Son Le Hoang; AIRC-SMARTCLASS, CC BY 4.0。',
    });

    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify(metadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    function LanguageSwitchHarness() {
      const { setLanguage } = useI18n();
      return (
        <div>
          <button type="button" onClick={() => setLanguage('vi')}>
            switch-vi
          </button>
          <button type="button" onClick={() => setLanguage('en')}>
            switch-en
          </button>
          <button type="button" onClick={() => setLanguage('ja')}>
            switch-ja
          </button>
          <RoomCameraPanel roomCode="D4-201" apiClient={client} onClose={vi.fn()} />
        </div>
      );
    }

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <LanguageSwitchHarness />
        </RouterProvider>
      </I18nProvider>,
    );

    const notice = await screen.findByTestId('vision-privacy-notice');
    expect(screen.getByTestId('vision-demo-badge').textContent).toBe('Video minh họa');
    expect(notice.textContent).toBe(metadata.noticeTextVi);

    fireEvent.click(screen.getByRole('button', { name: 'switch-en' }));
    expect(screen.getByTestId('vision-demo-badge').textContent).toBe('Demo Video');
    expect(screen.getByTestId('vision-privacy-notice').textContent).toBe(metadata.noticeTextEn);

    fireEvent.click(screen.getByRole('button', { name: 'switch-ja' }));
    expect(screen.getByTestId('vision-demo-badge').textContent).toBe('デモ映像');
    expect(screen.getByTestId('vision-privacy-notice').textContent).toBe(metadata.noticeTextJa);

    fireEvent.click(screen.getByRole('button', { name: 'switch-vi' }));
    expect(screen.getByTestId('vision-demo-badge').textContent).toBe('Video minh họa');
    expect(screen.getByTestId('vision-privacy-notice').textContent).toBe(metadata.noticeTextVi);
  });

  it('R28D RED: switches monitored overlay chips to Unknown and unmounts video on SSE OFFLINE and DISABLED', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const metadata = makeCameraMetadata({
      overlays: [
        ...makeCameraMetadata().overlays,
        {
          deskId: 203,
          deskCode: 'B1',
          monitored: false,
          visionStatus: 'UNMONITORED',
          effectiveStatus: 'AVAILABLE',
          provenance: 'DEFAULT',
          confidence: null,
          observedAt: null,
          polygon: null,
        },
      ],
    });
    const client = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify(metadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const createdSources: MockEventSource[] = [];
    const esFactory: EventSourceFactory = (url, init) => {
      const es = new MockEventSource(url, init);
      createdSources.push(es);
      return es;
    };

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel
            roomCode="D4-201"
            apiClient={client}
            eventSourceFactory={esFactory}
            onClose={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    await screen.findByTestId('vision-video-element');
    await waitFor(() => {
      expect(createdSources).toHaveLength(1);
    });
    const overlayList = screen.getByTestId('vision-overlay-list');
    expect(overlayList.textContent).toContain('Occupied');
    expect(overlayList.textContent).toContain('Free');
    expect(overlayList.textContent).toContain('Unmonitored');

    act(() => {
      createdSources[0]!.emitOpen();
      createdSources[0]!.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'OFFLINE',
        serverNow: '2026-12-12T06:00:30.000Z',
        loopEpochAt: '2026-12-12T06:00:00.000Z',
        loopDurationMs: 32_000,
      });
    });

    expect(await screen.findByTestId('vision-offline-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    const updatedListOffline = within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem');
    expect(updatedListOffline[0]!.textContent).toContain('A1');
    expect(updatedListOffline[0]!.textContent).toContain('Unknown');
    expect(updatedListOffline[1]!.textContent).toContain('A2');
    expect(updatedListOffline[1]!.textContent).toContain('Unknown');
    expect(updatedListOffline[2]!.textContent).toContain('B1');
    expect(updatedListOffline[2]!.textContent).toContain('Unmonitored');

    act(() => {
      createdSources[0]!.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: false,
        healthStatus: 'DISABLED',
        serverNow: '2026-12-12T06:00:35.000Z',
        loopEpochAt: '2026-12-12T06:00:00.000Z',
        loopDurationMs: 32_000,
      });
    });

    expect(await screen.findByTestId('vision-disabled-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    const updatedListDisabled = within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem');
    expect(updatedListDisabled[0]!.textContent).toContain('Unknown');
    expect(updatedListDisabled[1]!.textContent).toContain('Unknown');
    expect(updatedListDisabled[2]!.textContent).toContain('Unmonitored');
  });

  it('R28D RED: switches chips to Unknown on 10s poll fallback OFFLINE and survives transient 503 during poll', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    let mode: 'online' | '503' | 'offline' = 'online';
    const client = createApiClient({
      fetchImpl: async () => {
        if (mode === '503') {
          return new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', status: 503 }), {
            status: 503,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (mode === 'offline') {
          return new Response(
            JSON.stringify(
              makeCameraMetadata({
                healthStatus: 'OFFLINE',
                overlays: makeCameraMetadata().overlays.map((ov) => ({
                  ...ov,
                  visionStatus: 'UNKNOWN',
                  effectiveStatus: 'AVAILABLE',
                  provenance: 'DEFAULT',
                  confidence: null,
                  observedAt: null,
                })),
              }),
            ),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify(makeCameraMetadata()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const createdSources: MockEventSource[] = [];
    const onPollFallback = vi.fn();
    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel
            roomCode="D4-201"
            apiClient={client}
            eventSourceFactory={(url, init) => {
              const es = new MockEventSource(url, init);
              createdSources.push(es);
              return es;
            }}
            onClose={vi.fn()}
            onPollFallback={onPollFallback}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('vision-overlay-list').textContent).toContain('Occupied');

    // Disconnect SSE, encounter transient 503 on first poll -> must NOT blow away metadata or kill SSE
    mode = '503';
    act(() => {
      createdSources[0]!.emitError();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(VISION_POLL_FALLBACK_INTERVAL_MS);
    });
    expect(onPollFallback).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('vision-unavailable-state')).toBeNull();
    expect(screen.getByTestId('vision-overlay-list')).toBeTruthy();

    // Next poll returns OFFLINE -> chips show Unknown and video unmounts
    mode = 'offline';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(VISION_POLL_FALLBACK_INTERVAL_MS);
    });
    expect(screen.getByTestId('vision-offline-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    expect(screen.getByTestId('vision-overlay-list').textContent).toContain('Unknown');
  });

  it('R28D RED: refetches metadata, clears streamError, and remounts video on SSE recovery to ONLINE', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    let cameraFetchCount = 0;
    let isRecovered = false;
    const client = createApiClient({
      fetchImpl: async () => {
        cameraFetchCount += 1;
        return new Response(
          JSON.stringify(
            makeCameraMetadata({
              loopEpochAt: isRecovered
                ? '2026-12-12T06:01:00.000Z'
                : '2026-12-12T06:00:00.000Z',
              serverNow: isRecovered
                ? '2026-12-12T06:01:02.000Z'
                : '2026-12-12T06:00:10.000Z',
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const createdSources: MockEventSource[] = [];
    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel
            roomCode="D4-201"
            apiClient={client}
            eventSourceFactory={(url, init) => {
              const es = new MockEventSource(url, init);
              createdSources.push(es);
              return es;
            }}
            onClose={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    const firstVideo = await screen.findByTestId('vision-video-element');
    await waitFor(() => {
      expect(createdSources).toHaveLength(1);
    });
    const fetchesBeforeRecovery = cameraFetchCount;

    // Simulate stream 503 error before sweeper marks OFFLINE
    fireEvent.error(firstVideo);
    expect(await screen.findByTestId('vision-stream-error')).toBeTruthy();

    act(() => {
      createdSources[0]!.emitOpen();
      createdSources[0]!.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'OFFLINE',
        serverNow: '2026-12-12T06:00:30.000Z',
        loopEpochAt: '2026-12-12T06:00:00.000Z',
        loopDurationMs: 32_000,
      });
    });
    expect(await screen.findByTestId('vision-offline-state')).toBeTruthy();

    // Backend recovers -> SSE ONLINE with new loopEpochAt
    isRecovered = true;
    act(() => {
      createdSources[0]!.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'ONLINE',
        serverNow: '2026-12-12T06:01:02.000Z',
        loopEpochAt: '2026-12-12T06:01:00.000Z',
        loopDurationMs: 32_000,
      });
    });

    await waitFor(() => {
      expect(cameraFetchCount).toBeGreaterThan(fetchesBeforeRecovery);
      expect(screen.queryByTestId('vision-stream-error')).toBeNull();
      expect(screen.queryByTestId('vision-offline-state')).toBeNull();
      const video = screen.getByTestId('vision-video-element');
      expect(video.getAttribute('src')).toBe('/api/v1/rooms/D4-201/camera/stream');
      expect(screen.getByTestId('vision-overlay-list').textContent).toContain('Occupied');
    });
  });

  it('R28D Challenger Regression: stale in-flight poll getRoomCamera must NOT overwrite newer SSE OFFLINE or vision-desk-update state', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const createDeferred = <T,>() => {
      let resolve!: (value: T) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const freeOverlays: readonly RoomCameraOverlayItem[] = [
      {
        deskId: 201,
        deskCode: 'A1',
        monitored: true,
        visionStatus: 'FREE',
        effectiveStatus: 'AVAILABLE',
        provenance: 'CAMERA',
        confidence: 0.92,
        observedAt: '2026-12-12T06:00:10.000Z',
        polygon: [
          [0.1, 0.2],
          [0.4, 0.2],
          [0.4, 0.6],
          [0.1, 0.6],
        ],
      },
    ];
    const staleOnlineFreeMetadata = makeCameraMetadata({
      healthStatus: 'ONLINE',
      enabled: true,
      overlays: freeOverlays,
    });

    const pollDeferred = createDeferred<Response>();
    const recoveryDeferred = createDeferred<Response>();
    let fetchCount = 0;

    const baseClient = createApiClient({
      fetchImpl: async () => {
        fetchCount += 1;
        if (fetchCount === 1) {
          return new Response(JSON.stringify(staleOnlineFreeMetadata), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (fetchCount === 2) {
          return pollDeferred.promise;
        }
        if (fetchCount === 3) {
          return recoveryDeferred.promise;
        }
        return new Response(JSON.stringify(staleOnlineFreeMetadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    const requestPromises: Array<Promise<unknown>> = [];
    const origRequest = baseClient.request.bind(baseClient);
    const client: typeof baseClient = {
      request: <T,>(path: string, options?: Parameters<typeof baseClient.request>[1]) => {
        const promise = origRequest<T>(path, options);
        requestPromises.push(promise);
        return promise;
      },
    };

    const createdSources: MockEventSource[] = [];
    const onOverlaysUpdate = vi.fn();
    const onPollFallback = vi.fn();

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <RoomCameraPanel
            roomCode="D4-201"
            apiClient={client}
            eventSourceFactory={(url, init) => {
              const es = new MockEventSource(url, init);
              createdSources.push(es);
              return es;
            }}
            onClose={vi.fn()}
            onOverlaysUpdate={onOverlaysUpdate}
            onPollFallback={onPollFallback}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    // 1. Mount RoomCameraPanel (ONLINE, A1=FREE)
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchCount).toBe(1);
    expect(screen.getByTestId('vision-video-element')).toBeTruthy();
    expect(within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem')[0]!.textContent).toContain(
      'Free',
    );
    expect(createdSources).toHaveLength(1);
    act(() => {
      createdSources[0]!.emitOpen();
    });

    // 2. Trigger SSE onerror -> enter fallback polling (10s) so handlePollFallback starts slow deferred getRoomCamera()
    act(() => {
      createdSources[0]!.emitError();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(VISION_POLL_FALLBACK_INTERVAL_MS);
    });
    expect(onPollFallback).toHaveBeenCalledTimes(1);
    expect(fetchCount).toBe(2);
    expect(createdSources.length).toBeGreaterThanOrEqual(2);

    // 3. While poll getRoomCamera() is still pending, emit SSE camera-status-update (OFFLINE, enabled: true)
    const activeSource = createdSources[createdSources.length - 1]!;
    act(() => {
      activeSource.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'OFFLINE',
        serverNow: '2026-12-12T06:00:25.000Z',
        loopEpochAt: '2026-12-12T06:00:00.000Z',
        loopDurationMs: 32_000,
      });
    });
    expect(screen.getByTestId('vision-offline-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    expect(within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem')[0]!.textContent).toContain(
      'Unknown',
    );

    // 4. Resolve stale deferred poll getRoomCamera() with old ONLINE payload
    await act(async () => {
      pollDeferred.resolve(
        new Response(JSON.stringify(staleOnlineFreeMetadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await requestPromises[1];
      await Promise.resolve();
    });

    // 5. Must stay in vision-offline-state with Unknown chips and NOT revert to ONLINE or remount <video>
    expect(screen.getByTestId('vision-offline-state')).toBeTruthy();
    expect(screen.queryByTestId('vision-video-element')).toBeNull();
    expect(screen.getByTestId('vision-health-badge').textContent).toBe('Offline');
    const listAfterStalePoll = within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem');
    expect(listAfterStalePoll[0]!.textContent).toContain('A1');
    expect(listAfterStalePoll[0]!.textContent).toContain('Unknown');
    expect(screen.getByTestId('vision-overlay-list').textContent).not.toContain('Free');

    // 6. Symmetric case: ONLINE recovery getRoomCamera pending while newer SSE vision-desk-update (A1=OCCUPIED) arrives
    act(() => {
      activeSource.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'ONLINE',
        serverNow: '2026-12-12T06:00:35.000Z',
        loopEpochAt: '2026-12-12T06:00:30.000Z',
        loopDurationMs: 32_000,
      });
    });
    expect(fetchCount).toBe(3);

    const occupiedOverlays: readonly RoomCameraOverlayItem[] = [
      {
        ...freeOverlays[0]!,
        visionStatus: 'OCCUPIED',
        effectiveStatus: 'IN_USE',
        confidence: 0.96,
        observedAt: '2026-12-12T06:00:40.000Z',
      },
    ];
    act(() => {
      activeSource.emitNamedEvent('vision-desk-update', {
        eventType: 'vision-desk-update',
        roomCode: 'D4-201',
        serverNow: '2026-12-12T06:00:40.000Z',
        overlays: occupiedOverlays,
      });
    });
    expect(screen.getByTestId('vision-video-element')).toBeTruthy();
    expect(within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem')[0]!.textContent).toContain(
      'Occupied',
    );

    // Resolve stale recovery getRoomCamera (A1=FREE) -> must NOT overwrite A1=OCCUPIED
    await act(async () => {
      recoveryDeferred.resolve(
        new Response(JSON.stringify(staleOnlineFreeMetadata), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await requestPromises[2];
      await Promise.resolve();
    });

    const listAfterStaleRecovery = within(screen.getByTestId('vision-overlay-list')).getAllByRole('listitem');
    expect(listAfterStaleRecovery[0]!.textContent).toContain('A1');
    expect(listAfterStaleRecovery[0]!.textContent).toContain('Occupied');
    expect(screen.getByTestId('vision-overlay-list').textContent).not.toContain('Free');
    expect(onOverlaysUpdate).toHaveBeenLastCalledWith(occupiedOverlays);
  });
});
