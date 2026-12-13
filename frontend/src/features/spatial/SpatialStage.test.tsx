import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionShell } from '../../components/Layout/MotionShell';
import { I18nProvider, type LanguageCode } from '../../i18n';
import type { SpatialCanvas3DProps } from './SpatialCanvas3D';
import { SpatialStage } from './SpatialStage';
import type { CampusLandmarkGuidance, SpatialStageProps } from './contracts';
import { HUST_DEFAULT_BUILDINGS, findNearestPowerLinkBuilding } from './hustCampusLayout';
import { getCameraPreset } from './spatialCamera';
import * as webglSupport from './webglSupport';

const mockCanvasState = vi.hoisted(() => ({
  shouldThrow: false,
  lastProps: null as SpatialCanvas3DProps | null,
}));

vi.mock('./SpatialCanvas3D', () => ({
  default: (props: SpatialCanvas3DProps) => {
    mockCanvasState.lastProps = props;
    if (mockCanvasState.shouldThrow) {
      throw new Error('Mock WebGL renderer error');
    }
    return (
      <div
        data-testid="mock-canvas-3d"
        data-level={props.level}
        data-reduced-motion={String(props.reducedMotion)}
      >
        <button
          type="button"
          data-testid="trigger-context-lost"
          onClick={props.onWebGLContextLost}
        >
          Trigger Context Lost
        </button>
        <button
          type="button"
          data-testid="trigger-context-restored"
          onClick={props.onWebGLContextRestored}
        >
          Trigger Context Restored
        </button>
        <button
          type="button"
          data-testid="trigger-render-stall"
          onClick={props.onRenderStall}
        >
          Trigger Render Stall
        </button>
      </div>
    );
  },
}));

beforeEach(() => {
  mockCanvasState.shouldThrow = false;
  mockCanvasState.lastProps = null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'matchMedia');
});

function createBaseProps(overrides: Partial<SpatialStageProps> = {}): SpatialStageProps {
  return {
    level: 'campus',
    viewMode: '2d',
    onViewModeChange: vi.fn(),
    buildings: HUST_DEFAULT_BUILDINGS,
    selectedBuildingCode: null,
    onSelectBuilding: vi.fn(),
    selectedFloorNumber: 3,
    onSelectFloor: vi.fn(),
    buildingRooms: [],
    buildingCounters: [],
    selectedRoom: null,
    desks: [],
    selectedDeskId: null,
    activeUserDeskId: null,
    onSelectRoom: vi.fn(),
    onSelectDesk: vi.fn(),
    onBackToCampus: vi.fn(),
    onBackToBuilding: vi.fn(),
    onJumpToNearestActive: vi.fn(),
    contextualLandmark: null,
    isLoading: false,
    isCollapsedMobile: false,
    ...overrides,
  };
}

function renderStage(
  overrides: Partial<SpatialStageProps> = {},
  language: LanguageCode = 'vi',
) {
  const props = createBaseProps(overrides);
  const result = render(
    <StrictMode>
      <MotionShell>
        <I18nProvider initialLanguage={language}>
          <SpatialStage {...props} />
        </I18nProvider>
      </MotionShell>
    </StrictMode>,
  );
  return { ...result, props };
}

