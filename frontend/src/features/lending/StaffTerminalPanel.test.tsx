import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CounterSummary } from '../../api/types';
import { MotionShell } from '../../components/Layout';
import { ClockProvider } from '../../config/clock';
import { I18nProvider } from '../../i18n';
import { useWorkspaceController } from '../workspace';
import { StaffTerminalPanel } from './StaffTerminalPanel';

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
];

function StaffTerminalHarness() {
  const workspace = useWorkspaceController();
  return <StaffTerminalPanel workspace={workspace} />;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('StaffTerminalPanel checkout confirmation modal & counter hold cancel', () => {
  it('opens confirmation modal from pending hold, guards against double-click, and supports counter hold cancel', async () => {
    let checkoutCalls = 0;
    let cancelCalls = 0;
    let holdActive = true;
    const checkoutBodies: Array<Record<string, unknown>> = [];
    const studentEndpointCalls: string[] = [];
    let resolveCheckout: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/students/')) {
        studentEndpointCalls.push(url);
      }

      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-08T10:00:00Z',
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
            token: 'staff-jwt-token',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-08T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/holds?')) {
        return new Response(
          JSON.stringify(
            holdActive
              ? [
                  {
                    holdId: 501,
                    counterId: 1,
                    counterCode: 'D9-T1',
                    studentCode: '20225678',
                    studentName: 'Nguyễn Minh Anh',
                    pickupCode: 'PL-0501',
                    qrPayload: 'powerlink://hold/PL-0501/20225678',
                    needExtensionCord: true,
                    laptopBatteryPercent: 18,
                    status: 'HELD',
                    heldAt: '2026-12-08T10:00:00Z',
                    expiresAt: '2026-12-08T10:05:00Z',
                    requestedLoanMinutes: 90,
                  },
                ]
              : [],
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            studentCode: '20225678',
            studentName: 'Nguyễn Minh Anh',
            registeredStudent: true,
            counterId: 1,
            counterCode: 'D9-T1',
            holdId: 501,
            pickupCode: 'PL-0501',
            suggestedBatteryUnitId: 12,
            suggestedBatterySerial: 'PL-D9-T1-02',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 6,
            totalBatteries: 10,
            needExtensionCord: true,
            requestedLoanMinutes: 90,
            expectedDueAt: '2026-12-08T11:30:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        checkoutCalls += 1;
        checkoutBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Promise<Response>((resolve) => {
          resolveCheckout = resolve;
        });
      }
      if (url.endsWith('/api/v1/staff/holds/501/cancel')) {
        cancelCalls += 1;
        holdActive = false;
        return new Response(
          JSON.stringify({
            holdId: 501,
            pickupCode: 'PL-0501',
            qrPayload: 'powerlink://hold/PL-0501/20225678',
            counterCode: 'D9-T1',
            status: 'CANCELLED',
            needExtensionCord: true,
            heldAt: '2026-12-08T10:00:00Z',
            expiresAt: '2026-12-08T10:05:00Z',
            requestedLoanMinutes: 90,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/loans')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-08T10:01:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTerminalHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));

    expect(await screen.findByText(/PL-0501 · Nguyễn Minh Anh/)).toBeTruthy();

    // Step 1: Click Pending Hold Checkout -> opens confirmation modal WITHOUT calling /checkout yet.
    const holdCheckoutBtn = screen.getByTestId('staff-hold-checkout-501');
    fireEvent.click(holdCheckoutBtn);

    const modal = await screen.findByTestId('staff-checkout-confirm-modal');
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByTestId('staff-confirm-student-name').textContent).toBe('Nguyễn Minh Anh');
    expect(screen.getByTestId('staff-confirm-student-code').textContent).toBe('20225678');
    expect(screen.getByTestId('staff-confirm-hold-code').textContent).toBe('PL-0501');
    expect(screen.getByTestId('staff-confirm-battery-serial').textContent).toContain('PL-D9-T1-02');
    expect(screen.getByTestId('staff-confirm-cord').textContent).toBe('Có kèm dây nối dài');
    expect(checkoutCalls).toBe(0);

    // Cancel closes modal and restores focus to trigger without calling /checkout.
    fireEvent.click(screen.getByTestId('staff-confirm-checkout-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('staff-checkout-confirm-modal')).toBeNull();
    });
    expect(checkoutCalls).toBe(0);

    // Reopen and double-click confirm -> only 1 POST /checkout sent with expectedBatteryUnitId.
    fireEvent.click(holdCheckoutBtn);
    const confirmBtn = await screen.findByTestId('staff-confirm-checkout-submit');
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(checkoutCalls).toBe(1);
    });
    expect(checkoutBodies[0]?.expectedBatteryUnitId).toBe(12);

    await act(async () => {
      holdActive = false;
      resolveCheckout?.(
        new Response(
          JSON.stringify({
            loanId: 701,
            studentCode: '20225678',
            counterCode: 'D9-T1',
            batterySerial: 'PL-D9-T1-02',
            batteryChargePercent: 100,
            hasExtensionCord: true,
            status: 'ACTIVE',
            checkedOutAt: '2026-12-08T10:01:00Z',
            dueAt: '2026-12-08T11:31:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });

    await waitFor(() => {
      expect(screen.queryByTestId('staff-checkout-confirm-modal')).toBeNull();
    });
    expect(await screen.findByText(/Đã giao pin PL-D9-T1-02 cho lượt mượn #701/)).toBeTruthy();
    expect(studentEndpointCalls).toEqual([]);

    // Now test Counter Hold Cancel button on a fresh pending hold.
    holdActive = true;
    cleanup();
    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-08T10:01:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTerminalHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );
    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));

    const cancelHoldBtn = await screen.findByTestId('staff-hold-cancel-501');
    fireEvent.click(cancelHoldBtn);
    await waitFor(() => {
      expect(cancelCalls).toBe(1);
    });
    expect(await screen.findByText(/Đã hủy phiếu giữ chỗ PL-0501/)).toBeTruthy();
  });

  it('surfaces localized inline error inside confirmation modal and refreshes holds/counters on 409 HOLD_EXPIRED', async () => {
    let holdsFetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-08T10:00:00Z',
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
            token: 'staff-jwt-token',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-08T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/holds?')) {
        holdsFetchCount += 1;
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            studentCode: '20229999',
            studentName: null,
            registeredStudent: false,
            counterId: 1,
            counterCode: 'D9-T1',
            holdId: null,
            pickupCode: null,
            suggestedBatteryUnitId: 11,
            suggestedBatterySerial: 'PL-D9-T1-01',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 6,
            totalBatteries: 10,
            needExtensionCord: false,
            requestedLoanMinutes: 120,
            expectedDueAt: '2026-12-08T12:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        return new Response(
          JSON.stringify({ code: 'HOLD_EXPIRED', detail: 'Hold expired before confirm' }),
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-08T10:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTerminalHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();

    fireEvent.change(screen.getByTestId('staff-checkout-input'), {
      target: { value: '20229999' },
    });
    fireEvent.click(screen.getByTestId('staff-checkout-submit'));

    expect(await screen.findByTestId('staff-checkout-confirm-modal')).toBeTruthy();
    expect(screen.getByTestId('staff-confirm-student-name').textContent).toBe(
      'Sinh viên chưa đăng ký tài khoản',
    );
    expect(screen.getByTestId('staff-confirm-hold-code').textContent).toBe(
      'Mượn trực tiếp tại quầy (Walk-in)',
    );

    const beforeConfirmHolds = holdsFetchCount;
    fireEvent.click(screen.getByTestId('staff-confirm-checkout-submit'));

    const errBanner = await screen.findByTestId('staff-confirm-checkout-error');
    expect(errBanner.textContent).toContain('Phiếu giữ pin 5 phút đã hết hạn');
    await waitFor(() => {
      expect(holdsFetchCount).toBeGreaterThan(beforeConfirmHolds);
    });
  });

  it('keeps focus inside confirmation modal on 409 failure and parent re-renders, then restores focus to trigger on close', async () => {
    let rejectCheckoutResolve: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-08T10:00:00Z',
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
            token: 'staff-jwt-token',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-08T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            studentCode: '20229999',
            studentName: 'Lê Văn Nam',
            registeredStudent: true,
            counterId: 1,
            counterCode: 'D9-T1',
            holdId: null,
            pickupCode: null,
            suggestedBatteryUnitId: 11,
            suggestedBatterySerial: 'PL-D9-T1-01',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 6,
            totalBatteries: 10,
            needExtensionCord: false,
            requestedLoanMinutes: 120,
            expectedDueAt: '2026-12-08T12:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        return new Promise<Response>((resolve) => {
          rejectCheckoutResolve = resolve;
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { rerender } = render(
      <ClockProvider nowMs={() => Date.parse('2026-12-08T10:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTerminalHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();

    fireEvent.change(screen.getByTestId('staff-checkout-input'), {
      target: { value: '20229999' },
    });
    const triggerBtn = screen.getByTestId('staff-checkout-submit') as HTMLButtonElement;
    triggerBtn.focus();
    const triggerFocusSpy = vi.spyOn(triggerBtn, 'focus');
    fireEvent.click(triggerBtn);

    const modal = await screen.findByTestId('staff-checkout-confirm-modal');
    const confirmBtn = screen.getByTestId('staff-confirm-checkout-submit');
    expect(modal.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(confirmBtn);
    expect(triggerFocusSpy).not.toHaveBeenCalled();

    // Trigger submit and fail with 409 so isSubmitting toggles false -> true -> false.
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(rejectCheckoutResolve).not.toBeNull();
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(true);
    });
    expect(triggerFocusSpy).not.toHaveBeenCalled();

    // Real browsers drop focus to <body> when the focused button becomes disabled; ensure
    // focus is restored inside the modal once the 409 response settles.
    (confirmBtn as HTMLButtonElement).blur();
    expect(modal.contains(document.activeElement)).toBe(false);

    await act(async () => {
      rejectCheckoutResolve?.(
        new Response(
          JSON.stringify({ code: 'HOLD_EXPIRED', detail: 'Hold expired before confirm' }),
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      );
    });

    expect(await screen.findByTestId('staff-confirm-checkout-error')).toBeTruthy();
    await waitFor(() => {
      expect((confirmBtn as HTMLButtonElement).disabled).toBe(false);
      expect(modal.contains(document.activeElement)).toBe(true);
    });
    expect(triggerFocusSpy).not.toHaveBeenCalled();

    // Force a parent re-render while modal remains open; focus must stay inside modal.
    rerender(
      <ClockProvider nowMs={() => Date.parse('2026-12-08T10:00:05Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <StaffTerminalHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(modal.contains(document.activeElement)).toBe(true);
    expect(triggerFocusSpy).not.toHaveBeenCalled();

    // Closing the modal now restores focus cleanly to the original trigger button.
    fireEvent.click(screen.getByTestId('staff-confirm-checkout-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('staff-checkout-confirm-modal')).toBeNull();
    });
    expect(triggerFocusSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('does not call refreshStudentState or /api/v1/students/... on checkout confirmation when studentCode is empty in ROLE_STAFF session', async () => {
    const refreshStudentStateSpy = vi.fn(async () => {});
    const studentEndpointCalls: string[] = [];

    function SpyStaffTerminalHarness() {
      const workspace = useWorkspaceController();
      const wrappedWorkspace = {
        ...workspace,
        refreshStudentState: async (...args: Parameters<typeof workspace.refreshStudentState>) => {
          await refreshStudentStateSpy();
          return workspace.refreshStudentState(...args);
        },
      };
      expect(workspace.studentCode).toBe('');
      return <StaffTerminalPanel workspace={wrappedWorkspace} />;
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

      if (url.includes('/api/v1/students/')) {
        studentEndpointCalls.push(url);
      }
      if (url.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'powerlink-backend',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-08T10:00:00Z',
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
            token: 'staff-jwt-token',
            role: 'ROLE_STAFF',
            counterCode: 'D9-T1',
            expiresAt: '2026-12-08T18:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/staff/checkout-preview')) {
        return new Response(
          JSON.stringify({
            studentCode: '20225678',
            studentName: 'Nguyễn Minh Anh',
            registeredStudent: true,
            counterId: 1,
            counterCode: 'D9-T1',
            holdId: null,
            pickupCode: null,
            suggestedBatteryUnitId: 12,
            suggestedBatterySerial: 'PL-D9-T1-02',
            suggestedBatteryChargePercent: 100,
            availableBatteries: 6,
            totalBatteries: 10,
            needExtensionCord: false,
            requestedLoanMinutes: 120,
            expectedDueAt: '2026-12-08T12:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/staff/loans/checkout')) {
        return new Response(
          JSON.stringify({
            loanId: 702,
            studentCode: '20225678',
            counterCode: 'D9-T1',
            batterySerial: 'PL-D9-T1-02',
            batteryChargePercent: 100,
            hasExtensionCord: false,
            status: 'ACTIVE',
            checkedOutAt: '2026-12-08T10:00:00Z',
            dueAt: '2026-12-08T12:00:00Z',
            extensionCount: 0,
            maxExtensions: 2,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(
      <ClockProvider nowMs={() => Date.parse('2026-12-08T10:00:00Z')}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <SpyStaffTerminalHarness />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tên đăng nhập quầy'), { target: { value: 'staff_d9' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'demo-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập quầy trực' }));
    expect(await screen.findByText(/Phiên quầy: D9-T1/)).toBeTruthy();

    fireEvent.change(screen.getByTestId('staff-checkout-input'), {
      target: { value: '20225678' },
    });
    fireEvent.click(screen.getByTestId('staff-checkout-submit'));

    const confirmBtn = await screen.findByTestId('staff-confirm-checkout-submit');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('staff-checkout-confirm-modal')).toBeNull();
    });
    expect(await screen.findByText(/Đã giao pin PL-D9-T1-02 cho lượt mượn #702/)).toBeTruthy();
    expect(refreshStudentStateSpy).not.toHaveBeenCalled();
    expect(studentEndpointCalls).toEqual([]);
  });
});
