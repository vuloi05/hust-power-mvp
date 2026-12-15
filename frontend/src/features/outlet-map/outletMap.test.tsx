import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CurrentShiftsResponse, DeskSessionResponse, HoldResponse, LoanResponse } from '../../api/types';
import { MotionShell } from '../../components/Layout';
import { ClockProvider } from '../../config/clock';
import { I18nProvider } from '../../i18n';
import { HUST_DEFAULT_BUILDINGS, SpatialStage, type DeskItem } from '../spatial';
import { DeskInspectorDrawer, OutletFilterBar, PinnedActiveBar, ShiftStatusBar } from './index';

function chooseSelectOption(triggerLabel: string | RegExp, optionName: string | RegExp): void {
  const trigger = screen.getByRole('combobox', { name: triggerLabel });
  fireEvent.click(trigger);
  const listbox = document.body.querySelector('[role="listbox"]');
  if (!listbox) {
    throw new Error(`Select listbox did not open for trigger ${String(triggerLabel)}`);
  }
  const option = within(listbox as HTMLElement).getByRole('option', { name: optionName });
  fireEvent.click(option);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_SHIFTS: CurrentShiftsResponse = {
  currentShift: {
    id: 0,
    code: 'BETWEEN_SHIFTS',
    nameVi: 'Chuyển tiếp giữa ca',
    nameEn: 'Transition Between Shifts',
    nameJa: 'シフト切替中',
    startTime: '09:15',
    endTime: '09:20',
    active: false,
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
      active: false,
    },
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
  ],
};

const SAMPLE_DESK: DeskItem = {
  id: 101,
  deskCode: 'A1',
  gridX: 1,
  gridY: 1,
  elevationLevel: 0,
  zone: 'WALL_OUTLET',
  hasOutlet: true,
  status: 'AVAILABLE',
  totalPorts: 3,
  freePorts: 2,
  outletTypes: ['TWO_PIN', 'USB_C'],
  extensionCordRecommended: true,
  activeHolderMasked: '2021****',
  lastVerifiedAt: '2026-12-01T08:00:00Z',
  ports: [
    { id: 1, portIndex: 1, outletType: 'TWO_PIN', status: 'AVAILABLE' },
    { id: 2, portIndex: 2, outletType: 'USB_C', status: 'AVAILABLE' },
    { id: 3, portIndex: 3, outletType: 'TWO_PIN', status: 'IN_USE' },
  ],
};