describe('SpatialStage', () => {
  it('auto-falls back to 2D Blueprint when WebGL is unavailable and notifies parent', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });

    const onViewModeChange = vi.fn();
    const { container } = renderStage({ viewMode: '3d', onViewModeChange });

    expect(container.querySelector('[data-spatial-mode="2d"]')).not.toBeNull();
    expect(screen.getByRole('status').textContent).toContain('WebGL');
    expect(onViewModeChange).toHaveBeenCalledWith('2d', 'webgl-unavailable');

    const btn3d = screen.getByRole('button', { name: 'Mô hình 3D' }) as HTMLButtonElement;
    expect(btn3d.disabled).toBe(true);
  });

  it('catches 3D canvas render exceptions in ErrorBoundary and displays fallback notice', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    mockCanvasState.shouldThrow = true;

    const onViewModeChange = vi.fn();
    const { container } = renderStage({ viewMode: '3d', onViewModeChange });

    await waitFor(
      () => {
        expect(container.querySelector('[data-spatial-mode="2d"]')).not.toBeNull();
        expect(screen.getByRole('status').textContent).toContain('Bản vẽ 2D');
      },
      { timeout: 3000 },
    );
    expect(onViewModeChange).toHaveBeenCalledWith('2d', 'webgl-error');
    consoleErrorSpy.mockRestore();
  });

  it('switches to fallback on webglcontextlost and restores 3D capability on webglcontextrestored', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const onViewModeChange = vi.fn();
    const { container, rerender } = renderStage({ viewMode: '3d', onViewModeChange });

    const lostBtn = await screen.findByTestId('trigger-context-lost');
    fireEvent.click(lostBtn);

    expect(container.querySelector('[data-spatial-mode="2d"]')).not.toBeNull();
    expect(onViewModeChange).toHaveBeenCalledWith('2d', 'webgl-context-lost');
    expect(screen.getByRole('status').textContent).toContain('Bản vẽ 2D');

    // Simulate parent honoring onViewModeChange('2d', 'webgl-context-lost')
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage {...createBaseProps({ viewMode: '2d', onViewModeChange })} />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    const btn3dDisabled = screen.getByRole('button', { name: 'Mô hình 3D' }) as HTMLButtonElement;
    expect(btn3dDisabled.disabled).toBe(true);

    // Restore WebGL context and re-enable 3D switcher
    mockCanvasState.lastProps?.onWebGLContextRestored();
    await waitFor(() => {
      const btn3dEnabled = screen.getByRole('button', { name: 'Mô hình 3D' }) as HTMLButtonElement;
      expect(btn3dEnabled.disabled).toBe(false);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mô hình 3D' }));
    expect(onViewModeChange).toHaveBeenCalledWith('3d', 'user-selected');
  });

  it('clears transient WebGL context-lost notice and re-enables 3D button when user explicitly switches to 2D', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const onViewModeChange = vi.fn();
    const { rerender } = renderStage({ viewMode: '3d', onViewModeChange });

    const lostBtn = await screen.findByTestId('trigger-context-lost');
    fireEvent.click(lostBtn);
    expect(screen.getByRole('status').textContent).toContain('Bản vẽ 2D');

    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage {...createBaseProps({ viewMode: '2d', onViewModeChange })} />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    const btn2d = screen.getByRole('button', { name: 'Bản vẽ 2D' });
    fireEvent.click(btn2d);

    expect(onViewModeChange).toHaveBeenCalledWith('2d', 'user-selected');
    expect(screen.queryByRole('status')).toBeNull();
    const btn3d = screen.getByRole('button', { name: 'Mô hình 3D' }) as HTMLButtonElement;
    expect(btn3d.disabled).toBe(false);
  });

  it('honors prefers-reduced-motion across stage notice and 3D scene props', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    const { container } = renderStage({ viewMode: '3d' }, 'en');

    const canvas3d = await screen.findByTestId('mock-canvas-3d');
    expect(canvas3d.getAttribute('data-reduced-motion')).toBe('true');
    expect(container.querySelector('[data-reduced-motion="true"]')).not.toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Reduced Motion');
  });

  it('renders contextual landmark guidance card with normalized query banner and 1-tap nearest jump', () => {
    const c7 = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'C7')!;
    const nearest = findNearestPowerLinkBuilding('C7')!;
    const contextualLandmark: CampusLandmarkGuidance = {
      building: c7,
      nearestActiveBuildingCode: nearest.building.code,
      distanceMeters: nearest.distanceMeters,
      walkMinutes: nearest.walkMinutes,
      matchedRoomCode: 'C7-E301',
    };

    const onJumpToNearestActive = vi.fn();
    renderStage({ contextualLandmark, onJumpToNearestActive }, 'vi');

    expect(screen.getByText(/Tòa nhà này chưa có ổ cắm PowerLink/)).toBeTruthy();
    expect(screen.getByText(/Tòa nhà 9 tầng nổi kèm tầng hầm/)).toBeTruthy();
    const banner = screen.getByText(/Mã phòng đã nhận diện: C7-E301/);
    expect(banner.textContent).toBe('Mã phòng đã nhận diện: C7-E301');

    fireEvent.click(
      screen.getByRole('button', {
        name: new RegExp(`Đi tới tòa ${nearest.building.code} gần nhất`),
      }),
    );
    expect(onJumpToNearestActive).toHaveBeenCalledWith(nearest.building.code);
  });

  it('R27 T1: renders synchronized side room list at floor level with bidirectional hover/focus sync and aria-live announcements', () => {
    const d9FloorRooms = [
      {
        room: {
          code: 'D9-306',
          nameVi: 'Giảng đường D9-306',
          nameEn: 'Lecture Hall D9-306',
          nameJa: 'D9-306講義室',
          buildingCode: 'D9',
          floorNumber: 3,
          roomProfile: 'LECTURE_TIERED' as const,
          capacitySeats: null,
          layoutWidth: 4,
          layoutHeight: 6,
          noiseLevel: 'MODERATE' as const,
          hasNearWindow: true,
        },
        desks: [],
        nearbyAvailableRooms: [],
      },
      {
        room: {
          code: 'D9-307',
          nameVi: 'Phòng học D9-307',
          nameEn: 'Classroom D9-307',
          nameJa: 'D9-307教室',
          buildingCode: 'D9',
          floorNumber: 3,
          roomProfile: 'CLASSROOM_COMPACT' as const,
          capacitySeats: 60,
          layoutWidth: 4,
          layoutHeight: 5,
          noiseLevel: 'QUIET' as const,
          hasNearWindow: false,
        },
        desks: [],
        nearbyAvailableRooms: [],
      },
    ];
    const onSelectRoom = vi.fn();
    renderStage(
      {
        level: 'floor',
        selectedBuildingCode: 'D9',
        selectedFloorNumber: 3,
        floorMapRooms: d9FloorRooms,
        onSelectRoom,
      },
      'vi',
    );

    const sideList = screen.getByTestId('floor-side-room-list');
    expect(sideList).toBeTruthy();
    const listRow = screen.getByTestId('floor-list-room-D9-306');
    const bayBtn = screen.getByTestId('floor-room-D9-306');

    fireEvent.mouseEnter(listRow);
    expect(listRow.getAttribute('data-highlighted')).toBe('true');
    expect(bayBtn.getAttribute('data-highlighted')).toBe('true');

    fireEvent.mouseLeave(listRow);
    fireEvent.focus(bayBtn);
    expect(listRow.getAttribute('data-highlighted')).toBe('true');

    fireEvent.click(listRow);
    expect(onSelectRoom).toHaveBeenCalledWith('D9-306');

    const liveRegion = screen.getByTestId('spatial-live-region');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('D9');
    expect(liveRegion.textContent).toContain('3');
  });

  it('R27 T1: renders localized in-stage recovery states for invalid building, out-of-range floor, and invalid room', () => {
    const onBackToCampus = vi.fn();
    const onBackToBuilding = vi.fn();
    const onSelectFloor = vi.fn();

    const badBldg = renderStage(
      {
        level: 'building',
        stageError: { kind: 'building-not-found', buildingCode: 'Z99' },
        onBackToCampus,
      },
      'en',
    );
    expect(screen.getByTestId('stage-error-building-not-found')).toBeTruthy();
    const backCampusButtons = screen.getAllByRole('button', { name: 'Back to campus' });
    fireEvent.click(backCampusButtons[backCampusButtons.length - 1]!);
    expect(onBackToCampus).toHaveBeenCalledTimes(1);
    badBldg.unmount();

    const badFloor = renderStage(
      {
        level: 'floor',
        selectedBuildingCode: 'D6',
        stageError: {
          kind: 'floor-out-of-range',
          buildingCode: 'D6',
          floorNumber: 9,
          rawFloorInput: '9',
          maxFloors: 4,
        },
        onSelectFloor,
        onBackToBuilding,
      },
      'en',
    );
    expect(screen.getByTestId('stage-error-floor-out-of-range')).toBeTruthy();
    expect(screen.getByText(/Valid floors for this building are 1 through 4/)).toBeTruthy();
    fireEvent.click(
      within(screen.getByTestId('stage-error-floor-out-of-range')).getByRole('button', {
        name: 'Floor 4',
      }),
    );
    expect(onSelectFloor).toHaveBeenCalledWith(4);
    badFloor.unmount();

    renderStage(
      {
        level: 'room',
        selectedBuildingCode: 'D9',
        stageError: { kind: 'room-not-found', buildingCode: 'D9', roomCode: 'D9-999' },
        onBackToBuilding,
      },
      'ja',
    );
    expect(screen.getByTestId('stage-error-room-not-found')).toBeTruthy();
    fireEvent.click(
      within(screen.getByTestId('stage-error-room-not-found')).getByRole('button', {
        name: '建物ビューへ戻る',
      }),
    );
    expect(onBackToBuilding).toHaveBeenCalledTimes(1);
  });

  it('R27 T1: disables floor entrance transition immediately under prefers-reduced-motion', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    const { container } = renderStage(
      {
        level: 'floor',
        selectedBuildingCode: 'D9',
        selectedFloorNumber: 3,
      },
      'vi',
    );
    const stageEl = container.querySelector('.pl-spatial-stage');
    expect(stageEl?.getAttribute('data-reduced-motion')).toBe('true');
    expect(stageEl?.getAttribute('data-floor-transition')).toBe('idle');
  });

  it('resets ErrorBoundary via retrySeq when retrying 3D even if parent keeps viewMode="3d"', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    mockCanvasState.shouldThrow = true;

    const onViewModeChange = vi.fn();
    renderStage({ viewMode: '3d', onViewModeChange }, 'vi');

    const retryBtn = await screen.findByRole('button', { name: 'Thử lại chế độ 3D' });
    expect(retryBtn).toBeTruthy();

    // Parent keeps viewMode='3d' without switching; retry must still reset ErrorBoundary via retrySeq
    mockCanvasState.shouldThrow = false;
    fireEvent.click(retryBtn);

    const recoveredCanvas = await screen.findByTestId('mock-canvas-3d');
    expect(recoveredCanvas).toBeTruthy();
    expect(onViewModeChange).toHaveBeenCalledWith('3d', 'user-selected');
    consoleErrorSpy.mockRestore();
  });

  it('supports mobile collapse, breadcrumbs, Escape key navigation, and trilingual vi/en/ja copy', () => {
    const onToggleCollapseMobile = vi.fn();
    const onBackToCampus = vi.fn();
    const onBackToBuilding = vi.fn();

    const { container, rerender } = renderStage(
      {
        level: 'room',
        isCollapsedMobile: true,
        onToggleCollapseMobile,
        onBackToCampus,
        onBackToBuilding,
      },
      'ja',
    );

    // Stage viewport collapses on mobile when isCollapsedMobile=true
    expect(container.querySelector('.pl-spatial-viewport')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /2Dビューを拡大/ }));
    expect(onToggleCollapseMobile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /建物ビューへ戻る/ }));
    expect(onBackToBuilding).toHaveBeenCalledTimes(1);

    const stageSection = container.querySelector('.pl-spatial-stage') as HTMLElement;
    fireEvent.keyDown(stageSection, { key: 'Escape' });
    expect(onBackToBuilding).toHaveBeenCalledTimes(2);

    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="en">
            <SpatialStage
              {...createBaseProps({
                level: 'building',
                onBackToCampus,
                onBackToBuilding,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    const updatedStage = container.querySelector('.pl-spatial-stage') as HTMLElement;
    fireEvent.keyDown(updatedStage, { key: 'Escape' });
    expect(onBackToCampus).toHaveBeenCalledTimes(1);

    // Exercise 2-mode view switcher and camera zoom/reset controls
    const onViewModeChange = vi.fn();
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider key="vi-controls" initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'campus',
                viewMode: '2d',
                onViewModeChange,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    expect(screen.getAllByRole('button', { name: /Mô hình 3D|Bản vẽ 2D/ })).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }));
    const surfaceZoomedIn = container.querySelector('.pl-bp-campus-surface') as HTMLElement;
    expect(surfaceZoomedIn.style.getPropertyValue('--pl-iso-scale')).toBe('1.16');

    fireEvent.click(screen.getByRole('button', { name: 'Thu nhỏ' }));
    expect(surfaceZoomedIn.style.getPropertyValue('--pl-iso-scale')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại góc nhìn' }));
    expect(surfaceZoomedIn.style.getPropertyValue('--pl-iso-scale')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'Bản vẽ 2D' }));
    expect(onViewModeChange).toHaveBeenCalledWith('2d', 'user-selected');

    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('GAP-09: exposes accessible keyboard DOM floor toolbar controls in 3d mode and renders inline horizontal legend without campus strip', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const onSelectFloor = vi.fn();

    const { container } = renderStage(
      {
        level: 'building',
        viewMode: '3d',
        selectedBuildingCode: 'D9',
        selectedFloorNumber: 3,
        onSelectFloor,
        buildingRooms: [
          {
            code: 'D9-306',
            nameVi: 'Phòng học D9-306',
            nameEn: 'Room D9-306',
            nameJa: 'D9-306',
            buildingCode: 'D9',
            floorNumber: 3,
            roomProfile: 'LECTURE_TIERED',
            capacitySeats: 144,
            noiseLevel: 'MODERATE',
            hasNearWindow: true,
            freePorts: 4,
            totalPorts: 8,
          },
        ],
      },
      'vi',
    );

    expect(await screen.findByTestId('mock-canvas-3d')).toBeTruthy();
    expect(container.querySelector('.pl-spatial-campus-strip')).toBeNull();
    expect(container.querySelector('.pl-spatial-footer-hint')).toBeNull();
    expect(container.querySelector('.pl-legend-inline')).not.toBeNull();
    expect(screen.queryByTestId('open-room-floor-sheet')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tầng 4' }));
    expect(onSelectFloor).toHaveBeenCalledWith(4);
  });

  it('M5_P2B: renders filter-match summary bar and passes filter props into 3D scene without duplicate desk strip', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const { container } = renderStage(
      {
        level: 'room',
        viewMode: '3d',
        hasActiveDeskFilter: true,
        selectedBuildingCode: 'D9',
        selectedRoom: {
          code: 'D9-306',
          nameVi: 'Phòng học D9-306',
          nameEn: 'Room D9-306',
          nameJa: 'D9-306',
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
            lastVerifiedAt: null,
            ports: [],
            matchesFilter: true,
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
            totalPorts: 1,
            freePorts: 1,
            outletTypes: ['TWO_PIN'],
            extensionCordRecommended: false,
            activeHolderMasked: null,
            lastVerifiedAt: null,
            ports: [],
            matchesFilter: false,
          },
        ],
      },
      'vi',
    );

    expect(await screen.findByTestId('mock-canvas-3d')).toBeTruthy();
    expect(screen.getByText(/Khớp bộ lọc: 1\/2 bàn/)).toBeTruthy();
    expect(container.querySelector('.pl-spatial-campus-strip')).toBeNull();
    expect(mockCanvasState.lastProps?.hasActiveDeskFilter).toBe(true);
    expect(mockCanvasState.lastProps?.desks[1]?.matchesFilter).toBe(false);
    expect(mockCanvasState.lastProps?.roomLandmarkLabels?.entranceDoor).toBe('CỬA RA VÀO');
  });

  it('M6 Finding #5: switches collapse/expand button copy dynamically between 2D and 3D (including WebGL fallback) across vi/en/ja', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    const onToggleCollapseMobile = vi.fn();

    const { rerender } = renderStage(
      {
        level: 'campus',
        viewMode: '2d',
        isCollapsedMobile: false,
        onToggleCollapseMobile,
      },
      'vi',
    );

    expect(screen.getByRole('button', { name: 'Thu gọn bản đồ 2D' })).toBeTruthy();

    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider key="en-3d-collapse" initialLanguage="en">
            <SpatialStage
              {...createBaseProps({
                level: 'campus',
                viewMode: '3d',
                isCollapsedMobile: false,
                onToggleCollapseMobile,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );
    expect(await screen.findByRole('button', { name: 'Collapse 3D stage' })).toBeTruthy();

    // When WebGL is unavailable and viewMode='3d' falls back to 2D, button reflects effective 2D mode
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: false,
      contextVersion: null,
      reason: 'webgl-unavailable',
    });
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider key="vi-fallback-collapse" initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'campus',
                viewMode: '3d',
                isCollapsedMobile: true,
                onToggleCollapseMobile,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );
    expect(screen.getByRole('button', { name: 'Mở rộng bản đồ 2D' })).toBeTruthy();
  });

  it('M4 Bug 3: transitions 2D -> 3D, preloads chunk, passes loadingLabel, and falls back to 2D on render stall with retry', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    const onViewModeChange = vi.fn();

    const { container, rerender } = renderStage(
      { level: 'campus', viewMode: '2d', onViewModeChange },
      'vi',
    );

    expect(container.querySelector('[data-spatial-mode="2d"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mô hình 3D' }));
    expect(onViewModeChange).toHaveBeenCalledWith('3d', 'user-selected');

    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage {...createBaseProps({ level: 'campus', viewMode: '3d', onViewModeChange })} />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    const canvas3d = await screen.findByTestId('mock-canvas-3d');
    expect(canvas3d).toBeTruthy();
    expect(mockCanvasState.lastProps?.loadingLabel).toContain('3D');

    fireEvent.click(screen.getByTestId('trigger-render-stall'));
    expect(container.querySelector('[data-spatial-mode="2d"]')).not.toBeNull();
    expect(onViewModeChange).toHaveBeenCalledWith('2d', 'webgl-error');
    expect(screen.getByRole('status').textContent).toContain('Bản vẽ 2D');
  });

  it('R10 Audit Fix: makes Level-2 lending counters clickable in 2D and threads onSelectCounter into 3D cutaway', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    const onSelectCounter = vi.fn();
    const counters = [
      {
        id: 4,
        code: 'TQB-T3',
        buildingCode: 'TQB',
        floorNumber: 3,
        availableBatteries: 7,
        totalBatteries: 10,
        availableExtensionCords: 4,
        totalExtensionCords: 5,
      },
    ];

    const { rerender } = renderStage(
      {
        level: 'building',
        viewMode: '2d',
        selectedBuildingCode: 'TQB',
        selectedFloorNumber: 3,
        buildingCounters: counters,
        onSelectCounter,
      },
      'vi',
    );

    const counterBtn = screen.getByRole('button', { name: /TQB-T3/ });
    expect(counterBtn.getAttribute('data-counter-id')).toBe('4');
    fireEvent.click(counterBtn);
    expect(onSelectCounter).toHaveBeenCalledWith(4);

    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'building',
                viewMode: '3d',
                selectedBuildingCode: 'TQB',
                selectedFloorNumber: 3,
                buildingCounters: counters,
                onSelectCounter,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    expect(await screen.findByTestId('mock-canvas-3d')).toBeTruthy();
    expect(mockCanvasState.lastProps?.onSelectCounter).toBe(onSelectCounter);
  });

  it('R17 Regression: preserves Escape drill-up when previously focused stage button unmounts across level transitions', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });
    const onBackToCampus = vi.fn();
    const onBackToBuilding = vi.fn();
    const rooms = [
      {
        code: 'D9-306',
        nameVi: 'Phòng D9-306',
        nameEn: 'Room D9-306',
        nameJa: 'D9-306',
        buildingCode: 'D9',
        floorNumber: 3,
        roomProfile: 'LECTURE_TIERED' as const,
        capacitySeats: 120,
        layoutWidth: 4,
        layoutHeight: 6,
        noiseLevel: 'MODERATE' as const,
        hasNearWindow: true,
        totalDesks: 24,
        freePorts: 28,
        totalPorts: 28,
      },
    ];
    const desks = [
      {
        id: 1,
        deskCode: 'A1',
        gridX: 1,
        gridY: 1,
        elevationLevel: 0,
        zone: 'WALL_OUTLET' as const,
        hasOutlet: true,
        status: 'AVAILABLE' as const,
        totalPorts: 2,
        freePorts: 2,
        outletTypes: ['TWO_PIN' as const],
        extensionCordRecommended: false,
        activeHolderMasked: null,
        lastVerifiedAt: null,
        ports: [],
      },
    ];

    const { rerender } = renderStage(
      {
        level: 'campus',
        viewMode: '3d',
        onBackToCampus,
        onBackToBuilding,
      },
      'vi',
    );

    await screen.findByTestId('mock-canvas-3d');
    const zoomInBtn = screen.getByRole('button', { name: 'Phóng to' });
    zoomInBtn.focus();
    expect(document.activeElement).toBe(zoomInBtn);

    // Drill down to Level 2
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'building',
                viewMode: '3d',
                selectedBuildingCode: 'D9',
                selectedFloorNumber: 3,
                buildingRooms: rooms,
                onBackToCampus,
                onBackToBuilding,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    const floorBtn = screen.getByRole('button', { name: 'Tầng 3' });
    floorBtn.focus();
    expect(document.activeElement).toBe(floorBtn);

    // Drill down to Level 3 (room button unmounts; activeElement must not strand Escape on body)
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'room',
                viewMode: '3d',
                selectedBuildingCode: 'D9',
                selectedFloorNumber: 3,
                buildingRooms: rooms,
                selectedRoom: {
                  code: 'D9-306',
                  nameVi: 'Phòng D9-306',
                  nameEn: 'Room D9-306',
                  nameJa: 'D9-306',
                  buildingCode: 'D9',
                  floorNumber: 3,
                  roomProfile: 'LECTURE_TIERED',
                  capacitySeats: 120,
                  layoutWidth: 4,
                  layoutHeight: 6,
                  noiseLevel: 'MODERATE',
                  hasNearWindow: true,
                },
                desks,
                onBackToCampus,
                onBackToBuilding,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onBackToBuilding).toHaveBeenCalledTimes(1);

    // Drill back to Level 2 (desk controls unmount) and press Escape again to return to Campus
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'building',
                viewMode: '3d',
                selectedBuildingCode: 'D9',
                selectedFloorNumber: 3,
                buildingRooms: rooms,
                onBackToCampus,
                onBackToBuilding,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onBackToCampus).toHaveBeenCalledTimes(1);
  });

  it('U1 & U2: supports 4-level campus -> building -> floor -> room drill-down, FloorBlueprint2D accessible rooms, camera auto-fit & reset', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const onSelectBuilding = vi.fn();
    const onSelectFloor = vi.fn();
    const onSelectRoom = vi.fn();
    const onBackToFloor = vi.fn();
    const floorRooms = [
      {
        code: 'D9-306',
        nameVi: 'Phòng học D9-306',
        nameEn: 'Room D9-306',
        nameJa: 'D9-306',
        buildingCode: 'D9',
        floorNumber: 3,
        roomProfile: 'LECTURE_TIERED' as const,
        capacitySeats: 144,
        noiseLevel: 'MODERATE' as const,
        hasNearWindow: true,
        freePorts: 5,
        totalPorts: 10,
      },
    ];
    const floorMapRooms = [
      {
        room: {
          code: 'D9-306',
          nameVi: 'Phòng học D9-306',
          nameEn: 'Room D9-306',
          nameJa: 'D9-306',
          buildingCode: 'D9',
          floorNumber: 3,
          roomProfile: 'LECTURE_TIERED' as const,
          capacitySeats: 144,
          layoutWidth: 4,
          layoutHeight: 6,
          noiseLevel: 'MODERATE' as const,
          hasNearWindow: true,
        },
        desks: [
          {
            id: 501,
            deskCode: 'A1',
            gridX: 1,
            gridY: 1,
            elevationLevel: 0,
            zone: 'WALL_OUTLET' as const,
            hasOutlet: true,
            status: 'AVAILABLE' as const,
            totalPorts: 10,
            freePorts: 5,
            outletTypes: ['TWO_PIN' as const],
            extensionCordRecommended: false,
            activeHolderMasked: null,
            lastVerifiedAt: null,
            ports: [],
          },
        ],
        nearbyAvailableRooms: [],
      },
    ];

    const { container, rerender } = renderStage(
      {
        level: 'campus',
        viewMode: '2d',
        onSelectBuilding,
      },
      'vi',
    );
    fireEvent.click(screen.getByRole('button', { name: /\bD9\b/ }));
    expect(onSelectBuilding).toHaveBeenCalledWith('D9');

    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'building',
                viewMode: '2d',
                selectedBuildingCode: 'D9',
                selectedFloorNumber: 3,
                buildingRooms: floorRooms,
                onSelectFloor,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tầng 3' }));
    expect(onSelectFloor).toHaveBeenCalledWith(3);

    // Level 3: floor in 2D shows FloorBlueprint2D focusable accessible room shapes
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'floor',
                viewMode: '2d',
                selectedBuildingCode: 'D9',
                selectedFloorNumber: 3,
                floorMapRooms,
                buildingRooms: floorRooms,
                onSelectRoom,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );
    expect(screen.getByTestId('floorplan-2d-view')).toBeTruthy();
    const roomBtn = screen.getByTestId('floor-room-D9-306');
    expect(roomBtn.getAttribute('aria-label')).toContain('D9-306');
    expect(roomBtn.getAttribute('aria-label')).toContain('5/10');
    fireEvent.click(roomBtn);
    expect(onSelectRoom).toHaveBeenCalledWith('D9-306');

    // Camera zoom + reset in 2D/isometric resets transform scale to 1
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'campus',
                viewMode: 'isometric',
                onSelectBuilding,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );
    const isoWorld = container.querySelector('.pl-spatial-world') as HTMLElement;
    expect(isoWorld).not.toBeNull();
    expect(isoWorld.style.getPropertyValue('--pl-iso-scale')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Phóng to' }));
    expect(isoWorld.style.getPropertyValue('--pl-iso-scale')).not.toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại góc nhìn' }));
    expect(isoWorld.style.getPropertyValue('--pl-iso-scale')).toBe('1');

    // Level 4: room in 3D passes floor breadcrumb -> onBackToFloor + camera reset signal
    rerender(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              {...createBaseProps({
                level: 'room',
                viewMode: '3d',
                selectedBuildingCode: 'D9',
                selectedFloorNumber: 3,
                floorMapRooms,
                buildingRooms: floorRooms,
                selectedRoom: {
                  code: 'D9-306',
                  nameVi: 'Phòng D9-306',
                  nameEn: 'Room D9-306',
                  nameJa: 'D9-306',
                  buildingCode: 'D9',
                  floorNumber: 3,
                  roomProfile: 'LECTURE_TIERED',
                  capacitySeats: 120,
                  layoutWidth: 4,
                  layoutHeight: 6,
                  noiseLevel: 'MODERATE',
                  hasNearWindow: true,
                },
                onBackToFloor,
              })}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );
    expect(await screen.findByTestId('mock-canvas-3d')).toBeTruthy();
    expect(mockCanvasState.lastProps?.level).toBe('room');
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại góc nhìn' }));
    expect(mockCanvasState.lastProps?.cameraSignal?.zoomFactor).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Tầng 3' }));
    expect(onBackToFloor).toHaveBeenCalledTimes(1);

    // Camera auto-fit pulls further back on narrow portrait viewports than wide desktop viewports
    const narrowFloorCam = getCameraPreset({
      level: 'floor',
      hasSelectedBuilding: true,
      buildingMapX: 0,
      buildingMapZ: 0,
      buildingFloors: 5,
      selectedFloorNumber: 3,
      floorRoomCount: 6,
      hasSelectedRoom: false,
      viewportAspect: 0.56,
    });
    const wideFloorCam = getCameraPreset({
      level: 'floor',
      hasSelectedBuilding: true,
      buildingMapX: 0,
      buildingMapZ: 0,
      buildingFloors: 5,
      selectedFloorNumber: 3,
      floorRoomCount: 6,
      hasSelectedRoom: false,
      viewportAspect: 1.77,
    });
    expect(Math.hypot(...narrowFloorCam.position)).toBeGreaterThan(
      Math.hypot(...wideFloorCam.position),
    );
  });

  it('Gate 2 [MAJOR-2]: renders room-viewonly-3d-summary in 3D mode for contextual view-only rooms', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    render(
      <StrictMode>
        <MotionShell>
          <I18nProvider initialLanguage="vi">
            <SpatialStage
              level="room"
              viewMode="3d"
              onViewModeChange={vi.fn()}
              buildings={HUST_DEFAULT_BUILDINGS}
              selectedBuildingCode="B1"
              onSelectBuilding={vi.fn()}
              selectedFloorNumber={1}
              onSelectFloor={vi.fn()}
              buildingRooms={[]}
              buildingCounters={[]}
              selectedRoom={{
                code: 'B1-HOI-TRUONG',
                nameVi: 'Hội trường B1',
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
                viewOnly: true,
                sourceRef: 'S1',
              }}
              desks={[]}
              selectedDeskId={null}
              activeUserDeskId={null}
              onSelectRoom={vi.fn()}
              onSelectDesk={vi.fn()}
              onSelectCounter={vi.fn()}
              onBackToCampus={vi.fn()}
              onBackToBuilding={vi.fn()}
              onBackToFloor={vi.fn()}
              onJumpToNearestActive={vi.fn()}
              hasActiveDeskFilter={false}
              isInspectorOpen
              isLoading={false}
            />
          </I18nProvider>
        </MotionShell>
      </StrictMode>,
    );

    expect(await screen.findByTestId('mock-canvas-3d')).toBeTruthy();
    const summaryStrip = screen.getByTestId('room-viewonly-3d-summary');
    expect(summaryStrip.textContent).toContain('B1-HOI-TRUONG');
    expect(summaryStrip.textContent).toContain('1126');
    expect(within(summaryStrip).getByTestId('room-viewonly-3d-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2019), sức chứa ước tính',
    );
    fireEvent.click(within(summaryStrip).getByTestId('room-viewonly-3d-source-toggle'));
    const sourceDetails = within(summaryStrip).getByTestId('room-viewonly-3d-source-details');
    expect(sourceDetails.textContent).toContain('Bảng kiểm kê phòng học & giảng đường HUST');
    expect(summaryStrip.querySelectorAll('a')).toHaveLength(0);
    expect(summaryStrip.textContent).not.toMatch(/https?:\/\//i);
  });

  it('R27 Defects 2-4: announces floor room hover in aria-live, places view-only banner above stage with TQB nearest parity for C7, and shows honest empty-floor notice', async () => {
    vi.spyOn(webglSupport, 'probeWebGLSupport').mockReturnValue({
      supported: true,
      contextVersion: 2,
      reason: 'webgl-ready',
    });

    const c7Rooms = [
      {
        room: {
          code: 'C7-E605',
          nameVi: 'Phòng C7-E605',
          nameEn: 'Room C7-E605',
          nameJa: 'C7-E605',
          buildingCode: 'C7',
          floorNumber: 6,
          roomProfile: 'CLASSROOM_COMPACT' as const,
          capacitySeats: 50,
          layoutWidth: 4,
          layoutHeight: 5,
          noiseLevel: 'MODERATE' as const,
          hasNearWindow: true,
          viewOnly: true,
          sourceRef: 'S6,S9',
        },
        desks: [],
        nearbyAvailableRooms: [],
        viewOnly: true,
      },
    ];

    const onJumpToNearestActive = vi.fn();
    const stageView = renderStage(
      {
        level: 'floor',
        viewMode: '3d',
        selectedBuildingCode: 'C7',
        selectedFloorNumber: 6,
        floorMapRooms: c7Rooms,
        floorMapViewOnly: true,
        floorMapContextualGuidance: {
          queriedCode: 'C7',
          buildingCode: 'C7',
          nearestActiveBuildingCode: 'D9',
          distanceMeters: 200,
        },
        onJumpToNearestActive,
      },
      'vi',
    );

    await screen.findByTestId('mock-canvas-3d');

    const banner = screen.getByTestId('spatial-viewonly-banner');
    const stageBody = stageView.container.querySelector('.pl-spatial-floor-layout')!;
    // Banner appears BEFORE floor layout viewport in DOM order (above the fold)
    expect(
      banner.compareDocumentPosition(stageBody) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // OSM canonical nearest PowerLink building for C7 is TQB (~158.3m), overriding stale D9
    fireEvent.click(
      within(banner).getByRole('button', {
        name: /Đi tới tòa TQB gần nhất \(~158\.3m\)/,
      }),
    );
    expect(onJumpToNearestActive).toHaveBeenCalledWith('TQB');

    const floorSidePanel = screen.getByTestId('floor-side-room-list');
    expect(within(floorSidePanel).getByTestId('floor-side-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2024–2026), sức chứa ước tính',
    );

    const sideRow = screen.getByTestId('floor-list-room-C7-E605');
    fireEvent.mouseEnter(sideRow);
    const liveRegion = screen.getByTestId('spatial-live-region');
    expect(liveRegion.textContent).toContain('C7-E605');
    expect(mockCanvasState.lastProps?.highlightedRoomCode).toBe('C7-E605');

    fireEvent.mouseLeave(sideRow);
    expect(mockCanvasState.lastProps?.highlightedRoomCode).toBeNull();
    stageView.unmount();

    // Empty view-only floor still renders side room list with honest localized notice & fallback DataSourceNote
    renderStage(
      {
        level: 'floor',
        viewMode: '2d',
        selectedBuildingCode: 'B1',
        selectedFloorNumber: 1,
        floorMapRooms: [],
        floorMapViewOnly: true,
        floorMapMeta: {
          floorNumber: 1,
          functionCode: 'LABS',
          labelVi: 'Sảnh chính & khu kỹ thuật',
          labelEn: 'Main Lobby & Technical Zone',
          labelJa: 'メインロビー',
          hasVerifiedRooms: false,
        },
      },
      'en',
    );
    const emptyPanel = screen.getByTestId('floor-side-room-list');
    expect(within(emptyPanel).getByTestId('floor-empty-unverified-notice').textContent).toContain(
      'No verified room data yet for this floor.',
    );
    expect(within(emptyPanel).getByTestId('floor-side-source-summary').textContent).toBe(
      'Source: HUST public documents (2019–2026)',
    );
    fireEvent.click(within(emptyPanel).getByTestId('floor-side-source-toggle'));
    expect(within(emptyPanel).getByTestId('floor-side-source-fallback-notice')).toBeTruthy();
    expect(emptyPanel.querySelectorAll('a')).toHaveLength(0);
  });

  it('R27b T3: renders trilingual DataSourceNote in floor side panel across vi, en, and ja', () => {
    const officeFloorRooms = [
      {
        room: {
          code: 'C7-E605',
          nameVi: 'Phòng C7-E605 (Văn phòng Trường SEEE)',
          nameEn: 'Room C7-E605 (SEEE School Office)',
          nameJa: 'C7-E605電気電子学部(SEEE)事務室',
          buildingCode: 'C7',
          floorNumber: 6,
          roomProfile: 'OFFICE_LAB' as const,
          capacitySeats: null,
          layoutWidth: 2,
          layoutHeight: 3,
          noiseLevel: 'QUIET' as const,
          hasNearWindow: true,
          viewOnly: true,
          sourceRef: 'S6,S9',
        },
        desks: [],
        nearbyAvailableRooms: [],
        viewOnly: true,
      },
    ];

    const expectedSummary: Record<LanguageCode, string> = {
      vi: 'Nguồn: Tài liệu công khai HUST (2024–2026)',
      en: 'Source: HUST public documents (2024–2026)',
      ja: '出典: HUST公開資料 (2024–2026)',
    };

    for (const lang of ['vi', 'en', 'ja'] as const) {
      const view = renderStage(
        {
          level: 'floor',
          viewMode: '2d',
          selectedBuildingCode: 'C7',
          selectedFloorNumber: 6,
          floorMapRooms: officeFloorRooms,
          floorMapViewOnly: true,
        },
        lang,
      );

      const panel = screen.getByTestId('floor-side-room-list');
      expect(within(panel).getByTestId('floor-side-source-summary').textContent).toBe(
        expectedSummary[lang],
      );
      expect(panel.querySelectorAll('a')).toHaveLength(0);
      expect(panel.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
      view.unmount();
    }
  });

  it('R27b Polish Item 3: first Escape collapses expanded floor-side-source without navigating up, second Escape drills up to building', () => {
    const onBackToBuilding = vi.fn();
    const c7Rooms = [
      {
        room: {
          code: 'C7-614M',
          nameVi: 'Phòng C7-614M',
          nameEn: 'Room C7-614M',
          nameJa: 'C7-614M',
          buildingCode: 'C7',
          floorNumber: 6,
          roomProfile: 'OFFICE_LAB' as const,
          capacitySeats: null,
          layoutWidth: 2,
          layoutHeight: 3,
          noiseLevel: 'QUIET' as const,
          hasNearWindow: true,
          viewOnly: true,
          sourceRef: 'S6,S9',
        },
        desks: [],
        nearbyAvailableRooms: [],
        viewOnly: true,
      },
    ];

    const { container } = renderStage(
      {
        level: 'floor',
        viewMode: '2d',
        selectedBuildingCode: 'C7',
        selectedFloorNumber: 6,
        floorMapRooms: c7Rooms,
        floorMapViewOnly: true,
        onBackToBuilding,
      },
      'en',
    );

    const sourceRoot = screen.getByTestId('floor-side-source');
    const sourceToggle = screen.getByTestId('floor-side-source-toggle');
    fireEvent.click(sourceToggle);
    expect(sourceRoot.getAttribute('data-pl-disclosure-open')).toBe('true');
    expect(screen.getByTestId('floor-side-source-details')).toBeTruthy();

    // Simulate clicking non-focusable disclosure text, which delegates focus to <section class="pl-spatial-stage" tabIndex={-1}>.
    const stageSection = container.querySelector('.pl-spatial-stage') as HTMLElement;
    stageSection.focus();
    expect(document.activeElement).toBe(stageSection);

    fireEvent.keyDown(stageSection, { key: 'Escape' });
    expect(sourceRoot.getAttribute('data-pl-disclosure-open')).toBe('false');
    expect(screen.queryByTestId('floor-side-source-details')).toBeNull();
    expect(document.activeElement).toBe(sourceToggle);
    expect(onBackToBuilding).not.toHaveBeenCalled();

    fireEvent.keyDown(sourceToggle, { key: 'Escape' });
    expect(onBackToBuilding).toHaveBeenCalledTimes(1);
  });
});
