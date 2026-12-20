import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import { ApiError } from '../../api/problemDetail';
import type { CurrentShiftsResponse } from '../../api/types';
import { MotionShell } from '../../components/Layout/MotionShell';
import { ClockProvider } from '../../config/clock';
import { I18nProvider, useI18n } from '../../i18n';
import { RouterProvider, Routes } from '../../router';
import { HUST_DEFAULT_BUILDINGS } from '../spatial';
import * as webglSupport from '../spatial/webglSupport';
import { AuthProvider } from '../auth';
import type { WorkspaceController } from '../workspace';
import { useWorkspaceController } from '../workspace';
import {
  OutletMapWorkspace,
  SHIFT_RETRY_BACKOFF_MS,
  computeNextShiftBoundaryDelayMs,
  getShiftRefreshRetryDelayMs,
} from './OutletMapWorkspace';

function chooseSelectOption(triggerLabel: string | RegExp, optionName: string | RegExp): void {
  const trigger = screen.getByRole('combobox', { name: triggerLabel });
  fireEvent.click(trigger);
  const listbox = document.body.querySelector('[role="listbox"][data-pl-select-open="true"]');
  if (!listbox) {
    throw new Error(`Select listbox did not open for trigger ${String(triggerLabel)}`);
  }
  const option = within(listbox as HTMLElement).getByRole('option', { name: optionName });
  fireEvent.click(option);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'visibilityState');
  window.localStorage.clear();
  window.history.replaceState(null, '', '/map');
});

const MOCK_D9_ROOMS = [
  {
    code: 'D9-306',
    nameVi: 'Giảng đường D9-306',
    nameEn: 'Lecture Hall D9-306',
    nameJa: 'D9-306',
    buildingCode: 'D9',
    floorNumber: 3,
    roomProfile: 'LECTURE_TIERED' as const,
    capacitySeats: 144,
    layoutWidth: 4,
    layoutHeight: 6,
    noiseLevel: 'MODERATE' as const,
    hasNearWindow: true,
    freePorts: 10,
    totalPorts: 16,
  },
];

function makeWorkspaceStub(): WorkspaceController {
  return {
    theme: 'light',
    toggleTheme: vi.fn(),
    activeTab: 'outlet-map',
    setActiveTab: vi.fn(),
    health: { kind: 'checking' },
    retryHealth: vi.fn(),
    apiClient: createApiClient(),
    tickNowMs: Date.now(),
    studentCode: '20235768',
    requireStudentCode: vi.fn().mockReturnValue('20235768'),
    requireStudentIdentity: vi.fn().mockReturnValue({
      authorized: true,
      studentCode: '20235768',
    }),
    staffSession: null,
    loginStaff: vi.fn().mockResolvedValue(true),
    logoutStaff: vi.fn(),
    counters: [],
    countersLoading: false,
    lendingPolicy: {
      allowedDurationsMinutes: [30, 60, 90, 120],
      defaultDurationMinutes: 120,
      maxLoanDurationMinutes: 120,
      extensionWindowMinutes: 5,
      loanReminderMinutes: 5,
    },
    refreshCounters: vi.fn().mockResolvedValue(undefined),
    refreshLendingPolicy: vi.fn().mockResolvedValue(undefined),
    activeDesk: null,
    setActiveDesk: vi.fn(),
    lendingStatus: { activeHold: null, activeLoan: null, history: [] },
    setLendingStatus: vi.fn(),
    refreshStudentState: vi.fn().mockResolvedValue(undefined),
    handleLeaveActiveDesk: vi.fn().mockResolvedValue(undefined),
    isLeavingDesk: false,
    deskMutationSeq: 0,
    lendingMutationSeq: 0,
    applyAiStateChanges: vi.fn(),
    getAiAuthToken: vi.fn().mockReturnValue(null),
    refreshAiAuthToken: vi.fn().mockResolvedValue(null),
    preferredCounterId: null,
    setPreferredCounterId: vi.fn(),
    jumpToLending: vi.fn(),
    roomJumpTarget: null,
    jumpToDeskRoom: vi.fn(),
    acknowledgeRoomJump: vi.fn(),
    actionBanner: null,
    setActionBanner: vi.fn(),
    handleApiError: vi.fn().mockReturnValue(null),
    rateLimitRemainingSeconds: 0,
    isLendingSseSuperseded: false,
    reconnectLendingSse: vi.fn(),
  };
}

function mockWorkspaceFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
    if (url.includes('/api/v1/shifts/current')) {
      return new Response(
        JSON.stringify({
          currentShift: {
            id: 1,
            code: 'CA_2',
            nameVi: 'Ca 2',
            nameEn: 'Shift 2',
            nameJa: '2限',
            startTime: '09:20',
            endTime: '11:50',
            active: true,
          },
          allShifts: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/topology/buildings')) {
      return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/v1/rooms/floor-map')) {
      const parsed = new URL(url, 'http://localhost');
      const buildingCode = parsed.searchParams.get('buildingCode') ?? 'D9';
      const floorNumber = Number(parsed.searchParams.get('floorNumber') ?? '3');
      const floorRoom =
        buildingCode === 'TC'
          ? {
              ...MOCK_D9_ROOMS[0],
              code: 'TC-204',
              nameVi: 'Phòng tự học TC-204',
              nameEn: 'Study Room TC-204',
              nameJa: '自習室 TC-204',
              buildingCode: 'TC',
              floorNumber,
            }
          : buildingCode === 'TQB'
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber,
              }
            : { ...MOCK_D9_ROOMS[0], buildingCode, floorNumber };
      return new Response(
        JSON.stringify({
          buildingCode,
          floorNumber,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: floorRoom,
              desks: [
                {
                  id: 501,
                  deskCode: 'A1',
                  gridX: 1,
                  gridY: 1,
                  elevationLevel: 0,
                  zone: 'WALL_OUTLET',
                  hasOutlet: true,
                  status: 'AVAILABLE',
                  totalPorts: 2,
                  freePorts: 2,
                  outletTypes: ['TWO_PIN'],
                  extensionCordRecommended: false,
                  activeHolderMasked: null,
                  lastVerifiedAt: null,
                  ports: [],
                },
              ],
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D9-306/map') || url.includes('/api/v1/rooms/TQB-301/map')) {
      const isTqb = url.includes('TQB-301');
      return new Response(
        JSON.stringify({
          room: isTqb
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber: 3,
              }
            : MOCK_D9_ROOMS[0],
          desks: [
            {
              id: 501,
              deskCode: 'A1',
              gridX: 1,
              gridY: 1,
              elevationLevel: 0,
              zone: 'WALL_OUTLET',
              hasOutlet: true,
              status: 'AVAILABLE',
              totalPorts: 2,
              freePorts: 2,
              outletTypes: ['TWO_PIN'],
              extensionCordRecommended: false,
              activeHolderMasked: null,
              lastVerifiedAt: null,
              ports: [],
            },
          ],
          nearbyAvailableRooms: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms')) {
      const parsed = new URL(url, 'http://localhost');
      const query = parsed.searchParams.get('query');
      const buildingCode = parsed.searchParams.get('buildingCode');
      if (query === 'C7-E301') {
        return new Response(
          JSON.stringify({
            rooms: [],
            contextualGuidance: {
              queriedCode: 'C7-E301',
              buildingCode: 'C7',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 199.7,
              walkMinutes: 3,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (buildingCode === 'D9' && !query) {
        return new Response(
          JSON.stringify({ rooms: MOCK_D9_ROOMS }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (buildingCode === 'TC' && !query) {
        return new Response(
          JSON.stringify({
            rooms: [
              {
                ...MOCK_D9_ROOMS[0],
                code: 'TC-204',
                nameVi: 'Phòng tự học TC-204',
                nameEn: 'Study Room TC-204',
                nameJa: '自習室 TC-204',
                buildingCode: 'TC',
                floorNumber: 2,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (buildingCode === 'TQB' && !query) {
        return new Response(
          JSON.stringify({
            rooms: [
              {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber: 3,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function renderOutletMap(options?: { readonly strictMode?: boolean }) {
  const workspace = makeWorkspaceStub();
  const element = <OutletMapWorkspace workspace={workspace} />;
  const tree = (
    <MotionShell>
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <Routes
            routes={[
              { path: '/map', element },
              { path: '/map/:buildingCode', element },
              { path: '/map/:buildingCode/floor/:floorNumber', element },
              { path: '/map/:buildingCode/:roomCode', element },
            ]}
          />
        </RouterProvider>
      </I18nProvider>
    </MotionShell>
  );
  return render(options?.strictMode ? <StrictMode>{tree}</StrictMode> : tree);
}

describe('OutletMapWorkspace M3 behaviors', () => {
  it('Bug #3: clears searchInput and searchQuery atomically when jumping C7 -> TQB and syncs URL to /map/TQB and /map/TQB/TQB-301', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map');

    renderOutletMap();

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    const jumpBtn = await screen.findByRole('button', { name: /Đi tới tòa TQB gần nhất/ });
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(window.location.pathname).toBe('/map/TQB');
      expect(document.querySelector('[data-room-code="TQB-301"]')).not.toBeNull();
    });

    const tqbFetchesWithoutQuery = fetchSpy.mock.calls.filter(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/v1/rooms?') && url.includes('buildingCode=TQB') && !url.includes('query=');
    });
    expect(tqbFetchesWithoutQuery.length).toBeGreaterThanOrEqual(1);

    // Floor-first drill-down: click Floor 3 -> Floor Focus -> click room TQB-301 -> /map/TQB/TQB-301
    fireEvent.click(screen.getAllByRole('button', { name: /Tầng 3/ })[0]!);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/TQB/floor/3');
    });
    fireEvent.click((await screen.findAllByRole('button', { name: /TQB-301/ }))[0]!);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/TQB/TQB-301');
    });
  });

  it('persists viewMode to localStorage ONLY on user-selected change, never on WebGL fallback', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map');

    const { unmount } = renderOutletMap();

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain('WebGL');
    });
    expect(window.localStorage.getItem('powerlink.spatial.viewMode')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Bản vẽ 2D' }));
    expect(window.localStorage.getItem('powerlink.spatial.viewMode')).toBe('2d');
    unmount();

    // Re-mounting reads persisted '2d' mode cleanly without WebGL notice
    const { container } = renderOutletMap();
    await waitFor(() => {
      expect(container.querySelector('[data-spatial-mode="2d"]')).not.toBeNull();
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('1C: clears searchInput and searchQuery on popstate URL navigation to /map/D9 and loads D9 rooms', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map');

    renderOutletMap();

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    await screen.findByRole('button', { name: /Đi tới tòa TQB gần nhất/ });

    // Simulate browser Back/Forward navigation to /map/D9
    window.history.pushState(null, '', '/map/D9');
    window.dispatchEvent(new PopStateEvent('popstate'));

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(document.querySelector('[data-spatial-level="building"]')).not.toBeNull();
      expect(document.querySelector('[data-room-code="D9-306"]')).not.toBeNull();
    });

    const d9FetchesWithoutQuery = fetchSpy.mock.calls.filter(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/v1/rooms?') && url.includes('buildingCode=D9') && !url.includes('query=');
    });
    expect(d9FetchesWithoutQuery.length).toBeGreaterThanOrEqual(1);
  });

  it('1D: clears filters.searchQuery when clicking a contextual landmark (C7) so subsequent filter toggles omit stale query', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map');

    const { container } = renderOutletMap();

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    await screen.findByRole('button', { name: /Đi tới tòa TQB gần nhất/ });

    // Return to campus and click contextual building C7 from campus schematic to clear searchQuery
    fireEvent.click(screen.getByRole('button', { name: 'Về toàn khuôn viên' }));
    const c7Btn = container.querySelector('.pl-bp-building-btn[data-building-code="C7"]') as HTMLButtonElement;
    expect(c7Btn).not.toBeNull();
    fireEvent.click(c7Btn);

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(window.location.pathname).toBe('/map/C7');
    });

    const callCountBeforeFilter = fetchSpy.mock.calls.length;
    const onlyAvailableCheckbox = screen.getByRole('checkbox');
    fireEvent.click(onlyAvailableCheckbox);

    await waitFor(() => {
      const postFilterRoomCalls = fetchSpy.mock.calls
        .slice(callCountBeforeFilter)
        .map(([input]) =>
          typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
        )
        .filter((url) => url.includes('/api/v1/rooms'));
      expect(postFilterRoomCalls.length).toBeGreaterThanOrEqual(1);
      for (const url of postFilterRoomCalls) {
        expect(url).toContain('onlyAvailable=true');
        expect(url).not.toContain('query=C7-E301');
      }
    });
  });

  it('1E-1: refetches campus-wide rooms without buildingCode=D9 or query= when popstate navigates back to /map', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map');

    renderOutletMap();

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    const jumpBtn = await screen.findByRole('button', { name: /Đi tới tòa TQB gần nhất/ });
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/TQB');
      expect(searchInput.value).toBe('');
      expect(document.querySelector('[data-room-code="TQB-301"]')).not.toBeNull();
    });

    const callCountBeforePop = fetchSpy.mock.calls.length;
    window.history.pushState(null, '', '/map');
    window.dispatchEvent(new PopStateEvent('popstate'));

    await waitFor(() => {
      const postPopRoomCalls = fetchSpy.mock.calls
        .slice(callCountBeforePop)
        .map(([input]) =>
          typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
        )
        .filter((url) => url.includes('/api/v1/rooms'));
      expect(
        postPopRoomCalls.some(
          (url) => !url.includes('buildingCode=TQB') && !url.includes('query='),
        ),
      ).toBe(true);
    });
    expect(searchInput.value).toBe('');

    const callCountBeforeFilter = fetchSpy.mock.calls.length;
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      const postFilterCalls = fetchSpy.mock.calls
        .slice(callCountBeforeFilter)
        .map(([input]) =>
          typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
        )
        .filter((url) => url.includes('/api/v1/rooms'));
      expect(postFilterCalls.length).toBeGreaterThanOrEqual(1);
      for (const url of postFilterCalls) {
        expect(url).toContain('onlyAvailable=true');
        expect(url).not.toContain('buildingCode=TQB');
        expect(url).not.toContain('query=');
      }
    });
  });

  it('1E-2: clears searchInput, filters.searchQuery, and filters.buildingCode when popstate returns from /map/D9 after search', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9');

    renderOutletMap();

    await waitFor(() => {
      expect(document.querySelector('[data-room-code="D9-306"]')).not.toBeNull();
    });

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    await screen.findByRole('button', { name: /Đi tới tòa TQB gần nhất/ });
    expect(searchInput.value).toBe('C7-E301');

    const callCountBeforePop = fetchSpy.mock.calls.length;
    window.history.pushState(null, '', '/map');
    window.dispatchEvent(new PopStateEvent('popstate'));

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(screen.queryByRole('button', { name: /Đi tới tòa TQB gần nhất/ })).toBeNull();
      expect(document.querySelector('[data-spatial-level="campus"]')).not.toBeNull();
      const postPopRoomCalls = fetchSpy.mock.calls
        .slice(callCountBeforePop)
        .map(([input]) =>
          typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
        )
        .filter((url) => url.includes('/api/v1/rooms'));
      expect(
        postPopRoomCalls.some(
          (url) => !url.includes('buildingCode=D9') && !url.includes('query='),
        ),
      ).toBe(true);
    });

    const callCountBeforeFilter = fetchSpy.mock.calls.length;
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      const postFilterCalls = fetchSpy.mock.calls
        .slice(callCountBeforeFilter)
        .map(([input]) =>
          typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
        )
        .filter((url) => url.includes('/api/v1/rooms'));
      expect(postFilterCalls.length).toBeGreaterThanOrEqual(1);
      for (const url of postFilterCalls) {
        expect(url).toContain('onlyAvailable=true');
        expect(url).not.toContain('buildingCode=D9');
        expect(url).not.toContain('query=C7-E301');
      }
    });
  });

  it('1F-3: settles at building level with D9 rooms loaded when mounted inside StrictMode at /map/D9', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9');

    const { container } = renderOutletMap({ strictMode: true });

    await waitFor(() => {
      const stageRegion = container.querySelector('[data-spatial-level]');
      expect(stageRegion?.getAttribute('data-spatial-level')).toBe('building');
      expect(document.querySelector('[data-room-code="D9-306"]')).not.toBeNull();
    });

    const d9Fetches = fetchSpy.mock.calls.filter(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/v1/rooms?') && url.includes('buildingCode=D9') && !url.includes('query=');
    });
    expect(d9Fetches.length).toBeGreaterThanOrEqual(1);
  });

  it('1F-4: settles at room level with D9-306 loaded when mounted inside StrictMode at /map/D9/D9-306', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9/D9-306');

    const { container } = renderOutletMap({ strictMode: true });

    await waitFor(() => {
      const stageRegion = container.querySelector('[data-spatial-level]');
      expect(stageRegion?.getAttribute('data-spatial-level')).toBe('room');
      expect(screen.getAllByText(/D9-306/).length).toBeGreaterThan(0);
    });

    const roomMapFetches = fetchSpy.mock.calls.filter(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/v1/rooms/D9-306/map');
    });
    expect(roomMapFetches.length).toBeGreaterThanOrEqual(1);
  });

  it('derives OutletFilterBar active buildings dynamically from powerLinkEnabled buildings with fallback when empty', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const customizedBuildings = HUST_DEFAULT_BUILDINGS.map((b) =>
      b.code === 'C7' ? { ...b, powerLinkEnabled: true } : b,
    );
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(customizedBuildings), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    window.history.replaceState(null, '', '/map');

    renderOutletMap();

    const buildingSelect = await screen.findByRole('combobox', { name: 'Tòa nhà' });
    await waitFor(() => {
      if (buildingSelect.getAttribute('aria-expanded') !== 'true') {
        fireEvent.click(buildingSelect);
      }
      const listbox = document.body.querySelector('[role="listbox"][data-pl-select-open="true"]') as HTMLElement;
      expect(listbox).not.toBeNull();
      const labels = within(listbox)
        .getAllByRole('option')
        .map((o) => o.textContent ?? '');
      expect(labels).toContain('C7');
      expect(labels).toContain('D9');
      expect(labels).not.toContain('C1');
    });
  });

  it('M6 Finding #3: toggles has-desk-selected on .pl-ws-outlet-grid when selecting and closing a desk', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9/D9-306');

    const { container } = renderOutletMap();

    const grid = container.querySelector('.pl-ws-outlet-grid') as HTMLElement;
    expect(grid.classList.contains('has-desk-selected')).toBe(false);

    const deskBtn = await screen.findByRole('button', { name: /Bàn A1/ });
    fireEvent.click(deskBtn);

    await waitFor(() => {
      expect(grid.classList.contains('has-desk-selected')).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    await waitFor(() => {
      expect(grid.classList.contains('has-desk-selected')).toBe(false);
    });
  });

  it('F3 HIGH-1: preserves filtered rooms and skips re-fetch when switching vi -> en -> ja', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const filteredRoom = {
      ...MOCK_D9_ROOMS[0]!,
      code: 'TC-204',
      nameVi: 'Phòng TC-204',
      nameEn: 'Room TC-204',
      nameJa: 'TC-204室',
      buildingCode: 'TC',
      floorNumber: 2,
    };

    const roomFetchUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify({ currentShift: null, allShifts: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        roomFetchUrls.push(url);
        const parsed = new URL(url, 'http://localhost');
        const buildingCode = parsed.searchParams.get('buildingCode');
        return new Response(
          JSON.stringify({
            rooms: buildingCode === 'TC' ? [filteredRoom] : MOCK_D9_ROOMS,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    function LangSwitchBar() {
      const { setLanguage } = useI18n();
      return (
        <div>
          <button type="button" onClick={() => setLanguage('en')}>
            switch-en
          </button>
          <button type="button" onClick={() => setLanguage('ja')}>
            switch-ja
          </button>
        </div>
      );
    }

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map');
    render(
      <MotionShell>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <LangSwitchBar />
            <Routes
              routes={[{ path: '/map', element: <OutletMapWorkspace workspace={workspace} /> }]}
            />
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );

    expect(await screen.findByRole('combobox', { name: 'Tòa nhà' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /\bD9\b/ })).toBeTruthy();

    chooseSelectOption('Tòa nhà', 'TC');
    await waitFor(() => {
      expect(roomFetchUrls.some((url) => url.includes('buildingCode=TC'))).toBe(true);
    });

    const fetchesBeforeLangSwitch = roomFetchUrls.length;
    fireEvent.click(screen.getByRole('button', { name: 'switch-en' }));
    expect(await screen.findByRole('combobox', { name: 'Building' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'switch-ja' }));
    expect(await screen.findByRole('combobox', { name: '建物' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '検索' })).toBeTruthy();
    expect(roomFetchUrls.length).toBe(fetchesBeforeLangSwitch);
  });

  it('F3 MEDIUM-1: resyncs student state and room map when check-in fails with 409 NO_FREE_PORTS', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    const workspace = makeWorkspaceStub();
    const apiErr = new ApiError({ status: 409, code: 'NO_FREE_PORTS' });
    vi.spyOn(workspace.apiClient, 'request').mockImplementation(async (path, opts) => {
      if (path.includes('/check-in')) {
        throw apiErr;
      }
      const res = await fetchSpy.getMockImplementation()!(
        `/api${path}`,
        opts as RequestInit | undefined,
      );
      if (res.status === 204) {
        return undefined as never;
      }
      return (await res.json()) as never;
    });

    window.history.replaceState(null, '', '/map/D9/D9-306');
    render(
      <MotionShell>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <Routes
              routes={[
                { path: '/map/:buildingCode/:roomCode', element: <OutletMapWorkspace workspace={workspace} /> },
              ]}
            />
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );

    const deskBtn = await screen.findByRole('button', { name: /Bàn A1/ });
    fireEvent.click(deskBtn);
    const checkInBtn = await screen.findByRole('button', { name: /Nhận chỗ tại bàn này/ });
    fireEvent.click(checkInBtn);

    await waitFor(() => {
      expect(workspace.handleApiError).toHaveBeenCalledWith(apiErr, 'student');
      expect(workspace.refreshStudentState).toHaveBeenCalled();
    });
  });

  it('R14 fail-first (B3): omits preview selectedShiftCode when checking in or switching desks', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const sentCheckInPayloads: Array<Record<string, unknown>> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 2,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [
              {
                id: 2,
                code: 'CA_2',
                nameVi: 'Ca 2',
                nameEn: 'Shift 2',
                nameJa: '2限',
                startTime: '09:20',
                endTime: '11:50',
                active: true,
              },
              {
                id: 3,
                code: 'CA_3',
                nameVi: 'Ca 3',
                nameEn: 'Shift 3',
                nameJa: '3限',
                startTime: '12:30',
                endTime: '15:00',
                active: false,
              },
            ],
            checkInOpen: true,
            activeCheckInShiftCode: 'CA_2',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
      const parsed = new URL(url, 'http://localhost');
      const buildingCode = parsed.searchParams.get('buildingCode') ?? 'D9';
      const floorNumber = Number(parsed.searchParams.get('floorNumber') ?? '3');
      const floorRoom =
        buildingCode === 'TC'
          ? {
              ...MOCK_D9_ROOMS[0],
              code: 'TC-204',
              nameVi: 'Phòng tự học TC-204',
              nameEn: 'Study Room TC-204',
              nameJa: '自習室 TC-204',
              buildingCode: 'TC',
              floorNumber,
            }
          : buildingCode === 'TQB'
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber,
              }
            : { ...MOCK_D9_ROOMS[0], buildingCode, floorNumber };
      return new Response(
        JSON.stringify({
          buildingCode,
          floorNumber,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: floorRoom,
              desks: [
                {
                  id: 501,
                  deskCode: 'A1',
                  gridX: 1,
                  gridY: 1,
                  elevationLevel: 0,
                  zone: 'WALL_OUTLET',
                  hasOutlet: true,
                  status: 'AVAILABLE',
                  totalPorts: 2,
                  freePorts: 2,
                  outletTypes: ['TWO_PIN'],
                  extensionCordRecommended: false,
                  activeHolderMasked: null,
                  lastVerifiedAt: null,
                  ports: [],
                },
              ],
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(
          JSON.stringify({
            room: MOCK_D9_ROOMS[0],
            desks: [
              {
                id: 501,
                deskCode: 'A1',
                gridX: 1,
                gridY: 1,
                elevationLevel: 0,
                zone: 'WALL_OUTLET',
                hasOutlet: true,
                status: 'AVAILABLE',
                totalPorts: 2,
                freePorts: 2,
                outletTypes: ['TWO_PIN'],
                extensionCordRecommended: false,
                activeHolderMasked: null,
                lastVerifiedAt: null,
                ports: [],
              },
            ],
            nearbyAvailableRooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(
          JSON.stringify({ rooms: MOCK_D9_ROOMS, resolvedShiftCode: 'CA_3', previewNextShift: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/check-in')) {
        const parsed = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
        sentCheckInPayloads.push(parsed);
        return new Response(
          JSON.stringify({
            sessionId: 901,
            deskId: 501,
            deskCode: 'A1',
            roomCode: 'D9-306',
            status: 'ACTIVE',
            checkedInAt: '2026-12-01T09:25:00Z',
            autoResetAt: '2026-12-01T11:50:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map/D9/D9-306');
    render(
      <MotionShell>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <Routes
              routes={[
                { path: '/map/:buildingCode/:roomCode', element: <OutletMapWorkspace workspace={workspace} /> },
              ]}
            />
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );

    await screen.findByRole('combobox', {
      name: 'Select academic shift to inspect outlet availability',
    });
    chooseSelectOption(
      'Select academic shift to inspect outlet availability',
      /^Shift 3/,
    );

    const deskBtn = await screen.findByRole('button', { name: /\bA1\b/ });
    fireEvent.click(deskBtn);
    const checkInBtn = await screen.findByRole('button', { name: /Check in to this desk/ });
    fireEvent.click(checkInBtn);

    await waitFor(() => {
      expect(sentCheckInPayloads.length).toBe(1);
    });
    expect(sentCheckInPayloads[0]?.shiftCode).toBeUndefined();
  });

  it('overlays OSM campus spatial fields from HUST_DEFAULT_BUILDINGS onto legacy API buildings while keeping live telemetry', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const d9Canonical = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D9')!;
    const legacyApiBuildings = HUST_DEFAULT_BUILDINGS.map((building) =>
      building.code === 'D9'
        ? {
            ...building,
            mapX: 99,
            mapZ: -99,
            footprintW: 2,
            footprintD: 2,
            height: 1,
            floors: 99,
            silhouetteType: 'CONTEXTUAL_SLAB' as const,
            rotationY: 1.5,
            availablePortsCount: 88,
            totalDesks: 120,
          }
        : building,
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(legacyApiBuildings), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/map');
    const { container } = renderOutletMap();

    const d9Button = await waitFor(() => {
      const btn = container.querySelector(
        '.pl-bp-building-btn[data-building-code="D9"]',
      ) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      expect(btn?.textContent).toContain('88');
      return btn!;
    });

    const expectedLeft = Number((((d9Canonical.mapX - -68) / 136) * 100).toFixed(2));
    const expectedWidth = Number(((d9Canonical.footprintW / 136) * 100).toFixed(2));
    expect(Number.parseFloat(d9Button.style.left)).toBeCloseTo(expectedLeft, 2);
    expect(Number.parseFloat(d9Button.style.width)).toBeCloseTo(expectedWidth, 2);
  });
});

function makeShiftResponse(overrides: {
  readonly code: CurrentShiftsResponse['currentShift']['code'];
  readonly startTime: string;
  readonly endTime: string;
  readonly active: boolean;
  readonly checkInOpen: boolean;
  readonly activeCheckInShiftCode: CurrentShiftsResponse['activeCheckInShiftCode'];
  readonly nextBoundaryAt?: string | null;
}): CurrentShiftsResponse {
  return {
    currentShift: {
      id: overrides.active ? 5 : 0,
      code: overrides.code,
      nameVi: overrides.code === 'BETWEEN_SHIFTS' ? 'Chuyển tiếp giữa ca' : 'Giờ tự học',
      nameEn: overrides.code === 'BETWEEN_SHIFTS' ? 'Transition Between Shifts' : 'Self-Study',
      nameJa: overrides.code === 'BETWEEN_SHIFTS' ? 'シフト切替中' : '自習',
      startTime: overrides.startTime,
      endTime: overrides.endTime,
      active: overrides.active,
      nextShiftCode: 'CA_1',
    },
    allShifts: [
      {
        id: 1,
        code: 'CA_1',
        nameVi: 'Ca 1',
        nameEn: 'Shift 1',
        nameJa: '1限',
        startTime: '06:45',
        endTime: '09:15',
        active: false,
      },
      {
        id: 5,
        code: 'SELF_STUDY',
        nameVi: 'Giờ tự học',
        nameEn: 'Self-Study',
        nameJa: '自習',
        startTime: '17:45',
        endTime: '21:30',
        active: overrides.active,
      },
    ],
    checkInOpen: overrides.checkInOpen,
    activeCheckInShiftCode: overrides.activeCheckInShiftCode,
    ...(overrides.nextBoundaryAt !== undefined
      ? { nextBoundaryAt: overrides.nextBoundaryAt }
      : {}),
  };
}

describe('OutletMapWorkspace Item 5: shift boundary timer & visibility refresh', () => {
  it('computeNextShiftBoundaryDelayMs handles future nextBoundaryAt, ICT fallback, clock skew, and clamp bounds', () => {
    const now091455 = Date.parse('2026-12-02T09:14:55+07:00');
    const futureShifts = makeShiftResponse({
      code: 'SELF_STUDY',
      startTime: '06:45',
      endTime: '09:15',
      active: true,
      checkInOpen: true,
      activeCheckInShiftCode: 'CA_1',
      nextBoundaryAt: '2026-12-02T09:15:00+07:00',
    });
    expect(computeNextShiftBoundaryDelayMs(futureShifts, now091455)).toBe(5250);

    // Genuine future boundary 1ms ahead clamps to >= 250ms.
    const almostBoundary = Date.parse('2026-12-02T09:14:59.999+07:00');
    expect(computeNextShiftBoundaryDelayMs(futureShifts, almostBoundary)).toBe(251);

    // >6h future boundary caps at 21_600_000ms.
    const farShifts = makeShiftResponse({
      code: 'BETWEEN_SHIFTS',
      startTime: '21:30',
      endTime: '06:45',
      active: false,
      checkInOpen: false,
      activeCheckInShiftCode: null,
      nextBoundaryAt: '2026-12-03T06:30:00+07:00',
    });
    const now220000 = Date.parse('2026-12-02T22:00:00+07:00');
    expect(computeNextShiftBoundaryDelayMs(farShifts, now220000)).toBe(21_600_000);

    // Missing nextBoundaryAt falls back to Asia/Ho_Chi_Minh shift/grace schedule (06:30 grace open).
    const omittedShifts = makeShiftResponse({
      code: 'BETWEEN_SHIFTS',
      startTime: '21:30',
      endTime: '06:45',
      active: false,
      checkInOpen: false,
      activeCheckInShiftCode: null,
    });
    const now062955 = Date.parse('2026-12-03T06:29:55+07:00');
    expect(computeNextShiftBoundaryDelayMs(omittedShifts, now062955)).toBe(5250);

    // Client-ahead clock skew (nextBoundaryAt <= nowMs) MUST never return 250ms; falls back safely.
    const clientAhead091502 = Date.parse('2026-12-02T09:15:02+07:00');
    const skewDelay = computeNextShiftBoundaryDelayMs(futureShifts, clientAhead091502);
    expect(skewDelay).toBe(Date.parse('2026-12-02T09:20:00+07:00') - clientAhead091502 + 250);

    // Even 100ms before the next ICT boundary, stale nextBoundaryAt enforces >= 10_000ms backoff.
    const clientNearNextEdge = Date.parse('2026-12-02T09:19:59.900+07:00');
    expect(computeNextShiftBoundaryDelayMs(futureShifts, clientNearNextEdge)).toBeGreaterThanOrEqual(
      10_000,
    );
  });

  it('refreshes /shifts/current and workspace views across a scheduled shift boundary and updates check-in button live', async () => {
    vi.useFakeTimers();
    const startMs = Date.parse('2026-12-02T21:29:55+07:00');
    vi.setSystemTime(startMs);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let shiftPhase: 'open' | 'closed' = 'open';
    const fetchUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      fetchUrls.push(url);
      if (url.includes('/api/v1/shifts/current')) {
        const payload =
          shiftPhase === 'open'
            ? makeShiftResponse({
                code: 'SELF_STUDY',
                startTime: '17:45',
                endTime: '21:30',
                active: true,
                checkInOpen: true,
                activeCheckInShiftCode: 'SELF_STUDY',
                nextBoundaryAt: '2026-12-02T21:30:00+07:00',
              })
            : makeShiftResponse({
                code: 'BETWEEN_SHIFTS',
                startTime: '21:30',
                endTime: '06:45',
                active: false,
                checkInOpen: false,
                activeCheckInShiftCode: null,
                nextBoundaryAt: '2026-12-03T06:30:00+07:00',
              });
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
      const parsed = new URL(url, 'http://localhost');
      const buildingCode = parsed.searchParams.get('buildingCode') ?? 'D9';
      const floorNumber = Number(parsed.searchParams.get('floorNumber') ?? '3');
      const floorRoom =
        buildingCode === 'TC'
          ? {
              ...MOCK_D9_ROOMS[0],
              code: 'TC-204',
              nameVi: 'Phòng tự học TC-204',
              nameEn: 'Study Room TC-204',
              nameJa: '自習室 TC-204',
              buildingCode: 'TC',
              floorNumber,
            }
          : buildingCode === 'TQB'
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber,
              }
            : { ...MOCK_D9_ROOMS[0], buildingCode, floorNumber };
      return new Response(
        JSON.stringify({
          buildingCode,
          floorNumber,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: floorRoom,
              desks: [
                {
                  id: 501,
                  deskCode: 'A1',
                  gridX: 1,
                  gridY: 1,
                  elevationLevel: 0,
                  zone: 'WALL_OUTLET',
                  hasOutlet: true,
                  status: 'AVAILABLE',
                  totalPorts: 2,
                  freePorts: 2,
                  outletTypes: ['TWO_PIN'],
                  extensionCordRecommended: false,
                  activeHolderMasked: null,
                  lastVerifiedAt: null,
                  ports: [],
                },
              ],
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(
          JSON.stringify({
            room: MOCK_D9_ROOMS[0],
            desks: [
              {
                id: 501,
                deskCode: 'A1',
                gridX: 1,
                gridY: 1,
                elevationLevel: 0,
                zone: 'WALL_OUTLET',
                hasOutlet: true,
                status: 'AVAILABLE',
                totalPorts: 2,
                freePorts: 2,
                outletTypes: ['TWO_PIN'],
                extensionCordRecommended: false,
                activeHolderMasked: null,
                lastVerifiedAt: null,
                ports: [],
              },
            ],
            nearbyAvailableRooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map/D9/D9-306');
    render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[
                  {
                    path: '/map/:buildingCode/:roomCode',
                    element: <OutletMapWorkspace workspace={workspace} />,
                  },
                ]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });

    const deskBtn = screen.getByRole('button', { name: /\bA1\b/ });
    fireEvent.click(deskBtn);
    const checkInBtn = screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement;
    expect(checkInBtn.disabled).toBe(false);

    const callsBeforeBoundary = fetchUrls.length;
    shiftPhase = 'closed';

    // Advance past 21:30:00.250 ICT boundary.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5300);
    });

    const postBoundaryCalls = fetchUrls.slice(callsBeforeBoundary);
    expect(postBoundaryCalls.some((u) => u.includes('/api/v1/shifts/current'))).toBe(true);
    expect(postBoundaryCalls.some((u) => u.includes('/api/v1/topology/buildings'))).toBe(true);
    expect(postBoundaryCalls.some((u) => u.includes('/api/v1/rooms?'))).toBe(true);
    expect(postBoundaryCalls.some((u) => u.includes('/api/v1/rooms/D9-306/map'))).toBe(true);

    const updatedCheckInBtn = screen.getByRole('button', {
      name: /Check in to this desk/,
    }) as HTMLButtonElement;
    expect(updatedCheckInBtn.disabled).toBe(true);
    expect(screen.getByText(/Desk check-in is only available during active/)).toBeTruthy();
  });

  it('refreshes /shifts/current on document visibilitychange (visible) and ignores hidden or rapid bursts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-02T06:29:00+07:00'));
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let shiftCallCount = 0;
    let checkInOpen = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        shiftCallCount += 1;
        return new Response(
          JSON.stringify(
            makeShiftResponse({
              code: checkInOpen ? 'CA_1' : 'BETWEEN_SHIFTS',
              startTime: checkInOpen ? '06:45' : '21:30',
              endTime: checkInOpen ? '09:15' : '06:45',
              active: checkInOpen,
              checkInOpen,
              activeCheckInShiftCode: checkInOpen ? 'CA_1' : null,
              nextBoundaryAt: checkInOpen
                ? '2026-12-02T09:15:00+07:00'
                : '2026-12-02T06:30:00+07:00',
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
      const parsed = new URL(url, 'http://localhost');
      const buildingCode = parsed.searchParams.get('buildingCode') ?? 'D9';
      const floorNumber = Number(parsed.searchParams.get('floorNumber') ?? '3');
      const floorRoom =
        buildingCode === 'TC'
          ? {
              ...MOCK_D9_ROOMS[0],
              code: 'TC-204',
              nameVi: 'Phòng tự học TC-204',
              nameEn: 'Study Room TC-204',
              nameJa: '自習室 TC-204',
              buildingCode: 'TC',
              floorNumber,
            }
          : buildingCode === 'TQB'
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber,
              }
            : { ...MOCK_D9_ROOMS[0], buildingCode, floorNumber };
      return new Response(
        JSON.stringify({
          buildingCode,
          floorNumber,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: floorRoom,
              desks: [
                {
                  id: 501,
                  deskCode: 'A1',
                  gridX: 1,
                  gridY: 1,
                  elevationLevel: 0,
                  zone: 'WALL_OUTLET',
                  hasOutlet: true,
                  status: 'AVAILABLE',
                  totalPorts: 2,
                  freePorts: 2,
                  outletTypes: ['TWO_PIN'],
                  extensionCordRecommended: false,
                  activeHolderMasked: null,
                  lastVerifiedAt: null,
                  ports: [],
                },
              ],
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(
          JSON.stringify({
            room: MOCK_D9_ROOMS[0],
            desks: [
              {
                id: 501,
                deskCode: 'A1',
                gridX: 1,
                gridY: 1,
                elevationLevel: 0,
                zone: 'WALL_OUTLET',
                hasOutlet: true,
                status: 'AVAILABLE',
                totalPorts: 2,
                freePorts: 2,
                outletTypes: ['TWO_PIN'],
                extensionCordRecommended: false,
                activeHolderMasked: null,
                lastVerifiedAt: null,
                ports: [],
              },
            ],
            nearbyAvailableRooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map/D9/D9-306');
    render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[
                  {
                    path: '/map/:buildingCode/:roomCode',
                    element: <OutletMapWorkspace workspace={workspace} />,
                  },
                ]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: /\bA1\b/ }));
    expect(
      (screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement).disabled,
    ).toBe(true);

    // Hidden visibilitychange must NOT refresh.
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(shiftCallCount).toBe(1);

    // Visible visibilitychange refreshes shifts and enables check-in.
    checkInOpen = true;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(2);
    expect(
      (screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement).disabled,
    ).toBe(false);

    // Immediate burst (< 1000ms) is throttled.
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(shiftCallCount).toBe(2);
  });

  it('prevents 250ms polling loops under client-ahead clock skew and cleans up timers, listeners, and AbortControllers on unmount', async () => {
    vi.useFakeTimers();
    // Client clock is 5s ahead of server boundary 09:15:00 ICT.
    vi.setSystemTime(Date.parse('2026-12-02T09:15:05+07:00'));
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let shiftFetchCount = 0;
    let holdNextShiftFetch = false;
    let lastShiftSignal: AbortSignal | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        shiftFetchCount += 1;
        lastShiftSignal = init?.signal ?? undefined;
        if (holdNextShiftFetch) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        }
        return new Response(
          JSON.stringify(
            makeShiftResponse({
              code: 'SELF_STUDY',
              startTime: '06:45',
              endTime: '09:15',
              active: true,
              checkInOpen: true,
              activeCheckInShiftCode: 'CA_1',
              nextBoundaryAt: '2026-12-02T09:15:00+07:00',
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const removeListenerSpy = vi.spyOn(document, 'removeEventListener');
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map');
    const { unmount } = render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[{ path: '/map', element: <OutletMapWorkspace workspace={workspace} /> }]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftFetchCount).toBe(1);

    // Advance 5 seconds: zero 250ms polling loop occurs under clock skew!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(shiftFetchCount).toBe(1);

    // Start an in-flight visibility refresh, then unmount before it settles.
    holdNextShiftFetch = true;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(shiftFetchCount).toBe(2);
    expect(lastShiftSignal?.aborted).toBe(false);

    unmount();

    expect(lastShiftSignal?.aborted).toBe(true);
    expect(
      removeListenerSpy.mock.calls.some(([eventName]) => eventName === 'visibilitychange'),
    ).toBe(true);
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // Advancing past remaining boundary time after unmount must trigger zero fetches.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600_000);
    });
    expect(shiftFetchCount).toBe(2);
  });

  it('retries /shifts/current with bounded backoff (2s, 5s) when boundary refresh fails, recovers on 200, and resets retry state', async () => {
    expect(SHIFT_RETRY_BACKOFF_MS).toEqual([2000, 5000, 15_000, 30_000]);
    expect(getShiftRefreshRetryDelayMs(0)).toBe(2000);
    expect(getShiftRefreshRetryDelayMs(3)).toBe(30_000);
    expect(getShiftRefreshRetryDelayMs(4)).toBeNull();

    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-02T09:14:55+07:00'));
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let shiftCallCount = 0;
    let remainingFailures = 0;
    let shiftPhase: 'ca1' | 'between' | 'ca2' = 'ca1';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        shiftCallCount += 1;
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          return new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const payload =
          shiftPhase === 'ca1'
            ? makeShiftResponse({
                code: 'CA_1',
                startTime: '06:45',
                endTime: '09:15',
                active: true,
                checkInOpen: true,
                activeCheckInShiftCode: 'CA_1',
                nextBoundaryAt: '2026-12-02T09:15:00+07:00',
              })
            : shiftPhase === 'between'
              ? makeShiftResponse({
                  code: 'BETWEEN_SHIFTS',
                  startTime: '09:15',
                  endTime: '09:20',
                  active: false,
                  checkInOpen: false,
                  activeCheckInShiftCode: null,
                  nextBoundaryAt: '2026-12-02T09:20:00+07:00',
                })
              : makeShiftResponse({
                  code: 'CA_2',
                  startTime: '09:20',
                  endTime: '11:50',
                  active: true,
                  checkInOpen: true,
                  activeCheckInShiftCode: 'CA_2',
                  nextBoundaryAt: '2026-12-02T11:35:00+07:00',
                });
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
      const parsed = new URL(url, 'http://localhost');
      const buildingCode = parsed.searchParams.get('buildingCode') ?? 'D9';
      const floorNumber = Number(parsed.searchParams.get('floorNumber') ?? '3');
      const floorRoom =
        buildingCode === 'TC'
          ? {
              ...MOCK_D9_ROOMS[0],
              code: 'TC-204',
              nameVi: 'Phòng tự học TC-204',
              nameEn: 'Study Room TC-204',
              nameJa: '自習室 TC-204',
              buildingCode: 'TC',
              floorNumber,
            }
          : buildingCode === 'TQB'
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber,
              }
            : { ...MOCK_D9_ROOMS[0], buildingCode, floorNumber };
      return new Response(
        JSON.stringify({
          buildingCode,
          floorNumber,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: floorRoom,
              desks: [
                {
                  id: 501,
                  deskCode: 'A1',
                  gridX: 1,
                  gridY: 1,
                  elevationLevel: 0,
                  zone: 'WALL_OUTLET',
                  hasOutlet: true,
                  status: 'AVAILABLE',
                  totalPorts: 2,
                  freePorts: 2,
                  outletTypes: ['TWO_PIN'],
                  extensionCordRecommended: false,
                  activeHolderMasked: null,
                  lastVerifiedAt: null,
                  ports: [],
                },
              ],
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(
          JSON.stringify({
            room: MOCK_D9_ROOMS[0],
            desks: [
              {
                id: 501,
                deskCode: 'A1',
                gridX: 1,
                gridY: 1,
                elevationLevel: 0,
                zone: 'WALL_OUTLET',
                hasOutlet: true,
                status: 'AVAILABLE',
                totalPorts: 2,
                freePorts: 2,
                outletTypes: ['TWO_PIN'],
                extensionCordRecommended: false,
                activeHolderMasked: null,
                lastVerifiedAt: null,
                ports: [],
              },
            ],
            nearbyAvailableRooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map/D9/D9-306');
    render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[
                  {
                    path: '/map/:buildingCode/:roomCode',
                    element: <OutletMapWorkspace workspace={workspace} />,
                  },
                ]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: /\bA1\b/ }));
    expect(
      (screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement).disabled,
    ).toBe(false);

    // Boundary triggers at 09:15:00.250 ICT; fail boundary + retry 1, recover on retry 2.
    shiftPhase = 'between';
    remainingFailures = 2;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5300);
    });
    expect(shiftCallCount).toBe(2);
    expect(
      (screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement).disabled,
    ).toBe(false);

    // Retry 1 after 2_000ms (still 503).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(shiftCallCount).toBe(3);

    // Retry 2 after 5_000ms -> returns 200 and updates check-in button immediately.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(shiftCallCount).toBe(4);
    expect(
      (screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement).disabled,
    ).toBe(true);

    // Retry attempt counter was reset: next boundary failure at 09:20:00 ICT (< 6h cap) starts again at 2_000ms.
    shiftPhase = 'ca2';
    remainingFailures = 1;
    const msUntil0920 = Date.parse('2026-12-02T09:20:00.300+07:00') - Date.now();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(msUntil0920);
    });
    expect(shiftCallCount).toBe(5);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(shiftCallCount).toBe(6);
    expect(
      (screen.getByRole('button', { name: /Check in to this desk/ }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('stops rapid backoff retries after 4 attempts (2s, 5s, 15s, 30s) and falls back to next shift boundary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-02T09:14:55+07:00'));
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let shiftCallCount = 0;
    let shouldFailShift = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        shiftCallCount += 1;
        if (shouldFailShift) {
          return new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify(
            makeShiftResponse({
              code: 'CA_1',
              startTime: '06:45',
              endTime: '09:15',
              active: true,
              checkInOpen: true,
              activeCheckInShiftCode: 'CA_1',
              nextBoundaryAt: '2026-12-02T09:15:00+07:00',
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map');
    render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[{ path: '/map', element: <OutletMapWorkspace workspace={workspace} /> }]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(1);

    shouldFailShift = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5300);
    });
    expect(shiftCallCount).toBe(2);

    for (const delayMs of [2000, 5000, 15_000, 30_000]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delayMs);
      });
    }
    expect(shiftCallCount).toBe(6);

    // Exhausted retries must not keep polling rapidly before 09:20:00 ICT boundary.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(shiftCallCount).toBe(6);

    // Next HUST shift boundary (09:20:00 ICT, < 6h cap) still fires fallback refresh and recovers.
    shouldFailShift = false;
    const msUntil0920 = Date.parse('2026-12-02T09:20:00.300+07:00') - Date.now();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(msUntil0920);
    });
    expect(shiftCallCount).toBe(7);
  });

  it('clears pending shift retry timer on unmount and cancels pending retry when visibilitychange succeeds', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse('2026-12-02T21:29:55+07:00'));
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let shiftCallCount = 0;
    let shouldFailShift = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        shiftCallCount += 1;
        if (shouldFailShift) {
          return new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify(
            makeShiftResponse({
              code: 'SELF_STUDY',
              startTime: '17:45',
              endTime: '21:30',
              active: true,
              checkInOpen: true,
              activeCheckInShiftCode: 'SELF_STUDY',
              nextBoundaryAt: '2026-12-02T21:30:00+07:00',
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    const setTimeoutSpy = vi.spyOn(window, 'setTimeout');
    window.history.replaceState(null, '', '/map');
    const firstRender = render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[{ path: '/map', element: <OutletMapWorkspace workspace={workspace} /> }]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(1);

    // Fail at boundary so retry timer (2_000ms) is armed, then recover via visibilitychange before 2_000ms.
    shouldFailShift = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5300);
    });
    expect(shiftCallCount).toBe(2);
    expect(setTimeoutSpy.mock.calls.some(([, delay]) => delay === 2000)).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    shouldFailShift = false;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(3);

    // Old 2_000ms retry timer must have been cancelled (no duplicate call at +1_000ms..+60_000ms).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(shiftCallCount).toBe(3);

    firstRender.unmount();

    // Part B: fail at boundary on fresh mount, then unmount while retry timer is pending.
    shiftCallCount = 0;
    vi.setSystemTime(Date.parse('2026-12-02T21:29:55+07:00'));
    const secondRender = render(
      <ClockProvider nowMs={() => Date.now()}>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <Routes
                routes={[{ path: '/map', element: <OutletMapWorkspace workspace={workspace} /> }]}
              />
            </RouterProvider>
          </I18nProvider>
        </MotionShell>
      </ClockProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shiftCallCount).toBe(1);

    shouldFailShift = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5300);
    });
    expect(shiftCallCount).toBe(2);

    secondRender.unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(shiftCallCount).toBe(2);
  });
});

describe('F1 OutletMapWorkspace cache revalidation', () => {
  it('F1: revalidates GET rooms and room map with cache: no-cache after desk check-in and renders updated free ports immediately', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    let deskStatus: 'AVAILABLE' | 'IN_USE' = 'AVAILABLE';
    let deskFreePorts = 2;
    let roomFreePorts = 10;
    const getRequests: Array<{ url: string; cache: RequestCache | undefined }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET') {
        getRequests.push({ url, cache: init?.cache });
      }

      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            canRefresh: true,
            user: {
              id: 2,
              username: '20235768',
              role: 'STUDENT',
              displayName: 'Nguyen Minh Anh',
              studentCode: '20235768',
              counterCode: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify(
            makeShiftResponse({
              code: 'CA_2',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
              checkInOpen: true,
              activeCheckInShiftCode: 'CA_2',
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
      const parsed = new URL(url, 'http://localhost');
      const buildingCode = parsed.searchParams.get('buildingCode') ?? 'D9';
      const floorNumber = Number(parsed.searchParams.get('floorNumber') ?? '3');
      const floorRoom =
        buildingCode === 'TC'
          ? {
              ...MOCK_D9_ROOMS[0],
              code: 'TC-204',
              nameVi: 'Phòng tự học TC-204',
              nameEn: 'Study Room TC-204',
              nameJa: '自習室 TC-204',
              buildingCode: 'TC',
              floorNumber,
            }
          : buildingCode === 'TQB'
            ? {
                ...MOCK_D9_ROOMS[0],
                code: 'TQB-301',
                nameVi: 'Phòng đọc TQB-301',
                nameEn: 'Reading Room TQB-301',
                nameJa: '閲覧室 TQB-301',
                buildingCode: 'TQB',
                floorNumber,
              }
            : { ...MOCK_D9_ROOMS[0], buildingCode, floorNumber };
      return new Response(
        JSON.stringify({
          buildingCode,
          floorNumber,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: floorRoom,
              desks: [
                {
                  id: 501,
                  deskCode: 'A1',
                  gridX: 1,
                  gridY: 1,
                  elevationLevel: 0,
                  zone: 'WALL_OUTLET',
                  hasOutlet: true,
                  status: 'AVAILABLE',
                  totalPorts: 2,
                  freePorts: 2,
                  outletTypes: ['TWO_PIN'],
                  extensionCordRecommended: false,
                  activeHolderMasked: null,
                  lastVerifiedAt: null,
                  ports: [],
                },
              ],
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(
          JSON.stringify({
            room: { ...MOCK_D9_ROOMS[0]!, freePorts: roomFreePorts },
            desks: [
              {
                id: 501,
                deskCode: 'A1',
                gridX: 1,
                gridY: 1,
                elevationLevel: 0,
                zone: 'WALL_OUTLET',
                hasOutlet: true,
                status: deskStatus,
                totalPorts: 2,
                freePorts: deskFreePorts,
                outletTypes: ['TWO_PIN'],
                extensionCordRecommended: false,
                activeHolderMasked: deskStatus === 'IN_USE' ? '2023****' : null,
                lastVerifiedAt: null,
                ports: [
                  { id: 1, portIndex: 1, outletType: 'TWO_PIN', status: deskStatus },
                  { id: 2, portIndex: 2, outletType: 'TWO_PIN', status: deskStatus },
                ],
              },
            ],
            nearbyAvailableRooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(
          JSON.stringify({
            rooms: [{ ...MOCK_D9_ROOMS[0]!, freePorts: roomFreePorts }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/check-in') && method === 'POST') {
        deskStatus = 'IN_USE';
        deskFreePorts = 0;
        roomFreePorts = 8;
        return new Response(
          JSON.stringify({
            sessionId: 701,
            deskId: 501,
            deskCode: 'A1',
            roomCode: 'D9-306',
            status: 'ACTIVE',
            checkedInAt: '2026-12-01T09:30:00Z',
            autoResetAt: '2026-12-01T11:50:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/active-desk')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({ activeHold: null, activeLoan: null, history: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    function OutletMapF1Harness() {
      const workspace = useWorkspaceController();
      return <OutletMapWorkspace workspace={workspace} />;
    }

    window.history.replaceState(null, '', '/map/D9/D9-306');
    render(
      <MotionShell>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <AuthProvider>
              <Routes
                routes={[
                  { path: '/map/:buildingCode/:roomCode', element: <OutletMapF1Harness /> },
                ]}
              />
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );

    const deskBtn = await screen.findByRole('button', { name: /Bàn A1/ });
    const reqIndexBeforeCheckIn = getRequests.length;
    fireEvent.click(deskBtn);
    const checkInBtn = await screen.findByRole('button', { name: /Nhận chỗ tại bàn này/ });
    fireEvent.click(checkInBtn);

    await waitFor(() => {
      const updatedDeskBtn = screen.getByRole('button', { name: /Bàn A1/ });
      expect(updatedDeskBtn.getAttribute('data-desk-status')).toBe('IN_USE');
      expect(screen.getByText('0 / 2 cổng còn trống')).toBeTruthy();
    });

    const postMutationGets = getRequests.slice(reqIndexBeforeCheckIn);
    const mapReload = postMutationGets.find((entry) =>
      entry.url.includes('/api/v1/rooms/D9-306/map'),
    );
    const roomsReload = postMutationGets.find(
      (entry) => entry.url.includes('/api/v1/rooms') && !entry.url.includes('/map'),
    );
    expect(mapReload?.cache).toBe('no-cache');
    expect(roomsReload?.cache).toBe('no-cache');
  });

  it('U1 & U2: syncs 4-level campus -> building -> floor (/map/:building/floor/:n) -> room URL and popstate navigation', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    const workspace = makeWorkspaceStub();
    window.history.replaceState(null, '', '/map');

    const firstView = render(
      <MotionShell>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <Routes
              routes={[
                { path: '/map', element: <OutletMapWorkspace workspace={workspace} /> },
                { path: '/map/:buildingCode', element: <OutletMapWorkspace workspace={workspace} /> },
                {
                  path: '/map/:buildingCode/floor/:floorNumber',
                  element: <OutletMapWorkspace workspace={workspace} />,
                },
                {
                  path: '/map/:buildingCode/:roomCode',
                  element: <OutletMapWorkspace workspace={workspace} />,
                },
              ]}
            />
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );

    // 1. Campus -> Building (/map/D9)
    const d9Btn = await screen.findByRole('button', { name: /\bD9\b/ });
    fireEvent.click(d9Btn);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9');
    });
    expect(document.querySelector('[data-spatial-level="building"]')).not.toBeNull();

    // 2. Building -> Floor (/map/D9/floor/3) via floor toolbar button
    const floorToolbar = screen.getByRole('group', { name: 'Chọn tầng' });
    fireEvent.click(within(floorToolbar).getByRole('button', { name: 'Tầng 3' }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9/floor/3');
    });
    expect(await screen.findByTestId('floorplan-2d-view')).toBeTruthy();
    expect(
      fetchSpy.mock.calls.some(([input]) =>
        String(input).includes('/api/v1/rooms/floor-map?buildingCode=D9&floorNumber=3'),
      ),
    ).toBe(true);

    // 3. Floor -> Room (/map/D9/D9-306) via accessible room button
    fireEvent.click(screen.getByTestId('floor-room-D9-306'));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9/D9-306');
    });
    expect(await screen.findByRole('button', { name: /\bA1\b/ })).toBeTruthy();

    // 4. Popstate back through all 4 levels: room -> floor -> building -> campus
    window.history.pushState(null, '', '/map/D9/floor/3');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(await screen.findByTestId('floorplan-2d-view')).toBeTruthy();

    window.history.pushState(null, '', '/map/D9');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => {
      expect(document.querySelector('[data-spatial-level="building"]')).not.toBeNull();
    });

    window.history.pushState(null, '', '/map');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => {
      expect(document.querySelector('[data-spatial-level="campus"]')).not.toBeNull();
    });
    firstView.unmount();

    // 5. Direct reload onto /map/D9/floor/3 hydrates directly to floor level
    window.history.replaceState(null, '', '/map/D9/floor/3');
    render(
      <MotionShell>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <Routes
              routes={[
                { path: '/map/:buildingCode/floor/:floorNumber', element: <OutletMapWorkspace workspace={workspace} /> },
              ]}
            />
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );
    expect(await screen.findByTestId('floorplan-2d-view')).toBeTruthy();
  });
});

describe('R5 OutletMapWorkspace Level 2 floor & building filter sync', () => {
  it('R5-1: keeps selectedFloorNumber === null at /map/TC (Level 2) with zero active floor chip or aria-pressed="true"', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/TC');

    const { container } = renderOutletMap();

    await waitFor(() => {
      const stageRegion = container.querySelector('[data-spatial-level]');
      expect(stageRegion?.getAttribute('data-spatial-level')).toBe('building');
      expect(document.querySelector('[data-room-code="TC-204"]')).not.toBeNull();
    });

    expect(screen.queryByText('Đang chọn')).toBeNull();
    const pressedFloorButtons = container.querySelectorAll('.pl-spatial-floor-btn[aria-pressed="true"]');
    expect(pressedFloorButtons.length).toBe(0);
  });

  it('R5-2: syncs building Select to D9 at /map/D9/floor/3 and /map/D9/D9-306 without incrementing activeFilterCount or showing clear button', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9/floor/3');

    const floorRender = renderOutletMap();
    expect(await screen.findByTestId('floorplan-2d-view')).toBeTruthy();

    await waitFor(() => {
      const buildingSelect = screen.getByRole('combobox', { name: 'Tòa nhà' });
      expect(buildingSelect.textContent?.trim()).toBe('D9');
    });
    expect(screen.getByRole('button', { name: 'Bộ lọc' })).toBeTruthy();
    expect(floorRender.container.querySelector('.pl-ws-filter-badge')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa lọc' })).toBeNull();
    floorRender.unmount();

    window.history.replaceState(null, '', '/map/D9/D9-306');
    const roomRender = renderOutletMap();
    expect(await screen.findByRole('button', { name: /Bàn A1/ })).toBeTruthy();

    await waitFor(() => {
      const buildingSelect = screen.getByRole('combobox', { name: 'Tòa nhà' });
      expect(buildingSelect.textContent?.trim()).toBe('D9');
    });
    expect(screen.getByRole('button', { name: 'Bộ lọc' })).toBeTruthy();
    expect(roomRender.container.querySelector('.pl-ws-filter-badge')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa lọc' })).toBeNull();
  });

  it('R5-3: navigates to /map/TC (Level 2, no floor selected) when picking TC at /map/D9/floor/3 and to /map when picking all buildings', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9/floor/3');

    const { container } = renderOutletMap();
    expect(await screen.findByTestId('floorplan-2d-view')).toBeTruthy();

    chooseSelectOption('Tòa nhà', 'TC');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/TC');
      expect(container.querySelector('[data-spatial-level="building"]')).not.toBeNull();
      expect(document.querySelector('[data-room-code="TC-204"]')).not.toBeNull();
    });
    expect(screen.queryByText('Đang chọn')).toBeNull();
    expect(container.querySelectorAll('.pl-spatial-floor-btn[aria-pressed="true"]').length).toBe(0);

    chooseSelectOption('Tòa nhà', 'Tất cả 4 tòa Hust Power');
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map');
      expect(container.querySelector('[data-spatial-level="campus"]')).not.toBeNull();
    });
  });

  it('R5-4: clearing filters at /map/D9/floor/3 resets other filters while preserving buildingCode D9 and staying on /map/D9/floor/3', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    const fetchSpy = mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map/D9/floor/3');

    const { container } = renderOutletMap();
    expect(await screen.findByTestId('floorplan-2d-view')).toBeTruthy();

    chooseSelectOption('Số cổng trống cho nhóm', 'Từ 2 cổng trống trở lên');
    chooseSelectOption('Loại đầu cắm', 'USB-C PD');
    fireEvent.click(screen.getByRole('checkbox'));
    const searchInput = screen.getByLabelText('Tìm nhanh mã phòng') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'D9' } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Bộ lọc (3)' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Xóa lọc' })).toBeTruthy();
    });

    const callIndexBeforeClear = fetchSpy.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Xóa lọc' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9/floor/3');
      expect(screen.getByRole('combobox', { name: 'Tòa nhà' }).textContent?.trim()).toBe('D9');
      expect(searchInput.value).toBe('');
      expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
      expect(screen.getByRole('button', { name: 'Bộ lọc' })).toBeTruthy();
      expect(container.querySelector('.pl-ws-filter-badge')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Xóa lọc' })).toBeNull();
    });

    const postClearRoomCalls = fetchSpy.mock.calls
      .slice(callIndexBeforeClear)
      .map(([input]) =>
        typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
      )
      .filter((url) => url.includes('/api/v1/rooms?'));
    expect(postClearRoomCalls.length).toBeGreaterThanOrEqual(1);
    expect(postClearRoomCalls.some((url) => url.includes('buildingCode=D9'))).toBe(true);
    expect(postClearRoomCalls.some((url) => url.includes('minFreePorts='))).toBe(false);
    expect(postClearRoomCalls.some((url) => url.includes('outletType='))).toBe(false);
    expect(postClearRoomCalls.some((url) => url.includes('onlyAvailable='))).toBe(false);
  });

  it('R27 T2: drills all 14 contextual view-only buildings into cutaway with localized banner, floor functions, and 1-tap PowerLink jump', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        const enriched = HUST_DEFAULT_BUILDINGS.map((b) =>
          b.code === 'C7'
            ? {
                ...b,
                viewOnly: true,
                floorFunctions: [
                  {
                    floorNumber: 6,
                    functionCode: 'LAB',
                    labelVi: 'Phòng thí nghiệm điều khiển & tự động hóa',
                    labelEn: 'Control & Automation Labs',
                    labelJa: '制御・自動化実験室',
                    hasVerifiedRooms: true,
                  },
                ],
              }
            : { ...b, viewOnly: !b.powerLinkEnabled },
        );
        return new Response(JSON.stringify(enriched), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
        return new Response(
          JSON.stringify({
            buildingCode: 'C7',
            floorNumber: 2,
            viewOnly: true,
            floorMeta: {
              floorNumber: 2,
              functionCode: 'LECTURE',
              labelVi: 'Giảng đường & phòng học',
              labelEn: 'Lecture Halls',
              labelJa: '講義室',
              hasVerifiedRooms: false,
            },
            contextualGuidance: {
              queriedCode: 'C7',
              buildingCode: 'C7',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 200,
              walkMinutes: 3,
            },
            rooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ rooms: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/map');
    const { container } = renderOutletMap();

    const c7Btn = (await screen.findByRole('button', { name: /C7 —/ })) as HTMLButtonElement;
    fireEvent.click(c7Btn);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/C7');
      expect(container.querySelector('[data-spatial-level="building"]')).not.toBeNull();
      expect(screen.getByText(/Tòa nhà này chưa có ổ cắm PowerLink/)).toBeTruthy();
      expect(screen.getByTestId('floor-fn-6').textContent).toContain(
        'Phòng thí nghiệm điều khiển & tự động hóa',
      );
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Tầng 2/ })[0]!);
    expect(await screen.findByTestId('floor-unverified-state')).toBeTruthy();
    expect(screen.getByText('Chưa có dữ liệu phòng đã xác minh')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /Đi tới tòa TQB gần nhất/ })[0]!);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/TQB');
    });
  });

  it('R27 T2: handles D3,5-201 search/URL routing, nullable capacitySeats view-only room card, and excludedViewOnlyCount filter explanation', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/D3-5-201/map')) {
        return new Response(
          JSON.stringify({
            viewOnly: true,
            contextualGuidance: {
              queriedCode: 'D3-5-201',
              buildingCode: 'D3-5',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 96,
              walkMinutes: 2,
            },
            room: {
              code: 'D3-5-201',
              nameVi: 'Phòng học D3,5-201',
              nameEn: 'Classroom D3,5-201',
              nameJa: 'D3,5-201講義室',
              buildingCode: 'D3-5',
              floorNumber: 2,
              roomProfile: 'CLASSROOM_COMPACT',
              capacitySeats: null,
              layoutWidth: 4,
              layoutHeight: 5,
              noiseLevel: 'MODERATE',
              hasNearWindow: false,
              viewOnly: true,
              sourceRef: 'S1,S2',
            },
            desks: [],
            nearbyAvailableRooms: [MOCK_D9_ROOMS[0]],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        const parsed = new URL(url, 'http://localhost');
        const query = parsed.searchParams.get('query');
        const onlyAvailable = parsed.searchParams.get('onlyAvailable');
        if (query === 'D3-5-201') {
          return new Response(
            JSON.stringify({
              rooms: [
                {
                  code: 'D3-5-201',
                  nameVi: 'Phòng học D3,5-201',
                  nameEn: 'Classroom D3,5-201',
                  nameJa: 'D3,5-201講義室',
                  buildingCode: 'D3-5',
                  floorNumber: 2,
                  roomProfile: 'CLASSROOM_COMPACT',
                  capacitySeats: null,
                  layoutWidth: 4,
                  layoutHeight: 5,
                  noiseLevel: 'MODERATE',
                  hasNearWindow: false,
                  viewOnly: true,
                  sourceRef: 'S1,S2',
                },
              ],
              excludedViewOnlyCount: 0,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            rooms: MOCK_D9_ROOMS,
            excludedViewOnlyCount: onlyAvailable === 'true' ? 6 : 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/map');
    renderOutletMap();

    fireEvent.click(await screen.findByRole('checkbox'));
    expect(await screen.findByTestId('viewonly-excluded-notice')).toBeTruthy();
    expect(screen.getByText(/Đã ẩn 6 phòng chỉ xem/)).toBeTruthy();

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'D3,5-201' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    const blueprintCard = await screen.findByTestId('room-viewonly-blueprint');
    const viewOnlyInspector = screen.getByTestId('viewonly-room-inspector');
    expect(blueprintCard).toBeTruthy();
    expect(viewOnlyInspector).toBeTruthy();
    expect(screen.getByTestId('room-capacity-unknown')).toBeTruthy();
    expect(screen.getByTestId('room-blueprint-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2016–2019)',
    );
    expect(screen.getByTestId('viewonly-room-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2016–2019)',
    );
    expect(blueprintCard.querySelectorAll('a')).toHaveLength(0);
    expect(viewOnlyInspector.querySelectorAll('a')).toHaveLength(0);
    expect(window.location.pathname).toBe('/map/D3-5/D3-5-201');
  });

  it('R27 T1: shows localized in-stage recovery on invalid buildingCode, out-of-range D6 floor 5, and 404 roomCode', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/D9-999/map')) {
        return new Response(
          JSON.stringify({ code: 'RESOURCE_NOT_FOUND', status: 404, detail: 'Room not found' }),
          { status: 404, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      return new Response(JSON.stringify({ rooms: MOCK_D9_ROOMS }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/map/Z99');
    const badBldg = renderOutletMap();
    expect(await screen.findByTestId('stage-error-building-not-found')).toBeTruthy();
    badBldg.unmount();

    window.history.replaceState(null, '', '/map/D6/floor/5');
    const badFloor = renderOutletMap();
    expect(await screen.findByTestId('stage-error-floor-out-of-range')).toBeTruthy();
    expect(screen.getByText(/từ tầng 1 đến tầng 4/)).toBeTruthy();
    badFloor.unmount();

    window.history.replaceState(null, '', '/map/D9/D9-999');
    renderOutletMap();
    expect(await screen.findByTestId('stage-error-room-not-found')).toBeTruthy();
  });

  it('Gate 2 [MAJOR-1]: lists all 14 buildings in OutletFilterBar and keeps selected contextual building visible on /map/C7/floor/6', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
        return new Response(
          JSON.stringify({
            buildingCode: 'C7',
            floorNumber: 6,
            viewOnly: true,
            hasVerifiedRooms: true,
            floorMeta: {
              floorNumber: 6,
              labelVi: 'Phòng thí nghiệm & nghiên cứu',
              labelEn: 'Research & labs',
              labelJa: '研究室',
              roomCount: 1,
              verifiedRoomCount: 1,
              counterCount: 0,
              hasVerifiedRooms: true,
            },
            rooms: [
              {
                room: {
                  code: 'C7-614M',
                  nameVi: 'Phòng máy C7-614M',
                  nameEn: 'Lab C7-614M',
                  nameJa: 'C7-614M',
                  buildingCode: 'C7',
                  floorNumber: 6,
                  roomProfile: 'CLASSROOM_COMPACT',
                  capacitySeats: null,
                  layoutWidth: 4,
                  layoutHeight: 6,
                  noiseLevel: 'QUIET',
                  hasNearWindow: false,
                  viewOnly: true,
                  freePorts: null,
                  totalPorts: null,
                },
                desks: [],
                viewOnly: true,
              },
            ],
            contextualGuidance: {
              buildingCode: 'C7',
              queriedCode: 'C7-614M',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 210,
              walkMinutes: 3,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ rooms: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/map/C7/floor/6');
    renderOutletMap();

    const buildingSelect = await screen.findByRole('combobox', { name: 'Tòa nhà' });
    await waitFor(() => {
      expect(buildingSelect.textContent).toContain('C7');
      expect(buildingSelect.textContent).toContain('Chỉ xem');
    });

    fireEvent.click(buildingSelect);
    const listbox = document.body.querySelector('[role="listbox"][data-pl-select-open="true"]') as HTMLElement;
    expect(listbox).not.toBeNull();
    const labels = within(listbox)
      .getAllByRole('option')
      .map((o) => o.textContent ?? '');
    expect(labels.length).toBeGreaterThanOrEqual(15);
    expect(labels).toContain('D9');
    expect(labels).toContain('C7 — Chỉ xem');
    expect(labels).toContain('B1 — Chỉ xem');
    expect(labels).toContain('D3-5 — Chỉ xem');

    const b1Option = within(listbox).getByRole('option', { name: 'B1 — Chỉ xem' });
    fireEvent.click(b1Option);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/B1');
      const banners = screen.getAllByTestId('spatial-viewonly-banner');
      expect(banners.some((el) => el.textContent?.includes('B1'))).toBe(true);
    });
  });

  it('Gate 2 [MAJOR-2 & MINOR-1]: sets has-inspector-open and has-desk-selected on .pl-ws-outlet-grid for view-only room and suppresses room-estimated-badge', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/B1-HOI-TRUONG/map')) {
        return new Response(
          JSON.stringify({
            room: {
              code: 'B1-HOI-TRUONG',
              nameVi: 'Hội trường C2 / B1',
              nameEn: 'B1 Auditorium',
              nameJa: 'B1講堂',
              buildingCode: 'B1',
              floorNumber: 1,
              roomProfile: 'LECTURE_TIERED',
              capacitySeats: 1126,
              layoutWidth: 8,
              layoutHeight: 10,
              noiseLevel: 'MODERATE',
              hasNearWindow: false,
              isEstimated: true,
              viewOnly: true,
              sourceRef: 'S1',
              freePorts: null,
              totalPorts: null,
            },
            desks: [],
            nearbyAvailableRooms: [],
            viewOnly: true,
            contextualGuidance: {
              buildingCode: 'B1',
              queriedCode: 'B1-HOI-TRUONG',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 220,
              walkMinutes: 3,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ rooms: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/map/B1/B1-HOI-TRUONG');
    const { container } = renderOutletMap();

    const inspector = await screen.findByTestId('viewonly-room-inspector');
    expect(inspector).toBeTruthy();
    expect(within(inspector).getByTestId('viewonly-room-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2019), sức chứa ước tính',
    );
    expect(inspector.querySelectorAll('a')).toHaveLength(0);
    const grid = container.querySelector('.pl-ws-outlet-grid') as HTMLElement;
    expect(grid.classList.contains('has-inspector-open')).toBe(true);
    expect(grid.classList.contains('has-desk-selected')).toBe(true);
    expect(screen.queryByTestId('room-estimated-badge')).toBeNull();
  });

  it('R27 Defect 3 & 5: keeps TQB nearest parity across C7 building/floor/room views and switches building filter cleanly on cross-building search', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const roomFetchUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(
          JSON.stringify({
            currentShift: {
              id: 1,
              code: 'CA_2',
              nameVi: 'Ca 2',
              nameEn: 'Shift 2',
              nameJa: '2限',
              startTime: '09:20',
              endTime: '11:50',
              active: true,
            },
            allShifts: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(HUST_DEFAULT_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (
        url.includes('/api/v1/rooms/D3-5-201/map') ||
        url.includes('/api/v1/rooms/D3,5-201/map') ||
        url.includes('/api/v1/rooms/D3%2C5-201/map')
      ) {
        return new Response(
          JSON.stringify({
            room: {
              code: 'D3-5-201',
              nameVi: 'Phòng D3,5-201',
              nameEn: 'Room D3,5-201',
              nameJa: 'D3,5-201',
              buildingCode: 'D3-5',
              floorNumber: 2,
              roomProfile: 'CLASSROOM_COMPACT',
              capacitySeats: 60,
              layoutWidth: 4,
              layoutHeight: 5,
              noiseLevel: 'MODERATE',
              hasNearWindow: true,
              viewOnly: true,
            },
            desks: [],
            nearbyAvailableRooms: [],
            viewOnly: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms/C7-E605/map')) {
        return new Response(
          JSON.stringify({
            room: {
              code: 'C7-E605',
              nameVi: 'Phòng C7-E605',
              nameEn: 'Room C7-E605',
              nameJa: 'C7-E605',
              buildingCode: 'C7',
              floorNumber: 6,
              roomProfile: 'CLASSROOM_COMPACT',
              capacitySeats: 60,
              layoutWidth: 4,
              layoutHeight: 5,
              noiseLevel: 'MODERATE',
              hasNearWindow: true,
              viewOnly: true,
            },
            desks: [],
            nearbyAvailableRooms: [],
            viewOnly: true,
            contextualGuidance: {
              queriedCode: 'C7-E605',
              buildingCode: 'C7',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 200,
              walkMinutes: 3,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
        return new Response(
          JSON.stringify({
            buildingCode: 'C7',
            floorNumber: 6,
            resolvedShiftCode: 'CA_2',
            previewNextShift: false,
            viewOnly: true,
            contextualGuidance: {
              queriedCode: 'C7',
              buildingCode: 'C7',
              nearestActiveBuildingCode: 'D9',
              distanceMeters: 200,
            },
            rooms: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        roomFetchUrls.push(url);
        const parsed = new URL(url, 'http://localhost');
        const q = parsed.searchParams.get('query');
        if (q === 'C7-E301') {
          return new Response(
            JSON.stringify({
              rooms: [],
              contextualGuidance: {
                queriedCode: 'C7-E301',
                buildingCode: 'C7',
                nearestActiveBuildingCode: 'D9',
                distanceMeters: 200,
                walkMinutes: 3,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ rooms: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    // 1) Cross-building search from /map/D3-5/D3,5-201 switches building filter from D3-5 to C7
    window.history.replaceState(null, '', '/map/D3-5/D3,5-201');
    const view1 = renderOutletMap();

    await screen.findByTestId('viewonly-room-inspector');
    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/C7');
      expect(
        roomFetchUrls.some(
          (u) => u.includes('query=C7-E301') && u.includes('buildingCode=C7') && !u.includes('buildingCode=D3-5'),
        ),
      ).toBe(true);
    });
    const buildingSelect = screen.getByRole('combobox', { name: /Tòa nhà/ });
    expect(buildingSelect.textContent).toContain('C7');
    expect(
      screen.getByRole('button', { name: /Đi tới tòa TQB gần nhất \(~158\.3m\)/ }),
    ).toBeTruthy();
    view1.unmount();

    // 2) Floor and Room views on C7 consistently show TQB (~158.3m), overriding stale backend D9
    window.history.replaceState(null, '', '/map/C7/floor/6');
    const floorView = renderOutletMap();
    await screen.findByTestId('floor-empty-unverified-notice');
    expect(
      screen.getAllByRole('button', { name: /Đi tới tòa TQB gần nhất \(~158\.3m\)/ }).length,
    ).toBeGreaterThanOrEqual(1);
    floorView.unmount();

    window.history.replaceState(null, '', '/map/C7/C7-E605');
    renderOutletMap();
    await screen.findByTestId('viewonly-room-inspector');
    expect(
      screen.getAllByRole('button', { name: /Đi tới tòa TQB gần nhất \(~158\.3m\)/ }).length,
    ).toBeGreaterThanOrEqual(1);
  });
});

class WorkspaceMockEventSource {
  static instances: WorkspaceMockEventSource[] = [];
  readonly url: string;
  readonly withCredentials: boolean;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  constructor(url: string, init?: EventSourceInit) {
    this.url = url;
    this.withCredentials = Boolean(init?.withCredentials);
    WorkspaceMockEventSource.instances.push(this);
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

function createR28dVisionFetchMock() {
  const state: {
    cameraMode: 'ONLINE' | 'OFFLINE' | 'DISABLED';
    roomMapCalls: number;
    roomsCalls: number;
    buildingsCalls: number;
    floorMapCalls: number;
    cameraCalls: number;
  } = {
    cameraMode: 'ONLINE',
    roomMapCalls: 0,
    roomsCalls: 0,
    buildingsCalls: 0,
    floorMapCalls: 0,
    cameraCalls: 0,
  };

  const buildD4201RoomSummary = () => ({
    code: 'D4-201',
    nameVi: 'Phòng học D4-201',
    nameEn: 'Classroom D4-201',
    nameJa: 'D4-201教室',
    buildingCode: 'D4',
    floorNumber: 2,
    roomProfile: 'CLASSROOM_COMPACT' as const,
    capacitySeats: 40,
    layoutWidth: 4,
    layoutHeight: 4,
    noiseLevel: 'MODERATE' as const,
    hasNearWindow: true,
    hasCamera: true,
    freePorts: state.cameraMode === 'ONLINE' ? 0 : 2,
    totalPorts: 2,
  });

  const buildDesks = () => [
    {
      id: 201,
      deskCode: 'A1',
      gridX: 1,
      gridY: 1,
      elevationLevel: 0,
      zone: 'WALL_OUTLET' as const,
      hasOutlet: true,
      status: state.cameraMode === 'ONLINE' ? ('IN_USE' as const) : ('AVAILABLE' as const),
      totalPorts: 2,
      freePorts: state.cameraMode === 'ONLINE' ? 0 : 2,
      outletTypes: ['TWO_PIN' as const],
      extensionCordRecommended: false,
      activeHolderMasked: null,
      lastVerifiedAt: '2026-12-12T06:00:00Z',
      ports: [
        {
          id: 1,
          portIndex: 1,
          outletType: 'TWO_PIN' as const,
          status: state.cameraMode === 'ONLINE' ? ('IN_USE' as const) : ('AVAILABLE' as const),
        },
        {
          id: 2,
          portIndex: 2,
          outletType: 'TWO_PIN' as const,
          status: state.cameraMode === 'ONLINE' ? ('IN_USE' as const) : ('AVAILABLE' as const),
        },
      ],
      provenance: state.cameraMode === 'ONLINE' ? ('CAMERA' as const) : ('DEFAULT' as const),
      visionStatus: state.cameraMode === 'ONLINE' ? ('OCCUPIED' as const) : ('UNKNOWN' as const),
      visionObservedAt: state.cameraMode === 'ONLINE' ? '2026-12-12T06:00:10Z' : null,
      advisoryFlag: null,
    },
  ];

  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
    if (url.includes('/api/v1/shifts/current')) {
      return new Response(
        JSON.stringify({
          currentShift: {
            id: 1,
            code: 'CA_2',
            nameVi: 'Ca 2',
            nameEn: 'Shift 2',
            nameJa: '2限',
            startTime: '09:20',
            endTime: '11:50',
            active: true,
          },
          allShifts: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/topology/buildings')) {
      state.buildingsCalls += 1;
      const buildings = HUST_DEFAULT_BUILDINGS.map((b) =>
        b.code === 'D4'
          ? { ...b, availablePortsCount: state.cameraMode === 'ONLINE' ? 0 : 2, totalPorts: 2 }
          : b,
      );
      return new Response(JSON.stringify(buildings), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/v1/rooms/D4-201/camera')) {
      state.cameraCalls += 1;
      return new Response(
        JSON.stringify({
          roomCode: 'D4-201',
          cameraCode: 'CAM-D4-201',
          hasCamera: true,
          sourceKind: 'DEMO',
          isDemo: true,
          enabled: state.cameraMode !== 'DISABLED',
          healthStatus: state.cameraMode,
          blurEnforced: true,
          noticeTextVi: 'Camera minh họa.',
          noticeTextEn: 'Demo camera.',
          noticeTextJa: 'デモカメラ。',
          streamUrl: '/api/v1/rooms/D4-201/camera/stream',
          loopEpochAt: '2026-12-12T06:00:00.000Z',
          loopDurationMs: 32_000,
          serverNow: '2026-12-12T06:00:10.000Z',
          overlays: [
            {
              deskId: 201,
              deskCode: 'A1',
              monitored: true,
              visionStatus: state.cameraMode === 'ONLINE' ? 'OCCUPIED' : 'UNKNOWN',
              effectiveStatus: state.cameraMode === 'ONLINE' ? 'IN_USE' : 'AVAILABLE',
              provenance: state.cameraMode === 'ONLINE' ? 'CAMERA' : 'DEFAULT',
              confidence: state.cameraMode === 'ONLINE' ? 0.91 : null,
              observedAt: state.cameraMode === 'ONLINE' ? '2026-12-12T06:00:10.000Z' : null,
              polygon: null,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/D4-201/map')) {
      state.roomMapCalls += 1;
      return new Response(
        JSON.stringify({
          room: buildD4201RoomSummary(),
          hasCamera: true,
          desks: buildDesks(),
          nearbyAvailableRooms: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms/floor-map')) {
      state.floorMapCalls += 1;
      return new Response(
        JSON.stringify({
          buildingCode: 'D4',
          floorNumber: 2,
          resolvedShiftCode: 'CA_2',
          previewNextShift: false,
          rooms: [
            {
              room: buildD4201RoomSummary(),
              hasCamera: true,
              desks: buildDesks(),
              nearbyAvailableRooms: [],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/v1/rooms')) {
      state.roomsCalls += 1;
      return new Response(
        JSON.stringify({ rooms: [buildD4201RoomSummary()] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  return { state, spy };
}

describe('OutletMapWorkspace R28D live camera offline/disabled/recovery sync', () => {
  it('R28D RED: when camera panel is OPEN, OFFLINE and DISABLED SSE refetch authoritative map, rooms, and buildings without reload', async () => {
    WorkspaceMockEventSource.instances = [];
    vi.stubGlobal('EventSource', WorkspaceMockEventSource);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const mockFetch = createR28dVisionFetchMock();
    window.history.replaceState(null, '', '/map/D4/D4-201');
    const { container } = renderOutletMap();

    const deskBtn = await screen.findByRole('button', { name: /Bàn A1/ });
    expect(deskBtn.getAttribute('data-desk-status')).toBe('IN_USE');
    expect(deskBtn.getAttribute('data-desk-provenance')).toBe('CAMERA');
    fireEvent.click(deskBtn);
    expect(await screen.findByTestId('inspector-desk-provenance')).toBeTruthy();

    fireEvent.click(screen.getByTestId('room-camera-2d-toggle-btn'));
    await screen.findByTestId('room-camera-panel');
    await screen.findByTestId('vision-video-element');
    await waitFor(() => {
      expect(WorkspaceMockEventSource.instances.some((s) => !s.closed)).toBe(true);
    });

    const activeSource =
      WorkspaceMockEventSource.instances.find((s) => !s.closed)!;
    const callsBeforeOffline = {
      roomMap: mockFetch.state.roomMapCalls,
      rooms: mockFetch.state.roomsCalls,
      buildings: mockFetch.state.buildingsCalls,
    };

    mockFetch.state.cameraMode = 'OFFLINE';
    act(() => {
      activeSource.emitOpen();
      activeSource.emitNamedEvent('camera-status-update', {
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

    await waitFor(() => {
      expect(mockFetch.state.roomMapCalls).toBeGreaterThan(callsBeforeOffline.roomMap);
      expect(mockFetch.state.roomsCalls).toBeGreaterThan(callsBeforeOffline.rooms);
      expect(mockFetch.state.buildingsCalls).toBeGreaterThan(callsBeforeOffline.buildings);
      const updatedDesk = container.querySelector('.pl-desk-tile') as HTMLElement;
      expect(updatedDesk.getAttribute('data-desk-status')).toBe('AVAILABLE');
      expect(updatedDesk.getAttribute('data-desk-provenance')).toBe('DEFAULT');
      expect(screen.getByTestId('inspector-desk-provenance').textContent).toContain(
        'Mặc định theo sơ đồ',
      );
      expect(screen.getByText('2 / 2 cổng còn trống')).toBeTruthy();
    });

    // Also verify DISABLED transition when panel is OPEN
    mockFetch.state.cameraMode = 'ONLINE';
    act(() => {
      activeSource.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'ONLINE',
        serverNow: '2026-12-12T06:00:40.000Z',
        loopEpochAt: '2026-12-12T06:00:40.000Z',
        loopDurationMs: 32_000,
      });
    });
    await waitFor(() => {
      expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
        'IN_USE',
      );
    });

    const callsBeforeDisabled = mockFetch.state.roomMapCalls;
    mockFetch.state.cameraMode = 'DISABLED';
    act(() => {
      activeSource.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: false,
        healthStatus: 'DISABLED',
        serverNow: '2026-12-12T06:00:50.000Z',
        loopEpochAt: '2026-12-12T06:00:40.000Z',
        loopDurationMs: 32_000,
      });
    });

    await waitFor(() => {
      expect(mockFetch.state.roomMapCalls).toBeGreaterThan(callsBeforeDisabled);
      expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
        'AVAILABLE',
      );
      expect(
        (container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-provenance'),
      ).toBe('DEFAULT');
    });
  });

  it('R28D RED: when camera panel is CLOSED, OutletMapWorkspace subscribes to room SSE and syncs OFFLINE and ONLINE recovery live', async () => {
    WorkspaceMockEventSource.instances = [];
    vi.stubGlobal('EventSource', WorkspaceMockEventSource);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const mockFetch = createR28dVisionFetchMock();
    window.history.replaceState(null, '', '/map/D4/D4-201');
    const { container } = renderOutletMap();

    await screen.findByRole('button', { name: /Bàn A1/ });
    expect(screen.queryByTestId('room-camera-panel')).toBeNull();

    await waitFor(() => {
      expect(WorkspaceMockEventSource.instances).toHaveLength(1);
    });
    expect(WorkspaceMockEventSource.instances[0]!.url).toBe('/api/v1/rooms/D4-201/events');

    mockFetch.state.cameraMode = 'OFFLINE';
    act(() => {
      WorkspaceMockEventSource.instances[0]!.emitOpen();
      WorkspaceMockEventSource.instances[0]!.emitNamedEvent('camera-status-update', {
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

    await waitFor(() => {
      const tile = container.querySelector('.pl-desk-tile') as HTMLElement;
      expect(tile.getAttribute('data-desk-status')).toBe('AVAILABLE');
      expect(tile.getAttribute('data-desk-provenance')).toBe('DEFAULT');
    });

    // Recover back to ONLINE + vision-desk-update while camera panel remains closed
    mockFetch.state.cameraMode = 'ONLINE';
    act(() => {
      WorkspaceMockEventSource.instances[0]!.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'ONLINE',
        serverNow: '2026-12-12T06:01:00.000Z',
        loopEpochAt: '2026-12-12T06:01:00.000Z',
        loopDurationMs: 32_000,
      });
      WorkspaceMockEventSource.instances[0]!.emitNamedEvent('vision-desk-update', {
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        overlays: [
          {
            deskId: 201,
            deskCode: 'A1',
            monitored: true,
            visionStatus: 'OCCUPIED',
            effectiveStatus: 'IN_USE',
            provenance: 'CAMERA',
            confidence: 0.94,
            observedAt: '2026-12-12T06:01:02.000Z',
          },
        ],
      });
    });

    await waitFor(() => {
      const tile = container.querySelector('.pl-desk-tile') as HTMLElement;
      expect(tile.getAttribute('data-desk-status')).toBe('IN_USE');
      expect(tile.getAttribute('data-desk-provenance')).toBe('CAMERA');
    });
  });

  it('R28D RED: syncs floor-level camera room via SSE and runs 10s public poll without /events for guest users', async () => {
    WorkspaceMockEventSource.instances = [];
    vi.stubGlobal('EventSource', WorkspaceMockEventSource);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    // 1. Authenticated floor view containing camera room D4-201
    const mockFetch = createR28dVisionFetchMock();
    window.history.replaceState(null, '', '/map/D4/floor/2');
    const floorView = renderOutletMap();

    const floorRoomRow = await screen.findByTestId('floor-list-room-D4-201');
    expect(floorRoomRow.textContent).toContain('0/2');
    await waitFor(() => {
      expect(WorkspaceMockEventSource.instances).toHaveLength(1);
    });
    expect(WorkspaceMockEventSource.instances[0]!.url).toBe('/api/v1/rooms/D4-201/events');

    mockFetch.state.cameraMode = 'OFFLINE';
    act(() => {
      WorkspaceMockEventSource.instances[0]!.emitOpen();
      WorkspaceMockEventSource.instances[0]!.emitNamedEvent('camera-status-update', {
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

    await waitFor(() => {
      expect(screen.getByTestId('floor-list-room-D4-201').textContent).toContain('2/2');
    });
    floorView.unmount();

    // 2. Guest (!isMapAuthenticated) at /map/D4/D4-201: zero EventSource /camera calls, 10s public poll updates live
    vi.useFakeTimers();
    WorkspaceMockEventSource.instances = [];
    mockFetch.state.cameraMode = 'ONLINE';
    mockFetch.state.cameraCalls = 0;
    const guestAuthClient = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ authenticated: false, canRefresh: false, user: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    const workspace = makeWorkspaceStub();
    const element = <OutletMapWorkspace workspace={workspace} />;
    window.history.replaceState(null, '', '/map/D4/D4-201');

    const { container } = render(
      <MotionShell>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <AuthProvider client={guestAuthClient}>
              <Routes
                routes={[
                  { path: '/map', element },
                  { path: '/map/:buildingCode', element },
                  { path: '/map/:buildingCode/floor/:floorNumber', element },
                  { path: '/map/:buildingCode/:roomCode', element },
                ]}
              />
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </MotionShell>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(100);
    });

    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'IN_USE',
    );
    expect(WorkspaceMockEventSource.instances).toHaveLength(0);
    expect(mockFetch.state.cameraCalls).toBe(0);

    mockFetch.state.cameraMode = 'OFFLINE';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(WorkspaceMockEventSource.instances).toHaveLength(0);
    expect(mockFetch.state.cameraCalls).toBe(0);
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'AVAILABLE',
    );
  });

  it('R28D RED: polls backend when EventSource is unavailable and updates room state without reload', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', undefined);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const mockFetch = createR28dVisionFetchMock();
    window.history.replaceState(null, '', '/map/D4/D4-201');
    const { container } = renderOutletMap();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(100);
    });

    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'IN_USE',
    );

    const callsBeforePoll = mockFetch.state.roomMapCalls;
    mockFetch.state.cameraMode = 'OFFLINE';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(mockFetch.state.roomMapCalls).toBeGreaterThan(callsBeforePoll);
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'AVAILABLE',
    );
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-provenance')).toBe(
      'DEFAULT',
    );
  });

  it('R28D Challenger Regression: when camera panel is OPEN during 10s poll fallback OFFLINE, faster getRoomCamera must NOT abort in-flight getRoomMap or leave freePorts=0', async () => {
    WorkspaceMockEventSource.instances = [];
    vi.stubGlobal('EventSource', WorkspaceMockEventSource);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const mockFetch = createR28dVisionFetchMock();
    const baseFetchImpl = mockFetch.spy.getMockImplementation()!;
    let deferNextRoomMap = false;
    let deferredRoomMapSignal: AbortSignal | undefined;
    let resolveDeferredRoomMap: (() => void) | null = null;

    mockFetch.spy.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (deferNextRoomMap && url.includes('/api/v1/rooms/D4-201/map')) {
        deferNextRoomMap = false;
        deferredRoomMapSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        await new Promise<void>((resolve) => {
          resolveDeferredRoomMap = resolve;
        });
      }
      return baseFetchImpl(input, init);
    });

    window.history.replaceState(null, '', '/map/D4/D4-201');
    const { container } = renderOutletMap();

    const deskBtn = await screen.findByRole('button', { name: /Bàn A1/ });
    fireEvent.click(deskBtn);
    expect(await screen.findByTestId('inspector-desk-provenance')).toBeTruthy();

    fireEvent.click(screen.getByTestId('room-camera-2d-toggle-btn'));
    await screen.findByTestId('room-camera-panel');
    await screen.findByTestId('vision-video-element');
    await waitFor(() => {
      expect(WorkspaceMockEventSource.instances.some((s) => !s.closed)).toBe(true);
    });

    vi.useFakeTimers();
    const activeSource = WorkspaceMockEventSource.instances.find((s) => !s.closed)!;
    act(() => {
      activeSource.emitOpen();
      activeSource.emitError();
    });

    mockFetch.state.cameraMode = 'OFFLINE';
    deferNextRoomMap = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Simulate getRoomMap completing slightly after getRoomCamera
    expect(resolveDeferredRoomMap).not.toBeNull();
    expect(deferredRoomMapSignal?.aborted).toBe(false);
    await act(async () => {
      resolveDeferredRoomMap?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'AVAILABLE',
    );
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-provenance')).toBe(
      'DEFAULT',
    );
    expect(screen.getByText('2 / 2 cổng còn trống')).toBeTruthy();
  });

  it('R28E Regression: applies camera-status-update ONLINE overlays immediately before deferred getRoomMap completes', async () => {
    WorkspaceMockEventSource.instances = [];
    vi.stubGlobal('EventSource', WorkspaceMockEventSource);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const mockFetch = createR28dVisionFetchMock();
    const baseFetchImpl = mockFetch.spy.getMockImplementation()!;
    let deferNextRoomMap = false;
    let deferredRoomMapSignal: AbortSignal | undefined;
    let resolveDeferredRoomMap: (() => void) | null = null;

    mockFetch.spy.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (deferNextRoomMap && url.includes('/api/v1/rooms/D4-201/map')) {
        deferNextRoomMap = false;
        deferredRoomMapSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        await new Promise<void>((resolve) => {
          resolveDeferredRoomMap = resolve;
        });
      }
      return baseFetchImpl(input, init);
    });

    window.history.replaceState(null, '', '/map/D4/D4-201');
    const { container } = renderOutletMap();

    const deskBtn = await screen.findByRole('button', { name: /Bàn A1/ });
    fireEvent.click(deskBtn);
    expect(await screen.findByTestId('inspector-desk-provenance')).toBeTruthy();

    fireEvent.click(screen.getByTestId('room-camera-2d-toggle-btn'));
    await screen.findByTestId('room-camera-panel');
    await screen.findByTestId('vision-video-element');
    await waitFor(() => {
      expect(WorkspaceMockEventSource.instances.some((s) => !s.closed)).toBe(true);
    });

    const activeSource = WorkspaceMockEventSource.instances.find((s) => !s.closed)!;
    mockFetch.state.cameraMode = 'OFFLINE';
    act(() => {
      activeSource.emitOpen();
      activeSource.emitNamedEvent('camera-status-update', {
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

    await waitFor(() => {
      const tile = container.querySelector('.pl-desk-tile') as HTMLElement;
      expect(tile.getAttribute('data-desk-status')).toBe('AVAILABLE');
      expect(tile.getAttribute('data-desk-provenance')).toBe('DEFAULT');
    });

    // Defer the ONLINE recovery getRoomMap fetch and assert overlays apply immediately before it resolves
    mockFetch.state.cameraMode = 'ONLINE';
    deferNextRoomMap = true;
    resolveDeferredRoomMap = null;
    await act(async () => {
      activeSource.emitNamedEvent('camera-status-update', {
        eventType: 'camera-status-update',
        roomCode: 'D4-201',
        cameraCode: 'CAM-D4-201',
        enabled: true,
        healthStatus: 'ONLINE',
        serverNow: '2026-12-12T06:01:00.000Z',
        loopEpochAt: '2026-12-12T06:01:00.000Z',
        loopDurationMs: 32_000,
        overlays: [
          {
            deskId: 201,
            deskCode: 'A1',
            monitored: true,
            visionStatus: 'OCCUPIED',
            effectiveStatus: 'IN_USE',
            provenance: 'CAMERA',
            confidence: 0.94,
            observedAt: '2026-12-12T06:01:00.000Z',
            polygon: null,
          },
        ],
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(resolveDeferredRoomMap).not.toBeNull();
    expect(deferredRoomMapSignal?.aborted).toBe(false);
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'IN_USE',
    );
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-provenance')).toBe(
      'CAMERA',
    );

    await act(async () => {
      resolveDeferredRoomMap?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-status')).toBe(
      'IN_USE',
    );
    expect((container.querySelector('.pl-desk-tile') as HTMLElement).getAttribute('data-desk-provenance')).toBe(
      'CAMERA',
    );
    expect(screen.getByText('0 / 2 cổng còn trống')).toBeTruthy();
  });

  it('shows matching rooms strip when filtering on campus level and jumps directly to room on click', async () => {
    mockWorkspaceFetch();
    window.history.replaceState(null, '', '/map');
    renderOutletMap();

    // Unfiltered campus level stays clean with no matching-rooms strip.
    await screen.findByRole('combobox', { name: 'Tòa nhà' });
    expect(screen.queryByTestId('filtered-rooms-results')).toBeNull();

    // Open group ports filter and select >= 2 free ports.
    const minPortsTrigger = screen.getByRole('combobox', { name: 'Số cổng trống cho nhóm' });
    expect(minPortsTrigger.textContent).toContain('Số cổng/bàn: Bất kỳ');
    fireEvent.click(minPortsTrigger);
    fireEvent.click(await screen.findByRole('option', { name: 'Từ 2 cổng trống trở lên' }));

    const resultsStrip = await screen.findByTestId('filtered-rooms-results');
    expect(resultsStrip).toBeTruthy();

    // Clicking a matching room card navigates directly to room level and hides the strip.
    const roomCard = await screen.findByTestId('filtered-room-card-D9-306');
    fireEvent.click(roomCard);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9/D9-306');
      expect(screen.queryByTestId('filtered-rooms-results')).toBeNull();
    });
  });
});