describe('Outlet Map components', () => {
  it('renders BETWEEN_SHIFTS preview banner and never exposes BETWEEN_SHIFTS in selector options', () => {
    const onSelectShift = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <ShiftStatusBar
          shiftsData={SAMPLE_SHIFTS}
          selectedShiftCode=""
          previewNextShift
          resolvedShiftCode="CA_2"
          onSelectShift={onSelectShift}
        />
      </I18nProvider>,
    );

    expect(screen.getByText(/Đang trong giờ chuyển tiếp.*Ca 2/)).toBeTruthy();

    const select = screen.getByRole('combobox', { name: 'Chọn ca học để xem trạng thái ổ cắm' });
    fireEvent.click(select);
    const listbox = document.body.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).not.toBeNull();
    const optionTexts = within(listbox)
      .getAllByRole('option')
      .map((o) => o.textContent ?? '');
    expect(optionTexts).not.toContain('Chuyển tiếp giữa ca');

    fireEvent.click(within(listbox).getByRole('option', { name: /^Ca 2/ }));
    expect(onSelectShift).toHaveBeenCalledWith('CA_2');
  });

  it('supports DeskInspectorDrawer check-in portCount selection and crowd report submission', async () => {
    const onCheckIn = vi.fn().mockResolvedValue(undefined);
    const onReport = vi.fn().mockResolvedValue(undefined);

    render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={SAMPLE_DESK}
            roomCode="D9-306"
            activeUserDeskId={null}
            onClose={vi.fn()}
            onCheckIn={onCheckIn}
            onLeaveDesk={vi.fn().mockResolvedValue(undefined)}
            onReport={onReport}
            onJumpToLending={vi.fn()}
            isCheckingIn={false}
            isLeaving={false}
            isReporting={false}
            reportSuccess
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(screen.getByText('D9-306 · A1')).toBeTruthy();
    expect(screen.getByText('2021****')).toBeTruthy();
    expect(screen.getByText('Khuyên dùng dây nối dài')).toBeTruthy();

    chooseSelectOption('Số cổng cần dùng', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Nhận chỗ tại bàn này' }));
    expect(onCheckIn).toHaveBeenCalledWith(101, 2);

    // Report form is collapsed by default; expand it before submitting.
    expect(screen.queryByRole('combobox', { name: 'Trạng thái quan sát được' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo tình trạng bàn' }));
    chooseSelectOption('Trạng thái quan sát được', 'Hỏng / Bảo trì');
    fireEvent.change(screen.getByLabelText('Ghi chú ngắn (tùy chọn)'), {
      target: { value: 'Loose socket' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi xác nhận trạng thái' }));
    expect(onReport).toHaveBeenCalledWith(101, 'MAINTENANCE', 'Loose socket');
    expect(screen.getByText('Đã ghi nhận báo cáo trạng thái bàn học.')).toBeTruthy();
  });

  it('renders PinnedActiveBar countdown synced to injected Clock and triggers Leave Desk', () => {
    let fakeNow = Date.parse('2026-12-01T08:00:00Z');
    const session: DeskSessionResponse = {
      sessionId: 55,
      deskId: 101,
      deskCode: 'A1',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T09:15:00Z',
    };
    const onLeaveDesk = vi.fn();
    const onJumpToDesk = vi.fn();

    const { rerender } = render(
      <ClockProvider nowMs={() => fakeNow}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <PinnedActiveBar
              activeDesk={session}
              tickNowMs={fakeNow}
              isLeaving={false}
              onLeaveDesk={onLeaveDesk}
              onJumpToDesk={onJumpToDesk}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(screen.getByText('Tự động trả chỗ sau 01:15:00')).toBeTruthy();
    expect(screen.getByText('Còn 01:15:00')).toBeTruthy();

    act(() => {
      fakeNow += 65_000;
    });

    rerender(
      <ClockProvider nowMs={() => fakeNow}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <PinnedActiveBar
              activeDesk={session}
              tickNowMs={fakeNow}
              isLeaving={false}
              onLeaveDesk={onLeaveDesk}
              onJumpToDesk={onJumpToDesk}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(screen.getByText('Tự động trả chỗ sau 01:13:55')).toBeTruthy();
    expect(screen.getByText('Còn 01:13:55')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Rời chỗ/i }));
    expect(onLeaveDesk).toHaveBeenCalledTimes(1);
  });

  it('GAP-07: resets reportNote, reportedStatus, and portCount when switching desks in DeskInspectorDrawer', async () => {
    const deskA1: DeskItem = { ...SAMPLE_DESK, id: 101, deskCode: 'A1' };
    const deskA2: DeskItem = { ...SAMPLE_DESK, id: 102, deskCode: 'A2', freePorts: 1 };

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={deskA1}
            roomCode="D9-306"
            activeUserDeskId={null}
            onClose={vi.fn()}
            onCheckIn={vi.fn().mockResolvedValue(undefined)}
            onLeaveDesk={vi.fn().mockResolvedValue(undefined)}
            onReport={vi.fn().mockResolvedValue(undefined)}
            onJumpToLending={vi.fn()}
            isCheckingIn={false}
            isLeaving={false}
            isReporting={false}
            reportSuccess
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo tình trạng bàn' }));
    const noteInput = screen.getByLabelText('Ghi chú ngắn (tùy chọn)') as HTMLInputElement;
    chooseSelectOption('Trạng thái quan sát được', 'Hỏng / Bảo trì');
    fireEvent.change(noteInput, { target: { value: 'Broken socket on A1' } });
    expect(noteInput.value).toBe('Broken socket on A1');

    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={deskA2}
            roomCode="D9-306"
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
        </MotionShell>
      </I18nProvider>,
    );

    expect(await screen.findByText('D9-306 · A2')).toBeTruthy();
    expect(screen.queryByText('Đã ghi nhận báo cáo trạng thái bàn học.')).toBeNull();
    // Report drawer resets to collapsed on desk switch, and fields reset cleanly when expanded.
    expect(screen.queryByLabelText('Ghi chú ngắn (tùy chọn)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo tình trạng bàn' }));
    expect((screen.getByLabelText('Ghi chú ngắn (tùy chọn)') as HTMLInputElement).value).toBe('');
    expect(
      screen.getByRole('combobox', { name: 'Trạng thái quan sát được' }).textContent,
    ).toContain('Còn ổ trống');
  });

  it('M5_P2B Item #5: renders per-slot outlet breakdown, hardware summary, plugged-in badge, and center-desk no-ports fallback', async () => {
    const onJumpToLending = vi.fn();
    const heldDesk: DeskItem = {
      ...SAMPLE_DESK,
      status: 'IN_USE',
      freePorts: 1,
      ports: [
        { id: 1, portIndex: 1, outletType: 'TWO_PIN', status: 'IN_USE' },
        { id: 2, portIndex: 2, outletType: 'USB_C', status: 'IN_USE' },
        { id: 3, portIndex: 3, outletType: 'TWO_PIN', status: 'AVAILABLE' },
      ],
    };

    const { container, rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={heldDesk}
            roomCode="D9-306"
            activeUserDeskId={101}
            activeDeskPortCount={1}
            onClose={vi.fn()}
            onCheckIn={vi.fn().mockResolvedValue(undefined)}
            onLeaveDesk={vi.fn().mockResolvedValue(undefined)}
            onReport={vi.fn().mockResolvedValue(undefined)}
            onJumpToLending={onJumpToLending}
            isCheckingIn={false}
            isLeaving={false}
            isReporting={false}
            reportSuccess={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(screen.getByText('Chi tiết từng ổ cắm trên bàn')).toBeTruthy();
    expect(screen.getByText(/Cấu hình phần cứng: 2x 2 chấu.*1x USB-C PD/)).toBeTruthy();
    expect(screen.getByText(/Cổng 1/)).toBeTruthy();
    expect(screen.getByText(/Cổng 2/)).toBeTruthy();
    expect(screen.getByText(/Cổng 3/)).toBeTruthy();
    // Respects activeDeskPortCount=1 so only port 1 is labeled "Bạn đang cắm" while port 2 remains "Đang dùng"
    expect(screen.getAllByText('Bạn đang cắm')).toHaveLength(1);
    expect(screen.getAllByText('Đang dùng').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('.pl-ws-port-item svg[viewBox="0 0 20 20"]')).toHaveLength(3);

    // Center-zone desk with no ports shows clear guidance + jump-to-lending CTA
    const centerDesk: DeskItem = {
      id: 199,
      deskCode: 'B1',
      gridX: 2,
      gridY: 1,
      elevationLevel: 0,
      zone: 'CENTER_NO_OUTLET',
      hasOutlet: false,
      status: 'NO_OUTLET',
      totalPorts: 0,
      freePorts: 0,
      outletTypes: [],
      extensionCordRecommended: false,
      activeHolderMasked: null,
      lastVerifiedAt: null,
      ports: [],
    };

    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={centerDesk}
            roomCode="D9-306"
            activeUserDeskId={null}
            onClose={vi.fn()}
            onCheckIn={vi.fn().mockResolvedValue(undefined)}
            onLeaveDesk={vi.fn().mockResolvedValue(undefined)}
            onReport={vi.fn().mockResolvedValue(undefined)}
            onJumpToLending={onJumpToLending}
            isCheckingIn={false}
            isLeaving={false}
            isReporting={false}
            reportSuccess={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(
      await screen.findByText(/Bàn khu vực giữa không có ổ cắm cố định/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mượn pin 100W ngay' }));
    expect(onJumpToLending).toHaveBeenCalledTimes(1);
  });

  it('M5_P2B Item #6: shows switch notice and invokes onSwitchDesk when holding another desk', () => {
    const onCheckIn = vi.fn().mockResolvedValue(undefined);
    const onSwitchDesk = vi.fn().mockResolvedValue(undefined);
    const activeDesk: DeskSessionResponse = {
      sessionId: 77,
      deskId: 101,
      deskCode: 'A1',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T09:15:00Z',
    };
    const otherDesk: DeskItem = {
      ...SAMPLE_DESK,
      id: 102,
      deskCode: 'A2',
      freePorts: 2,
    };

    render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={otherDesk}
            roomCode="D9-306"
            activeUserDeskId={101}
            activeDesk={activeDesk}
            onClose={vi.fn()}
            onCheckIn={onCheckIn}
            onSwitchDesk={onSwitchDesk}
            onLeaveDesk={vi.fn().mockResolvedValue(undefined)}
            onReport={vi.fn().mockResolvedValue(undefined)}
            onJumpToLending={vi.fn()}
            isCheckingIn={false}
            isSwitchingDesk={false}
            isLeaving={false}
            isReporting={false}
            reportSuccess={false}
            rateLimitRemainingSeconds={0}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(
      screen.getByText(/Bạn đang ngồi tại A1 \(D9-306\)/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang bàn này' }));
    expect(onSwitchDesk).toHaveBeenCalledWith(102, 1);
    expect(onCheckIn).not.toHaveBeenCalled();
  });

  it('M5_P2B Item #2: renders unified PinnedActiveBar with both active desk and urgent <=5m 100W battery loan or hold', () => {
    const fakeNow = Date.parse('2026-12-01T09:56:00Z');
    const session: DeskSessionResponse = {
      sessionId: 55,
      deskId: 101,
      deskCode: 'A1',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T11:50:00Z',
    };
    const urgentLoan: LoanResponse = {
      loanId: 88,
      studentCode: '20225678',
      counterCode: 'D9-T1',
      batterySerial: 'PB100-D9-05',
      batteryChargePercent: 95,
      hasExtensionCord: false,
      status: 'ACTIVE',
      checkedOutAt: '2026-12-01T08:00:00Z',
      dueAt: '2026-12-01T10:00:00Z',
      extensionCount: 0,
      maxExtensions: 2,
    };
    const activeHold: HoldResponse = {
      holdId: 44,
      pickupCode: 'PL-4411',
      qrPayload: 'powerlink://hold/PL-4411/20225678',
      counterCode: 'TC-T1',
      status: 'HELD',
      needExtensionCord: false,
      heldAt: '2026-12-01T09:50:00Z',
      expiresAt: '2026-12-01T09:58:00Z',
    };
    const onJumpToLending = vi.fn();

    const { container, rerender } = render(
      <ClockProvider nowMs={() => fakeNow}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <PinnedActiveBar
              activeDesk={session}
              activeLoan={urgentLoan}
              tickNowMs={fakeNow}
              isLeaving={false}
              onLeaveDesk={vi.fn()}
              onJumpToDesk={vi.fn()}
              onJumpToLending={onJumpToLending}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(screen.getByText('Đang giữ bàn A1 · Phòng D9-306')).toBeTruthy();
    expect(screen.getByText('Đang mượn pin 100W (PB100-D9-05) · D9-T1')).toBeTruthy();
    expect(screen.getByText('Sắp hết hạn')).toBeTruthy();
    expect(screen.getByText(/00:04:00/)).toBeTruthy();
    expect(container.querySelector('.pl-ws-pinned-bar.has-urgent')).not.toBeNull();
    expect(container.querySelector('[data-lending-urgency="expiring-soon"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Xem pin 100W' }));
    expect(onJumpToLending).toHaveBeenCalledWith('D9-T1');

    // Hold-only state without active desk at 02:00 remaining (> 60s) is normal, then urgent at 00:45 (< 60s)
    rerender(
      <ClockProvider nowMs={() => fakeNow}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <PinnedActiveBar
              activeDesk={null}
              activeHold={activeHold}
              activeLoan={null}
              tickNowMs={fakeNow}
              isLeaving={false}
              onLeaveDesk={vi.fn()}
              onJumpToDesk={vi.fn()}
              onJumpToLending={onJumpToLending}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(screen.queryByText('Đang giữ bàn A1 · Phòng D9-306')).toBeNull();
    expect(screen.getByText('Đang giữ pin 5 phút (PL-4411) · TC-T1')).toBeTruthy();
    expect(screen.getByText(/02:00/)).toBeTruthy();
    expect(container.querySelector('[data-lending-urgency="normal"]')).not.toBeNull();
    expect(screen.queryByText('Sắp hết hạn')).toBeNull();

    const urgentHoldNow = Date.parse('2026-12-01T09:57:15Z');
    rerender(
      <ClockProvider nowMs={() => urgentHoldNow}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <PinnedActiveBar
              activeDesk={null}
              activeHold={activeHold}
              activeLoan={null}
              tickNowMs={urgentHoldNow}
              isLeaving={false}
              onLeaveDesk={vi.fn()}
              onJumpToDesk={vi.fn()}
              onJumpToLending={onJumpToLending}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(screen.getByText(/00:45/)).toBeTruthy();
    expect(container.querySelector('[data-lending-urgency="hold-urgent"]')).not.toBeNull();
    expect(screen.getByText('Sắp hết hạn')).toBeTruthy();
  });

  it('M6 Findings #2 & #3: renders mobile concise PinnedActiveBar summary without opacity:0 and DeskInspectorDrawer backdrop without breaking Close button queries', () => {
    const fakeNow = Date.parse('2026-12-01T08:00:00Z');
    const session: DeskSessionResponse = {
      sessionId: 55,
      deskId: 101,
      deskCode: 'A2',
      roomCode: 'D9-306',
      status: 'ACTIVE',
      checkedInAt: '2026-12-01T08:00:00Z',
      autoResetAt: '2026-12-01T09:15:00Z',
    };

    const pinned = render(
      <ClockProvider nowMs={() => fakeNow}>
        <I18nProvider initialLanguage="vi">
          <MotionShell>
            <PinnedActiveBar
              activeDesk={session}
              tickNowMs={fakeNow}
              isLeaving={false}
              onLeaveDesk={vi.fn()}
              onJumpToDesk={vi.fn()}
            />
          </MotionShell>
        </I18nProvider>
      </ClockProvider>,
    );

    const aside = pinned.container.querySelector('.pl-ws-pinned-bar') as HTMLElement;
    expect(aside).not.toBeNull();
    expect(aside.style.opacity).not.toBe('0');
    expect(screen.getByText('Bàn A2 · D9-306')).toBeTruthy();
    expect(screen.getByText('Còn 01:15:00')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'D9-306' })).toBeTruthy();

    const onClose = vi.fn();
    const drawer = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={SAMPLE_DESK}
            roomCode="D9-306"
            activeUserDeskId={null}
            onClose={onClose}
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
        </MotionShell>
      </I18nProvider>,
    );

    // Close button query by name remains unambiguous (exactly 1 match) while backdrop closes drawer
    expect(screen.getAllByRole('button', { name: 'Đóng' })).toHaveLength(1);
    const backdrop = drawer.container.querySelector('.pl-ws-inspector-backdrop') as HTMLButtonElement;
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('T5: Escape closes DeskInspectorDrawer without triggering SpatialStage onBackToBuilding when focus is inside stage', () => {
    const onClose = vi.fn();
    const onBackToBuilding = vi.fn();

    const { container, rerender } = render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <SpatialStage
            level="room"
            viewMode="2d"
            onViewModeChange={vi.fn()}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D9"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={null}
            desks={[SAMPLE_DESK]}
            selectedDeskId={SAMPLE_DESK.id}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            onBackToCampus={vi.fn()}
            onBackToBuilding={onBackToBuilding}
            onJumpToNearestActive={vi.fn()}
            isInspectorOpen
          />
          <DeskInspectorDrawer
            desk={SAMPLE_DESK}
            roomCode="D9-306"
            activeUserDeskId={null}
            onClose={onClose}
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
        </MotionShell>
      </I18nProvider>,
    );

    const stageSection = container.querySelector('.pl-spatial-stage') as HTMLElement;
    expect(stageSection).not.toBeNull();
    fireEvent.keyDown(stageSection, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onBackToBuilding).not.toHaveBeenCalled();

    rerender(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <SpatialStage
            level="room"
            viewMode="2d"
            onViewModeChange={vi.fn()}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D9"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={null}
            desks={[SAMPLE_DESK]}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            onBackToCampus={vi.fn()}
            onBackToBuilding={onBackToBuilding}
            onJumpToNearestActive={vi.fn()}
            isInspectorOpen={false}
          />
        </MotionShell>
      </I18nProvider>,
    );

    fireEvent.keyDown(stageSection, { key: 'Escape' });
    expect(onBackToBuilding).toHaveBeenCalledTimes(1);
  });

  it('M3b: renders responsive Icon-Only mobile / Icon+Text desktop buttons with aria-label and SVG icons in OutletFilterBar and PinnedActiveBar', () => {
    const onClearFilters = vi.fn();
    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <OutletFilterBar
            filters={{
              buildingCode: 'D9',
              onlyAvailable: true,
              minFreePorts: 2,
              outletType: '',
              searchQuery: 'D9-306',
            }}
            searchInput="D9-306"
            onSearchInputChange={vi.fn()}
            onFiltersChange={vi.fn()}
            onSearchSubmit={vi.fn()}
            onClearFilters={onClearFilters}
          />
        </MotionShell>
      </I18nProvider>,
    );

    const searchBtn = screen.getByRole('button', { name: 'Tìm kiếm' });
    expect(searchBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(searchBtn.getAttribute('aria-label')).toBe('Tìm kiếm');
    expect(searchBtn.getAttribute('title')).toBe('Tìm kiếm');
    expect(searchBtn.querySelector('svg')).not.toBeNull();
    expect(searchBtn.querySelector('.pl-btn-label-desktop')?.textContent).toBe('Tìm kiếm');

    const filterBtn = screen.getByRole('button', { name: 'Bộ lọc (3)' });
    expect(filterBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(filterBtn.querySelector('svg')).not.toBeNull();
    const badge = filterBtn.querySelector('.pl-ws-filter-badge');
    expect(badge?.getAttribute('data-count')).toBe('3');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(badge?.textContent).toBe('');

    const clearBtn = screen.getByRole('button', { name: 'Xóa lọc' });
    expect(clearBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(clearBtn.querySelector('svg')).not.toBeNull();
    expect(clearBtn.querySelector('.pl-btn-label-desktop')?.textContent).toBe('Xóa lọc');
    fireEvent.click(clearBtn);
    expect(onClearFilters).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider key="pinned-en" initialLanguage="en">
        <MotionShell>
          <PinnedActiveBar
            activeDesk={null}
            activeHold={{
              holdId: 10,
              pickupCode: 'PL-1010',
              qrPayload: 'powerlink://hold/PL-1010/20225678',
              counterCode: 'D9-T1',
              status: 'HELD',
              needExtensionCord: false,
              heldAt: '2026-12-01T08:00:00Z',
              expiresAt: '2026-12-01T08:05:00Z',
            }}
            tickNowMs={Date.parse('2026-12-01T08:01:00Z')}
            isLeaving={false}
            onLeaveDesk={vi.fn()}
            onJumpToDesk={vi.fn()}
            onJumpToLending={vi.fn()}
          />
        </MotionShell>
      </I18nProvider>,
    );

    const jumpLendingBtn = screen.getByRole('button', { name: 'Open 100W' });
    expect(jumpLendingBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(jumpLendingBtn.getAttribute('title')).toBe('Open 100W');
    expect(jumpLendingBtn.querySelector('svg')).not.toBeNull();
    expect(jumpLendingBtn.querySelector('.pl-btn-label-desktop')?.textContent).toBe('Open 100W');
  });

  it('ignores Escape in DeskInspectorDrawer while .pl-ai-drawer is open and closes when absent', () => {
    const onClose = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <div>
            <aside className="pl-ai-drawer" aria-label="AI" />
            <DeskInspectorDrawer
              desk={SAMPLE_DESK}
              roomCode="D9-306"
              activeUserDeskId={null}
              onClose={onClose}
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
          </div>
        </MotionShell>
      </I18nProvider>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <div>
            <DeskInspectorDrawer
              desk={SAMPLE_DESK}
              roomCode="D9-306"
              activeUserDeskId={null}
              onClose={onClose}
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
          </div>
        </MotionShell>
      </I18nProvider>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('R14 fail-first (B3): disables DeskInspectorDrawer check-in and displays localized reason when outside shift check-in windows', () => {
    const closedShifts: CurrentShiftsResponse = {
      ...SAMPLE_SHIFTS,
      checkInOpen: false,
      activeCheckInShiftCode: null,
    };

    render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <DeskInspectorDrawer
            desk={SAMPLE_DESK}
            roomCode="D9-306"
            activeUserDeskId={null}
            shiftsData={closedShifts}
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
        </MotionShell>
      </I18nProvider>,
    );

    const checkInBtn = screen.getByRole('button', { name: 'Check in to this desk' }) as HTMLButtonElement;
    expect(checkInBtn.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toMatch(/outside|shift window|06:45|21:30/i);
  });

  it('U4: Escape while <Select> inside DeskInspectorDrawer is open closes only the Select without closing drawer', () => {
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <MotionShell>
          <DeskInspectorDrawer
            desk={SAMPLE_DESK}
            roomCode="D9-306"
            activeUserDeskId={null}
            onClose={onClose}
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
        </MotionShell>
      </I18nProvider>,
    );

    const portSelect = screen.getByRole('combobox', { name: 'Số cổng cần dùng' });
    fireEvent.click(portSelect);
    expect(document.body.querySelector('[data-pl-select-open="true"]')).not.toBeNull();

    // First Escape closes the open Select listbox without dismissing DeskInspectorDrawer
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.body.querySelector('[data-pl-select-open="true"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Second Escape closes the drawer now that Select is closed
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('R23 P1 fail-first: ShiftStatusBar deduplicates shift time window in pill and Select options across vi/en/ja while keeping BETWEEN_SHIFTS and SELF_STUDY windows', () => {
    const ca4Shifts: CurrentShiftsResponse = {
      currentShift: {
        id: 4,
        code: 'CA_4',
        nameVi: 'Ca 4',
        nameEn: 'Shift 4',
        nameJa: '4限',
        startTime: '15:05',
        endTime: '17:35',
        active: true,
      },
      allShifts: [
        ...SAMPLE_SHIFTS.allShifts,
        {
          id: 4,
          code: 'CA_4',
          nameVi: 'Ca 4',
          nameEn: 'Shift 4',
          nameJa: '4限',
          startTime: '15:05',
          endTime: '17:35',
          active: true,
        },
        {
          id: 5,
          code: 'SELF_STUDY',
          nameVi: 'Giờ tự học',
          nameEn: 'Self-Study',
          nameJa: '自習時間帯',
          startTime: '17:45',
          endTime: '21:30',
          active: false,
        },
      ],
    };

    for (const lang of ['vi', 'en', 'ja'] as const) {
      const { container, unmount } = render(
        <I18nProvider initialLanguage={lang}>
          <ShiftStatusBar
            shiftsData={ca4Shifts}
            selectedShiftCode=""
            previewNextShift={false}
            onSelectShift={vi.fn()}
          />
        </I18nProvider>,
      );

      const pill = container.querySelector('.pl-ws-shift-badges .pl-chip');
      expect(pill).not.toBeNull();
      const pillText = pill?.textContent ?? '';
      // startTime (15:05) must appear exactly once, never duplicated
      expect(pillText.match(/15:05/g) ?? []).toHaveLength(1);
      expect(container.querySelector('.pl-ws-shift-window')).toBeNull();

      const select = screen.getByRole('combobox');
      fireEvent.click(select);
      const listbox = document.body.querySelector('[role="listbox"]') as HTMLElement;
      const optionTexts = within(listbox)
        .getAllByRole('option')
        .map((o) => o.textContent ?? '');
      const ca4Option = optionTexts.find((text) => text.includes('15:05'));
      expect(ca4Option).toBeTruthy();
      expect(ca4Option!.match(/15:05/g) ?? []).toHaveLength(1);

      const selfStudyOption = optionTexts.find((text) => text.includes('17:45'));
      expect(selfStudyOption).toBeTruthy();
      expect(selfStudyOption!).toContain('21:30');

      unmount();
    }

    // BETWEEN_SHIFTS must preserve the time window inside .pl-ws-shift-window
    const betweenView = render(
      <I18nProvider initialLanguage="ja">
        <ShiftStatusBar
          shiftsData={SAMPLE_SHIFTS}
          selectedShiftCode=""
          previewNextShift
          onSelectShift={vi.fn()}
        />
      </I18nProvider>,
    );
    const betweenChip = betweenView.container.querySelector('.pl-ws-shift-badges .pl-chip');
    expect(betweenChip).not.toBeNull();
    // Single text container span inside .pl-chip prevents flex two-column split at 375px
    const directChildSpans = betweenView.container.querySelectorAll('.pl-ws-shift-badges .pl-chip > span');
    expect(directChildSpans).toHaveLength(1);
    const windowEl = betweenView.container.querySelector('.pl-ws-shift-window');
    expect(windowEl).not.toBeNull();
    expect(directChildSpans[0]!.contains(windowEl)).toBe(true);
    expect(windowEl?.textContent).toContain('09:15');
    expect(windowEl?.textContent).toContain('09:20');
    betweenView.unmount();
  });

  it('R27b T3: renders trilingual DataSourceNote in DeskInspectorDrawer view-only room inspector without URLs or emoji', () => {
    const expectedByLang = {
      vi: {
        officeSummary: 'Nguồn: Tài liệu công khai HUST (2024–2026)',
        hallSummary: 'Nguồn: Tài liệu công khai HUST (2019), sức chứa ước tính',
        s1Detail: 'Bảng kiểm kê phòng học & giảng đường HUST',
      },
      en: {
        officeSummary: 'Source: HUST public documents (2024–2026)',
        hallSummary: 'Source: HUST public documents (2019), capacity estimated',
        s1Detail: 'HUST Official Classroom & Lecture Hall Inventory',
      },
      ja: {
        officeSummary: '出典: HUST公開資料 (2024–2026)',
        hallSummary: '出典: HUST公開資料 (2019)・収容人数は推定',
        s1Detail: 'HUST 教室・講義室公式集計表',
      },
    } as const;

    for (const lang of ['vi', 'en', 'ja'] as const) {
      const expected = expectedByLang[lang];
      const { container, rerender, unmount } = render(
        <I18nProvider initialLanguage={lang}>
          <MotionShell>
            <DeskInspectorDrawer
              desk={null}
              roomCode="C7-E605"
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
              viewOnlyRoom={{
                code: 'C7-E605',
                nameVi: 'Phòng C7-E605 (Văn phòng Trường SEEE)',
                nameEn: 'Room C7-E605 (SEEE School Office)',
                nameJa: 'C7-E605電気電子学部(SEEE)事務室',
                buildingCode: 'C7',
                floorNumber: 6,
                roomProfile: 'OFFICE_LAB',
                capacitySeats: null,
                layoutWidth: 2,
                layoutHeight: 3,
                noiseLevel: 'QUIET',
                hasNearWindow: true,
                viewOnly: true,
                sourceRef: 'S6,S9',
              }}
              nearestActiveBuildingCode="TQB"
              nearestActiveDistanceMeters={158}
              onJumpToNearestPowerLink={vi.fn()}
            />
          </MotionShell>
        </I18nProvider>,
      );

      const inspector = screen.getByTestId('viewonly-room-inspector');
      expect(within(inspector).getByTestId('viewonly-room-source-summary').textContent).toBe(
        expected.officeSummary,
      );
      expect(container.querySelectorAll('a')).toHaveLength(0);
      expect(container.textContent).not.toMatch(/https?:\/\//i);
      expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);

      rerender(
        <I18nProvider initialLanguage={lang}>
          <MotionShell>
            <DeskInspectorDrawer
              desk={null}
              roomCode="C1-302"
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
              viewOnlyRoom={{
                code: 'C1-302',
                nameVi: 'Giảng đường C1-302',
                nameEn: 'Hall C1-302',
                nameJa: 'C1-302講義室',
                buildingCode: 'C1',
                floorNumber: 3,
                roomProfile: 'LECTURE_TIERED',
                capacitySeats: 225,
                layoutWidth: 4,
                layoutHeight: 7,
                noiseLevel: 'MODERATE',
                hasNearWindow: true,
                viewOnly: true,
                sourceRef: 'S1',
              }}
              nearestActiveBuildingCode="D9"
              nearestActiveDistanceMeters={310}
              onJumpToNearestPowerLink={vi.fn()}
            />
          </MotionShell>
        </I18nProvider>,
      );

      const updatedInspector = screen.getByTestId('viewonly-room-inspector');
      expect(within(updatedInspector).getByTestId('viewonly-room-source-summary').textContent).toBe(
        expected.hallSummary,
      );
      fireEvent.click(within(updatedInspector).getByTestId('viewonly-room-source-toggle'));
      expect(
        within(updatedInspector).getByTestId('viewonly-room-source-details').textContent,
      ).toContain(expected.s1Detail);
      unmount();
    }
  });
});
