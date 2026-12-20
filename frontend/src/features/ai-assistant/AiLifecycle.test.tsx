import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthUser,
  BuildingSummary,
  CounterSummary,
  CurrentShiftsResponse,
  RoomMapDetail,
  RoomSummary,
} from '../../api/types';
import { App } from '../../App';
import { SPLASH_STORAGE_KEY } from '../../components/BrandSplash';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  document.documentElement.lang = 'vi';
  document.documentElement.setAttribute('data-theme', 'light');
  delete document.body.dataset.plGuideModalState;
  vi.restoreAllMocks();
});

const STUDENT_USER: AuthUser = {
  id: 2,
  username: '20225678',
  role: 'STUDENT',
  displayName: 'Tran Quang Huy',
  studentCode: '20225678',
  counterCode: null,
  mustSetPassword: false,
};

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
  nearbyAvailableRooms: [],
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockWorkspaceFetch(authUser: AuthUser | null): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof Request
          ? input.url
          : String(input);

    if (url.endsWith('/api/v1/auth/session')) {
      return jsonResponse({
        authenticated: Boolean(authUser),
        canRefresh: Boolean(authUser),
        user: authUser,
      });
    }
    if (url.endsWith('/api/v1/auth/me')) {
      return authUser
        ? jsonResponse({ user: authUser })
        : jsonResponse({ code: 'UNAUTHORIZED_STAFF', status: 401 }, 401);
    }
    if (url.endsWith('/api/v1/auth/providers')) {
      return jsonResponse({
        registrationEnabled: true,
        demoQuickLoginEnabled: false,
        allowedEmailDomains: ['sis.hust.edu.vn'],
      });
    }
    if (url.endsWith('/api/health')) {
      return jsonResponse({
        status: 'UP',
        service: 'hust-power-backend',
        database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
        timestamp: '2026-12-03T08:00:00Z',
      });
    }
    if (url.includes('/api/v1/shifts/current')) {
      return jsonResponse(MOCK_SHIFTS);
    }
    if (url.includes('/api/v1/topology/buildings')) {
      return jsonResponse(MOCK_BUILDINGS);
    }
    if (url.includes('/api/v1/counters')) {
      return jsonResponse(MOCK_COUNTERS);
    }
    if (url.includes('/active-desk')) {
      return new Response(null, { status: 204 });
    }
    if (url.includes('/lending-status')) {
      return jsonResponse({ activeHold: null, activeLoan: null, history: [] });
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
      return jsonResponse(MOCK_ROOM_MAP);
    }
    if (url.includes('/api/v1/rooms')) {
      return jsonResponse({ rooms: MOCK_ROOMS });
    }
    if (url.includes('/api/v1/admin/overview')) {
      return jsonResponse({
        totalBuildings: 14,
        enabledBuildings: 4,
        currentShiftCode: 'CA_1',
        totalDesks: 299,
        desksWithOutlets: 160,
        totalOutletPorts: 320,
        freeOutletPorts: 250,
        maintenanceDesksCount: 0,
        activeDeskSessions: 10,
        activeHolds: 2,
        activeLoans: 5,
        overdueLoans: 0,
        openReportsCount: 1,
        totalBatteries: 46,
        availableBatteries: 40,
        totalExtensionCords: 20,
        availableExtensionCords: 18,
        counters: MOCK_COUNTERS,
      });
    }
    if (url.includes('/api/v1/ai/history')) {
      return jsonResponse({ conversationId: '', conversations: [], messages: [] });
    }
    return jsonResponse({});
  });
}

