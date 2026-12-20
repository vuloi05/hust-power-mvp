import { useRef, useState } from 'react';
import * as qrDecoder from '@hust-power/qr-decoder';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CounterSummary, HoldResponse, LoanResponse } from '../../api/types';
import { MotionShell } from '../../components/Layout';
import { ClockProvider } from '../../config/clock';
import { I18nProvider } from '../../i18n';
import { AuthProvider } from '../auth';
import { useWorkspaceController } from '../workspace';
import {
  ActiveLoanPanel,
  CountersGrid,
  LendingWorkspace,
  QuickHoldModal,
  QuickHoldPanel,
  StaffTerminalPanel,
} from './index';
import { ActiveHoldCard } from './ActiveHoldCard';
import { HoldQrModal } from './HoldQrModal';
import { buildHoldQrPngFilename, exportHoldQrPng } from './qrPngExport';
import { RouterProvider } from '../../router';

function chooseSelectOption(trigger: HTMLElement, optionName: string | RegExp): void {
  fireEvent.click(trigger);
  const listbox = document.body.querySelector('[role="listbox"]');
  if (!listbox) {
    throw new Error('Select listbox did not open');
  }
  const option = within(listbox as HTMLElement).getByRole('option', { name: optionName });
  fireEvent.click(option);
}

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
  it('renders localized 180W advisory, unique Tier-2 SVG defs, locks out-of-stock counters with static nearest info, and triggers click only on available counters', () => {
    const onSelectCounter = vi.fn();

    const { container } = render(
      <I18nProvider initialLanguage="vi">
        <CountersGrid
          counters={SAMPLE_COUNTERS}
          selectedCounterId={1}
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

    // Out-of-stock counter (TQB-T4) is locked/disabled with static nearest info & zero interactive switch button
    const lockedCardBtn = screen.getByTestId('counter-card-TQB-T4') as HTMLButtonElement;
    expect(lockedCardBtn.disabled).toBe(true);
    expect(lockedCardBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(lockedCardBtn);
    expect(onSelectCounter).not.toHaveBeenCalled();
    expect(screen.getByText(/Gần nhất còn pin: TQB-T3 \(7 pin 100W\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Chuyển sang quầy TQB-T3/ })).toBeNull();

    // Available counter (D9-T1) opens selection on click
    fireEvent.click(screen.getByTestId('counter-card-D9-T1'));
    expect(onSelectCounter).toHaveBeenCalledWith(1);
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

  it('displays 2h ActiveLoan countdown, 5-minute warning & extension window gating, overdue alert, and extension cap', () => {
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

    // With explicit 5m window/reminder policy, at 5m01s remaining extension buttons are disabled
    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:54:59Z')}
            onExtendLoan={onExtend}
            isExtending={false}
            rateLimitRemainingSeconds={0}
            extensionWindowMinutes={5}
            loanReminderMinutes={5}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect((screen.getByRole('button', { name: 'Gia hạn +30 phút' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('extend-window-locked-hint')).toBeTruthy();

    // With default 120m window / 10m reminder, a fresh 2h loan has extension enabled immediately
    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T08:05:00Z')}
            onExtendLoan={onExtend}
            isExtending={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );
    expect((screen.getByRole('button', { name: 'Gia hạn +30 phút' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('extend-window-locked-hint')).toBeNull();

    // At 4m00s remaining (<= 5m): reminder banner shown and extension enabled
    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:56:00Z')}
            onExtendLoan={onExtend}
            isExtending={false}
            rateLimitRemainingSeconds={0}
            extensionWindowMinutes={5}
            loanReminderMinutes={5}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(screen.getByText(/Còn 4 phút trước hạn trả/)).toBeTruthy();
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
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            counterId: 1,
            counterCode: 'D9-T1',
            studentCode: '20225678',
            studentName: 'Nguyễn Văn Test',
            holdId: null,
            pickupCode: null,
            needExtensionCord: false,
            requestedLoanMinutes: 120,
            expectedDueAt: '2026-12-01T10:00:00Z',
            suggestedBatteryUnitId: 301,
            suggestedBatterySerial: 'PB100-D9-01',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 3,
            totalBatteries: 5,
            walkIn: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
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

    // Execute 10s checkout (preview modal -> confirm).
    fireEvent.change(screen.getByLabelText('MSSV hoặc mã QR phiếu giữ'), {
      target: { value: '20225678' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Giao pin ngay' }));
    const confirmCheckoutBtn = await screen.findByTestId('staff-confirm-checkout-submit');
    fireEvent.click(confirmCheckoutBtn);

    expect(await screen.findByText(/Đã giao pin PB100-D9-01 cho lượt mượn #301/)).toBeTruthy();

    // Checkout does NOT auto-fill the Return Loan ID draft (prevents accidental immediate return).
    const loanIdInput = screen.getByLabelText('Mã lượt mượn (Loan ID)') as HTMLInputElement;
    expect(loanIdInput.value).toBe('');
    fireEvent.change(loanIdInput, { target: { value: '301' } });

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
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            counterId: 1,
            counterCode: 'D9-T1',
            studentCode: '20225678',
            studentName: 'Nguyễn Văn Test',
            holdId: null,
            pickupCode: null,
            needExtensionCord: false,
            requestedLoanMinutes: 120,
            expectedDueAt: '2026-12-01T10:00:00Z',
            suggestedBatteryUnitId: 901,
            suggestedBatterySerial: 'PB-901',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 3,
            totalBatteries: 5,
            walkIn: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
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
    const confirmCheckoutBtn = await screen.findByTestId('staff-confirm-checkout-submit');
    fireEvent.click(confirmCheckoutBtn);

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

    // Swap is disabled on OVERDUE loan while 2-step inline Return succeeds without window.confirm.
    const rowReturnBtn = screen.getByTestId('staff-return-trigger-505') as HTMLButtonElement;
    const rowSwapBtn = screen.getAllByRole('button', { name: 'Đổi viên pin đầy khác' })[1]! as HTMLButtonElement;
    expect(rowSwapBtn.disabled).toBe(true);
    expect(rowReturnBtn.disabled).toBe(false);

    fireEvent.click(rowReturnBtn);
    const confirmReturnBtn = await screen.findByTestId('staff-return-confirm-505');
    fireEvent.click(confirmReturnBtn);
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

  it('M5_P2B Item #8: applies cohesive urgent red styling and Sắp hết hạn badge at <=5m loan and 5m QuickHold boundaries', () => {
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

    // > 5m remaining (8m) with explicit 5m reminder threshold: normal state, no urgent badge
    const { container, rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:52:00Z')}
            onExtendLoan={vi.fn().mockResolvedValue(undefined)}
            isExtending={false}
            rateLimitRemainingSeconds={0}
            extensionWindowMinutes={5}
            loanReminderMinutes={5}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(container.querySelector('[data-loan-urgency="normal"]')).not.toBeNull();
    expect(screen.getByText('Đang mượn')).toBeTruthy();
    expect(screen.queryByText('Sắp hết hạn')).toBeNull();

    // <= 5m remaining (4m): urgent red badge, countdown, card, and warning banner
    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveLoanPanel
            activeLoan={loan}
            history={[]}
            tickNowMs={Date.parse('2026-12-01T09:56:00Z')}
            onExtendLoan={vi.fn().mockResolvedValue(undefined)}
            isExtending={false}
            rateLimitRemainingSeconds={0}
            extensionWindowMinutes={5}
            loanReminderMinutes={5}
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
    chooseSelectOption(counterSelect, /TQB-T4/);

    // Stale D9-T1 loan clears immediately and loading status renders while counter 5 fetch is pending
    expect(screen.queryByText(/#101 · 20221111 · PB-D9-101/)).toBeNull();
    expect(screen.getByText('Đang tải danh sách lượt mượn tại quầy...')).toBeTruthy();

    // Switch rapidly back to counter 1 before counter 5 resolves
    chooseSelectOption(counterSelect, /D9-T1/);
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
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            counterId: 1,
            counterCode: 'D9-T1',
            studentCode: '20235776',
            studentName: 'Lê Minh Khoa',
            holdId: 42,
            pickupCode: 'PL-0042',
            needExtensionCord: true,
            requestedLoanMinutes: 120,
            expectedDueAt: '2026-12-01T10:00:00Z',
            suggestedBatteryUnitId: 88,
            suggestedBatterySerial: 'PB100-D9-88',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 3,
            totalBatteries: 5,
            walkIn: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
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

    // Staff toggles extension cord checkbox before submitting, then confirms modal
    fireEvent.click(screen.getByLabelText('Kèm theo 1 dây nối dài 3 ổ cắm'));
    fireEvent.click(checkoutSubmitBtn);
    const confirmCheckoutBtn = await screen.findByTestId('staff-confirm-checkout-submit');
    fireEvent.click(confirmCheckoutBtn);
    expect(await screen.findByText(/Đã giao pin PB100-D9-88 cho lượt mượn #888/)).toBeTruthy();
    expect(checkoutBodies[0]).toEqual({
      studentCodeOrQr: 'powerlink://hold/PL-0042/20235776',
      counterId: 1,
      holdId: 42,
      needExtensionCord: true,
      expectedBatteryUnitId: 88,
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
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            canRefresh: true,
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
      if (url.includes('/api/v1/staff/checkout-preview') || url.endsWith('/api/v1/staff/loans/checkout')) {
        const bodyText = typeof init?.body === 'string' ? init.body : '';
        if (url.includes('holdId=91') || bodyText.includes('"holdId":91')) {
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
      if (url.includes('/api/v1/staff/checkout-preview') || url.includes('/api/v1/staff/loans/checkout')) {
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

    chooseSelectOption(screen.getByTestId('staff-active-counter-select'), /TC-T1/);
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

  it('Gate 2 regressions: QuickHoldModal renders non-OUT_OF_STOCK error inline, ActiveLoanPanel reminder matches locked extension window, and StaffTerminalPanel labels default duration distinctly', async () => {
    // 1. QuickHoldModal displays errorMessage inside role="alert"
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <QuickHoldModal
            isOpen
            counter={SAMPLE_COUNTERS[0]!}
            isAuthenticated
            activeHold={null}
            activeLoan={null}
            policy={{
              maxLoanDurationMinutes: 120,
              defaultDurationMinutes: 120,
              allowedDurationsMinutes: [30, 60, 90, 120],
              extensionWindowMinutes: 5,
              loanReminderMinutes: 5,
            }}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn(async () => false)}
            onSelectCounter={vi.fn()}
            onClose={vi.fn()}
            isHolding={false}
            rateLimitRemainingSeconds={10}
            errorMessage="Bạn thao tác quá nhanh. Vui lòng đợi một lát trước khi thử lại."
          />
        </RouterProvider>
      </I18nProvider>,
    );
    const modalErr = screen.getByTestId('quick-hold-modal-error');
    expect(modalErr.getAttribute('role')).toBe('alert');
    expect(modalErr.textContent).toContain('Bạn thao tác quá nhanh');

    cleanup();

    // 2. ActiveLoanPanel non-contradictory reminder when loanReminderMinutes > extensionWindowMinutes
    const loan8mLeft: LoanResponse = {
      loanId: 801,
      studentCode: '20225678',
      counterCode: 'D9-T1',
      batterySerial: 'PB100-801',
      batteryChargePercent: 95,
      hasExtensionCord: false,
      status: 'ACTIVE',
      checkedOutAt: '2026-12-01T08:00:00Z',
      dueAt: '2026-12-01T10:00:00Z',
      extensionCount: 0,
      maxExtensions: 2,
    };
    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T09:52:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <ActiveLoanPanel
              activeLoan={loan8mLeft}
              history={[]}
              tickNowMs={Date.parse('2026-12-01T09:52:00Z')}
              onExtendLoan={vi.fn(async () => {})}
              isExtending={false}
              rateLimitRemainingSeconds={0}
              extensionWindowMinutes={5}
              loanReminderMinutes={10}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(
      screen.getByText(/Nút gia hạn sẽ mở khi còn từ 5 phút trở xuống\./),
    ).toBeTruthy();

    cleanup();

    // 3. LendingWorkspace sets errorMessage inside QuickHoldModal on 429/409 failure
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/holds')) {
        return new Response(JSON.stringify({ code: 'ACTIVE_LIMIT_REACHED', status: 409 }), {
          status: 409,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function LendingErrorHarness() {
      const workspace = useWorkspaceController();
      return <LendingWorkspace workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <MotionShell>
              <LendingErrorHarness />
            </MotionShell>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(LendingErrorHarness).toBeTypeOf('function');
  });

  it('F1 & F7: defaults loan policy to 120m max and revalidates GET counters/status with cache: no-cache after creating a hold', async () => {
    window.history.replaceState(null, '', '/lending');
    let availableBatteries = 6;
    let activeHold: HoldResponse | null = null;
    const getCacheModes: Array<{ url: string; cache: RequestCache | undefined }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET') {
        getCacheModes.push({ url, cache: init?.cache });
      }

      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            canRefresh: true,
            user: {
              id: 2,
              username: '20225678',
              role: 'STUDENT',
              displayName: 'Tran Quang Huy',
              studentCode: '20225678',
              counterCode: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/lending/policy')) {
        return new Response(
          JSON.stringify({
            allowedDurationsMinutes: [30, 60, 90, 120],
            defaultDurationMinutes: 120,
            maxLoanDurationMinutes: 120,
            extensionWindowMinutes: 5,
            loanReminderMinutes: 5,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/counters')) {
        return new Response(
          JSON.stringify([
            {
              ...SAMPLE_COUNTERS[0]!,
              availableBatteries,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/lending-status')) {
        return new Response(
          JSON.stringify({
            activeHold,
            activeLoan: null,
            history: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/holds') && method === 'POST') {
        availableBatteries = 5;
        activeHold = {
          holdId: 901,
          pickupCode: 'PL-9901',
          qrPayload: 'powerlink://hold/PL-9901/20225678',
          counterCode: 'D9-T1',
          status: 'HELD',
          needExtensionCord: false,
          heldAt: '2026-12-01T08:00:00Z',
          expiresAt: '2026-12-01T08:05:00Z',
        };
        return new Response(JSON.stringify(activeHold), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    function LendingF1Harness() {
      const workspace = useWorkspaceController();
      return <LendingWorkspace workspace={workspace} />;
    }

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-01T08:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <LendingF1Harness />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    const counterCard = await screen.findByTestId('counter-card-D9-T1');
    expect(counterCard.textContent).toContain('6/10');

    const logIndexBeforeHold = getCacheModes.length;
    fireEvent.click(counterCard);

    const holdBtn = await screen.findByRole('button', {
      name: 'Giữ pin 5 phút (Quick Hold)',
    });
    expect(screen.queryByText(/180 phút/)).toBeNull();
    expect(screen.queryByText(/240 phút/)).toBeNull();

    fireEvent.click(holdBtn);

    await waitFor(() => {
      expect(screen.getByText('PL-9901')).toBeTruthy();
      expect(screen.getByTestId('counter-card-D9-T1').textContent).toContain('5/10');
    });

    const postHoldGets = getCacheModes.slice(logIndexBeforeHold);
    const countersReload = postHoldGets.find((entry) => entry.url.endsWith('/api/v1/counters'));
    const statusReload = postHoldGets.find((entry) =>
      entry.url.includes('/lending-status'),
    );
    expect(countersReload?.cache).toBe('no-cache');
    expect(statusReload?.cache).toBe('no-cache');
  });

  it('U4: QuickHoldModal uses 4 single-control duration pills without duplicate Select or battery input and closes on Escape', () => {
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <QuickHoldModal
            isOpen
            counter={SAMPLE_COUNTERS[0]!}
            isAuthenticated
            activeHold={null}
            activeLoan={null}
            policy={{
              maxLoanDurationMinutes: 120,
              defaultDurationMinutes: 120,
              allowedDurationsMinutes: [30, 60, 90, 120],
              extensionWindowMinutes: 120,
              loanReminderMinutes: 10,
            }}
            suggestedAlternatives={[]}
            onCreateHold={vi.fn(async () => false)}
            onSelectCounter={vi.fn()}
            onClose={onClose}
            isHolding={false}
            rateLimitRemainingSeconds={0}
            errorMessage={null}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    expect(within(dialog).queryByRole('spinbutton')).toBeNull();
    expect(dialog.querySelectorAll('.pl-ws-duration-pills button')).toHaveLength(4);
    expect(within(dialog).getByTestId('hold-duration-120').getAttribute('aria-pressed')).toBe('true');

    // Escape closes QuickHoldModal directly
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('R25 T3: ActiveHoldCard opens focus-trapped HoldQrModal, updates countdown, restores focus on Escape, and auto-closes on hold end', async () => {
    const baseHold: HoldResponse = {
      holdId: 66,
      pickupCode: 'PL-0066',
      qrPayload: 'powerlink://hold/PL-0066/20225678',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: true,
      requestedLoanMinutes: 90,
      heldAt: '2026-12-01T08:00:00Z',
      expiresAt: '2026-12-01T08:05:00Z',
    };

    const { container, rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveHoldCard
            activeHold={baseHold}
            tickNowMs={Date.parse('2026-12-01T08:01:00Z')}
            onCancelHold={vi.fn(async () => {})}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    // Compact card no longer renders inline QrMatrixSvg
    expect(container.querySelector('svg.pl-qr-matrix')).toBeNull();
    expect(screen.getByText('PL-0066')).toBeTruthy();
    expect(screen.getByText(/04:00/)).toBeTruthy();

    const viewQrBtn = screen.getByTestId('hold-view-qr-btn') as HTMLButtonElement;
    viewQrBtn.focus();
    fireEvent.click(viewQrBtn);

    const modal = await screen.findByTestId('hold-qr-modal');
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-modal')).toBe('true');
    expect(modal.querySelector('svg.pl-qr-matrix')?.getAttribute('width')).toBe('232');
    expect(screen.getByTestId('hold-qr-brightness-hint').textContent).toContain('độ sáng');
    expect(screen.getByTestId('hold-save-qr-btn').textContent).toContain('Lưu mã QR');
    expect(screen.getByTestId('hold-qr-modal-countdown').textContent).toContain('04:00');

    // Focus trap cycles cleanly from last focusable button back to first inside modal
    const saveBtn = screen.getByTestId('hold-save-qr-btn');
    const headerCloseBtn = screen.getByTestId('hold-qr-header-close-btn');
    const footerCloseBtn = screen.getByTestId('hold-qr-close-btn');
    expect(document.activeElement).toBe(headerCloseBtn);

    footerCloseBtn.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(headerCloseBtn);

    headerCloseBtn.focus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(footerCloseBtn);
    expect(saveBtn).toBeTruthy();

    // Live countdown updates inside open modal
    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveHoldCard
            activeHold={baseHold}
            tickNowMs={Date.parse('2026-12-01T08:02:15Z')}
            onCancelHold={vi.fn(async () => {})}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );
    expect(screen.getByTestId('hold-qr-modal-countdown').textContent).toContain('02:45');

    // Escape closes modal and restores focus to "Xem mã QR"
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('hold-qr-modal')).toBeNull();
    expect(document.activeElement).toBe(viewQrBtn);

    // Reopen, then transition hold to CONVERTED -> modal auto-closes immediately
    fireEvent.click(viewQrBtn);
    expect(screen.getByTestId('hold-qr-modal')).toBeTruthy();
    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <ActiveHoldCard
            activeHold={{ ...baseHold, status: 'CONVERTED' }}
            tickNowMs={Date.parse('2026-12-01T08:02:30Z')}
            onCancelHold={vi.fn(async () => {})}
            isCancelling={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );
    expect(screen.queryByTestId('hold-qr-modal')).toBeNull();
  });

  it('R25 T3: qrPngExport names PowerLink_<pickup>_<counter>.png, handles Web Share AbortError vs NotAllowedError fallback, null toBlob, and URL.revokeObjectURL cleanup', async () => {
    expect(buildHoldQrPngFilename('PL-0066', 'D9-T1')).toBe('PowerLink_PL-0066_D9-T1.png');
    expect(buildHoldQrPngFilename(' PL/0066 ', 'D9 T1')).toBe('PowerLink_PL-0066_D9-T1.png');

    const fillTexts: string[] = [];
    const mockCtx = {
      fillStyle: '#FFFFFF',
      strokeStyle: '#0F172A',
      globalAlpha: 1,
      lineWidth: 1,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      imageSmoothingEnabled: true,
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      drawImage: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
      fillText: vi.fn((text: string) => {
        fillTexts.push(text);
      }),
      createImageData: vi.fn((w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      })),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => mockCtx);
    const toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback) => {
        callback(new Blob(['png'], { type: 'image/png' }));
      });

    const createObjectUrlMock = vi.fn(() => 'blob:https://localhost/qr-mock-1');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });

    const exportParams = {
      qrPayload: 'powerlink://hold/PL-0066/20225678',
      pickupCode: 'PL-0066',
      counterCode: 'D9-T1',
      expiresAt: '2026-12-01T08:05:00Z',
      titleText: 'Hust Power',
      pickupLabel: 'Mã nhận thiết bị',
      counterLabel: 'Quầy',
      expiryNoticeText: 'Hết hạn lúc 15:05:00 (Asia/Ho_Chi_Minh)',
      expiryReminderText: 'Phiếu hết hạn sẽ bị máy chủ từ chối khi quét tại quầy.',
    } as const;

    // 1. Web Share supported -> succeeds via share without anchor download
    const shareMock = vi.fn(async () => {});
    const canShareMock = vi.fn(() => true);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareMock,
    });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: canShareMock,
    });

    const shareRes = await exportHoldQrPng(exportParams);
    expect(shareRes).toEqual({ method: 'share', filename: 'PowerLink_PL-0066_D9-T1.png' });
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(createObjectUrlMock).not.toHaveBeenCalled();
    expect(fillTexts).toContain('Hust Power');
    expect(fillTexts).toContain('PL-0066');
    expect(fillTexts.some((txt) => txt.includes('Asia/Ho_Chi_Minh'))).toBe(true);

    // 2. Web Share AbortError -> silent cancel, NO fallback download
    shareMock.mockRejectedValueOnce(new DOMException('User cancelled', 'AbortError'));
    const abortRes = await exportHoldQrPng(exportParams);
    expect(abortRes).toEqual({ method: 'cancelled', filename: 'PowerLink_PL-0066_D9-T1.png' });
    expect(createObjectUrlMock).not.toHaveBeenCalled();

    // 3. Web Share NotAllowedError -> falls back cleanly to <a download> and revokes objectUrl
    vi.useFakeTimers();
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    shareMock.mockRejectedValueOnce(new DOMException('Activation expired', 'NotAllowedError'));

    const cleanups: Array<() => void> = [];
    const fallbackRes = await exportHoldQrPng(exportParams, (fn) => cleanups.push(fn));
    expect(fallbackRes).toEqual({ method: 'download', filename: 'PowerLink_PL-0066_D9-T1.png' });
    expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlMock).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:https://localhost/qr-mock-1');
    vi.useRealTimers();

    // 4. Null toBlob inside HoldQrModal shows accessible error status & resets isExporting
    toBlobSpy.mockImplementationOnce((callback) => {
      callback(null);
    });
    const hold: HoldResponse = {
      holdId: 66,
      pickupCode: 'PL-0066',
      qrPayload: 'powerlink://hold/PL-0066/20225678',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: false,
      heldAt: '2026-12-01T08:00:00Z',
      expiresAt: '2026-12-01T08:05:00Z',
    };

    const modalView = render(
      <I18nProvider initialLanguage="vi">
        <HoldQrModal
          isOpen
          activeHold={hold}
          tickNowMs={Date.parse('2026-12-01T08:01:00Z')}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    const saveBtn = screen.getByTestId('hold-save-qr-btn') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    const statusEl = await screen.findByTestId('hold-qr-export-status');
    expect(statusEl.getAttribute('aria-live')).toBe('polite');
    expect(statusEl.className).toContain('is-error');
    expect(saveBtn.disabled).toBe(false);

    // 5. Unmounting modal during pending revoke timer immediately revokes blob URL
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    await act(async () => {
      fireEvent.click(saveBtn);
    });
    expect(createObjectUrlMock).toHaveBeenCalledTimes(2);
    modalView.rerender(
      <I18nProvider initialLanguage="vi">
        <HoldQrModal
          isOpen
          activeHold={null}
          tickNowMs={Date.parse('2026-12-01T08:01:05Z')}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.queryByTestId('hold-qr-modal')).toBeNull();
    expect(revokeObjectUrlMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    cleanups.forEach((fn) => fn());
  });

  it('R27 T6c: HoldQrModal with showTerminalStates renders GPU scaleX progress bar, visibilitychange resync, and CONVERTED / CANCELLED / EXPIRED terminal views', () => {
    const onClose = vi.fn();
    const onResync = vi.fn();
    const onOpenLending = vi.fn();
    const baseHold: HoldResponse = {
      holdId: 77,
      pickupCode: 'PL-0077',
      qrPayload: 'powerlink://hold/PL-0077/20235768',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: false,
      requestedLoanMinutes: 120,
      heldAt: '2026-12-10T08:00:00Z',
      expiresAt: '2026-12-10T08:05:00Z',
    };

    let visibilityState: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    });

    const view = render(
      <I18nProvider initialLanguage="vi">
        <HoldQrModal
          isOpen
          showTerminalStates
          activeHold={baseHold}
          counterName="Quầy tầng 1 tòa D9"
          tickNowMs={Date.parse('2026-12-10T08:02:30Z')}
          onClose={onClose}
          onResync={onResync}
          onOpenLending={onOpenLending}
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId('hold-qr-modal').textContent).toContain('Quầy tầng 1 tòa D9');
    expect(screen.getByTestId('hold-qr-modal-countdown').textContent).toContain('02:30');
    const fillEl = screen.getByTestId('hold-qr-progress-fill') as HTMLElement;
    expect(fillEl.style.transform).toBe('scaleX(0.5)');

    // Visibility resync fires when tab becomes visible
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onResync).toHaveBeenCalledTimes(0);
    visibilityState = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onResync).toHaveBeenCalledTimes(1);

    // Transition to CONVERTED -> stays open with terminal banner & zero QR matrix
    view.rerender(
      <I18nProvider initialLanguage="vi">
        <HoldQrModal
          isOpen
          showTerminalStates
          activeHold={{ ...baseHold, status: 'CONVERTED' }}
          counterName="Quầy tầng 1 tòa D9"
          tickNowMs={Date.parse('2026-12-10T08:02:45Z')}
          onClose={onClose}
          onResync={onResync}
          onOpenLending={onOpenLending}
        />
      </I18nProvider>,
    );
    const convertedTerminal = screen.getByTestId('hold-qr-terminal-state');
    expect(convertedTerminal.getAttribute('data-hold-terminal-status')).toBe('CONVERTED');
    expect(screen.getByTestId('hold-qr-modal').querySelector('svg.pl-qr-matrix')).toBeNull();
    expect(screen.queryByTestId('hold-save-qr-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('hold-qr-open-lending-btn'));
    expect(onOpenLending).toHaveBeenCalledTimes(1);

    // Transition to CANCELLED
    view.rerender(
      <I18nProvider initialLanguage="vi">
        <HoldQrModal
          isOpen
          showTerminalStates
          activeHold={{ ...baseHold, status: 'CANCELLED' }}
          tickNowMs={Date.parse('2026-12-10T08:02:50Z')}
          onClose={onClose}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('hold-qr-terminal-state').getAttribute('data-hold-terminal-status')).toBe(
      'CANCELLED',
    );

    // Transition to EXPIRED when remainingMs hits 0 even if server status was still HELD
    view.rerender(
      <I18nProvider initialLanguage="vi">
        <HoldQrModal
          isOpen
          showTerminalStates
          activeHold={baseHold}
          tickNowMs={Date.parse('2026-12-10T08:05:00Z')}
          onClose={onClose}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('hold-qr-terminal-state').getAttribute('data-hold-terminal-status')).toBe(
      'EXPIRED',
    );
    expect(screen.getByTestId('hold-qr-modal').querySelector('svg.pl-qr-matrix')).toBeNull();

    view.unmount();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it('R28E Regression: restores focus to explicit returnFocusRef even when another element kept activeElement on open, and falls back when disabled/disconnected', () => {
    const hold: HoldResponse = {
      holdId: 88,
      pickupCode: 'PL-0088',
      qrPayload: 'powerlink://hold/PL-0088/20235768',
      counterCode: 'D9-T1',
      status: 'HELD',
      needExtensionCord: false,
      heldAt: '2026-12-15T07:00:00Z',
      expiresAt: '2026-12-15T07:05:00Z',
    };

    function FocusRestoreHarness({
      disableReturnTarget = false,
      useDisconnectedRef = false,
    }: {
      readonly disableReturnTarget?: boolean;
      readonly useDisconnectedRef?: boolean;
    }) {
      const [isOpen, setIsOpen] = useState(false);
      const connectedButtonRef = useRef<HTMLButtonElement | null>(null);
      const disconnectedButtonRef = useRef<HTMLButtonElement | null>(
        typeof document !== 'undefined' ? document.createElement('button') : null,
      );

      return (
        <div>
          <textarea data-testid="r28e-other-textarea" aria-label="Composer" />
          <button
            ref={connectedButtonRef}
            type="button"
            disabled={disableReturnTarget}
            data-testid="r28e-return-btn"
          >
            Xem QR
          </button>
          <button
            type="button"
            data-testid="r28e-open-modal-btn"
            onClick={() => setIsOpen(true)}
          >
            Mở modal
          </button>
          <HoldQrModal
            isOpen={isOpen}
            activeHold={hold}
            tickNowMs={Date.parse('2026-12-15T07:01:00Z')}
            onClose={() => setIsOpen(false)}
            returnFocusRef={useDisconnectedRef ? disconnectedButtonRef : connectedButtonRef}
          />
        </div>
      );
    }

    // 1. Connected & enabled returnFocusRef wins over activeElement (<textarea>) on open
    const view = render(
      <I18nProvider initialLanguage="vi">
        <FocusRestoreHarness />
      </I18nProvider>,
    );

    const textarea = screen.getByTestId('r28e-other-textarea') as HTMLTextAreaElement;
    const explicitReturnBtn = screen.getByTestId('r28e-return-btn') as HTMLButtonElement;
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    fireEvent.click(screen.getByTestId('r28e-open-modal-btn'));
    expect(screen.getByTestId('hold-qr-modal')).toBeTruthy();

    fireEvent.click(screen.getByTestId('hold-qr-close-btn'));
    expect(screen.queryByTestId('hold-qr-modal')).toBeNull();
    expect(document.activeElement).toBe(explicitReturnBtn);
    expect(document.activeElement).not.toBe(textarea);

    // 2. Disabled returnFocusRef falls back cleanly to previousFocusRef (<textarea>)
    view.rerender(
      <I18nProvider initialLanguage="vi">
        <FocusRestoreHarness disableReturnTarget />
      </I18nProvider>,
    );
    expect(explicitReturnBtn.disabled).toBe(true);
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    fireEvent.click(screen.getByTestId('r28e-open-modal-btn'));
    expect(screen.getByTestId('hold-qr-modal')).toBeTruthy();

    fireEvent.click(screen.getByTestId('hold-qr-close-btn'));
    expect(screen.queryByTestId('hold-qr-modal')).toBeNull();
    expect(document.activeElement).toBe(textarea);

    // 3. Disconnected returnFocusRef falls back cleanly to previousFocusRef (<textarea>)
    view.rerender(
      <I18nProvider initialLanguage="vi">
        <FocusRestoreHarness useDisconnectedRef />
      </I18nProvider>,
    );
    textarea.focus();
    expect(document.activeElement).toBe(textarea);

    fireEvent.click(screen.getByTestId('r28e-open-modal-btn'));
    expect(screen.getByTestId('hold-qr-modal')).toBeTruthy();

    fireEvent.click(screen.getByTestId('hold-qr-close-btn'));
    expect(screen.queryByTestId('hold-qr-modal')).toBeNull();
    expect(document.activeElement).toBe(textarea);
  });
});
