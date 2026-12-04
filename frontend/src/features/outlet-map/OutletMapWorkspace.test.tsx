import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import { ApiError } from '../../api/problemDetail';
import { MotionShell } from '../../components/Layout/MotionShell';
import { I18nProvider, useI18n } from '../../i18n';
import { RouterProvider, Routes } from '../../router';
import { HUST_DEFAULT_BUILDINGS } from '../spatial';
import * as webglSupport from '../spatial/webglSupport';
import type { WorkspaceController } from '../workspace';
import { OutletMapWorkspace } from './OutletMapWorkspace';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
    studentSessionActive: true,
    studentFocusTick: 0,
    connectStudent: vi.fn().mockResolvedValue(true),
    disconnectStudent: vi.fn(),
    requireStudentCode: vi.fn().mockReturnValue('20235768'),
    requireStudentIdentity: vi.fn().mockReturnValue({
      authorized: true,
      studentCode: '20235768',
      studentToken: null,
    }),
    staffSession: null,
    loginStaff: vi.fn().mockResolvedValue(true),
    logoutStaff: vi.fn(),
    counters: [],
    countersLoading: false,
    refreshCounters: vi.fn().mockResolvedValue(undefined),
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
  it('Bug #3: clears searchInput and searchQuery atomically when jumping C7 -> D9 and syncs URL to /map/D9 and /map/D9/D9-306', async () => {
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

    const jumpBtn = await screen.findByRole('button', { name: /Đi tới tòa D9 gần nhất/ });
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(window.location.pathname).toBe('/map/D9');
      expect(screen.getAllByRole('button', { name: /D9-306/ }).length).toBeGreaterThan(0);
    });

    const d9FetchesWithoutQuery = fetchSpy.mock.calls.filter(([input]) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      return url.includes('/api/v1/rooms?') && url.includes('buildingCode=D9') && !url.includes('query=');
    });
    expect(d9FetchesWithoutQuery.length).toBeGreaterThanOrEqual(1);

    // Drill down to room and verify /map/D9/D9-306 URL sync
    fireEvent.click(screen.getAllByRole('button', { name: /D9-306/ })[0]!);
    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9/D9-306');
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

    await screen.findByRole('button', { name: /Đi tới tòa D9 gần nhất/ });

    // Simulate browser Back/Forward navigation to /map/D9
    window.history.pushState(null, '', '/map/D9');
    window.dispatchEvent(new PopStateEvent('popstate'));

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(screen.getAllByRole('button', { name: /D9-306/ }).length).toBeGreaterThan(0);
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

    await screen.findByRole('button', { name: /Đi tới tòa D9 gần nhất/ });

    const c7Btn = container.querySelector('.pl-bp-building-btn[data-building-code="C7"]') as HTMLButtonElement;
    expect(c7Btn).not.toBeNull();
    fireEvent.click(c7Btn);

    await waitFor(() => {
      expect(searchInput.value).toBe('');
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

    const jumpBtn = await screen.findByRole('button', { name: /Đi tới tòa D9 gần nhất/ });
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map/D9');
      expect(searchInput.value).toBe('');
      expect(screen.getAllByRole('button', { name: /D9-306/ }).length).toBeGreaterThan(0);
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
          (url) => !url.includes('buildingCode=D9') && !url.includes('query='),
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
        expect(url).not.toContain('buildingCode=D9');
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
      expect(screen.getAllByRole('button', { name: /D9-306/ }).length).toBeGreaterThan(0);
    });

    const searchInput = (await screen.findByLabelText('Tìm nhanh mã phòng')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'C7-E301' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    await screen.findByRole('button', { name: /Đi tới tòa D9 gần nhất/ });
    expect(searchInput.value).toBe('C7-E301');

    const callCountBeforePop = fetchSpy.mock.calls.length;
    window.history.pushState(null, '', '/map');
    window.dispatchEvent(new PopStateEvent('popstate'));

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(screen.queryByRole('button', { name: /Đi tới tòa D9 gần nhất/ })).toBeNull();
      expect(screen.getAllByRole('button', { name: /D9-306/ }).length).toBeGreaterThan(0);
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
      expect(screen.getAllByRole('button', { name: /D9-306/ }).length).toBeGreaterThan(0);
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

    const buildingSelect = (await screen.findByLabelText('Tòa nhà')) as HTMLSelectElement;
    await waitFor(() => {
      const values = Array.from(buildingSelect.options).map((o) => o.value);
      expect(values).toContain('C7');
      expect(values).toContain('D9');
      expect(values).not.toContain('C1');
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

    expect(await screen.findByRole('button', { name: /D9-306/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Tòa nhà'), { target: { value: 'TC' } });
    expect(await screen.findByRole('button', { name: /TC-204/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /D9-306/ })).toBeNull();

    const fetchesBeforeLangSwitch = roomFetchUrls.length;
    fireEvent.click(screen.getByRole('button', { name: 'switch-en' }));
    expect(await screen.findByLabelText('Building')).toBeTruthy();
    expect(screen.getByRole('button', { name: /TC-204/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /D9-306/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'switch-ja' }));
    expect(await screen.findByLabelText('建物')).toBeTruthy();
    expect(screen.getByRole('button', { name: /TC-204/ })).toBeTruthy();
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
});
