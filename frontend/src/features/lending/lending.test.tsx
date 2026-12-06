import * as qrDecoder from '@hust-power/qr-decoder';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CounterSummary, HoldResponse, LoanResponse } from '../../api/types';
import { MotionShell } from '../../components/Layout';
import { ClockProvider } from '../../config/clock';
import { I18nProvider } from '../../i18n';
import { useWorkspaceController } from '../workspace';
import {
  ActiveLoanPanel,
  CountersGrid,
  QuickHoldPanel,
  StaffTerminalPanel,
} from './index';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const SAMPLE_COUNTERS: readonly CounterSummary[] = [
  {
    id: 1,
    code: 'D9-T1',
    buildingCode: 'D9',
    floorNumber: 1,
    locationNoteVi: 'Sảnh tầng 1 D9',
    locationNoteEn: 'D9 Floor 1 Lobby',
    locationNoteJa: 'D9棟1階ロビー',
    availableBatteries: 6,
    totalBatteries: 10,
    availableExtensionCords: 4,
    totalExtensionCords: 5,
    spec: {
      wattage: 100,
      ports: '2x USB-C PD + 1x USB-A',
      cablesIncluded: 'Built-in 100W USB-C cable',
      roundPinAdapterAvailable: true,
      gaming180wAdvisory: '100W PD slows battery drain under heavy gaming loads.',
    },
    nearestAvailableCounter: null,
  },
  {
    id: 5,
    code: 'TQB-T4',
    buildingCode: 'TQB',
    floorNumber: 4,
    locationNoteVi: 'Quầy tầng 4 TQB',
    locationNoteEn: 'TQB Floor 4 Desk',
    locationNoteJa: 'TQB図書館4階',
    availableBatteries: 0,
    totalBatteries: 10,
    availableExtensionCords: 2,
    totalExtensionCords: 5,
    spec: {
      wattage: 100,
      ports: '2x USB-C PD + 1x USB-A',
      cablesIncluded: true,
      roundPinAdapterAvailable: true,
      gaming180wAdvisory: true,
    },
    nearestAvailableCounter: {
      counterId: 4,
      counterCode: 'TQB-T3',
      buildingCode: 'TQB',
      floorNumber: 3,
      availableBatteries: 7,
      availableExtensionCords: 4,
    },
  },
];

function StaffTestHarness() {
  const workspace = useWorkspaceController();
  return <StaffTerminalPanel workspace={workspace} />;
}