function mockAuthLifecycleFetch(
  initialUser: AuthUser | null,
  loginUser: AuthUser,
): void {
  let currentUser: AuthUser | null = initialUser;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof Request
          ? input.url
          : String(input);

    if (url.endsWith('/api/v1/auth/session')) {
      return jsonResponse({
        authenticated: Boolean(currentUser),
        canRefresh: Boolean(currentUser),
        user: currentUser,
      });
    }
    if (url.endsWith('/api/v1/auth/me')) {
      return currentUser
        ? jsonResponse({ user: currentUser })
        : jsonResponse({ code: 'UNAUTHORIZED_STAFF', status: 401 }, 401);
    }
    if (url.endsWith('/api/v1/auth/providers')) {
      return jsonResponse({
        registrationEnabled: true,
        demoQuickLoginEnabled: false,
        allowedEmailDomains: ['sis.hust.edu.vn'],
      });
    }
    if (url.endsWith('/api/v1/auth/login')) {
      currentUser = loginUser;
      return jsonResponse({
        token: 'session-jwt',
        expiresAt: '2026-12-03T12:00:00Z',
        user: currentUser,
      });
    }
    if (url.endsWith('/api/v1/auth/logout')) {
      currentUser = null;
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/api/health')) {
      return jsonResponse({
        status: 'UP',
        service: 'hust-power-backend',
        database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
        timestamp: '2026-12-03T08:00:00Z',
      });
    }
    if (url.includes('/api/v1/shifts/current')) {
      return jsonResponse(MOCK_SHIFTS);
    }
    if (url.includes('/api/v1/topology/buildings')) {
      return jsonResponse(MOCK_BUILDINGS);
    }
    if (url.includes('/api/v1/counters')) {
      return jsonResponse(MOCK_COUNTERS);
    }
    if (url.includes('/active-desk')) {
      return new Response(null, { status: 204 });
    }
    if (url.includes('/lending-status')) {
      return jsonResponse({ activeHold: null, activeLoan: null, history: [] });
    }
    if (url.includes('/api/v1/rooms/D9-306/map')) {
      return jsonResponse(MOCK_ROOM_MAP);
    }
    if (url.includes('/api/v1/rooms')) {
      return jsonResponse({ rooms: MOCK_ROOMS });
    }
    if (url.includes('/api/v1/admin/overview')) {
      return jsonResponse({
        totalBuildings: 14,
        enabledBuildings: 4,
        currentShiftCode: 'CA_1',
        totalDesks: 299,
        desksWithOutlets: 160,
        totalOutletPorts: 320,
        freeOutletPorts: 250,
        maintenanceDesksCount: 0,
        activeDeskSessions: 10,
        activeHolds: 2,
        activeLoans: 5,
        overdueLoans: 0,
        openReportsCount: 1,
        totalBatteries: 46,
        availableBatteries: 40,
        totalExtensionCords: 20,
        availableExtensionCords: 18,
        counters: MOCK_COUNTERS,
      });
    }
    if (url.includes('/api/v1/ai/history')) {
      return jsonResponse({ conversationId: '', conversations: [], messages: [] });
    }
    return jsonResponse({});
  });
}

