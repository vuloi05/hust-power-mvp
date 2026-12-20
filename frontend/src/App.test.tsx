import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthUser,
  BuildingSummary,
  CounterSummary,
  CurrentShiftsResponse,
  DeskSessionResponse,
  RoomMapDetail,
  RoomSummary,
} from './api/types';
import { App } from './App';
import { SPLASH_STORAGE_KEY } from './components/BrandSplash';
import { ClockProvider } from './config/clock';
import { AuthProvider, useAuth } from './features/auth';
import { PinnedActiveBar } from './features/outlet-map';
import * as workspaceExports from './features/workspace';
import { HeaderBar, useWorkspaceController } from './features/workspace';
import { I18nProvider } from './i18n';
import { RouterProvider } from './router';

const DEFAULT_STUDENT_USER: AuthUser = {
  id: 2,
  username: '20225678',
  role: 'STUDENT',
  displayName: 'Tran Quang Huy',
  studentCode: '20225678',
  counterCode: null,
};

function authMeResponse(user: AuthUser = DEFAULT_STUDENT_USER): Response {
  return new Response(
    JSON.stringify({
      authenticated: true,
      canRefresh: true,
      user,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/map');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  document.documentElement.lang = 'vi';
  document.documentElement.setAttribute('data-theme', 'light');
  vi.restoreAllMocks();
});

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

const MOCK_BUILDINGS: readonly BuildingSummary[] = [
  {
    code: 'D9',
    nameVi: 'Giảng đường D9',
    nameEn: 'Lecture Hall D9',
    nameJa: 'D9講義棟',
    zone: 'SOUTHEAST_LECTURE',
    powerLinkEnabled: true,
    floors: 5,
    mapX: 18,
    mapZ: 10,
    footprintW: 16,
    footprintD: 7.5,
    height: 5,
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
    architecturalCues: ['5-story lecture slab'],
    totalDesks: 88,
    availablePortsCount: 20,
    nearbyCountersCount: 1,
  },
  {
    code: 'D3-5',
    nameVi: 'Nhà cầu nối D3-5',
    nameEn: 'Connector D3-5',
    nameJa: 'D3-5連絡棟',
    zone: 'SOUTHEAST_LECTURE',
    powerLinkEnabled: false,
    floors: 5,
    mapX: 36,
    mapZ: -4,
    footprintW: 11,
    footprintD: 8,
    height: 5,
    silhouetteType: 'CONNECTOR_BRIDGE',
    architecturalCues: ['Connector bridge linking D3 and D5'],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
];

const MOCK_ROOMS: readonly RoomSummary[] = [
  {
    code: 'D9-306',
    nameVi: 'Phòng học D9-306',
    nameEn: 'Lecture Room D9-306',
    nameJa: 'D9-306講義室',
    buildingCode: 'D9',
    floorNumber: 3,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 144,
    layoutWidth: 8,
    layoutHeight: 6,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
    freePorts: 4,
    totalPorts: 8,
    availableDesksCount: 2,
  },
];

const MOCK_ROOM_MAP: RoomMapDetail = {
  room: {
    code: 'D9-306',
    nameVi: 'Phòng học D9-306',
    nameEn: 'Lecture Room D9-306',
    nameJa: 'D9-306講義室',
    buildingCode: 'D9',
    floorNumber: 3,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 144,
    layoutWidth: 8,
    layoutHeight: 6,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
  },
  desks: [
    {
      id: 11,
      deskCode: 'A1',
      gridX: 0,
      gridY: 0,
      elevationLevel: 0,
      zone: 'WALL_OUTLET',
      hasOutlet: true,
      status: 'AVAILABLE',
      totalPorts: 2,
      freePorts: 2,
      outletTypes: ['TWO_PIN', 'USB_C'],
      extensionCordRecommended: false,
      activeHolderMasked: null,
      lastVerifiedAt: '2026-12-01T08:00:00Z',
      ports: [{ id: 1, portIndex: 1, outletType: 'TWO_PIN', status: 'AVAILABLE' }],
    },
  ],
  nearbyAvailableRooms: [
    {
      code: 'D9-401',
      nameVi: 'Giảng đường D9-401',
      nameEn: 'Lecture Hall D9-401',
      nameJa: 'D9-401大講義室',
      buildingCode: 'D9',
      floorNumber: 4,
      roomProfile: 'LECTURE_TIERED',
      capacitySeats: 224,
      layoutWidth: 10,
      layoutHeight: 8,
      noiseLevel: 'MODERATE',
      hasNearWindow: true,
      freePorts: 6,
      totalPorts: 10,
    },
  ],
};

const MOCK_COUNTERS: readonly CounterSummary[] = [
  {
    id: 1,
    code: 'D9-T1',
    buildingCode: 'D9',
    floorNumber: 1,
    locationNoteVi: 'Sảnh tầng 1 D9',
    locationNoteEn: 'D9 Floor 1 Lobby',
    locationNoteJa: 'D9棟1階',
    availableBatteries: 6,
    totalBatteries: 10,
    availableExtensionCords: 4,
    totalExtensionCords: 5,
    spec: {
      wattage: 100,
      ports: '2x USB-C PD + 1x USB-A',
      cablesIncluded: 'Built-in USB-C cable',
      roundPinAdapterAvailable: true,
      gaming180wAdvisory: '100W PD advisory',
    },
    nearestAvailableCounter: null,
  },
];

const MOCK_SHIFTS: CurrentShiftsResponse = {
  currentShift: {
    id: 1,
    code: 'CA_1',
    nameVi: 'Ca 1',
    nameEn: 'Shift 1',
    nameJa: '1限',
    startTime: '06:45',
    endTime: '09:15',
    active: true,
    nextShiftCode: 'CA_2',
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
      active: true,
    },
  ],
};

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

describe('Hust Power Workspace App', () => {
  it('resiliently handles 503/502 HTML/200 HTML health responses without leaking markup and retries cleanly', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');

    let healthCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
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
      if (url.endsWith('/api/health')) {
        healthCalls += 1;
        if (healthCalls === 1) {
          return new Response('<html><body><h1>502 Bad Gateway</h1></body></html>', {
            status: 502,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (healthCalls === 2) {
          return new Response('<!doctype html><html><body>SPA Fallback</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);

    expect(await screen.findByText(/Máy chủ tạm ngưng \(502\)/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Bad Gateway');

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(/Máy chủ tạm ngưng \(200\)/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('SPA Fallback');

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(screen.queryByText(/Máy chủ tạm ngưng/)).toBeNull();
    });
    // Full UP health status is housed inside the unified Account/Utility menu.
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    expect(await screen.findByText('Trực tuyến')).toBeTruthy();
  }, 15_000);

  it('switches themes and vi/en/ja languages live without emojis and runs full Outlet Map + 429 countdown journey', async () => {
    let fakeNow = Date.parse('2026-12-01T08:00:00Z');
    let activeDeskRecord: DeskSessionResponse | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/active-desk')) {
        if (!activeDeskRecord) {
          return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify(activeDeskRecord), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({ activeHold: null, activeLoan: null, history: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
        return new Response(
          JSON.stringify({
            buildingCode: 'D9',
            floorNumber: 3,
            rooms: [MOCK_ROOM_MAP],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(JSON.stringify(MOCK_ROOM_MAP), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        if (url.includes('query=D3-5-201')) {
          return new Response(
            JSON.stringify({
              rooms: [],
              contextualGuidance: {
                queriedCode: 'D3-5-201',
                buildingCode: 'D3-5',
                nearestActiveBuildingCode: 'D9',
                distanceMeters: 96,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/desks/11/check-in')) {
        activeDeskRecord = {
          sessionId: 88,
          deskId: 11,
          deskCode: 'A1',
          roomCode: 'D9-306',
          status: 'ACTIVE',
          checkedInAt: '2026-12-01T08:00:00Z',
          autoResetAt: '2026-12-01T09:15:00Z',
        };
        return new Response(JSON.stringify(activeDeskRecord), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/desks/11/leave')) {
        activeDeskRecord = {
          sessionId: 88,
          deskId: 11,
          deskCode: 'A1',
          roomCode: 'D9-306',
          status: 'LEFT',
          checkedInAt: '2026-12-01T08:00:00Z',
          autoResetAt: '2026-12-01T09:15:00Z',
        };
        return new Response(JSON.stringify(activeDeskRecord), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/holds')) {
        return new Response(
          JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED', status: 429 }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/problem+json',
              'Retry-After': '12',
            },
          },
        );
      }

      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(fakeNow);

    render(<App nowMs={() => fakeNow} />);

    // Wait for authenticated student session to hydrate from /api/v1/auth/me and dismiss onboarding guide.
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ qua' }));

    // Dark mode toggle removed for streamlined Light-only UI; verify it is absent and theme stays light.
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(screen.queryByText('Giao diện: Sáng')).toBeNull();
    expect(screen.queryByTestId('header-menu-theme-switch')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    expect(screen.queryByTestId('header-menu-theme-switch')).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Menu tài khoản và tiện ích' }), {
      key: 'Escape',
    });
    expect(screen.queryByRole('menu')).toBeNull();

    // Switch languages vi -> en -> ja -> vi via compact dropdown.
    fireEvent.click(screen.getByRole('button', { name: /Ngôn ngữ hiển thị/ }));
    fireEvent.click(screen.getByRole('option', { name: /English/ }));
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getAllByText('Outlet Map').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Display language/ }));
    fireEvent.click(screen.getByRole('option', { name: /日本語/ }));
    expect(document.documentElement.lang).toBe('ja');
    expect(screen.getAllByText('電源マップ').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /表示言語/ }));
    fireEvent.click(screen.getByRole('option', { name: /Tiếng Việt/ }));
    expect(document.documentElement.lang).toBe('vi');

    // Search contextual room D3,5-201 -> contextual guidance + jump to D9.
    fireEvent.change(screen.getByLabelText('Tìm nhanh mã phòng'), {
      target: { value: 'D3,5-201' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));

    expect(await screen.findByRole('button', { name: /Đi tới tòa D9 gần nhất/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Đi tới tòa D9 gần nhất/ }));

    // Jump to D9 Level 2 cutaway -> Floor-First drill-down to Floor 3 -> Open room D9-306, select desk A1, check in, verify PinnedActiveBar, then leave desk.
    const floor3Buttons = await screen.findAllByRole('button', { name: /Tầng 3/ });
    fireEvent.click(floor3Buttons[0]!);
    const roomButtons = await screen.findAllByRole('button', { name: /D9-306/ });
    fireEvent.click(roomButtons[0]!);

    const deskButtons = await screen.findAllByRole('button', { name: /\bA1\b/ });
    fireEvent.click(deskButtons[0]!);

    fireEvent.click(await screen.findByRole('button', { name: 'Nhận chỗ tại bàn này' }));
    expect(await screen.findByText('Đang giữ bàn A1 · Phòng D9-306', {}, { timeout: 3000 })).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /Rời chỗ/i })[0]!);
    await waitFor(() => {
      expect(screen.queryByText('Đang giữ bàn A1 · Phòng D9-306')).toBeNull();
    });

    // Switch to Lending tab, open QuickHoldModal via counter card, and verify 429 Retry-After live per-second countdown.
    fireEvent.click(screen.getAllByRole('button', { name: 'Mượn pin 100W' })[0]!);
    fireEvent.click(await screen.findByTestId('counter-card-D9-T1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Giữ pin 5 phút (Quick Hold)' }));

    expect(await screen.findByText(/12 giây/)).toBeTruthy();

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      fakeNow += 3000;
      vi.advanceTimersByTime(3000);
    });

    await waitFor(() => {
      expect(screen.getByText(/9 giây/)).toBeTruthy();
    });

    // Zero emojis across entire rendered DOM.
    expect(EMOJI_PATTERN.test(document.body.textContent ?? '')).toBe(false);

    vi.useRealTimers();
  }, 15_000);

  it('PROBE-2A: slow CA_2 getRooms resolving after CA_3 does not overwrite CA_3 rooms', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');

    let resolveCa2Rooms: ((value: Response) => void) | null = null;
    let ca2Signal: AbortSignal | undefined;

    const ca2Room: RoomSummary = {
      ...MOCK_ROOMS[0]!,
      code: 'D9-306',
      nameVi: 'Phòng học D9-306',
    };
    const ca3Room: RoomSummary = {
      ...MOCK_ROOMS[0]!,
      code: 'TQB-301',
      nameVi: 'Phòng tự học TQB-301',
      buildingCode: 'TQB',
    };

    const shiftsWithCa2Ca3: CurrentShiftsResponse = {
      ...MOCK_SHIFTS,
      allShifts: [
        MOCK_SHIFTS.allShifts[0]!,
        {
          id: 2,
          code: 'CA_2',
          nameVi: 'Ca 2',
          nameEn: 'Shift 2',
          nameJa: '2限',
          startTime: '09:20',
          endTime: '11:50',
          active: false,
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
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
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
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(shiftsWithCa2Ca3), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        if (url.includes('onlyAvailable=true')) {
          return new Response(JSON.stringify({ rooms: [ca3Room] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('shiftCode=CA_2')) {
          ca2Signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
          return new Promise<Response>((resolve) => {
            resolveCa2Rooms = resolve;
          });
        }
        return new Response(JSON.stringify({ rooms: [ca2Room] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);
    const searchInput = screen.getByLabelText('Tìm nhanh mã phòng');
    fireEvent.focus(searchInput);
    expect(await screen.findByText('D9-306')).toBeTruthy();

    await waitFor(() => {
      const shiftCombo = screen.getByRole('combobox', {
        name: 'Chọn ca học để xem trạng thái ổ cắm',
      }) as HTMLButtonElement;
      expect(shiftCombo.disabled).toBe(false);
    });
    chooseSelectOption('Chọn ca học để xem trạng thái ổ cắm', /^Ca 2/);
    fireEvent.click(screen.getByLabelText('Chỉ hiện phòng còn ổ trống'));

    fireEvent.focus(searchInput);
    expect((await screen.findAllByText('TQB-301')).length).toBeGreaterThanOrEqual(1);
    expect(ca2Signal?.aborted).toBe(true);

    // Even if the slow CA_2 promise resolves late, it must not overwrite TQB-301.
    await act(async () => {
      resolveCa2Rooms?.(
        new Response(JSON.stringify({ rooms: [ca2Room] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await Promise.resolve();
    });

    fireEvent.focus(searchInput);
    expect(screen.getAllByText('TQB-301').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('D9-306')).toBeNull();
  });

  it('PROBE-2B: slow D9-306 getRoomMap resolving after TQB-301 does not overwrite TQB-301', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');

    let resolveD9Map: ((value: Response) => void) | null = null;
    let d9Signal: AbortSignal | undefined;

    const twoRooms: readonly RoomSummary[] = [
      MOCK_ROOMS[0]!,
      {
        ...MOCK_ROOMS[0]!,
        code: 'TQB-301',
        nameVi: 'Phòng tự học TQB-301',
        buildingCode: 'TQB',
      },
    ];

    const tqbRoomMap: RoomMapDetail = {
      room: {
        code: 'TQB-301',
        nameVi: 'Phòng tự học TQB-301',
        nameEn: 'Study Room TQB-301',
        nameJa: 'TQB-301自習室',
        buildingCode: 'TQB',
        floorNumber: 3,
        roomProfile: 'LIBRARY_STUDY',
        capacitySeats: 80,
        layoutWidth: 8,
        layoutHeight: 6,
        noiseLevel: 'QUIET',
        hasNearWindow: true,
      },
      desks: [
        {
          id: 99,
          deskCode: 'B9',
          gridX: 2,
          gridY: 1,
          elevationLevel: 0,
          zone: 'WINDOW_OUTLET',
          hasOutlet: true,
          status: 'AVAILABLE',
          totalPorts: 2,
          freePorts: 2,
          outletTypes: ['THREE_PIN'],
          extensionCordRecommended: false,
          activeHolderMasked: null,
          lastVerifiedAt: '2026-12-01T08:00:00Z',
          ports: [{ id: 9, portIndex: 1, outletType: 'THREE_PIN', status: 'AVAILABLE' }],
        },
      ],
      nearbyAvailableRooms: [],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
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
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/D9-306/map')) {
        d9Signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        return new Promise<Response>((resolve) => {
          resolveD9Map = resolve;
        });
      }
      if (url.includes('/api/v1/rooms/TQB-301/map')) {
        return new Response(JSON.stringify(tqbRoomMap), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: twoRooms }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);
    const searchInput = screen.getByLabelText('Tìm nhanh mã phòng') as HTMLInputElement;
    fireEvent.focus(searchInput);
    const d9Btn = await screen.findByRole('option', { name: /D9-306/ });

    fireEvent.click(d9Btn);
    await waitFor(() => {
      expect(d9Signal).toBeDefined();
    });
    fireEvent.change(searchInput, { target: { value: 'TQB-301' } });
    fireEvent.submit(searchInput.closest('form')!);

    expect((await screen.findAllByRole('button', { name: /\bB9\b/ })).length).toBeGreaterThan(0);
    expect(d9Signal?.aborted).toBe(true);

    await act(async () => {
      resolveD9Map?.(
        new Response(JSON.stringify(MOCK_ROOM_MAP), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await Promise.resolve();
    });

    expect(screen.getAllByRole('button', { name: /\bB9\b/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /\bA1\b/ })).toBeNull();
  });

  function LegacyStudentHarness() {
    function Inner() {
      const auth = useAuth();
      const workspace = useWorkspaceController();
      return (
        <div>
          {auth.user && (
            <button type="button" onClick={() => void auth.signOut()}>
              Đăng xuất
            </button>
          )}
          {workspace.actionBanner && (
            <div role="alert">{workspace.actionBanner.message}</div>
          )}
          <PinnedActiveBar
            activeDesk={workspace.activeDesk}
            activeHold={workspace.lendingStatus.activeHold}
            activeLoan={workspace.lendingStatus.activeLoan}
            tickNowMs={workspace.tickNowMs}
            isLeaving={workspace.isLeavingDesk}
            onLeaveDesk={() => void workspace.handleLeaveActiveDesk()}
            onJumpToDesk={workspace.jumpToDeskRoom}
            onJumpToLending={workspace.jumpToLending}
          />
        </div>
      );
    }

    return (
      <ClockProvider>
        <I18nProvider>
          <RouterProvider>
            <AuthProvider>
              <Inner />
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>
    );
  }

  it('PROBE-2C: signOut while active-desk hydration is in-flight prevents PinnedActiveBar resurrection', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.history.replaceState(null, '', '/map');

    let resolveActiveDesk: ((value: Response) => void) | null = null;
    let activeDeskSignal: AbortSignal | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/v1/auth/logout')) {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/active-desk')) {
        activeDeskSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        return new Promise<Response>((resolve) => {
          resolveActiveDesk = resolve;
        });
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

    render(<LegacyStudentHarness />);

    const signOutBtn = await screen.findByRole('button', { name: 'Đăng xuất' });
    await waitFor(() => {
      expect(activeDeskSignal).toBeDefined();
    });

    fireEvent.click(signOutBtn);
    await waitFor(() => {
      expect(activeDeskSignal?.aborted).toBe(true);
    });

    // Resolve stale active-desk late: PinnedActiveBar MUST NOT resurrect.
    await act(async () => {
      resolveActiveDesk?.(
        new Response(
          JSON.stringify({
            sessionId: 88,
            deskId: 11,
            deskCode: 'A1',
            roomCode: 'D9-306',
            status: 'ACTIVE',
            checkedInAt: '2026-12-01T08:00:00Z',
            autoResetAt: '2026-12-01T09:15:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      await Promise.resolve();
    });

    expect(screen.queryByText('Đang giữ bàn A1 · Phòng D9-306')).toBeNull();
  });

  it('PROBE-JUMP-STRESS: does not replay roomJumpTarget on tab switch and allows repeat same-tab PinnedActiveBar jumps', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');

    let roomMapFetchCount = 0;
    const activeDeskSession: DeskSessionResponse = {
      sessionId: 88,
      deskId: 11,
      deskCode: 'A1',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T09:15:00Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/active-desk')) {
        return new Response(JSON.stringify(activeDeskSession), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({ activeHold: null, activeLoan: null, history: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms/D9-306/map')) {
        roomMapFetchCount += 1;
        return new Response(JSON.stringify(MOCK_ROOM_MAP), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);
    expect(await screen.findByText('Đang giữ bàn A1 · Phòng D9-306', {}, { timeout: 3000 })).toBeTruthy();

    // Switch to Lending, trigger jump from PinnedActiveBar once.
    fireEvent.click(screen.getAllByRole('button', { name: 'Mượn pin 100W' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'D9-306' }));

    expect(await screen.findByText('D9-306 · A1', {}, { timeout: 3000 })).toBeTruthy();
    expect(roomMapFetchCount).toBe(1);

    // Switch to Lending and back to Outlet Map normally: must NOT replay jump!
    fireEvent.click(screen.getAllByRole('button', { name: 'Mượn pin 100W' })[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Bản đồ ổ điện' })[0]!);

    await screen.findByText('D9-306', {}, { timeout: 3000 });
    expect(roomMapFetchCount).toBe(1);
    expect(screen.queryByText('D9-306 · A1')).toBeNull();

    // Jump again on Outlet Map, return to campus while staying on the same tab, then trigger a repeat jump.
    fireEvent.click(screen.getByRole('button', { name: 'D9-306' }));
    expect(await screen.findByText('D9-306 · A1', {}, { timeout: 3000 })).toBeTruthy();
    expect(roomMapFetchCount).toBe(2);

    fireEvent.click(screen.getByRole('button', { name: 'Về toàn khuôn viên' }));
    await waitFor(
      () => {
        expect(screen.queryByText('D9-306 · A1')).toBeNull();
      },
      { timeout: 3000 },
    );

    fireEvent.click(screen.getByRole('button', { name: 'D9-306' }));
    expect(await screen.findByText('D9-306 · A1', {}, { timeout: 3000 })).toBeTruthy();
    expect(roomMapFetchCount).toBe(3);
  }, 15_000);

  it('clears rateLimitUntilMs and stale 429 banner once countdown expires to 0s', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    let fakeNow = Date.parse('2026-12-01T08:00:00Z');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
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
      if (url.endsWith('/api/v1/holds')) {
        return new Response(
          JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED', status: 429 }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/problem+json',
              'Retry-After': '5',
            },
          },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(fakeNow);

    render(<App nowMs={() => fakeNow} />);

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Mượn pin 100W' })[0]!);
    fireEvent.click(await screen.findByTestId('counter-card-D9-T1'));
    const holdBtn = (await screen.findByRole('button', {
      name: 'Giữ pin 5 phút (Quick Hold)',
    })) as HTMLButtonElement;
    fireEvent.click(holdBtn);

    expect(await screen.findByText(/5 giây/)).toBeTruthy();
    expect(holdBtn.disabled).toBe(true);

    // Advance past 5s expiry: lock lifts and stale 429 countdown banner clears cleanly.
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      fakeNow += 5000;
      vi.advanceTimersByTime(5000);
    });
    await act(async () => {
      vi.advanceTimersByTime(50);
    });

    await waitFor(() => {
      expect(screen.queryByText(/5 giây/)).toBeNull();
      expect(holdBtn.disabled).toBe(false);
    });

    vi.useRealTimers();
  });

  it('GAP-02: PinnedActiveBar Leave Desk syncs open roomMap back to AVAILABLE and refetches rooms and buildings', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');

    let deskStatus: 'IN_USE' | 'AVAILABLE' = 'IN_USE';
    let freePorts = 0;
    let activeDeskRecord: DeskSessionResponse | null = {
      sessionId: 88,
      deskId: 11,
      deskCode: 'A1',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T09:15:00Z',
    };
    let buildingsFetches = 0;
    let roomsFetches = 0;
    let mapFetches = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        buildingsFetches += 1;
        return new Response(
          JSON.stringify(
            MOCK_BUILDINGS.map((b) =>
              b.code === 'D9' ? { ...b, availablePortsCount: 18 + freePorts } : b,
            ),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/active-desk')) {
        if (!activeDeskRecord) {
          return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify(activeDeskRecord), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({ activeHold: null, activeLoan: null, history: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms/D9-306/map')) {
        mapFetches += 1;
        return new Response(
          JSON.stringify({
            ...MOCK_ROOM_MAP,
            desks: [
              {
                ...MOCK_ROOM_MAP.desks[0]!,
                status: deskStatus,
                freePorts,
                activeHolderMasked: deskStatus === 'IN_USE' ? '2022****' : null,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/rooms')) {
        roomsFetches += 1;
        return new Response(
          JSON.stringify({
            rooms: [{ ...MOCK_ROOMS[0]!, freePorts }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/desks/11/leave')) {
        deskStatus = 'AVAILABLE';
        freePorts = 2;
        activeDeskRecord = null;
        return new Response(
          JSON.stringify({
            sessionId: 88,
            deskId: 11,
            deskCode: 'A1',
            roomCode: 'D9-306',
            status: 'LEFT',
            checkedInAt: '2026-12-01T08:00:00Z',
            autoResetAt: '2026-12-01T09:15:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { container } = render(<App />);

    expect(await screen.findByText('Đang giữ bàn A1 · Phòng D9-306', {}, { timeout: 3000 })).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /D9-306/ })[0]!);
    await waitFor(() => {
      expect(container.querySelector('[data-desk-status="IN_USE"]')).not.toBeNull();
    });

    const buildingsBefore = buildingsFetches;
    const roomsBefore = roomsFetches;
    const mapsBefore = mapFetches;

    // Click Leave Desk directly on PinnedActiveBar.
    fireEvent.click(screen.getAllByRole('button', { name: /Rời chỗ/i })[0]!);

    await waitFor(() => {
      expect(screen.queryByText('Đang giữ bàn A1 · Phòng D9-306')).toBeNull();
      expect(container.querySelector('[data-desk-status="AVAILABLE"]')).not.toBeNull();
    });
    expect(buildingsFetches).toBeGreaterThan(buildingsBefore);
    expect(roomsFetches).toBeGreaterThan(roomsBefore);
    expect(mapFetches).toBeGreaterThan(mapsBefore);
  });

  it('GAP-08 (A2 + C3): unauthenticated HeaderBar shows sign-in link in account menu without rendering StudentSessionChip or calling /student-session', async () => {
    let calledStudentSession = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/auth/student-session')) {
        calledStudentSession = true;
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <HeaderBar
            activeTab="outlet-map"
            onSelectTab={vi.fn()}
            health={{ kind: 'checking' }}
            onRetryHealth={vi.fn()}
            theme="light"
            onToggleTheme={vi.fn()}
            currentUser={null}
            onOpenGuide={vi.fn()}
            onOpenLegend={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    const menuToggle = await screen.findByRole('button', { name: /tài khoản|tiện ích/i });
    fireEvent.click(menuToggle);

    const signInLink = await screen.findByRole('menuitem', { name: 'Đăng nhập' });
    expect(signInLink.getAttribute('href')?.startsWith('/login')).toBe(true);
    expect(screen.queryByLabelText('Mã số sinh viên (MSSV)')).toBeNull();
    expect(calledStudentSession).toBe(false);
  });

  it('M5_P2B Items #1+#2+#8: shows cross-mode nav status dots, unified PinnedActiveBar with urgent <5m loan, and preserves exact tab names', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    const fakeNow = Date.parse('2026-12-01T09:56:00Z');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T09:52:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/active-desk')) {
        return new Response(
          JSON.stringify({
            sessionId: 88,
            deskId: 11,
            deskCode: 'A1',
            roomCode: 'D9-306',
            status: 'ACTIVE',
            checkedInAt: '2026-12-01T08:00:00Z',
            autoResetAt: '2026-12-01T11:50:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({
            activeHold: null,
            activeLoan: {
              loanId: 77,
              studentCode: '20225678',
              counterCode: 'D9-T1',
              batterySerial: 'PB100-D9-03',
              batteryChargePercent: 90,
              hasExtensionCord: false,
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T08:00:00Z',
              dueAt: '2026-12-01T10:00:00Z',
              extensionCount: 0,
              maxExtensions: 2,
            },
            history: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App nowMs={() => fakeNow} />);

    expect(await screen.findByText('Đang giữ bàn A1 · Phòng D9-306', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Đang mượn pin 100W (PB100-D9-03) · D9-T1')).toBeTruthy();
    expect(screen.getByText('Sắp hết hạn')).toBeTruthy();

    const outletTabs = screen.getAllByRole('button', { name: 'Bản đồ ổ điện' });
    const lendingTabs = screen.getAllByRole('button', { name: 'Mượn pin 100W' });
    expect(outletTabs[0]?.getAttribute('data-tab-status')).toBe('active');
    expect(lendingTabs[0]?.getAttribute('data-tab-status')).toBe('urgent');
    expect(lendingTabs[0]?.getAttribute('aria-describedby')).toBeTruthy();

    // Clicking unified bar 1-tap lending button opens Lending tab with urgent loan card
    fireEvent.click(screen.getByRole('button', { name: 'Xem pin 100W' }));
    expect(await screen.findByText(/Còn 4 phút trước hạn trả/)).toBeTruthy();
    expect(EMOJI_PATTERN.test(document.body.textContent ?? '')).toBe(false);
  });

  it('M5_P2B Item #6: seamlessly switches desks via leave->checkIn order and cleanly rolls back UI when checkIn fails after leave', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    const callSequence: string[] = [];
    let shouldFailSecondCheckIn = false;
    let a1AvailableForRetry = false;
    let activeDeskRecord: DeskSessionResponse | null = {
      sessionId: 88,
      deskId: 11,
      deskCode: 'A1',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T09:15:00Z',
    };

    const makeTwoDeskRoomMap = (): RoomMapDetail => ({
      ...MOCK_ROOM_MAP,
      desks: [
        {
          ...MOCK_ROOM_MAP.desks[0]!,
          id: 11,
          deskCode: 'A1',
          status: a1AvailableForRetry ? 'AVAILABLE' : 'IN_USE',
          freePorts: a1AvailableForRetry ? 1 : 0,
        },
        {
          id: 12,
          deskCode: 'A2',
          gridX: 1,
          gridY: 2,
          elevationLevel: 0,
          zone: 'WALL_OUTLET',
          hasOutlet: true,
          status: 'AVAILABLE',
          totalPorts: 2,
          freePorts: 2,
          outletTypes: ['TWO_PIN', 'USB_C'],
          extensionCordRecommended: false,
          activeHolderMasked: null,
          lastVerifiedAt: '2026-12-01T08:00:00Z',
          ports: [
            { id: 10, portIndex: 1, outletType: 'TWO_PIN', status: 'AVAILABLE' },
            { id: 11, portIndex: 2, outletType: 'USB_C', status: 'AVAILABLE' },
          ],
        },
      ],
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(JSON.stringify(makeTwoDeskRoomMap()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/active-desk')) {
        if (!activeDeskRecord) {
          return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify(activeDeskRecord), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({ activeHold: null, activeLoan: null, history: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/desks/11/leave')) {
        callSequence.push('leave-11');
        activeDeskRecord = null;
        return new Response(
          JSON.stringify({
            sessionId: 88,
            deskId: 11,
            deskCode: 'A1',
            roomCode: 'D9-306',
            status: 'LEFT',
            checkedInAt: '2026-12-01T08:00:00Z',
            autoResetAt: '2026-12-01T09:15:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/desks/12/leave')) {
        callSequence.push('leave-12');
        activeDeskRecord = null;
        return new Response(
          JSON.stringify({
            sessionId: 89,
            deskId: 12,
            deskCode: 'A2',
            roomCode: 'D9-306',
            status: 'LEFT',
            checkedInAt: '2026-12-01T08:05:00Z',
            autoResetAt: '2026-12-01T09:15:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/desks/12/check-in')) {
        callSequence.push('check-in-12');
        activeDeskRecord = {
          sessionId: 89,
          deskId: 12,
          deskCode: 'A2',
          roomCode: 'D9-306',
          status: 'ACTIVE',
          checkedInAt: '2026-12-01T08:05:00Z',
          autoResetAt: '2026-12-01T09:15:00Z',
        };
        return new Response(JSON.stringify(activeDeskRecord), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/desks/11/check-in')) {
        callSequence.push('check-in-11');
        if (shouldFailSecondCheckIn) {
          return new Response(
            JSON.stringify({ code: 'NO_FREE_PORTS', status: 409 }),
            { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);

    expect(await screen.findByText('Đang giữ bàn A1 · Phòng D9-306', {}, { timeout: 3000 })).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /D9-306/ })[0]!);
    const a2Buttons = await screen.findAllByRole('button', { name: /\bA2\b/ });
    fireEvent.click(a2Buttons[0]!);

    fireEvent.click(await screen.findByRole('button', { name: 'Chuyển sang bàn này' }));
    expect(await screen.findByText('Đang giữ bàn A2 · Phòng D9-306', {}, { timeout: 3000 })).toBeTruthy();
    expect(callSequence).toEqual(['leave-11', 'check-in-12']);

    // Now simulate race condition: switch back to A1 (after making A1 available in roomMap) -> leave-12 succeeds, check-in-11 returns 409 NO_FREE_PORTS
    shouldFailSecondCheckIn = true;
    a1AvailableForRetry = true;
    // Reload room D9-306 so A1 reflects AVAILABLE in the UI before clicking A1
    fireEvent.click(screen.getAllByRole('button', { name: /D9-306/ })[0]!);
    await waitFor(() => {
      const a1Buttons = screen.getAllByRole('button', { name: /\bA1\b/ });
      expect(a1Buttons[0]?.getAttribute('aria-label') ?? a1Buttons[0]?.textContent ?? '').toMatch(/Còn ổ trống|1\s*\/\s*2|AVAILABLE/i);
    });
    const a1Buttons = await screen.findAllByRole('button', { name: /\bA1\b/ });
    fireEvent.click(a1Buttons[0]!);

    fireEvent.click(await screen.findByRole('button', { name: 'Chuyển sang bàn này' }));
    await waitFor(() => {
      expect(screen.queryByText('Đang giữ bàn A2 · Phòng D9-306')).toBeNull();
      expect(screen.getByText(/Đã trả bàn cũ \(A2\)/)).toBeTruthy();
    });
    expect(callSequence).toEqual(['leave-11', 'check-in-12', 'leave-12', 'check-in-11']);
  }, 15_000);

  it('M5_P2B Items #3+#7: dims non-matching desks in place on minFreePorts filter and renders smart 0-outlet cross-sell banner', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');

    const fullRoomMap: RoomMapDetail = {
      room: {
        code: 'D9-307',
        nameVi: 'Phòng học D9-307',
        nameEn: 'Room D9-307',
        nameJa: 'D9-307',
        buildingCode: 'D9',
        floorNumber: 3,
        roomProfile: 'CLASSROOM_COMPACT',
        capacitySeats: 60,
        layoutWidth: 4,
        layoutHeight: 4,
        noiseLevel: 'MODERATE',
        hasNearWindow: false,
      },
      desks: [
        {
          id: 21,
          deskCode: 'C1',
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
          activeHolderMasked: '2021****',
          lastVerifiedAt: '2026-12-01T08:00:00Z',
          ports: [{ id: 21, portIndex: 1, outletType: 'TWO_PIN', status: 'IN_USE' }],
        },
      ],
      nearbyAvailableRooms: MOCK_ROOM_MAP.nearbyAvailableRooms,
    };

    const mixedRoomMap: RoomMapDetail = {
      ...MOCK_ROOM_MAP,
      desks: [
        {
          ...MOCK_ROOM_MAP.desks[0]!,
          id: 11,
          deskCode: 'A1',
          totalPorts: 1,
          freePorts: 1,
        },
        {
          ...MOCK_ROOM_MAP.desks[0]!,
          id: 12,
          deskCode: 'A2',
          gridX: 1,
          gridY: 2,
          totalPorts: 2,
          freePorts: 2,
        },
      ],
    };

    const twoRooms: readonly RoomSummary[] = [
      MOCK_ROOMS[0]!,
      {
        ...MOCK_ROOMS[0]!,
        code: 'D9-307',
        nameVi: 'Phòng học D9-307',
        freePorts: 0,
        totalPorts: 2,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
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
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/floor-map')) {
        return new Response(
          JSON.stringify({
            buildingCode: 'D9',
            floorNumber: 3,
            rooms: [mixedRoomMap, fullRoomMap],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.includes('/api/v1/rooms/D9-306/map')) {
        return new Response(JSON.stringify(mixedRoomMap), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms/D9-307/map')) {
        return new Response(JSON.stringify(fullRoomMap), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: twoRooms }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { container } = render(<App />);

    // Enter building D9 cutaway -> Floor 3 focus -> open D9-306 and filter minFreePorts=2 -> A1 is dimmed in place, filter summary shows 1/2
    const d9BuildingButtons = await screen.findAllByRole('button', { name: /\bD9\b/ }, { timeout: 4000 });
    fireEvent.click(d9BuildingButtons[0]!);
    const floor3Btns = await screen.findAllByRole('button', { name: /Tầng 3/ }, { timeout: 4000 });
    fireEvent.click(floor3Btns[0]!);
    const d9Buttons = await screen.findAllByRole('button', { name: /D9-306/ }, { timeout: 4000 });
    fireEvent.click(d9Buttons[0]!);
    expect((await screen.findAllByRole('button', { name: /\bA1\b/ }, { timeout: 4000 })).length).toBeGreaterThan(0);

    chooseSelectOption('Số cổng trống cho nhóm', 'Từ 2 cổng trống trở lên');

    expect(await screen.findByText(/Khớp bộ lọc: 1\/2 bàn/)).toBeTruthy();
    expect(container.querySelector('[data-filtered-match="false"]')).not.toBeNull();
    expect(container.querySelector('[data-filtered-match="true"]')).not.toBeNull();

    // Return to Floor 3 plan and open full room D9-307 (0 free ports) -> smart cross-sell banner appears and jumps to Lending tab
    fireEvent.click(screen.getByRole('button', { name: 'Tầng 3' }));
    fireEvent.click((await screen.findAllByRole('button', { name: /D9-307/ }))[0]!);
    expect(await screen.findByText('Phòng D9-307 đã hết ổ trống trong ca này')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Mượn pin 100W ngay' }));
    expect(
      await screen.findByText('Trạm mượn pin dự phòng 100W & Dây nối dài'),
    ).toBeTruthy();
  });

  it('RBAC & Role-Scoped Navigation: enforces STUDENT vs STAFF vs ADMIN routes, /403, /404, and Sign Out -> /login', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    let currentUser: AuthUser | null = DEFAULT_STUDENT_USER;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({
            authenticated: Boolean(currentUser),
            canRefresh: Boolean(currentUser),
            user: currentUser,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        if (!currentUser) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        return authMeResponse(currentUser);
      }
      if (url.endsWith('/api/v1/auth/logout')) {
        currentUser = null;
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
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
      if (url.endsWith('/api/v1/admin/overview')) {
        return new Response(
          JSON.stringify({
            totalBuildings: 14,
            enabledBuildings: 4,
            currentShiftCode: 'CA_1',
            totalDesks: 180,
            desksWithOutlets: 112,
            totalOutletPorts: 224,
            freeOutletPorts: 196,
            maintenanceDesksCount: 2,
            activeDeskSessions: 4,
            activeHolds: 1,
            activeLoans: 2,
            overdueLoans: 0,
            openReportsCount: 2,
            totalBatteries: 50,
            availableBatteries: 45,
            totalExtensionCords: 25,
            availableExtensionCords: 21,
            counters: MOCK_COUNTERS,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    // 1. STUDENT sees only Map + Lending (no Staff Terminal, no Admin Console)
    window.history.replaceState(null, '', '/map');
    const firstRender = render(<App />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Quầy nhân viên' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Quản trị' })).toBeNull();

    // Sign Out via unified Account/Utility Menu navigates to /login
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đăng xuất' }));
    expect(await screen.findByText('Đăng nhập Hust Power')).toBeTruthy();
    expect(window.location.pathname).toBe('/login');
    firstRender.unmount();

    // 2. STUDENT hitting /admin is blocked -> /403
    currentUser = DEFAULT_STUDENT_USER;
    window.history.replaceState(null, '', '/admin');
    const forbiddenRender = render(<App />);
    expect(await screen.findByText('Không có quyền truy cập (403)')).toBeTruthy();
    expect(window.location.pathname).toBe('/403');
    forbiddenRender.unmount();

    // 3. ADMIN hydrates directly on /admin and sees all 4 role-scoped tabs
    currentUser = {
      id: 4,
      username: 'admin_hust',
      role: 'ADMIN',
      displayName: 'HUST Admin',
      studentCode: null,
      counterCode: null,
    };
    window.history.replaceState(null, '', '/admin');
    const adminRender = render(<App />);
    expect(await screen.findByText('Bảng điều khiển quản trị Hust Power')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Quản trị' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Bản đồ ổ điện' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Quầy nhân viên' }).length).toBeGreaterThan(0);
    adminRender.unmount();

    // 4. Unknown route renders /404 page cleanly
    window.history.replaceState(null, '', '/non-existent-route');
    render(<App />);
    expect(await screen.findByText('Không tìm thấy trang (404)')).toBeTruthy();
  });

  it('COOKIE SESSION REGRESSION: F5 reload on /staff and /admin -> /staff never sends Authorization: Bearer cookie-session', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    const seenStaffAuthHeaders: Array<string | null> = [];
    let currentUser: AuthUser = {
      id: 3,
      username: 'staff_d9',
      role: 'STAFF',
      displayName: 'Nhan vien quay D9',
      studentCode: null,
      counterCode: 'D9-T1',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );

      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse(currentUser);
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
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
      if (url.includes('/api/v1/staff/')) {
        const authHeader = headers.get('Authorization');
        seenStaffAuthHeaders.push(authHeader);
        if (authHeader !== null) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/restock')) {
          return new Response(JSON.stringify(MOCK_COUNTERS[0]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/admin/overview')) {
        return new Response(
          JSON.stringify({
            totalBuildings: 14,
            enabledBuildings: 4,
            currentShiftCode: 'CA_1',
            totalDesks: 180,
            desksWithOutlets: 112,
            totalOutletPorts: 224,
            freeOutletPorts: 196,
            maintenanceDesksCount: 2,
            activeDeskSessions: 4,
            activeHolds: 1,
            activeLoans: 2,
            overdueLoans: 0,
            openReportsCount: 2,
            totalBatteries: 50,
            availableBatteries: 45,
            totalExtensionCords: 25,
            availableExtensionCords: 21,
            counters: MOCK_COUNTERS,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    // Scenario A: F5 reload directly on /staff with cookie-backed STAFF session (auth.token === null)
    window.history.replaceState(null, '', '/staff');
    const staffRender = render(<App />);
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đăng xuất' })).toBeNull();

    // Flush syncAuthState microtasks so apiBridge.setStaffToken runs before triggering restock.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.change(screen.getByLabelText('Số pin 100W thêm vào'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật tồn kho' }));
    expect(await screen.findByText('Đã cập nhật tồn kho cho quầy D9-T1.')).toBeTruthy();
    expect(window.location.pathname).toBe('/staff');
    expect(seenStaffAuthHeaders.length).toBeGreaterThanOrEqual(2);
    expect(seenStaffAuthHeaders.every((header) => header === null)).toBe(true);
    staffRender.unmount();

    // Scenario B: F5 reload on /admin -> navigate to /staff with cookie-backed ADMIN session
    seenStaffAuthHeaders.length = 0;
    currentUser = {
      id: 4,
      username: 'admin_hust',
      role: 'ADMIN',
      displayName: 'HUST Admin',
      studentCode: null,
      counterCode: null,
    };
    window.history.replaceState(null, '', '/admin');
    render(<App />);
    expect(await screen.findByText('Bảng điều khiển quản trị Hust Power')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Quầy nhân viên' })[0]!);
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đăng xuất' })).toBeNull();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.change(screen.getByLabelText('Số pin 100W thêm vào'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật tồn kho' }));
    expect(await screen.findByText('Đã cập nhật tồn kho cho quầy D9-T1.')).toBeTruthy();
    expect(window.location.pathname).toBe('/staff');
    expect(seenStaffAuthHeaders.length).toBeGreaterThanOrEqual(2);
    expect(seenStaffAuthHeaders.every((header) => header === null)).toBe(true);
  });

  it('F9: LanguageSwitcher closes on Escape/outside-click, MobileBottomNav omits Legend tab, and AccountMenu opens Legend modal', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'hust-power-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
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
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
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
    const { container } = render(<App />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    // MobileBottomNav must NOT contain redundant Legend tab
    const mobileNav = container.querySelector('nav.pl-ws-mobile-nav');
    expect(mobileNav).not.toBeNull();
    expect(mobileNav?.textContent).toContain('Bản đồ ổ điện');
    expect(mobileNav?.textContent).toContain('Mượn pin 100W');
    expect(mobileNav?.textContent).not.toContain('Chú giải mù màu');

    // LanguageSwitcher Escape + outside click close
    const langTrigger = screen.getByRole('button', { name: /Ngôn ngữ hiển thị/ });
    fireEvent.click(langTrigger);
    expect(screen.getByRole('listbox', { name: 'Ngôn ngữ hiển thị' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.click(langTrigger);
    expect(screen.getByRole('listbox', { name: 'Ngôn ngữ hiển thị' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();

    // AccountMenu shows identity, UP health status, Guide, Legend, SignOut
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    expect(screen.getByText('20225678')).toBeTruthy();
    expect(screen.getByText('Trực tuyến')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Hướng dẫn 3 bước' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Đăng xuất' })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Chú giải mù màu' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('Iter2: locks background route shell with inert + aria-hidden while PasswordSetupModal is active and unlocks on completion', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    let mustSetPassword = true;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse({
          id: 51,
          username: 'minh_local_setup',
          role: 'STUDENT',
          displayName: 'Nguyen Nhat Minh',
          studentCode: '20237777',
          email: 'minh.nn237777@sis.hust.edu.vn',
          counterCode: null,
          authProvider: 'LOCAL',
          mustSetPassword,
        });
      }
      if (url.endsWith('/api/v1/auth/setup-password')) {
        mustSetPassword = false;
        return new Response(
          JSON.stringify({
            token: 'updated-jwt',
            expiresAt: '2026-12-03T00:00:00Z',
            user: {
              id: 51,
              username: 'minh_local_setup',
              role: 'STUDENT',
              displayName: 'Nguyen Nhat Minh',
              studentCode: '20237777',
              email: 'minh.nn237777@sis.hust.edu.vn',
              counterCode: null,
              authProvider: 'LOCAL',
              mustSetPassword: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'hust-power-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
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
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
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
    const { container } = render(<App />);

    expect(await screen.findByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    const routeFrame = container.querySelector('.pl-app-route-frame');
    expect(routeFrame).not.toBeNull();
    expect(routeFrame?.hasAttribute('inert')).toBe(true);
    expect(routeFrame?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'StrongPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
      target: { value: 'StrongPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu & Tiếp tục' }));

    await waitFor(() => {
      expect(screen.queryByText('Thiết lập mật khẩu mới cho tài khoản')).toBeNull();
    });
    expect(routeFrame?.hasAttribute('inert')).toBe(false);
    expect(routeFrame?.getAttribute('aria-hidden')).toBeNull();
  });

  it('R5: /forgot-password route renders publicly on direct reload and navigates back to /login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/v1/auth/providers')) {
        return new Response(
          JSON.stringify({
            registrationEnabled: true,
            demoQuickLoginEnabled: false,
            allowedEmailDomains: ['sis.hust.edu.vn'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/forgot-password');
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Khôi phục mật khẩu Hust Power' }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe('/forgot-password');

    fireEvent.click(screen.getByRole('link', { name: 'Quay lại đăng nhập' }));
    expect(await screen.findByRole('heading', { name: 'Đăng nhập Hust Power' })).toBeTruthy();
    expect(window.location.pathname).toBe('/login');
  });

  it('PROBE-1, PROBE-8 & U8: BrandIntroSplash is non-blocking (aria-hidden, pointer-events: none, no skip button) and never blocks OnboardingGuide or AI trigger', async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authMeResponse();
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'hust-power-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-03T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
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
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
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
    render(<App enableAiAssistant />);

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    const splashOverlay = document.body.querySelector('.pl-splash-overlay') as HTMLElement | null;
    expect(splashOverlay).not.toBeNull();
    expect(splashOverlay?.getAttribute('aria-hidden')).toBe('true');
    expect(splashOverlay?.style.pointerEvents).toBe('none');
    expect(document.body.querySelector('.pl-splash-skip-btn')).toBeNull();
    expect(screen.queryByRole('region', { name: /giới thiệu thương hiệu/i })).toBeNull();

    const onboardingCard = document.querySelector('.pl-onboarding-card');
    expect(onboardingCard).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Bỏ qua' })).toBeTruthy();

    // Non-blocking splash allows immediate Escape dismissal of OnboardingGuide and direct AI robot interaction
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
    });
    expect(window.localStorage.getItem('powerlink.onboarding.dismissed')).toBe('1');
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBeNull();

    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement | null;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn!);
    expect(await screen.findByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeTruthy();
  });

  it('U5: /verify-email route renders VerifyEmailPage publicly on direct reload', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/providers')) {
        return new Response(
          JSON.stringify({
            registrationEnabled: true,
            demoQuickLoginEnabled: false,
            allowedEmailDomains: ['sis.hust.edu.vn'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    });

    window.history.replaceState(null, '', '/verify-email?token=direct-reload-tok');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Xác minh email Hust Power' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xác nhận email ngay' })).toBeTruthy();
  });

  it('R14 fail-first (C3): removes StudentSessionChip and dead student-session controller methods', () => {
    expect('StudentSessionChip' in workspaceExports).toBe(false);

    let capturedKeys: readonly string[] = [];
    function Inspector() {
      const controller = useWorkspaceController();
      capturedKeys = Object.keys(controller);
      return null;
    }

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <Inspector />
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(capturedKeys).not.toContain('connectStudent');
    expect(capturedKeys).not.toContain('disconnectStudent');
    expect(capturedKeys).not.toContain('studentSessionActive');
    expect(capturedKeys).not.toContain('studentFocusTick');
  });

  it('R19: redirects unauthenticated / -> /map, allows public /map and /lending browsing without AI, renders compact bottom legend and code-only search', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    const calledUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      calledUrls.push(url);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/shifts/current')) {
        return new Response(JSON.stringify(MOCK_SHIFTS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify(MOCK_BUILDINGS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(MOCK_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: MOCK_ROOMS }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    window.history.replaceState(null, '', '/');
    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/map');
    });

    // AI assistant must remain strictly authenticated-only for guests
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(calledUrls.some((u) => u.includes('/api/v1/ai/'))).toBe(false);
    expect(calledUrls.some((u) => u.includes('/active-desk') || u.includes('/lending-status'))).toBe(false);

    // Compact horizontal 4-channel legend directly beneath map + left rail removed
    expect(document.querySelector('.pl-ws-rooms-rail')).toBeNull();
    expect(document.querySelector('.pl-legend-inline')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Chú giải mù màu' })).toBeTruthy();

    // Code-only autocomplete suggestions in OutletFilterBar
    const searchInput = screen.getByLabelText('Tìm nhanh mã phòng');
    fireEvent.focus(searchInput);
    expect(await screen.findByRole('listbox', { name: 'Gợi ý mã phòng và bàn học' })).toBeTruthy();

    // Public /lending works without login and opens QuickHoldModal sign-in prompt on available counter click
    fireEvent.click(screen.getAllByRole('button', { name: 'Mượn pin 100W' })[0]!);
    expect(await screen.findByTestId('counter-card-D9-T1')).toBeTruthy();
    expect(document.querySelector('.pl-ws-lending-side-column')).toBeNull();

    fireEvent.click(screen.getByTestId('counter-card-D9-T1'));
    expect(await screen.findByTestId('quick-hold-guest-prompt')).toBeTruthy();
    expect(screen.getByText('Chỉ cần đăng nhập để giữ pin')).toBeTruthy();
  });
});
