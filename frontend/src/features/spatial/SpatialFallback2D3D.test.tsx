import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionShell } from '../../components/Layout/MotionShell';
import { I18nProvider, type LanguageCode } from '../../i18n';
import { SpatialFallback2D3D } from './SpatialFallback2D3D';
import type {
  CounterFloorItem,
  DeskItem,
  RoomDetailItem,
  RoomFloorItem,
} from './contracts';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';

afterEach(() => {
  cleanup();
});

const SAMPLE_ROOMS: readonly RoomFloorItem[] = [
  {
    code: 'D9-306',
    nameVi: 'Giảng đường D9-306',
    nameEn: 'Hall D9-306',
    nameJa: 'D9-306大講義室',
    buildingCode: 'D9',
    floorNumber: 3,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 144,
    freePorts: 10,
    totalPorts: 12,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
  },
];

const SAMPLE_COUNTERS: readonly CounterFloorItem[] = [
  {
    id: 1,
    code: 'D9-T1',
    buildingCode: 'D9',
    floorNumber: 1,
    availableBatteries: 8,
    totalBatteries: 10,
    availableExtensionCords: 4,
    totalExtensionCords: 5,
  },
];

const SAMPLE_DESKS: readonly DeskItem[] = [
  {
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
    outletTypes: ['TWO_PIN'],
    extensionCordRecommended: false,
    activeHolderMasked: null,
    lastVerifiedAt: null,
    ports: [],
  },
  {
    id: 102,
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
  },
  {
    id: 103,
    deskCode: 'A2',
    gridX: 1,
    gridY: 2,
    elevationLevel: 0.08,
    zone: 'WALL_OUTLET',
    hasOutlet: true,
    status: 'IN_USE',
    totalPorts: 2,
    freePorts: 0,
    outletTypes: ['TWO_PIN'],
    extensionCordRecommended: false,
    activeHolderMasked: '2022****',
    lastVerifiedAt: null,
    ports: [],
  },
  {
    id: 104,
    deskCode: 'D2',
    gridX: 4,
    gridY: 2,
    elevationLevel: 0.08,
    zone: 'WINDOW_OUTLET',
    hasOutlet: true,
    status: 'MAINTENANCE',
    totalPorts: 2,
    freePorts: 0,
    outletTypes: ['THREE_PIN'],
    extensionCordRecommended: false,
    activeHolderMasked: null,
    lastVerifiedAt: null,
    ports: [],
    matchesFilter: false,
  },
];

function makeRoomDetail(overrides: Partial<RoomDetailItem> = {}): RoomDetailItem {
  return {
    code: 'D9-401',
    nameVi: 'Giảng đường D9-401',
    nameEn: 'Hall D9-401',
    nameJa: 'D9-401階段講義室',
    buildingCode: 'D9',
    floorNumber: 4,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 224,
    layoutWidth: 4,
    layoutHeight: 7,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
    ...overrides,
  };
}

function renderFallback(
  props: Partial<React.ComponentProps<typeof SpatialFallback2D3D>> = {},
  language: LanguageCode = 'vi',
) {
  return render(
    <MotionShell>
      <I18nProvider initialLanguage={language}>
        <SpatialFallback2D3D
          mode="isometric"
          level="campus"
          zoomScale={1}
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode={null}
          onSelectBuilding={vi.fn()}
          selectedFloorNumber={3}
          onSelectFloor={vi.fn()}
          buildingRooms={SAMPLE_ROOMS}
          buildingCounters={SAMPLE_COUNTERS}
          selectedRoom={makeRoomDetail()}
          desks={SAMPLE_DESKS}
          selectedDeskId={null}
          activeUserDeskId={101}
          onSelectRoom={vi.fn()}
          onSelectDesk={vi.fn()}
          ariaLabel="HUST Campus Map"
          {...props}
        />
      </I18nProvider>
    </MotionShell>,
  );
}

