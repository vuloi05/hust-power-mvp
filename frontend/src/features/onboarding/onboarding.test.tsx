import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionShell } from '../../components/Layout';
import { I18nProvider } from '../../i18n';
import { HUST_DEFAULT_BUILDINGS, SpatialStage, type DeskItem } from '../spatial';
import {
  MapLegend4Channel,
  OnboardingGuide,
  readOnboardingDismissed,
  writeOnboardingDismissed,
} from './index';

const SAMPLE_DESK: DeskItem = {
  id: 101,
  deskCode: 'A1',
  gridX: 1,
  gridY: 1,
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
    { id: 1, portIndex: 1, outletType: 'TWO_PIN', status: 'AVAILABLE' },
    { id: 2, portIndex: 2, outletType: 'USB_C', status: 'AVAILABLE' },
  ],
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('Onboarding & 4-Channel Map Legend', () => {
  it('renders all 5 color-blind-safe statuses in MapLegend4Channel and closes modal on Escape', () => {
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="vi">
        <MapLegend4Channel variant="modal" isOpen onClose={onClose} />
      </I18nProvider>,
    );

    expect(screen.getByText('Còn ổ trống')).toBeTruthy();
    expect(screen.getByText('Đang dùng')).toBeTruthy();
    expect(screen.getByText('Không có ổ')).toBeTruthy();
    expect(screen.getByText('Hỏng / Bảo trì')).toBeTruthy();
    expect(screen.getByText('Pin 100W sẵn sàng')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('walks through all 3 onboarding steps and persists dismissal safely', () => {
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <OnboardingGuide
            isOpen
            onClose={(markDismissed) => {
              writeOnboardingDismissed(markDismissed);
              onClose(markDismissed);
            }}
          />
        </MotionShell>
      </I18nProvider>,
    );

    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Got it/i }));
    expect(onClose).toHaveBeenCalledWith(true);
    expect(readOnboardingDismissed()).toBe(true);
  });

  it('handles localStorage failures safely without throwing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });

    expect(readOnboardingDismissed()).toBe(false);
    expect(() => writeOnboardingDismissed(true)).not.toThrow();
  });

  it('T5-07: OnboardingGuide traps Tab/Shift+Tab and stops Escape from triggering SpatialStage onBackToBuilding', () => {
    const onClose = vi.fn();
    const onBackToBuilding = vi.fn();

    const { container } = render(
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
          <OnboardingGuide isOpen onClose={onClose} />
        </MotionShell>
      </I18nProvider>,
    );

    const modalCard = document.querySelector('.pl-ws-modal-card') as HTMLElement;
    expect(modalCard).not.toBeNull();
    const focusables = Array.from(modalCard.querySelectorAll<HTMLElement>('button:not([disabled])'));
    expect(focusables.length).toBeGreaterThanOrEqual(2);
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;

    last.focus();
    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(forwardTab);
    });
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(backwardTab);
    });
    expect(backwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    const deskButton = container.querySelector('[data-desk-code="A1"]') as HTMLElement | null;
    deskButton?.focus();
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      (deskButton ?? window).dispatchEvent(escEvent);
    });
    expect(escEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onBackToBuilding).not.toHaveBeenCalled();
  });

  it('T5-07: MapLegend4Channel modal traps Tab/Shift+Tab and stops Escape from triggering SpatialStage onBackToBuilding', () => {
    const onClose = vi.fn();
    const onBackToBuilding = vi.fn();

    const { container } = render(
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
          <MapLegend4Channel variant="modal" isOpen onClose={onClose} />
        </MotionShell>
      </I18nProvider>,
    );

    const modalCard = document.querySelector('.pl-ws-modal-card') as HTMLElement;
    expect(modalCard).not.toBeNull();
    const closeBtn = modalCard.querySelector('button:not([disabled])') as HTMLElement;
    expect(closeBtn).not.toBeNull();
    expect(document.activeElement).toBe(closeBtn);

    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(forwardTab);
    });
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    const backwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(backwardTab);
    });
    expect(backwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    const deskButton = container.querySelector('[data-desk-code="A1"]') as HTMLElement | null;
    deskButton?.focus();
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      (deskButton ?? window).dispatchEvent(escEvent);
    });
    expect(escEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onBackToBuilding).not.toHaveBeenCalled();
  });

  it('M4 Bug 2: OnboardingGuide and MapLegend4Channel portal to document.body with a single Close button and presentation backdrop dismiss', () => {
    const onCloseGuide = vi.fn();
    const guideRender = render(
      <I18nProvider initialLanguage="en">
        <MotionShell>
          <OnboardingGuide isOpen onClose={onCloseGuide} />
        </MotionShell>
      </I18nProvider>,
    );

    const guideDialog = screen.getByRole('dialog');
    expect(guideDialog.parentElement).toBe(document.body);
    expect(guideRender.container.querySelector('.pl-ws-modal-backdrop')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    const guideBackdrop = document.querySelector('.pl-ws-backdrop-dismiss') as HTMLElement;
    expect(guideBackdrop.tagName).toBe('DIV');
    expect(guideBackdrop.getAttribute('role')).toBe('presentation');
    fireEvent.click(guideBackdrop);
    expect(onCloseGuide).toHaveBeenCalledWith(true);

    guideRender.unmount();

    const onCloseLegend = vi.fn();
    const legendRender = render(
      <I18nProvider initialLanguage="en">
        <MapLegend4Channel variant="modal" isOpen onClose={onCloseLegend} />
      </I18nProvider>,
    );

    const legendDialog = screen.getByRole('dialog');
    expect(legendDialog.parentElement).toBe(document.body);
    expect(legendRender.container.querySelector('.pl-ws-modal-backdrop')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    const legendBackdrop = document.querySelector('.pl-ws-backdrop-dismiss') as HTMLElement;
    expect(legendBackdrop.tagName).toBe('DIV');
    expect(legendBackdrop.getAttribute('role')).toBe('presentation');
    fireEvent.click(legendBackdrop);
    expect(onCloseLegend).toHaveBeenCalledTimes(1);
  });
});