describe('100W Power Bank Lending & Staff Terminal', () => {
  it('renders localized 180W advisory, unique Tier-2 SVG defs, and nearest-counter switch button', () => {
    const onSelectCounter = vi.fn();

    const { container } = render(
      <I18nProvider initialLanguage="vi">
        <CountersGrid
          counters={SAMPLE_COUNTERS}
          selectedCounterId={5}
          onSelectCounter={onSelectCounter}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('Lưu ý đối với laptop gaming 180W+')).toBeTruthy();
    expect(screen.getByText('100W PD')).toBeTruthy();

    // Verify zero duplicate SVG <defs> IDs across ComplexSvg & StatusMarker instances.
    const idElements = Array.from(container.querySelectorAll('svg [id]'));
    const ids = idElements.map((el) => el.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);

    fireEvent.click(screen.getByRole('button', { name: /Chuyển sang quầy TQB-T3/ }));
    expect(onSelectCounter).toHaveBeenCalledWith(4);
  });

  it('handles <15% urgent battery alert, 5-min Quick Hold QR countdown, expiry resync, and 409 OUT_OF_STOCK fallback', async () => {
    const now = Date.parse('2026-12-01T08:00:00Z');
    const onHoldExpiredResync = vi.fn();
    const onSelectCounter = vi.fn();

    const activeHold: HoldResponse = {
      holdId: 99,
      pickupCode: 'PL-4821',
      qrPayload: 'powerlink://hold/PL-4821/20225678',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: true,
      heldAt: '2026-12-01T08:00:00Z',
      expiresAt: '2026-12-01T08:05:00Z',
    };

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[1] ?? null}
            activeHold={null}
            tickNowMs={now}
            suggestedAlternatives={[
              {
                counterId: 4,
                counterCode: 'TQB-T3',
                buildingCode: 'TQB',
                floorNumber: 3,
                availableBatteries: 7,
                availableExtensionCords: 4,
              },
            ]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={onSelectCounter}
            onHoldExpiredResync={onHoldExpiredResync}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    // Default battery input is empty so emergency banner does NOT falsely appear on load.
    expect(screen.queryByText(/Báo pin khẩn cấp/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Mức pin laptop hiện tại (%)'), {
      target: { value: '12' },
    });
    expect(screen.getByText(/Báo pin khẩn cấp/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Chuyển sang quầy TQB-T3/ }));
    expect(onSelectCounter).toHaveBeenCalledWith(4);

    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[0] ?? null}
            activeHold={activeHold}
            tickNowMs={now}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={onSelectCounter}
            onHoldExpiredResync={onHoldExpiredResync}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(await screen.findByText('PL-4821')).toBeTruthy();
    expect(screen.getByText(/05:00/)).toBeTruthy();

    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[0] ?? null}
            activeHold={activeHold}
            tickNowMs={Date.parse('2026-12-01T08:05:01Z')}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={onSelectCounter}
            onHoldExpiredResync={onHoldExpiredResync}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(onHoldExpiredResync).toHaveBeenCalledTimes(1);
  });

  it('displays 2h ActiveLoan countdown, 10-minute warning, overdue alert, and extension cap', () => {
    const onExtend = vi.fn().mockResolvedValue(undefined);
    const loan: LoanResponse = {
      loanId: 77,
      studentCode: '20225678',
      counterCode: 'D9-T1',
      batterySerial: 'PB100-D9-03',
      batteryChargePercent: 98,
      hasExtensionCord: true,
      status: 'ACTIVE',
      checkedOutAt: '2026-12-01T08:00:00Z',
      dueAt: '2026-12-01T10:00:00Z',
      extensionCount: 0,
      maxExtensions: 2,
    };

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:52:00Z')}
            onExtendLoan={onExtend}
            isExtending={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(screen.getByText(/Còn 8 phút trước hạn trả/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gia hạn +30 phút' }));
    expect(onExtend).toHaveBeenCalledWith(77, 30);

    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={{ ...loan, extensionCount: 2 }}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T10:01:00Z')}
            onExtendLoan={onExtend}
            isExtending={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(screen.getByText(/Lượt mượn đã quá hạn/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Gia hạn +60 phút' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('keeps staff Bearer token strictly in memory, supports 404 staff/loans fallback, and clears token on 401', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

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
        return new Response(JSON.stringify(SAMPLE_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'ephemeral-staff-jwt-secret-test',
            role: 'ROLE_ADMIN',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-01T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans?')) {
        return new Response(JSON.stringify({ code: 'RESOURCE_NOT_FOUND' }), {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        return new Response(
          JSON.stringify({
            loanId: 301,
            studentCode: '20225678',
            counterCode: 'D9-T1',
            batterySerial: 'PB100-D9-01',
            batteryChargePercent: 100,
            hasExtensionCord: false,
            status: 'ACTIVE',
            checkedOutAt: '2026-12-01T08:00:00Z',
            dueAt: '2026-12-01T10:00:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/301/return')) {
        return new Response(
          JSON.stringify({
            code: 'UNAUTHORIZED_STAFF',
            status: 401,
          }),
          { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTestHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-input' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));

    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();
    // F11: Unified single Operating Counter selector in StaffTerminalPanel
    expect(screen.getAllByRole('combobox', { name: 'Quầy thao tác' })).toHaveLength(1);

    // Verify Bearer token is NEVER persisted in localStorage or sessionStorage.
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key) {
        expect(window.localStorage.getItem(key)).not.toContain('ephemeral-staff-jwt-secret-test');
      }
    }
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key) {
        expect(window.sessionStorage.getItem(key)).not.toContain('ephemeral-staff-jwt-secret-test');
      }
    }

    // Verify D2 404 fallback notice appears cleanly.
    expect(await screen.findByText(/Máy chủ chưa cung cấp danh sách lượt mượn tổng hợp/)).toBeTruthy();

    // Execute 10s checkout.
    fireEvent.change(screen.getByLabelText('MSSV hoặc mã QR phiếu giữ'), {
      target: { value: '20225678' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Giao pin ngay' }));

    expect(await screen.findByText(/Đã giao pin PB100-D9-01 cho lượt mượn #301/)).toBeTruthy();

    // 401 on return clears staffSession from memory and returns to login screen.
    fireEvent.click(screen.getAllByRole('button', { name: 'Xác nhận trả pin' })[0]!);
    await waitFor(() => {
      expect(screen.getByText('Đăng nhập nhân viên quầy trực')).toBeTruthy();
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  it('PROBE-5: isolates StaffTerminalPanel state across logout and re-login (no stale loans or banners)', async () => {
    let loginCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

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
        return new Response(JSON.stringify(SAMPLE_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        loginCount += 1;
        return new Response(
          JSON.stringify({
            token: `ephemeral-staff-token-${loginCount}`,
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-01T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans?')) {
        // Trigger D2 fallback mode where sessionTrackedLoans is displayed.
        return new Response(JSON.stringify({ code: 'RESOURCE_NOT_FOUND' }), {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        return new Response(
          JSON.stringify({
            loanId: 901,
            studentCode: '20225678',
            counterCode: 'D9-T1',
            batterySerial: 'PB-901',
            batteryChargePercent: 100,
            hasExtensionCord: false,
            status: 'ACTIVE',
            checkedOutAt: '2026-12-01T08:00:00Z',
            dueAt: '2026-12-01T10:00:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTestHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    // Session 1: login and create loan #901.
    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('MSSV hoặc mã QR phiếu giữ'), {
      target: { value: '20225678' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Giao pin ngay' }));

    expect(await screen.findByText(/Đã giao pin PB-901 cho lượt mượn #901/)).toBeTruthy();
    expect(screen.getByText(/#901 · 20225678 · PB-901/)).toBeTruthy();

    // Logout, then log in as Session 2.
    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(await screen.findByText('Đăng nhập nhân viên quầy trực')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();

    // Session 1 loan and success banner MUST NOT leak into Session 2.
    expect(screen.queryByText(/#901 · 20225678 · PB-901/)).toBeNull();
    expect(screen.queryByText(/Đã giao pin PB-901 cho lượt mượn #901/)).toBeNull();
  });

  it('GAP-03: fetches and renders OVERDUE loans in StaffTerminalPanel with Overdue badge and Return action', async () => {
    const requestedUrls: string[] = [];
    let overdueReturned = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      requestedUrls.push(url);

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
        return new Response(JSON.stringify(SAMPLE_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-token-overdue-test',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-01T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans?') && url.includes('status=OVERDUE')) {
        const list: LoanResponse[] = overdueReturned
          ? []
          : [
              {
                loanId: 505,
                studentCode: '20229999',
                counterCode: 'D9-T1',
                batterySerial: 'PL-100W-01',
                batteryChargePercent: 40,
                hasExtensionCord: false,
                status: 'OVERDUE',
                checkedOutAt: '2026-12-01T06:00:00Z',
                dueAt: '2026-12-01T08:00:00Z',
                extensionCount: 0,
                maxExtensions: 2,
              },
            ];
        return new Response(JSON.stringify(list), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/loans?') && url.includes('status=ACTIVE')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/staff/loans/505/return')) {
        overdueReturned = true;
        return new Response(
          JSON.stringify({
            loanId: 505,
            studentCode: '20229999',
            counterCode: 'D9-T1',
            batterySerial: 'PL-100W-01',
            batteryChargePercent: 40,
            hasExtensionCord: false,
            status: 'RETURNED',
            checkedOutAt: '2026-12-01T06:00:00Z',
            dueAt: '2026-12-01T08:00:00Z',
            returnedAt: '2026-12-01T09:00:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T09:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTestHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));

    expect(await screen.findByText(/#505 · 20229999 · PL-100W-01/)).toBeTruthy();
    expect(screen.getByText('Quá hạn')).toBeTruthy();
    expect(requestedUrls.some((u) => u.includes('status=OVERDUE'))).toBe(true);

    // Swap is disabled on OVERDUE loan while Return is enabled and succeeds.
    const rowReturnBtn = screen.getAllByRole('button', { name: 'Xác nhận trả pin' })[1]! as HTMLButtonElement;
    const rowSwapBtn = screen.getAllByRole('button', { name: 'Đổi viên pin đầy khác' })[1]! as HTMLButtonElement;
    expect(rowSwapBtn.disabled).toBe(true);
    expect(rowReturnBtn.disabled).toBe(false);

    fireEvent.click(rowReturnBtn);
    expect(await screen.findByText(/Đã hoàn trả thành công lượt mượn #505/)).toBeTruthy();
  });

  it('GAP-06: QuickHoldPanel retries onHoldExpiredResync past the 15s backend sweeper interval', () => {
    vi.useFakeTimers();
    const onHoldExpiredResync = vi.fn();
    const expiredHold: HoldResponse = {
      holdId: 777,
      pickupCode: 'PL-0777',
      qrPayload: 'powerlink://hold/PL-0777/20225678',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: false,
      heldAt: '2026-12-01T08:00:00Z',
      expiresAt: '2026-12-01T08:05:00Z',
    };

    render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[0] ?? null}
            activeHold={expiredHold}
            tickNowMs={Date.parse('2026-12-01T08:05:01Z')}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={vi.fn()}
            onHoldExpiredResync={onHoldExpiredResync}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(onHoldExpiredResync).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(16_000);
    });

    // T+0ms + T+5s + T+10s + T+15s = 4 calls, ensuring resync crosses the 15s sweeper boundary.
    expect(onHoldExpiredResync.mock.calls.length).toBeGreaterThanOrEqual(4);
    vi.useRealTimers();
  });

  it('M5_P2B Item #8: applies cohesive urgent red styling and Sắp hết hạn badge at <=10m loan and 5m QuickHold boundaries', () => {
    const loan: LoanResponse = {
      loanId: 91,
      studentCode: '20225678',
      counterCode: 'D9-T1',
      batterySerial: 'PB100-D9-09',
      batteryChargePercent: 92,
      hasExtensionCord: false,
      status: 'ACTIVE',
      checkedOutAt: '2026-12-01T08:00:00Z',
      dueAt: '2026-12-01T10:00:00Z',
      extensionCount: 0,
      maxExtensions: 2,
    };

    // > 10m remaining (15m): normal state, no urgent badge
    const { container, rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:45:00Z')}
            onExtendLoan={vi.fn().mockResolvedValue(undefined)}
            isExtending={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(container.querySelector('[data-loan-urgency="normal"]')).not.toBeNull();
    expect(screen.getByText('Đang mượn')).toBeTruthy();
    expect(screen.queryByText('Sắp hết hạn')).toBeNull();

    // <= 10m remaining (8m): urgent red badge, countdown, card, and warning banner
    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:52:00Z')}
            onExtendLoan={vi.fn().mockResolvedValue(undefined)}
            isExtending={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(container.querySelector('[data-loan-urgency="expiring-soon"]')).not.toBeNull();
    expect(screen.getByText('Sắp hết hạn')).toBeTruthy();
    expect(container.querySelector('.pl-ws-loan-countdown.is-urgent')).not.toBeNull();
    expect(container.querySelector('.pl-ws-warning-banner.is-urgent')).not.toBeNull();

    // QuickHold 5m stays normal when >= 60s left and turns urgent only when < 60s left (Bug #5 fix)
    const hold: HoldResponse = {
      holdId: 501,
      pickupCode: 'PL-5010',
      qrPayload: 'powerlink://hold/PL-5010/20225678',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: false,
      heldAt: '2026-12-01T09:50:00Z',
      expiresAt: '2026-12-01T09:55:00Z',
    };

    const holdRender = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[0] ?? null}
            activeHold={hold}
            tickNowMs={Date.parse('2026-12-01T09:51:00Z')}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={vi.fn()}
            onHoldExpiredResync={vi.fn()}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(holdRender.container.querySelector('[data-hold-urgency="normal"]')).not.toBeNull();
    expect(holdRender.container.querySelector('.pl-ws-active-hold-card.is-urgent')).toBeNull();
    expect(holdRender.queryAllByText('Sắp hết hạn')).toHaveLength(1);

    holdRender.rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[0] ?? null}
            activeHold={hold}
            tickNowMs={Date.parse('2026-12-01T09:54:15Z')}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={vi.fn()}
            onHoldExpiredResync={vi.fn()}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(holdRender.container.querySelector('[data-hold-urgency="urgent"]')).not.toBeNull();
    expect(holdRender.container.querySelector('.pl-ws-active-hold-card.is-urgent')).not.toBeNull();
    expect(holdRender.getAllByText('Sắp hết hạn').length).toBeGreaterThanOrEqual(2);
  });

  it('M4 Bug 4: QuickHoldPanel uses 5-minute pickup copy and StaffTerminalPanel clears stale loans & ignores stale responses on rapid counter switch', async () => {
    const hold: HoldResponse = {
      holdId: 601,
      pickupCode: 'PL-6010',
      qrPayload: 'powerlink://hold/PL-6010/20225678',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: false,
      heldAt: '2026-12-01T08:00:00Z',
      expiresAt: '2026-12-01T08:05:00Z',
    };

    const holdRender = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <QuickHoldPanel
            selectedCounter={SAMPLE_COUNTERS[0] ?? null}
            activeHold={hold}
            tickNowMs={Date.parse('2026-12-01T08:01:00Z')}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn().mockResolvedValue(undefined)}
            onCancelHold={vi.fn().mockResolvedValue(undefined)}
            onSelectCounter={vi.fn()}
            onHoldExpiredResync={vi.fn()}
            isHolding={false}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );
    expect(holdRender.container.textContent).toContain('trong thời gian giữ chỗ 5 phút');
    expect(holdRender.container.textContent).not.toContain('10 giây');
    holdRender.unmount();

    const counter5ActiveResolvers: Array<(res: Response) => void> = [];
    const counter1RefreshResolvers: Array<(res: Response) => void> = [];
    let counter1FetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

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
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(SAMPLE_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-token-switch-test',
            role: 'ROLE_ADMIN',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-01T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans?') && url.includes('counterId=1')) {
        if (url.includes('status=ACTIVE')) {
          counter1FetchCount += 1;
          if (counter1FetchCount >= 2) {
            return new Promise<Response>((resolve) => {
              counter1RefreshResolvers.push(resolve);
            });
          }
          return new Response(
            JSON.stringify([
              {
                loanId: 101,
                studentCode: '20221111',
                counterCode: 'D9-T1',
                batterySerial: 'PB-D9-101',
                batteryChargePercent: 95,
                hasExtensionCord: false,
                status: 'ACTIVE',
                checkedOutAt: '2026-12-01T07:30:00Z',
                dueAt: '2026-12-01T09:30:00Z',
                extensionCount: 0,
                maxExtensions: 2,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/loans?') && url.includes('counterId=5')) {
        if (url.includes('status=ACTIVE')) {
          return new Promise<Response>((resolve) => {
            counter5ActiveResolvers.push(resolve);
          });
        }
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTestHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));

    expect(await screen.findByText(/#101 · 20221111 · PB-D9-101/)).toBeTruthy();

    const counterSelect = screen.getByRole('combobox', { name: 'Quầy thao tác' });
    fireEvent.change(counterSelect, { target: { value: '5' } });

    // Stale D9-T1 loan clears immediately and loading status renders while counter 5 fetch is pending
    expect(screen.queryByText(/#101 · 20221111 · PB-D9-101/)).toBeNull();
    expect(screen.getByText('Đang tải danh sách lượt mượn tại quầy...')).toBeTruthy();

    // Switch rapidly back to counter 1 before counter 5 resolves
    fireEvent.change(counterSelect, { target: { value: '1' } });
    expect(screen.getByText('Đang tải danh sách lượt mượn tại quầy...')).toBeTruthy();

    // Even if stale counter 5 resolves now, it must be ignored while counter 1 is active
    await act(async () => {
      counter5ActiveResolvers[0]?.(
        new Response(
          JSON.stringify([
            {
              loanId: 505,
              studentCode: '20225555',
              counterCode: 'TQB-T4',
              batterySerial: 'PB-TQB-505',
              batteryChargePercent: 80,
              hasExtensionCord: false,
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T07:45:00Z',
              dueAt: '2026-12-01T09:45:00Z',
              extensionCount: 0,
              maxExtensions: 2,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    expect(screen.queryByText(/#505 · 20225555 · PB-TQB-505/)).toBeNull();

    await act(async () => {
      counter1RefreshResolvers[0]?.(
        new Response(
          JSON.stringify([
            {
              loanId: 102,
              studentCode: '20221112',
              counterCode: 'D9-T1',
              batterySerial: 'PB-D9-102',
              batteryChargePercent: 90,
              hasExtensionCord: false,
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T07:50:00Z',
              dueAt: '2026-12-01T09:50:00Z',
              extensionCount: 0,
              maxExtensions: 2,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    expect(await screen.findByText(/#102 · 20221112 · PB-D9-102/)).toBeTruthy();
  });

  it('M3b: renders pl-refresh icon and responsive icon-mobile semantics in CountersGrid and StaffTerminalPanel rows', async () => {
    const onRetry = vi.fn();
    render(
      <I18nProvider initialLanguage="en">
        <CountersGrid
          counters={SAMPLE_COUNTERS}
          selectedCounterId={1}
          onSelectCounter={vi.fn()}
          onRetry={onRetry}
        />
      </I18nProvider>,
    );

    const refreshBtn = screen.getByRole('button', { name: 'Refresh' });
    expect(refreshBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(refreshBtn.getAttribute('aria-label')).toBe('Refresh');
    expect(refreshBtn.getAttribute('title')).toBe('Refresh');
    expect(refreshBtn.querySelector('svg')).not.toBeNull();
    expect(refreshBtn.querySelector('.pl-btn-label-desktop')?.textContent).toBe('Refresh');
    fireEvent.click(refreshBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('R10: supports QR image upload decode without silent submit, cross-counter return lookup, post-return clear, and zero-delta restock guard', async () => {
    const requestedUrls: string[] = [];
    const checkoutBodies: Array<Record<string, unknown>> = [];
    let restockCalls = 0;

    vi.spyOn(qrDecoder, 'decodeImageFile').mockResolvedValueOnce({
      text: 'powerlink://hold/PL-0042/20235776',
      rawBytes: new Uint8Array(),
      engine: 'in-house',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      requestedUrls.push(url);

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
        return new Response(JSON.stringify(SAMPLE_COUNTERS), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-token-r10',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-01T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (
        (url.includes('/api/v1/staff/loans/lookup') || url.includes('/api/v1/staff/loans?')) &&
        url.includes('studentCode=20235776')
      ) {
        return new Response(
          JSON.stringify([
            {
              loanId: 888,
              studentCode: '20235776',
              counterId: 4,
              counterCode: 'TQB-T4',
              batterySerial: 'PB100-TQB-88',
              batteryChargePercent: 95,
              hasExtensionCord: true,
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T07:00:00Z',
              dueAt: '2026-12-01T09:00:00Z',
              extensionCount: 0,
              maxExtensions: 2,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (
        (url.includes('/api/v1/staff/loans/lookup') || url.includes('/api/v1/staff/loans?')) &&
        url.includes('studentCode=20239999')
      ) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/loans?')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        checkoutBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            loanId: 888,
            studentCode: '20235776',
            counterCode: 'D9-T1',
            batterySerial: 'PB100-D9-88',
            batteryChargePercent: 100,
            hasExtensionCord: true,
            status: 'ACTIVE',
            checkedOutAt: '2026-12-01T08:00:00Z',
            dueAt: '2026-12-01T10:00:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/888/return')) {
        return new Response(
          JSON.stringify({
            loanId: 888,
            studentCode: '20235776',
            counterCode: 'D9-T1',
            batterySerial: 'PB100-TQB-88',
            batteryChargePercent: 95,
            hasExtensionCord: true,
            status: 'RETURNED',
            checkedOutAt: '2026-12-01T07:00:00Z',
            dueAt: '2026-12-01T09:00:00Z',
            returnedAt: '2026-12-01T08:30:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/restock')) {
        restockCalls += 1;
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTestHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();

    // 1. Upload QR image in checkout -> populates input + preview chip + focuses checkout submit without silent submit
    const uploadInput = screen.getByTestId('staff-upload-qr-checkout-input') as HTMLInputElement;
    const qrFile = new File(['mock-qr'], 'hold.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.change(uploadInput, { target: { files: [qrFile] } });
    });

    const studentOrQrInput = screen.getByTestId('staff-checkout-input') as HTMLInputElement;
    expect(studentOrQrInput).toBe(screen.getByLabelText('MSSV hoặc mã QR phiếu giữ'));
    expect(studentOrQrInput.value).toBe('powerlink://hold/PL-0042/20235776');
    expect(screen.getByTestId('staff-checkout-qr-preview').textContent).toContain('PL-0042');
    expect(screen.getByTestId('staff-checkout-qr-preview').textContent).toContain('20235776');
    expect(checkoutBodies).toHaveLength(0);

    const checkoutSubmitBtn = screen.getByTestId('staff-checkout-submit');
    await waitFor(() => {
      expect(document.activeElement).toBe(checkoutSubmitBtn);
    });

    // Staff toggles extension cord checkbox before submitting
    fireEvent.click(screen.getByLabelText('Kèm theo 1 dây nối dài 3 ổ cắm'));
    fireEvent.click(checkoutSubmitBtn);
    expect(await screen.findByText(/Đã giao pin PB100-D9-88 cho lượt mượn #888/)).toBeTruthy();
    expect(checkoutBodies[0]).toEqual({
      studentCodeOrQr: 'powerlink://hold/PL-0042/20235776',
      counterId: 1,
      needExtensionCord: true,
    });

    // 2. Cross-counter Return lookup by MSSV omits counterId and queries ACTIVE,OVERDUE
    const lookupInput = screen.getByTestId('staff-return-lookup-input');
    fireEvent.change(lookupInput, { target: { value: '20235776' } });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));

    const matchedBanner = await screen.findByTestId('staff-matched-loan-banner');
    expect(matchedBanner.textContent).toContain('#888 · 20235776 · PB100-TQB-88 · TQB-T4');
    const crossCounterUrl = requestedUrls.find(
      (u) => u.includes('/api/v1/staff/loans/lookup') && u.includes('studentCode=20235776'),
    );
    expect(crossCounterUrl).toBeTruthy();
    expect(crossCounterUrl).not.toContain('counterId=');

    const loanIdInput = screen.getByLabelText('Mã lượt mượn (Loan ID)') as HTMLInputElement;
    const noteInput = screen.getByLabelText('Ghi chú tình trạng thiết bị') as HTMLInputElement;
    expect(loanIdInput.value).toBe('888');
    fireEvent.change(noteInput, { target: { value: 'Good condition' } });

    // 3. Post-return clears loanIdDraft, conditionNote, and matched banner
    fireEvent.click(screen.getAllByRole('button', { name: 'Xác nhận trả pin' })[0]!);
    expect(await screen.findByText(/Đã hoàn trả thành công lượt mượn #888/)).toBeTruthy();
    expect(loanIdInput.value).toBe('');
    expect(noteInput.value).toBe('');
    expect(screen.queryByTestId('staff-matched-loan-banner')).toBeNull();

    // Unknown student lookup shows localized empty notice
    fireEvent.change(lookupInput, { target: { value: '20239999' } });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));
    expect(await screen.findByTestId('staff-lookup-empty-notice')).toBeTruthy();

    // 4. Zero-delta restock guard disables button and prevents no-op API call
    fireEvent.change(screen.getByLabelText('Số pin 100W thêm vào'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Số dây nối dài thêm vào'), { target: { value: '0' } });
    const restockBtn = screen.getByTestId('staff-restock-submit') as HTMLButtonElement;
    expect(restockBtn.disabled).toBe(true);
    expect(screen.getByTestId('staff-restock-zero-notice')).toBeTruthy();
    expect(restockCalls).toBe(0);
  });

  it('R13 fail-first (A4, B4, B5, C4): CountersGrid uses Ready badge and StaffTerminalPanel locks ROLE_STAFF counter, renders pending holds, return unit status, and units inventory', async () => {
    const gridRender = render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <CountersGrid
            counters={SAMPLE_COUNTERS}
            selectedCounterId={1}
            isLoading={false}
            onSelectCounter={vi.fn()}
          />
        </MotionShell>
      </I18nProvider>,
    );
    expect(screen.getByText('Ready')).toBeTruthy();
    expect(screen.queryByText('Live Telemetry')).toBeNull();
    gridRender.unmount();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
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
        return new Response(
          JSON.stringify({
            currentShift: 'CA_1',
            shiftLabel: 'Ca 1',
            autoResetAt: '2026-12-01T09:15:00Z',
            serverNow: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/v1/counters')) {
        return new Response(JSON.stringify(SAMPLE_COUNTERS), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-jwt',
            username: 'staff_d9',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/holds')) {
        return new Response(
          JSON.stringify([
            {
              holdId: 901,
              counterId: 1,
              counterCode: 'D9-T1',
              studentCode: '20235768',
              pickupCode: 'PL-9010',
              qrPayload: 'powerlink://hold/PL-9010/20235768',
              needExtensionCord: true,
              laptopBatteryPercent: 25,
              status: 'HELD',
              heldAt: '2026-12-01T08:00:00Z',
              expiresAt: '2026-12-01T08:05:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/counters/1/units')) {
        return new Response(
          JSON.stringify([
            { id: 101, serialCode: 'PL-D9-T1-01', chargePercent: 45, status: 'CHARGING' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function StaffPanelHarness() {
      const workspace = useWorkspaceController();
      return <StaffTerminalPanel workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:01:00Z')}>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <StaffPanelHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Staff Username'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in as Staff' }));

    expect(await screen.findByText(/Counter: D9-T1/)).toBeTruthy();
    expect(screen.queryByTestId('staff-active-counter-select')).toBeNull();
    expect(screen.getByTestId('staff-assigned-counter-lock').textContent).toContain('D9-T1');
    expect(await screen.findByText('PL-9010')).toBeTruthy();
    expect(screen.getByTestId('staff-hold-checkout-901')).toBeTruthy();
    expect(screen.getByTestId('staff-return-unit-status')).toBeTruthy();
    expect(await screen.findByText('PL-D9-T1-01')).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('A4 race regression: ROLE_STAFF (TC-T1) never queries counterId=1 while counters are still loading', async () => {
    const requestedUrls: string[] = [];
    let resolveCounters!: (res: Response) => void;
    const deferredCounters = new Promise<Response>((resolve) => {
      resolveCounters = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      requestedUrls.push(url);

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
        return new Response(
          JSON.stringify({
            currentShift: 'CA_1',
            shiftLabel: 'Ca 1',
            autoResetAt: '2026-12-01T09:15:00Z',
            serverNow: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/topology/buildings')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/v1/rooms')) {
        return new Response(JSON.stringify({ rooms: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/api/v1/counters')) {
        return deferredCounters;
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-tc-jwt',
            username: 'staff_tc',
            role: 'ROLE_STAFF',
            counterCode: 'TC-T1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/counters/1/') || url.includes('counterId=1')) {
        return new Response(
          JSON.stringify({
            code: 'FORBIDDEN_STUDENT_SCOPE',
            detail: 'Staff counter scope TC-T1 forbids accessing counterId=1.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      if (url.includes('/api/v1/staff/counters/2/units')) {
        return new Response(
          JSON.stringify([
            { id: 201, serialCode: 'PL-TC-T1-01', chargePercent: 100, status: 'AVAILABLE' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/holds') || url.includes('/api/v1/staff/loans')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function StaffPanelHarness() {
      const workspace = useWorkspaceController();
      return <StaffTerminalPanel workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:01:00Z')}>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <StaffPanelHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Staff Username'), { target: { value: 'staff_tc' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in as Staff' }));

    expect(await screen.findByText(/Counter: TC-T1/)).toBeTruthy();

    // Flush microtasks while /api/v1/counters is still pending.
    await act(async () => {
      await Promise.resolve();
    });

    const wrongCounterRequests = requestedUrls.filter(
      (u) => u.includes('/api/v1/staff/counters/1/') || u.includes('counterId=1'),
    );
    expect(wrongCounterRequests).toEqual([]);

    const tcCounter: CounterSummary = {
      ...SAMPLE_COUNTERS[0]!,
      id: 2,
      code: 'TC-T1',
      buildingCode: 'TC',
    };
    resolveCounters(
      new Response(JSON.stringify([SAMPLE_COUNTERS[0]!, tcCounter]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(await screen.findByText('PL-TC-T1-01')).toBeTruthy();
    await waitFor(() => {
      expect(requestedUrls.some((u) => u.includes('/api/v1/staff/counters/2/units'))).toBe(true);
    });
    expect(requestedUrls.some((u) => u.includes('/api/v1/staff/counters/1/') || u.includes('counterId=1'))).toBe(
      false,
    );
  });

  it('R14 fail-first (A4, B1, B2, B4): cross-counter lookup via /v1/staff/loans/lookup, ICT hold time, localized unit statuses, and scoped inline alerts', async () => {
    window.localStorage.setItem('powerlink.auth.user', 'staff_tc');
    window.localStorage.setItem('powerlink.auth.role', 'STAFF');
    window.localStorage.setItem('powerlink.auth.counter', 'TC-T1');
    const requestedUrls: string[] = [];

    const tcCounter: CounterSummary = {
      ...SAMPLE_COUNTERS[0]!,
      id: 2,
      code: 'TC-T1',
      buildingCode: 'TC',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      requestedUrls.push(url);
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-tc-jwt',
            username: 'staff_tc',
            role: 'ROLE_STAFF',
            counterCode: 'TC-T1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 3,
              username: 'staff_tc',
              role: 'STAFF',
              displayName: 'Staff TC',
              studentCode: null,
              counterCode: 'TC-T1',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/counters')) {
        return new Response(JSON.stringify([SAMPLE_COUNTERS[0]!, tcCounter]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/counters/2/units')) {
        if (init?.method === 'PATCH') {
          return new Response(
            JSON.stringify({
              id: 201,
              serialCode: 'PL-TC-T1-01',
              chargePercent: 100,
              status: 'CHARGING',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify([
            { id: 201, serialCode: 'PL-TC-T1-01', chargePercent: 100, status: 'CHARGING' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/holds')) {
        return new Response(
          JSON.stringify([
            {
              holdId: 91,
              pickupCode: 'PL-0004',
              studentCode: '20235768',
              counterCode: 'TC-T1',
              status: 'HELD',
              needExtensionCord: false,
              expiresAt: '2026-12-01T01:30:45Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans/lookup')) {
        return new Response(
          JSON.stringify([
            {
              loanId: 881,
              studentCode: '20239999',
              counterId: 1,
              counterCode: 'D9-T1',
              batterySerial: 'PL-100W-D9-09',
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T01:00:00Z',
              dueAt: '2026-12-01T03:00:00Z',
              hasExtensionCord: false,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        if (bodyText.includes('"holdId":91')) {
          return new Response(
            JSON.stringify({
              code: 'CONFLICT_WRONG_COUNTER',
              detail: 'Hold 91 belongs to counter D9-T1, not TC-T1.',
            }),
            { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        return new Response(
          JSON.stringify({
            code: 'FORBIDDEN_WALK_IN_DISABLED',
            detail: 'Walk-in checkout disabled.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/881/return')) {
        return new Response(
          JSON.stringify({
            code: 'FORBIDDEN_COUNTER_SCOPE',
            detail: 'Counter scope mismatch.',
          }),
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function StaffPanelHarness() {
      const workspace = useWorkspaceController();
      return <StaffTerminalPanel workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:01:00Z')}>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <StaffPanelHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Staff Username'), { target: { value: 'staff_tc' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in as Staff' }));

    // B1: Hold expiresAt 2026-12-01T01:30:45Z must display in Asia/Ho_Chi_Minh (+07:00 -> 08:30:45), NOT 01:30:45
    expect(await screen.findByText(/PL-0004/)).toBeTruthy();
    expect(screen.getByText(/08:30:45/)).toBeTruthy();
    expect(screen.queryByText(/01:30:45/)).toBeNull();

    // B2: Localized unit status label on unit card instead of raw CHARGING enum
    const unitMeta = await screen.findByText(/· 100%/);
    expect(unitMeta.textContent).not.toContain('CHARGING');
    expect(unitMeta.textContent).toContain('Charging');

    // B4 (Pending Holds): inline role="alert" inside Pending Holds section on CONFLICT_WRONG_COUNTER
    const holdCheckoutBtn = screen.getByRole('button', { name: 'Checkout Hold' });
    fireEvent.click(holdCheckoutBtn);
    const holdsSection = document.querySelector('section[aria-labelledby="pl-staff-holds-heading"]')!;
    await waitFor(() => {
      const holdAlert = holdsSection.querySelector('[role="alert"]');
      expect(holdAlert).not.toBeNull();
      expect(holdAlert?.textContent).toMatch(/different counter|counter/i);
    });

    // B4 (Quick Checkout): inline role="alert" inside Quick Checkout section on FORBIDDEN_WALK_IN_DISABLED
    const quickInput = screen.getByLabelText('Student ID or Pickup QR Payload');
    fireEvent.change(quickInput, { target: { value: '20237777' } });
    fireEvent.click(screen.getByRole('button', { name: 'Checkout 100W Unit' }));
    const checkoutSection = document.querySelector('section[aria-labelledby="pl-staff-checkout-heading"]')!;
    await waitFor(() => {
      const checkoutAlert = checkoutSection.querySelector('[role="alert"]');
      expect(checkoutAlert).not.toBeNull();
      expect(checkoutAlert?.textContent).toMatch(/walk-in|disabled|registered/i);
    });

    // A4: Narrow lookup via /v1/staff/loans/lookup matches cross-counter D9-T1 loan for ROLE_STAFF
    fireEvent.change(screen.getByTestId('staff-return-lookup-input'), {
      target: { value: '20239999' },
    });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));
    const matchedBanner = await screen.findByTestId('staff-matched-loan-banner');
    expect(matchedBanner.textContent).toContain('D9-T1');
    expect(matchedBanner.textContent).toContain('PL-100W-D9-09');
    expect(requestedUrls.some((u) => u.includes('/api/v1/staff/loans/lookup'))).toBe(true);

    // B4 (Return/Swap): inline role="alert" inside Return/Swap section on FORBIDDEN_COUNTER_SCOPE
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Return' }));
    const returnSection = document.querySelector('section[aria-labelledby="pl-staff-return-heading"]')!;
    await waitFor(() => {
      const returnAlert = returnSection.querySelector('[role="alert"]');
      expect(returnAlert).not.toBeNull();
      expect(returnAlert?.textContent).toMatch(/counter|scope/i);
    });

    // Gate 2 (B4): editing checkout secondary fields clears checkoutInlineError, and editing return secondary fields clears returnInlineError
    fireEvent.change(screen.getByLabelText('Hold ID (optional)'), { target: { value: '99' } });
    expect(checkoutSection.querySelector('[role="alert"]')).toBeNull();

    fireEvent.change(screen.getByLabelText('Condition note (optional)'), { target: { value: 'Minor scuff' } });
    expect(returnSection.querySelector('[role="alert"]')).toBeNull();
  });

  it('R14 Gate 2 (B4): clears inline errors and matched loan when Admin switches counter and supports student-bound hold QR 404 fallback', async () => {
    const tcCounter: CounterSummary = {
      ...SAMPLE_COUNTERS[0]!,
      id: 2,
      code: 'TC-T1',
      buildingCode: 'TC',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'admin-jwt',
            username: 'admin_hust',
            role: 'ROLE_ADMIN',
            counterCode: 'D9-T1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/counters')) {
        return new Response(JSON.stringify([SAMPLE_COUNTERS[0]!, tcCounter]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/holds')) {
        return new Response(
          JSON.stringify([
            {
              holdId: 42,
              counterId: 1,
              counterCode: 'D9-T1',
              studentCode: '20235776',
              pickupCode: 'PL-0042',
              qrPayload: 'powerlink://hold/PL-0042/20235776',
              needExtensionCord: false,
              status: 'HELD',
              heldAt: '2026-12-01T08:00:00Z',
              expiresAt: '2026-12-01T08:05:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans/lookup')) {
        return new Response(JSON.stringify({ code: 'RESOURCE_NOT_FOUND' }), {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.includes('/api/v1/staff/loans/checkout')) {
        return new Response(
          JSON.stringify({ code: 'CONFLICT_WRONG_COUNTER', detail: 'Wrong counter' }),
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans')) {
        return new Response(
          JSON.stringify([
            {
              loanId: 777,
              studentCode: '20235776',
              counterCode: 'D9-T1',
              batterySerial: 'PL-100W-D9-07',
              batteryChargePercent: 90,
              hasExtensionCord: false,
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T07:30:00Z',
              dueAt: '2026-12-01T09:30:00Z',
              extensionCount: 0,
              maxExtensions: 2,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function StaffPanelHarness() {
      const workspace = useWorkspaceController();
      return <StaffTerminalPanel workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:01:00Z')}>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <StaffPanelHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Staff Username'), { target: { value: 'admin_hust' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in as Staff' }));

    expect(await screen.findByText(/PL-0042/)).toBeTruthy();

    // Lookup via full student-bound hold QR uses 404 fallback and resolves embedded studentCode -> loan #777
    fireEvent.change(screen.getByTestId('staff-return-lookup-input'), {
      target: { value: 'powerlink://hold/PL-0042/20235776' },
    });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));
    const banner = await screen.findByTestId('staff-matched-loan-banner');
    expect(banner.textContent).toContain('#777');

    // Trigger inline error on holds section, then switch counter -> clears error + matched banner
    fireEvent.click(screen.getByRole('button', { name: 'Checkout Hold' }));
    const holdsSection = document.querySelector('section[aria-labelledby="pl-staff-holds-heading"]')!;
    await waitFor(() => {
      expect(holdsSection.querySelector('[role="alert"]')).not.toBeNull();
    });

    fireEvent.change(screen.getByTestId('staff-active-counter-select'), { target: { value: '2' } });
    expect(holdsSection.querySelector('[role="alert"]')).toBeNull();
    expect(screen.queryByTestId('staff-matched-loan-banner')).toBeNull();
  });

  it('R15 fail-first (Item 4): rejects bare pickup-code and legacy hold locally without calling lookup API or bypassing via local hold pickupCode', async () => {
    const lookupCalls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/staff/loans/lookup')) {
        lookupCalls.push(url);
        return new Response(
          JSON.stringify([
            {
              loanId: 777,
              studentCode: '20235776',
              counterId: 1,
              counterCode: 'D9-T1',
              batterySerial: 'PL-100W-D9-07',
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T07:30:00Z',
              dueAt: '2026-12-01T09:30:00Z',
              hasExtensionCord: false,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/staff-login')) {
        return new Response(
          JSON.stringify({
            token: 'staff-jwt',
            username: 'staff_d9',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/counters')) {
        return new Response(JSON.stringify([SAMPLE_COUNTERS[0]!]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/holds')) {
        return new Response(
          JSON.stringify([
            {
              holdId: 42,
              counterId: 1,
              counterCode: 'D9-T1',
              studentCode: '20235776',
              pickupCode: 'PL-0042',
              qrPayload: 'powerlink://hold/PL-0042/20235776',
              needExtensionCord: false,
              status: 'HELD',
              heldAt: '2026-12-01T08:00:00Z',
              expiresAt: '2026-12-01T08:05:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans')) {
        return new Response(
          JSON.stringify([
            {
              loanId: 777,
              studentCode: '20235776',
              counterCode: 'D9-T1',
              batterySerial: 'PL-100W-D9-07',
              batteryChargePercent: 90,
              hasExtensionCord: false,
              status: 'ACTIVE',
              checkedOutAt: '2026-12-01T07:30:00Z',
              dueAt: '2026-12-01T09:30:00Z',
              extensionCount: 0,
              maxExtensions: 2,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function StaffPanelHarness() {
      const workspace = useWorkspaceController();
      return <StaffTerminalPanel workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:01:00Z')}>
        <I18nProvider initialLanguage="en">
          <MotionShell>
            <StaffPanelHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Staff Username'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in as Staff' }));

    expect(await screen.findByText(/PL-0042/)).toBeTruthy();

    const lookupInput = screen.getByTestId('staff-return-lookup-input') as HTMLInputElement;
    expect(lookupInput.placeholder).not.toContain('PL-xxxx');

    const returnSection = document.querySelector('section[aria-labelledby="pl-staff-return-heading"]')!;

    // 1. Bare pickup code PL-0042 must be rejected locally without calling /v1/staff/loans/lookup
    fireEvent.change(lookupInput, { target: { value: 'PL-0042' } });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));
    await waitFor(() => {
      const alertEl = returnSection.querySelector('[role="alert"]');
      expect(alertEl).not.toBeNull();
      expect(alertEl?.textContent).toMatch(/student|hold qr/i);
    });
    expect(lookupCalls).toHaveLength(0);
    expect(screen.queryByTestId('staff-matched-loan-banner')).toBeNull();

    // 2. Legacy hold URI POWERLINK:HOLD:42:PL-0042 must also be rejected locally without calling lookup API
    fireEvent.change(lookupInput, { target: { value: 'POWERLINK:HOLD:42:PL-0042' } });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));
    await waitFor(() => {
      const alertEl = returnSection.querySelector('[role="alert"]');
      expect(alertEl).not.toBeNull();
      expect(alertEl?.textContent).toMatch(/student|hold qr/i);
    });
    expect(lookupCalls).toHaveLength(0);
    expect(screen.queryByTestId('staff-matched-loan-banner')).toBeNull();

    // 3. Full student-bound hold QR powerlink://hold/PL-0042/20235776 succeeds via lookup API
    fireEvent.change(lookupInput, { target: { value: 'powerlink://hold/PL-0042/20235776' } });
    fireEvent.click(screen.getByTestId('staff-return-lookup-submit'));
    const banner = await screen.findByTestId('staff-matched-loan-banner');
    expect(banner.textContent).toContain('#777');
    expect(lookupCalls).toHaveLength(1);
    expect(lookupCalls[0]).toContain('loanQr=powerlink%3A%2F%2Fhold%2FPL-0042%2F20235776');
    expect(returnSection.querySelector('[role="alert"]')).toBeNull();
  });
});