describe('AI Assistant multi-layer Escape, modal lifecycle & route scope regressions', () => {
  it('closes AiAssistantDrawer on first Escape and keeps DeskInspectorDrawer open until second Escape on /map/D9/D9-306', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockWorkspaceFetch(STUDENT_USER);
    window.history.replaceState(null, '', '/map/D9/D9-306');

    render(<App enableAiAssistant />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    // Open DeskInspectorDrawer first by selecting desk A1.
    const deskButtons = await screen.findAllByRole('button', { name: /\bA1\b/ }, { timeout: 10000 });
    fireEvent.click(deskButtons[0]!);
    expect(await screen.findByRole('button', { name: 'Nhận chỗ tại bàn này' })).toBeTruthy();

    // Then open AiAssistantDrawer on top via global robot trigger.
    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);
    expect(
      await screen.findByLabelText('Nội dung hỏi trợ lý HustPower AI', {}, { timeout: 5000 }),
    ).toBeTruthy();

    // First Escape must close ONLY AI popup, leaving DeskInspectorDrawer open.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Nhận chỗ tại bàn này' })).toBeTruthy();
    expect(document.activeElement).toBe(robotBtn);

    // Second Escape now closes DeskInspectorDrawer cleanly.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Nhận chỗ tại bàn này' })).toBeNull();
    });
  }, 15_000);

  it('auto-closes AI popup when opening OnboardingGuide or MapLegend4Channel and keeps Escape + focus inside aria-modal="true"', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockWorkspaceFetch(STUDENT_USER);
    window.history.replaceState(null, '', '/map');

    render(<App enableAiAssistant />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);
    expect(
      await screen.findByLabelText('Nội dung hỏi trợ lý HustPower AI', {}, { timeout: 5000 }),
    ).toBeTruthy();

    // Open OnboardingGuide from AccountMenu -> AI closes immediately and focus stays in modal.
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hướng dẫn 3 bước' }));

    await waitFor(
      () => {
        expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
      },
      { timeout: 3000 },
    );
    const guideSkipBtn = await screen.findByRole('button', { name: 'Bỏ qua' });
    const guideDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(guideDialog).not.toBeNull();
    expect(guideDialog?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(robotBtn);

    // Escape closes OnboardingGuide cleanly without stealing focus to AI trigger.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
    });
    expect(guideSkipBtn.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(robotBtn);

    // Reopen AI, then open MapLegend4Channel -> AI auto-closes and Escape closes Legend cleanly.
    fireEvent.click(robotBtn);
    expect(
      await screen.findByLabelText('Nội dung hỏi trợ lý HustPower AI', {}, { timeout: 5000 }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Chú giải mù màu' }));

    await waitFor(
      () => {
        expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
      },
      { timeout: 3000 },
    );
    const legendModal = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(legendModal).not.toBeNull();
    expect(legendModal?.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
    });
    expect(document.activeElement).not.toBe(robotBtn);
  }, 15_000);

  it('keeps AI hidden on /login and during PasswordSetupModal, then mounts AI closed on /map after setup completes', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    let currentUser: AuthUser | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof Request
            ? input.url
            : String(input);

      if (url.endsWith('/api/v1/auth/session')) {
        return jsonResponse({
          authenticated: Boolean(currentUser),
          canRefresh: Boolean(currentUser),
          user: currentUser,
        });
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return currentUser
          ? jsonResponse({ user: currentUser })
          : jsonResponse({ code: 'UNAUTHORIZED_STAFF', status: 401 }, 401);
      }
      if (url.endsWith('/api/v1/auth/providers')) {
        return jsonResponse({
          registrationEnabled: true,
          demoQuickLoginEnabled: false,
          allowedEmailDomains: ['sis.hust.edu.vn'],
        });
      }
      if (url.endsWith('/api/v1/auth/login')) {
        currentUser = {
          id: 51,
          username: 'minh_local_setup',
          role: 'STUDENT',
          displayName: 'Nguyen Nhat Minh',
          studentCode: '20237777',
          counterCode: null,
          authProvider: 'LOCAL',
          mustSetPassword: true,
        };
        return jsonResponse({
          token: 'initial-jwt',
          expiresAt: '2026-12-03T12:00:00Z',
          user: currentUser,
        });
      }
      if (url.endsWith('/api/v1/auth/setup-password')) {
        currentUser = {
          id: 51,
          username: 'minh_local_setup',
          role: 'STUDENT',
          displayName: 'Nguyen Nhat Minh',
          studentCode: '20237777',
          counterCode: null,
          authProvider: 'LOCAL',
          mustSetPassword: false,
        };
        return jsonResponse({
          token: 'updated-jwt',
          expiresAt: '2026-12-03T12:00:00Z',
          user: currentUser,
        });
      }
      if (url.endsWith('/api/health')) {
        return jsonResponse({
          status: 'UP',
          service: 'hust-power-backend',
          database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
          timestamp: '2026-12-03T08:00:00Z',
        });
      }
      if (url.includes('/api/v1/shifts/current')) {
        return jsonResponse(MOCK_SHIFTS);
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return jsonResponse(MOCK_BUILDINGS);
      }
      if (url.includes('/api/v1/counters')) {
        return jsonResponse(MOCK_COUNTERS);
      }
      if (url.includes('/active-desk')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/lending-status')) {
        return jsonResponse({ activeHold: null, activeLoan: null, history: [] });
      }
      if (url.includes('/api/v1/rooms')) {
        return jsonResponse({ rooms: MOCK_ROOMS });
      }
      return jsonResponse({});
    });

    window.history.replaceState(null, '', '/login');
    render(<App enableAiAssistant />);

    // AI trigger & drawer must NOT exist on /login while unauthenticated.
    const usernameInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('[data-pl-ai-trigger="true"]')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();

    // Submit login form via keyboard submit.
    const passwordInput = screen.getByLabelText('Mật khẩu');
    fireEvent.change(usernameInput, { target: { value: '20237777' } });
    fireEvent.change(passwordInput, { target: { value: 'TempPass123' } });
    fireEvent.submit(usernameInput.closest('form')!);

    // PasswordSetupModal opens; AI trigger & drawer must still stay hidden.
    expect(await screen.findByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();

    // Complete password setup -> redirect/stay on /map -> AI trigger mounts closed.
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
    expect(await screen.findByText(/Nguyen Nhat Minh/)).toBeTruthy();
    expect(document.querySelector('button.pl-ai-robot-trigger')).not.toBeNull();
    expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
  }, 15_000);

  it('removes AI trigger and drawer completely when logging out back to /login (/login -> /map -> /login)', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockAuthLifecycleFetch(null, STUDENT_USER);
    window.history.replaceState(null, '', '/login');

    render(<App enableAiAssistant />);

    const usernameInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();

    const passwordInput = screen.getByLabelText('Mật khẩu');
    fireEvent.change(usernameInput, { target: { value: '20225678' } });
    fireEvent.change(passwordInput, { target: { value: 'StudentPass123' } });
    fireEvent.submit(usernameInput.closest('form')!);

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    expect(window.location.pathname).toBe('/map');
    expect(document.querySelector('button.pl-ai-robot-trigger')).not.toBeNull();
    expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();

    // Sign out via keyboard/click on AccountMenu -> returns to /login with zero AI trigger/drawer DOM.
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đăng xuất' }));

    expect(await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email')).toBeTruthy();
    expect(window.location.pathname).toBe('/login');
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
  }, 15_000);

  it('keeps AI hidden when signing out from PasswordSetupModal back to /login', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    const mustSetupUser: AuthUser = {
      id: 52,
      username: 'minh_pw_signout',
      role: 'STUDENT',
      displayName: 'Nguyen Minh SignOut',
      studentCode: '20238888',
      counterCode: null,
      authProvider: 'LOCAL',
      mustSetPassword: true,
    };
    mockAuthLifecycleFetch(null, mustSetupUser);
    window.history.replaceState(null, '', '/login');

    render(<App enableAiAssistant />);

    const usernameInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();

    const passwordInput = screen.getByLabelText('Mật khẩu');
    fireEvent.change(usernameInput, { target: { value: '20238888' } });
    fireEvent.change(passwordInput, { target: { value: 'TempPass123' } });
    fireEvent.submit(usernameInput.closest('form')!);

    expect(await screen.findByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();

    // Sign out directly from PasswordSetupModal -> returns to /login with AI hidden.
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    expect(await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email')).toBeTruthy();
    expect(window.location.pathname).toBe('/login');
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
  }, 15_000);

  it('keeps AI closed on /map after opening on /map, logging out, and logging in as the same user', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockAuthLifecycleFetch(STUDENT_USER, STUDENT_USER);
    window.history.replaceState(null, '', '/map');

    render(<App enableAiAssistant />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);
    expect(
      await screen.findByLabelText('Nội dung hỏi trợ lý HustPower AI', {}, { timeout: 5000 }),
    ).toBeTruthy();

    // Log out from AccountMenu (without outside pointerdown) -> AI closes and moves to /login.
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đăng xuất' }));

    const usernameInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    const passwordInput = screen.getByLabelText('Mật khẩu');
    expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();

    // Log back in with the exact same account -> /map must keep AI closed.
    fireEvent.change(usernameInput, { target: { value: '20225678' } });
    fireEvent.change(passwordInput, { target: { value: 'StudentPass123' } });
    fireEvent.submit(usernameInput.closest('form')!);

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    expect(window.location.pathname).toBe('/map');
    expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
  }, 15_000);

  it('keeps AI closed when bouncing /map -> /404 -> /map via navigation', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockAuthLifecycleFetch(STUDENT_USER, STUDENT_USER);
    window.history.replaceState(null, '', '/map');

    render(<App enableAiAssistant />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);
    expect(
      await screen.findByLabelText('Nội dung hỏi trợ lý HustPower AI', {}, { timeout: 5000 }),
    ).toBeTruthy();

    // Navigate from workspace /map to public /404 -> AI trigger & drawer disappear.
    window.history.pushState(null, '', '/404');
    fireEvent(window, new PopStateEvent('popstate'));

    expect(await screen.findByText('Không tìm thấy trang (404)')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
      expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    });

    // Return from /404 back to /map -> AI trigger reappears and drawer stays closed.
    fireEvent.click(screen.getByRole('link', { name: 'Về trang chính của bạn' }));

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    expect(window.location.pathname).toBe('/map');
    expect(document.querySelector('button.pl-ai-robot-trigger')).not.toBeNull();
    expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
  }, 15_000);

  it('allows immediate AiRobotTrigger click, focus, and Escape right after closing OnboardingGuide without waiting 180ms', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockAuthLifecycleFetch(STUDENT_USER, STUDENT_USER);
    window.history.replaceState(null, '', '/map');

    render(<App enableAiAssistant />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    // Open OnboardingGuide from AccountMenu.
    fireEvent.click(screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hướng dẫn 3 bước' }));
    expect(await screen.findByRole('button', { name: 'Bỏ qua' })).toBeTruthy();
    expect(document.body.dataset.plGuideModalState).toBe('open');

    // Close OnboardingGuide via Escape and assert we are still inside AnimatePresence exit window.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.body.dataset.plGuideModalState).toBe('closed');
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull();

    // Immediately click AiRobotTrigger without waiting 180ms -> AI must open & focus input immediately.
    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);

    const aiInput = await screen.findByLabelText(
      'Nội dung hỏi trợ lý HustPower AI',
      {},
      { timeout: 5000 },
    );
    expect(aiInput).toBeTruthy();
    expect(document.activeElement).toBe(aiInput);
    expect(robotBtn.getAttribute('aria-expanded')).toBe('true');

    // Immediately press Escape -> AI must close cleanly and restore focus to robotBtn.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(robotBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(robotBtn);
    await waitFor(() => {
      expect(screen.queryByLabelText('Nội dung hỏi trợ lý HustPower AI')).toBeNull();
    });
  }, 15_000);

  it('never renders AI trigger or drawer on public/error routes (/login, /forgot-password, /403, /404, /) when unauthenticated or on error routes when authenticated', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');

    for (const route of ['/login', '/forgot-password', '/403', '/404', '/'] as const) {
      mockWorkspaceFetch(null);
      window.history.replaceState(null, '', route);
      const { unmount } = render(<App enableAiAssistant />);
      await waitFor(() => {
        expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
        expect(document.querySelector('[data-pl-ai-trigger="true"]')).toBeNull();
        expect(document.querySelector('.pl-ai-drawer')).toBeNull();
      });
      unmount();
      vi.restoreAllMocks();
    }

    for (const route of ['/403', '/404', '/forgot-password'] as const) {
      mockWorkspaceFetch(STUDENT_USER);
      window.history.replaceState(null, '', route);
      const { unmount } = render(<App enableAiAssistant />);
      await waitFor(() => {
        expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
        expect(document.querySelector('.pl-ai-drawer')).toBeNull();
      });
      unmount();
      vi.restoreAllMocks();
    }
  }, 15_000);

  it('displays personalized welcome greeting and 3 role-tailored quick-action chips for STUDENT, STAFF, and ADMIN', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');

    const cases: ReadonlyArray<{
      readonly user: AuthUser;
      readonly route: string;
      readonly expectedBadge: string;
      readonly expectedGreeting: string;
    }> = [
      {
        user: STUDENT_USER,
        route: '/map',
        expectedBadge: 'Sinh viên',
        expectedGreeting: 'Xin chào Tran Quang Huy! Cần tìm ổ điện hay giữ pin 100W?',
      },
      {
        user: {
          id: 3,
          username: 'staff_d9',
          role: 'STAFF',
          displayName: 'Le Minh Staff',
          studentCode: null,
          counterCode: 'D9-T1',
          mustSetPassword: false,
        },
        route: '/staff',
        expectedBadge: 'Nhân viên',
        expectedGreeting: 'Xin chào Le Minh Staff! Cần kiểm tra quầy trực hay lượt mượn nào?',
      },
      {
        user: {
          id: 1,
          username: 'admin_hust',
          role: 'ADMIN',
          displayName: 'Pham Admin',
          studentCode: null,
          counterCode: null,
          mustSetPassword: false,
        },
        route: '/admin',
        expectedBadge: 'Quản trị',
        expectedGreeting: 'Xin chào Pham Admin! Cần xem trạng thái tòa nhà hay báo cáo nào?',
      },
    ];

    for (const item of cases) {
      mockWorkspaceFetch(item.user);
      window.history.replaceState(null, '', item.route);
      const { unmount } = render(<App enableAiAssistant />);

      expect(await screen.findByText(new RegExp(item.user.displayName))).toBeTruthy();
      const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
      expect(robotBtn).not.toBeNull();
      fireEvent.click(robotBtn);

      expect(await screen.findByText(item.expectedGreeting, {}, { timeout: 5000 })).toBeTruthy();
      expect(document.querySelector('.pl-ai-role-badge')?.textContent).toBe(item.expectedBadge);
      expect(document.querySelectorAll('.pl-ai-suggestion-btn')).toHaveLength(3);

      unmount();
      vi.restoreAllMocks();
    }
  }, 15_000);

  it('closes only .pl-ai-history-popover on first Escape inside full <App /> and closes .pl-ai-drawer on second Escape', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockAuthLifecycleFetch(null, STUDENT_USER);
    window.history.replaceState(null, '', '/login');

    render(<App enableAiAssistant />);

    const usernameInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    const passwordInput = screen.getByLabelText('Mật khẩu');
    fireEvent.change(usernameInput, { target: { value: '20225678' } });
    fireEvent.change(passwordInput, { target: { value: 'StudentPass123' } });
    fireEvent.submit(usernameInput.closest('form')!);

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();

    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);
    const historyBtn = await screen.findByRole(
      'button',
      { name: 'Lịch sử hội thoại' },
      { timeout: 5000 },
    );
    expect(document.querySelector('.pl-ai-drawer')).not.toBeNull();
    fireEvent.click(historyBtn);
    expect(await screen.findByRole('menu', { name: 'Lịch sử hội thoại' })).toBeTruthy();
    expect(document.querySelector('.pl-ai-history-popover')).not.toBeNull();

    // First Escape: must close ONLY .pl-ai-history-popover, restore focus to historyBtn, and keep .pl-ai-drawer OPEN.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(document.querySelector('.pl-ai-history-popover')).toBeNull();
    });
    expect(document.activeElement).toBe(historyBtn);
    expect(document.querySelector('.pl-ai-drawer')).not.toBeNull();

    // Second Escape: must now close .pl-ai-drawer and restore focus to robotBtn.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(document.querySelector('.pl-ai-drawer')).toBeNull();
    });
    expect(document.activeElement).toBe(robotBtn);
  }, 15_000);

  it('hides AI on invalid workspace 404 sub-routes and unauthorized 403 transitions while rendering AI cleanly on /lending/', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');

    const adminUser: AuthUser = {
      id: 1,
      username: 'admin_hust',
      role: 'ADMIN',
      displayName: 'Pham Admin',
      studentCode: null,
      counterCode: null,
      mustSetPassword: false,
    };

    for (const invalidRoute of ['/admin/unknown', '/staff/unknown', '/map/D9/D9-306/extra'] as const) {
      mockWorkspaceFetch(adminUser);
      window.history.replaceState(null, '', invalidRoute);
      const { unmount } = render(<App enableAiAssistant />);

      expect(await screen.findByText('Không tìm thấy trang (404)')).toBeTruthy();
      expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
      expect(document.querySelector('.pl-ai-drawer')).toBeNull();

      unmount();
      vi.restoreAllMocks();
    }

    // Role mismatch transition: STAFF hitting /admin must redirect to /403 with zero AI DOM at every step.
    const staffUser: AuthUser = {
      id: 3,
      username: 'staff_d9',
      role: 'STAFF',
      displayName: 'Le Minh Staff',
      studentCode: null,
      counterCode: 'D9-T1',
      mustSetPassword: false,
    };
    mockWorkspaceFetch(staffUser);
    window.history.replaceState(null, '', '/admin');
    const staffRender = render(<App enableAiAssistant />);
    expect(await screen.findByText('Không có quyền truy cập (403)')).toBeTruthy();
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
    staffRender.unmount();
    vi.restoreAllMocks();

    // Trailing slash on /lending/ must still match the lending workspace route and mount AI trigger cleanly.
    mockWorkspaceFetch(STUDENT_USER);
    window.history.replaceState(null, '', '/lending/');
    const lendingRender = render(<App enableAiAssistant />);
    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    expect(document.querySelector('button.pl-ai-robot-trigger')).not.toBeNull();
    lendingRender.unmount();
    vi.restoreAllMocks();
  }, 15_000);

  it('Item 1: refreshes expired ADMIN token once across /admin/ai requests and keeps refreshed token synced into AiAssistantDrawer', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    const adminUser: AuthUser = {
      id: 1,
      username: 'admin_hust',
      role: 'ADMIN',
      displayName: 'Pham Admin',
      studentCode: null,
      counterCode: null,
      mustSetPassword: false,
    };

    let currentServerToken = 'initial-expired-admin-jwt';
    let refreshCount = 0;
    const chatAuthHeaders: Array<string | null> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof Request
            ? input.url
            : String(input);
      const authHeader = new Headers(init?.headers).get('Authorization');

      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({
          authenticated: true,
          canRefresh: true,
          user: adminUser,
        });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCount += 1;
        currentServerToken = 'refreshed-admin-jwt-2';
        return jsonResponse({
          token: currentServerToken,
          expiresAt: '2026-12-06T01:00:00Z',
          user: adminUser,
        });
      }
      if (url.endsWith('/api/health')) {
        return jsonResponse({
          status: 'UP',
          service: 'hust-power-backend',
          database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
          timestamp: '2026-12-03T08:00:00Z',
        });
      }
      if (url.includes('/api/v1/shifts/current')) {
        return jsonResponse(MOCK_SHIFTS);
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return jsonResponse(MOCK_BUILDINGS);
      }
      if (url.includes('/api/v1/counters')) {
        return jsonResponse(MOCK_COUNTERS);
      }
      if (url.includes('/active-desk')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/lending-status')) {
        return jsonResponse({ activeHold: null, activeLoan: null, history: [] });
      }
      if (url.includes('/api/v1/rooms')) {
        return jsonResponse({ rooms: MOCK_ROOMS });
      }
      if (url.includes('/api/v1/ai/admin/')) {
        if (authHeader !== 'Bearer refreshed-admin-jwt-2') {
          return jsonResponse({ status: 401, code: 'UNAUTHORIZED_STAFF' }, 401);
        }
        if (url.endsWith('/api/v1/ai/admin/config')) {
          return jsonResponse({
            guestChatEnabled: false,
            studentAutoToolsEnabled: true,
            rtkCompressionEnabled: true,
            rateLimitRpmAnonymous: 15,
            rateLimitRpmStudent: 40,
            rateLimitRpmStaff: 80,
            customSystemNotes: null,
            primaryProvider: 'groq',
            groqModel: 'openai/gpt-oss-120b',
            groqFallbackModel: 'qwen/qwen3.8-27b',
            openrouterModel: 'nvidia/nemotron-3-ultra-550b-a55b:free',
            openrouterFallbackModel: 'nvidia/nemotron-3-super-120b-a12b:free',
            orcarouterModel: 'deepseek/deepseek-v4-flash-free',
            orcarouterFallbackModel: 'tencent/hy4-preview-free',
            temperature: 0.25,
            maxTokens: 1200,
            maxToolSteps: 6,
            reasoningEffort: 'medium',
            updatedBy: 'admin_hust',
            updatedAt: '2026-12-03T08:15:00Z',
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return jsonResponse({
            primaryProvider: 'groq',
            status: 'online',
            totalRouted: 1,
            totalFailovers: 0,
            rtkCompression: {
              enabled: true,
              totalCompressions: 0,
              totalCharsSaved: 0,
              estimatedTokensSaved: 0,
            },
            providers: {},
            keys: [],
          });
        }
        return jsonResponse({
          range: '24h',
          summary: {
            totalRequests: 0,
            errorCount: 0,
            rateLimitedCount: 0,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            totalRtkCharsSaved: 0,
            avgLatencyMs: 0,
          },
          timeSeries: [],
          byProviderModel: [],
          byRole: [],
          recentLogs: [],
        });
      }
      if (url.includes('/api/v1/ai/history')) {
        return jsonResponse({ conversationId: '', conversations: [], messages: [] });
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        chatAuthHeaders.push(authHeader);
        return jsonResponse({
          conversationId: 'conv-admin-sync',
          role: 'ROLE_ADMIN',
          reply: 'Admin AI synced cleanly.',
          toolsUsed: [],
          pendingAction: null,
          stateChanged: [],
          links: [],
          usage: {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            promptTokens: 10,
            completionTokens: 5,
            totalTokens: 15,
            latencyMs: 30,
          },
        });
      }
      return jsonResponse({});
    });

    window.history.replaceState(null, '', '/admin/ai');
    render(<App enableAiAssistant />);

    expect(await screen.findByDisplayValue('openai/gpt-oss-120b', {}, { timeout: 5000 })).toBeTruthy();
    expect(refreshCount).toBe(1);
    expect(window.location.pathname).toBe('/admin/ai');

    const robotBtn = document.querySelector('button.pl-ai-robot-trigger') as HTMLButtonElement;
    expect(robotBtn).not.toBeNull();
    fireEvent.click(robotBtn);
    const aiInput = await screen.findByLabelText(
      'Nội dung hỏi trợ lý HustPower AI',
      {},
      { timeout: 5000 },
    );
    fireEvent.change(aiInput, { target: { value: 'Check admin token sync' } });
    fireEvent.keyDown(aiInput, { key: 'Enter' });

    expect(await screen.findByText('Admin AI synced cleanly.')).toBeTruthy();
    expect(chatAuthHeaders[0]).toBe('Bearer refreshed-admin-jwt-2');
  }, 15_000);

  it('hides Header AI trigger and floating AiRobotTrigger by default when enableAiAssistant is not set', async () => {
    window.localStorage.setItem('powerlink.onboarding.dismissed', '1');
    window.sessionStorage.setItem(SPLASH_STORAGE_KEY, '1');
    mockWorkspaceFetch(STUDENT_USER);
    window.history.replaceState(null, '', '/map');

    render(<App />);

    expect(await screen.findByText(/Tran Quang Huy/)).toBeTruthy();
    expect(document.querySelector('button.pl-ai-robot-trigger')).toBeNull();
    expect(document.querySelector('.pl-ai-drawer')).toBeNull();
    expect(screen.queryByRole('button', { name: /HustPower AI/i })).toBeNull();
  });
});