describe('SpatialFallback2D3D', () => {
  it('renders Level 1 isometric and 2D campus preserving preserve-3d hierarchy and C1 anti-Z-fighting', () => {
    const onSelectBuilding = vi.fn();
    const { container, rerender } = renderFallback({
      mode: 'isometric',
      onSelectBuilding,
    });

    expect(container.querySelectorAll('.pl-iso-prism')).toHaveLength(14);
    const streetWrappers = Array.from(container.querySelectorAll('.pl-iso-street'));
    expect(streetWrappers).toHaveLength(5);
    for (const wrapper of streetWrappers) {
      expect(wrapper.querySelectorAll('.pl-iso-street-seg').length).toBeGreaterThanOrEqual(1);
    }
    const b1Prism = container.querySelector('.pl-iso-prism[data-building-code="B1"]') as HTMLElement;
    expect(b1Prism.style.transform).toContain('rotateZ(');
    expect(container.querySelectorAll('.pl-iso-gate')).toHaveLength(3);
    expect(container.querySelector('[data-landmark-id="c1-plaza"]')).not.toBeNull();
    expect(container.querySelector('[data-landmark-id="ho-tien"]')).not.toBeNull();
    expect(container.querySelector('[data-landmark-id="hust-stadium"]')).not.toBeNull();

    // Verify C1 prism stays elevated and buttons live inside .pl-iso-face--top (never flattening preserve-3d)
    const c1Prism = container.querySelector('[data-building-code="C1"]');
    expect(c1Prism?.classList.contains('pl-iso-prism--elevated')).toBe(true);
    expect(c1Prism?.tagName).toBe('DIV');
    expect(c1Prism?.querySelector('.pl-iso-face--top > button.pl-iso-hit-target')).not.toBeNull();

    // Verify no inline overflow: hidden on preserve-3d ancestors
    for (const selector of [
      '.pl-spatial-perspective',
      '.pl-spatial-world',
      '.pl-spatial-ground',
      '.pl-iso-prism',
    ]) {
      const el = container.querySelector(selector) as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el?.style.overflow).not.toBe('hidden');
    }

    const d9Button = container.querySelector(
      '[data-building-code="D9"] button.pl-iso-hit-target',
    ) as HTMLButtonElement;
    fireEvent.click(d9Button);
    expect(onSelectBuilding).toHaveBeenCalledWith('D9');

    // Switch to 2D Architectural Blueprint mode (Level 1 CampusBlueprint2D)
    rerender(
      <MotionShell>
        <I18nProvider key="vi-2d" initialLanguage="vi">
          <SpatialFallback2D3D
            mode="2d"
            level="campus"
            zoomScale={1.16}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D9"
            onSelectBuilding={onSelectBuilding}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={SAMPLE_ROOMS}
            buildingCounters={SAMPLE_COUNTERS}
            selectedRoom={makeRoomDetail()}
            desks={SAMPLE_DESKS}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            ariaLabel="HUST Campus Map 2D"
          />
        </I18nProvider>
      </MotionShell>,
    );

    expect(container.querySelector('.pl-bp-campus-viewport')).not.toBeNull();
    expect(container.querySelectorAll('[data-street-id]')).toHaveLength(5);
    expect(container.querySelectorAll('polyline').length).toBeGreaterThanOrEqual(15);
    expect(container.querySelector('[data-landmark-id="tqb-plaza"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-gate-id]')).toHaveLength(3);
    expect(container.querySelectorAll('.pl-bp-building-btn')).toHaveLength(14);
    expect(container.querySelectorAll('.pl-bp-building-btn.is-active')).toHaveLength(4);
    expect(container.querySelectorAll('.pl-bp-building-btn.is-contextual')).toHaveLength(10);
    expect(container.querySelector('.pl-bp-campus-overlay.has-selected-building')).not.toBeNull();
    expect(
      container.querySelector('.pl-bp-building-btn[data-building-code="D9"]')?.classList.contains('is-dimmed'),
    ).toBe(false);
    expect(
      container.querySelector('.pl-bp-building-btn[data-building-code="TQB"]')?.classList.contains('is-dimmed'),
    ).toBe(true);
    const campusSurface = container.querySelector('.pl-bp-campus-surface') as HTMLElement;
    expect(campusSurface.style.getPropertyValue('--pl-iso-scale')).toBe('1.16');
    const buildingButtons = Array.from(
      container.querySelectorAll('.pl-bp-building-btn'),
    ) as HTMLButtonElement[];
    expect(buildingButtons.length).toBe(14);
    for (const button of buildingButtons) {
      expect(button.style.width).not.toBe('');
      expect(button.style.height).not.toBe('');
      expect(button.style.minWidth).toBe('');
      expect(button.style.minHeight).toBe('');
    }
    fireEvent.click(container.querySelector('.pl-bp-building-btn[data-building-code="TQB"]')!);
    expect(onSelectBuilding).toHaveBeenCalledWith('TQB');
    const d35Btn = container.querySelector('.pl-bp-building-btn[data-building-code="D3-5"]') as HTMLButtonElement;
    expect(d35Btn.classList.contains('is-compact')).toBe(true);
    expect(d35Btn.classList.contains('is-connector')).toBe(true);
    expect(d35Btn.style.top).not.toBe(
      container.querySelector<HTMLButtonElement>('.pl-bp-building-btn[data-building-code="D3"]')?.style.top,
    );
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('renders Level 2 building floor cutaway with floor-first controls, zero desks, and room preview pills', () => {
    const onSelectFloor = vi.fn();
    const onSelectRoom = vi.fn();
    const { container } = renderFallback({
      level: 'building',
      selectedBuildingCode: 'D9',
      selectedFloorNumber: 3,
      onSelectFloor,
      onSelectRoom,
    });

    expect(screen.getByText(/D9-T1/)).toBeTruthy();
    expect(screen.getByText(/8\/10/)).toBeTruthy();
    expect(container.querySelectorAll('.pl-bp-floor-desk-strip')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Tầng 1/ }));
    expect(onSelectFloor).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole('button', { name: /Tầng 3/ }));
    expect(onSelectFloor).toHaveBeenCalledWith(3);

    expect(container.querySelector('[data-room-code="D9-306"]')).not.toBeNull();
    expect(onSelectRoom).not.toHaveBeenCalled();
  });

  it('R27 T1+T2: renders isolated FloorBlueprint2D with zero desk strips, unverified contextual floor notice, and nullable capacitySeats view-only room', () => {
    const onJumpToNearestActive = vi.fn();
    const floorView = renderFallback({
      level: 'floor',
      selectedBuildingCode: 'D9',
      selectedFloorNumber: 3,
      floorMapRooms: [
        {
          room: makeRoomDetail({ code: 'D9-306', capacitySeats: null }),
          desks: SAMPLE_DESKS,
          nearbyAvailableRooms: [],
        },
      ],
    });
    expect(floorView.container.querySelectorAll('.pl-bp-floor-desk-strip')).toHaveLength(0);
    expect(screen.getByTestId('floor-room-D9-306')).toBeTruthy();
    floorView.unmount();

    const unverifiedView = renderFallback({
      level: 'floor',
      selectedBuildingCode: 'C7',
      selectedFloorNumber: 2,
      floorMapRooms: [],
      floorMapViewOnly: true,
      floorMapMeta: {
        floorNumber: 2,
        functionCode: 'LABS',
        labelVi: 'Phòng thí nghiệm tự động hóa',
        labelEn: 'Automation Labs',
        labelJa: '自動化実験室',
        hasVerifiedRooms: false,
      },
      floorMapContextualGuidance: {
        queriedCode: 'C7',
        buildingCode: 'C7',
        nearestActiveBuildingCode: 'D9',
        distanceMeters: 200,
      },
      onJumpToNearestActive,
    });
    expect(unverifiedView.container.querySelector('[data-testid="floor-unverified-state"]')).not.toBeNull();
    expect(screen.getByText('Chưa có dữ liệu phòng đã xác minh')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Đi tới tòa TQB gần nhất \(~158\.3m\)/ }));
    expect(onJumpToNearestActive).toHaveBeenCalledWith('TQB');
    unverifiedView.unmount();

    const viewOnlyRoomView = renderFallback({
      level: 'room',
      selectedBuildingCode: 'B1',
      selectedRoom: makeRoomDetail({
        code: 'B1-HOI-TRUONG',
        buildingCode: 'B1',
        roomProfile: 'AUDITORIUM',
        capacitySeats: null,
        viewOnly: true,
        sourceRef: 'S1',
      }),
      desks: [],
    });
    expect(screen.getByTestId('room-viewonly-blueprint')).toBeTruthy();
    expect(screen.getByTestId('room-capacity-unknown')).toBeTruthy();
    expect(screen.getByTestId('room-blueprint-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2019)',
    );
    expect(viewOnlyRoomView.container.querySelectorAll('a')).toHaveLength(0);
    expect(viewOnlyRoomView.container.textContent).not.toMatch(/https?:\/\//i);
    expect(viewOnlyRoomView.container.querySelectorAll('.pl-desk-tile')).toHaveLength(0);
  });

  it('renders Level 3 room blueprints across all 4 profiles and 4-channel desk cues', () => {
    const onSelectDesk = vi.fn();
    const { container, rerender } = renderFallback({
      level: 'room',
      selectedRoom: makeRoomDetail({ roomProfile: 'LECTURE_TIERED' }),
      onSelectDesk,
    });

    expect(screen.getByTestId('room-podium')).toBeTruthy();
    expect(container.querySelector('.pl-desk-tile--available')).not.toBeNull();
    expect(container.querySelector('.pl-desk-tile--in-use')).not.toBeNull();
    expect(container.querySelector('.pl-desk-tile--no-outlet')).not.toBeNull();
    expect(container.querySelector('.pl-desk-tile--maintenance')).not.toBeNull();
    expect(container.querySelector('.pl-desk-tile--user-active')).not.toBeNull();
    expect(container.querySelector('.pl-desk-tile--dimmed')).not.toBeNull();

    // Check accessible 4-channel aria-label and desk selection
    const availableDeskBtn = screen.getByRole('button', { name: /Bàn A1.*Còn ổ trống/ });
    fireEvent.click(availableDeskBtn);
    expect(onSelectDesk).toHaveBeenCalledWith(101);

    // LIBRARY_STUDY omits podium and renders bookshelves
    rerender(
      <MotionShell>
        <I18nProvider key="en-study" initialLanguage="en">
          <SpatialFallback2D3D
            mode="isometric"
            level="room"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="TQB"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={makeRoomDetail({
              code: 'TQB-301',
              buildingCode: 'TQB',
              roomProfile: 'LIBRARY_STUDY',
            })}
            desks={SAMPLE_DESKS}
            selectedDeskId={101}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={onSelectDesk}
            ariaLabel="Library Study"
          />
        </I18nProvider>
      </MotionShell>,
    );
    expect(screen.queryByTestId('room-podium')).toBeNull();
    expect(screen.getByTestId('room-bookshelves')).toBeTruthy();

    // LIBRARY_GROUP shows group pod label
    rerender(
      <MotionShell>
        <I18nProvider key="ja-group" initialLanguage="ja">
          <SpatialFallback2D3D
            mode="2d"
            level="room"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="TQB"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={5}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={makeRoomDetail({
              code: 'TQB-501',
              buildingCode: 'TQB',
              roomProfile: 'LIBRARY_GROUP',
            })}
            desks={SAMPLE_DESKS}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={onSelectDesk}
            ariaLabel="Library Group"
          />
        </I18nProvider>
      </MotionShell>,
    );
    expect(screen.getByTestId('room-bookshelves').textContent).toContain('グループ学習卓');

    // CLASSROOM_COMPACT restores podium
    rerender(
      <MotionShell>
        <I18nProvider key="vi-compact" initialLanguage="vi">
          <SpatialFallback2D3D
            mode="2d"
            level="room"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D4"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={makeRoomDetail({
              code: 'D4-302',
              buildingCode: 'D4',
              roomProfile: 'CLASSROOM_COMPACT',
            })}
            desks={SAMPLE_DESKS}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={onSelectDesk}
            ariaLabel="Classroom Compact"
          />
        </I18nProvider>
      </MotionShell>,
    );
    expect(screen.getByTestId('room-podium')).toBeTruthy();
  });

  it('M5_P2B: renders dimmed non-matching desks in place with non-color cues and trilingual architectural room landmarks', () => {
    const { container, rerender } = renderFallback(
      {
        mode: '2d',
        level: 'room',
        selectedRoom: makeRoomDetail({ roomProfile: 'LECTURE_TIERED', hasNearWindow: true }),
      },
      'vi',
    );

    // Item #3: spatial dimming preserves desk in DOM with non-color badge & accessible label
    const dimmedDesk = container.querySelector('[data-filtered-match="false"]') as HTMLButtonElement | null;
    expect(dimmedDesk).not.toBeNull();
    expect(dimmedDesk?.classList.contains('pl-desk-tile--dimmed')).toBe(true);
    expect(dimmedDesk?.textContent).toContain('Không khớp lọc');
    expect(dimmedDesk?.getAttribute('aria-label')).toContain('Không khớp lọc');
    expect(dimmedDesk?.querySelector('svg')).not.toBeNull();

    // Item #4: architectural room landmarks for lecture hall
    expect(screen.getByTestId('room-podium').textContent).toContain('BỤC GIẢNG / BẢNG');
    expect(screen.getByTestId('room-door').textContent).toContain('CỬA RA VÀO');
    expect(screen.getByTestId('room-wall-corridor').textContent).toContain(
      'TƯỜNG HÀNH LANG (ĐƯỜNG ĐIỆN ÂM TƯỜNG)',
    );
    expect(screen.getByTestId('room-wall-window').textContent).toContain('TƯỜNG CỬA SỔ');
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);

    // Library room in English
    rerender(
      <MotionShell>
        <I18nProvider key="en-lib-landmarks" initialLanguage="en">
          <SpatialFallback2D3D
            mode="isometric"
            level="room"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="TQB"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={makeRoomDetail({
              code: 'TQB-301',
              buildingCode: 'TQB',
              roomProfile: 'LIBRARY_STUDY',
              hasNearWindow: true,
            })}
            desks={SAMPLE_DESKS}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            ariaLabel="Library Landmarks EN"
          />
        </I18nProvider>
      </MotionShell>,
    );

    expect(screen.getByTestId('room-bookshelves').textContent).toContain('LIBRARIAN DESK');
    expect(screen.getByTestId('room-door').textContent).toContain('ENTRANCE DOOR');
    expect(screen.getByTestId('room-wall-corridor').textContent).toContain(
      'CORRIDOR WALL (CONCEALED POWER LINE)',
    );
    expect(screen.getByTestId('room-wall-window').textContent).toContain('WINDOW WALL');
    expect(screen.getByText('Filtered out')).toBeTruthy();

    // Library room in Japanese
    rerender(
      <MotionShell>
        <I18nProvider key="ja-lib-landmarks" initialLanguage="ja">
          <SpatialFallback2D3D
            mode="2d"
            level="room"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="TQB"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={5}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            selectedRoom={makeRoomDetail({
              code: 'TQB-501',
              buildingCode: 'TQB',
              roomProfile: 'LIBRARY_GROUP',
              hasNearWindow: false,
            })}
            desks={SAMPLE_DESKS}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            ariaLabel="Library Landmarks JA"
          />
        </I18nProvider>
      </MotionShell>,
    );

    expect(screen.getByTestId('room-bookshelves').textContent).toContain('司書カウンター');
    expect(screen.getByTestId('room-door').textContent).toContain('出入口');
    expect(screen.getByTestId('room-wall-corridor').textContent).toContain(
      '廊下側壁（壁内配線）',
    );
    expect(screen.queryByTestId('room-wall-window')).toBeNull();
    expect(screen.getByText('条件外')).toBeTruthy();
  });

  it('renders 2D Architectural Blueprint Level 2 cutaway & Level 3 plug-strip + inline 4-channel legend', () => {
    const { container, rerender } = renderFallback({
      mode: '2d',
      level: 'building',
      selectedBuildingCode: 'D9',
      selectedFloorNumber: 1,
    });

    expect(container.querySelector('.pl-bp-cutaway-frame')).not.toBeNull();
    expect(container.querySelector('.pl-spatial-floor-layer--counter')).not.toBeNull();
    expect(screen.getByText('Quầy pin 100W')).toBeTruthy();
    expect(screen.getByText(/Dây nối: 4\/5/)).toBeTruthy();

    rerender(
      <MotionShell>
        <I18nProvider key="vi-bp-room" initialLanguage="vi">
          <SpatialFallback2D3D
            mode="2d"
            level="room"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D9"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={4}
            onSelectFloor={vi.fn()}
            buildingRooms={SAMPLE_ROOMS}
            buildingCounters={SAMPLE_COUNTERS}
            selectedRoom={makeRoomDetail({ layoutWidth: 6 })}
            desks={SAMPLE_DESKS}
            selectedDeskId={101}
            activeUserDeskId={103}
            onSelectRoom={vi.fn()}
            onSelectDesk={vi.fn()}
            ariaLabel="Room Blueprint 2D"
          />
        </I18nProvider>
      </MotionShell>,
    );

    expect(container.querySelector('.pl-bp-shell')).not.toBeNull();
    expect(container.querySelector('.pl-plug-strip')).not.toBeNull();
    expect(container.querySelector('.pl-plug-sq.is-free')).not.toBeNull();
    expect(container.querySelector('.pl-plug-sq.is-mine')).not.toBeNull();
    expect(container.querySelector('.pl-plug-sq.is-fault')).not.toBeNull();
    expect(container.querySelector('.pl-bp-legend')).not.toBeNull();
    const deskGrid = container.querySelector('.pl-spatial-desk-grid') as HTMLElement;
    expect(deskGrid.style.getPropertyValue('--pl-room-cols')).toBe('6');
    expect(deskGrid.style.gridTemplateColumns).toBe('');
  });

  it('clamps free plug squares so ports=[] with freePorts===totalPorts and isUserActive=true renders exactly totalPorts squares', () => {
    const { container } = renderFallback({
      mode: '2d',
      level: 'room',
      activeUserDeskId: 201,
      desks: [
        {
          id: 201,
          deskCode: 'A1',
          gridX: 1,
          gridY: 1,
          elevationLevel: 0,
          zone: 'WALL_OUTLET',
          hasOutlet: true,
          status: 'AVAILABLE',
          totalPorts: 4,
          freePorts: 4,
          outletTypes: ['TWO_PIN', 'USB_C'],
          extensionCordRecommended: false,
          activeHolderMasked: null,
          lastVerifiedAt: null,
          ports: [],
        },
      ],
    });

    const plugSquares = container.querySelectorAll('.pl-plug-strip .pl-plug-sq');
    expect(plugSquares).toHaveLength(4);
    expect(container.querySelectorAll('.pl-plug-strip .pl-plug-sq.is-mine')).toHaveLength(1);
    expect(container.querySelectorAll('.pl-plug-strip .pl-plug-sq.is-free')).toHaveLength(3);
    expect(container.querySelectorAll('.pl-plug-strip .pl-plug-sq.is-occupied')).toHaveLength(0);
  });

  it('M6 Finding #5: renders single concise port ratio in RoomBlueprint2D without duplicate ports text or repeated active badge', () => {
    const { container } = renderFallback({
      mode: '2d',
      level: 'room',
      selectedRoom: makeRoomDetail({ code: 'D9-401' }),
      activeUserDeskId: 101,
      desks: SAMPLE_DESKS,
    });

    expect(container.querySelectorAll('.pl-desk-ports')).toHaveLength(0);
    const ratios = Array.from(container.querySelectorAll('.pl-bp-desk-ratio')).map(
      (el) => el.textContent,
    );
    expect(ratios).toEqual(['2/2 trống', 'Không có ổ điện', '0/2 kín', 'Hỏng / Bảo trì']);
    expect(screen.getAllByText('Vị trí của bạn')).toHaveLength(1);
    expect(container.textContent).not.toContain('cổng trống ·');
  });

  it('U1: renders Level 3 FloorBlueprint2D in 2d and isometric with accessible room buttons, counter pills, and error retry', () => {
    const onSelectRoom = vi.fn();
    const onSelectCounter = vi.fn();
    const onRetryFloorMap = vi.fn();
    const floorMapRooms = [
      {
        room: makeRoomDetail({
          code: 'D9-306',
          nameVi: 'Giảng đường D9-306',
          nameEn: 'Hall D9-306',
          nameJa: 'D9-306大講義室',
          floorNumber: 3,
          roomProfile: 'LECTURE_TIERED',
          capacitySeats: 144,
          noiseLevel: 'MODERATE',
          hasNearWindow: true,
        }),
        desks: [
          {
            ...SAMPLE_DESKS[0]!,
            id: 301,
            deskCode: 'A1',
            status: 'AVAILABLE' as const,
            totalPorts: 12,
            freePorts: 10,
          },
        ],
        nearbyAvailableRooms: [],
      },
      {
        room: makeRoomDetail({
          code: 'D9-307',
          nameVi: 'Phòng tự học D9-307',
          nameEn: 'Study Room D9-307',
          nameJa: 'D9-307自習室',
          floorNumber: 3,
          roomProfile: 'LIBRARY_STUDY',
          capacitySeats: 60,
          noiseLevel: 'QUIET',
          hasNearWindow: false,
        }),
        desks: [
          {
            ...SAMPLE_DESKS[2]!,
            id: 302,
            deskCode: 'B1',
            status: 'IN_USE' as const,
            totalPorts: 6,
            freePorts: 0,
          },
        ],
        nearbyAvailableRooms: [],
      },
    ];
    const floorRooms: readonly RoomFloorItem[] = [
      ...SAMPLE_ROOMS,
      {
        code: 'D9-307',
        nameVi: 'Phòng tự học D9-307',
        nameEn: 'Study Room D9-307',
        nameJa: 'D9-307自習室',
        buildingCode: 'D9',
        floorNumber: 3,
        roomProfile: 'LIBRARY_STUDY',
        capacitySeats: 60,
        freePorts: 0,
        totalPorts: 6,
        noiseLevel: 'QUIET',
        hasNearWindow: false,
      },
    ];

    const { container, rerender } = renderFallback(
      {
        mode: '2d',
        level: 'floor',
        selectedBuildingCode: 'D9',
        selectedFloorNumber: 3,
        floorMapRooms,
        buildingRooms: floorRooms,
        buildingCounters: SAMPLE_COUNTERS,
        onSelectRoom,
        onSelectCounter,
      },
      'vi',
    );

    expect(screen.getByTestId('floorplan-2d-view')).toBeTruthy();
    const room306 = screen.getByTestId('floor-room-D9-306');
    expect(room306.tagName).toBe('BUTTON');
    expect(room306.getAttribute('aria-label')).toBe(
      'D9-306 — Giảng đường bậc thang, 10/12 ổ trống, Vừa phải',
    );
    const room307 = screen.getByTestId('floor-room-D9-307');
    expect(room307.getAttribute('aria-label')).toContain('D9-307');
    expect(room307.getAttribute('aria-label')).toContain('0/6');
    fireEvent.click(room306);
    expect(onSelectRoom).toHaveBeenCalledWith('D9-306');

    // Isometric fallback also embeds FloorBlueprint2D on Level 3 floor
    rerender(
      <MotionShell>
        <I18nProvider key="en-floor-iso" initialLanguage="en">
          <SpatialFallback2D3D
            mode="isometric"
            level="floor"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D9"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={1}
            onSelectFloor={vi.fn()}
            buildingRooms={floorRooms}
            buildingCounters={SAMPLE_COUNTERS}
            floorMapRooms={floorMapRooms}
            selectedRoom={makeRoomDetail()}
            desks={SAMPLE_DESKS}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={onSelectRoom}
            onSelectDesk={vi.fn()}
            onSelectCounter={onSelectCounter}
            ariaLabel="Floor Blueprint"
          />
        </I18nProvider>
      </MotionShell>,
    );
    expect(container.querySelector('[data-spatial-level="floor"]')).not.toBeNull();
    expect(screen.getByTestId('floor-room-D9-306').getAttribute('aria-label')).toBe(
      'D9-306 — Tiered Lecture Hall, 10/12 free ports, Moderate',
    );
    const counterBtn = screen.getByRole('button', { name: /D9-T1/i });
    fireEvent.click(counterBtn);
    expect(onSelectCounter).toHaveBeenCalledWith(1);

    // Error state exposes retry CTA
    rerender(
      <MotionShell>
        <I18nProvider key="ja-floor-err" initialLanguage="ja">
          <SpatialFallback2D3D
            mode="2d"
            level="floor"
            zoomScale={1}
            buildings={HUST_DEFAULT_BUILDINGS}
            selectedBuildingCode="D9"
            onSelectBuilding={vi.fn()}
            selectedFloorNumber={3}
            onSelectFloor={vi.fn()}
            buildingRooms={[]}
            buildingCounters={[]}
            floorMapRooms={[]}
            floorMapError="Load error"
            onRetryFloorMap={onRetryFloorMap}
            selectedRoom={null}
            desks={[]}
            selectedDeskId={null}
            activeUserDeskId={null}
            onSelectRoom={onSelectRoom}
            onSelectDesk={vi.fn()}
            ariaLabel="Floor Error"
          />
        </I18nProvider>
      </MotionShell>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(onRetryFloorMap).toHaveBeenCalledTimes(1);
  });
});
