import { cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import { BuildingBlueprint2D } from './BuildingBlueprint2D';
import { BuildingCutaway3D, computeCutawayFloorDimensions } from './BuildingCutaway3D';
import { RoomBlueprint3D, resolveRoomBuildingCode } from './RoomBlueprint3D';
import {
  getBuildingArchitecturalPalette,
  readSpatialThemePalette,
} from './campusTheme';
import type { CounterFloorItem, DeskItem, RoomDetailItem, RoomFloorItem } from './contracts';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';
import { getSpatialCopy } from './spatialI18n';

const frameState = vi.hoisted(() => ({
  callbacks: [] as Array<
    (
      state: { clock: { elapsedTime: number }; camera?: { quaternion?: THREE.Quaternion } },
      delta: number,
    ) => void
  >,
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: (
    cb: (
      state: { clock: { elapsedTime: number }; camera?: { quaternion?: THREE.Quaternion } },
      delta: number,
    ) => void,
  ) => {
    frameState.callbacks.push(cb);
  },
}));

function installMockCanvasContext(): void {
  const mockCtx = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
}

beforeEach(() => {
  frameState.callbacks = [];
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
  vi.restoreAllMocks();
});

const TQB_ROOMS: readonly RoomFloorItem[] = [
  {
    code: 'TQB-301',
    nameVi: 'Phòng đọc TQB-301',
    nameEn: 'Reading Hall TQB-301',
    nameJa: 'TQB-301閲覧室',
    buildingCode: 'TQB',
    floorNumber: 3,
    roomProfile: 'LIBRARY_STUDY',
    capacitySeats: 120,
    freePorts: 18,
    totalPorts: 24,
    noiseLevel: 'QUIET',
    hasNearWindow: true,
  },
  {
    code: 'TQB-801',
    nameVi: 'Phòng nghiên cứu TQB-801',
    nameEn: 'Research Room TQB-801',
    nameJa: 'TQB-801研究室',
    buildingCode: 'TQB',
    floorNumber: 8,
    roomProfile: 'LIBRARY_GROUP',
    capacitySeats: 48,
    freePorts: 0,
    totalPorts: 12,
    noiseLevel: 'MODERATE',
    hasNearWindow: true,
  },
];

const TQB_COUNTERS: readonly CounterFloorItem[] = [
  {
    id: 31,
    code: 'TQB-T3',
    buildingCode: 'TQB',
    floorNumber: 3,
    availableBatteries: 9,
    totalBatteries: 12,
    availableExtensionCords: 5,
    totalExtensionCords: 6,
  },
  {
    id: 32,
    code: 'TQB-T4',
    buildingCode: 'TQB',
    floorNumber: 4,
    availableBatteries: 0,
    totalBatteries: 10,
    availableExtensionCords: 2,
    totalExtensionCords: 4,
  },
];

function make36Desks(): DeskItem[] {
  const desks: DeskItem[] = [];
  let id = 1;
  for (let y = 1; y <= 9; y += 1) {
    for (let x = 1; x <= 4; x += 1) {
      const isCenter = x === 2 || x === 3;
      const status = isCenter
        ? 'NO_OUTLET'
        : y % 3 === 0
          ? 'IN_USE'
          : y === 5 && x === 4
            ? 'MAINTENANCE'
            : 'AVAILABLE';
      desks.push({
        id,
        deskCode: `${String.fromCharCode(64 + x)}${y}`,
        gridX: x,
        gridY: y,
        elevationLevel: y - 1,
        zone: x === 1 ? 'WALL_OUTLET' : x === 4 ? 'WINDOW_OUTLET' : 'CENTER_NO_OUTLET',
        hasOutlet: !isCenter,
        status,
        totalPorts: isCenter ? 0 : 2,
        freePorts: status === 'AVAILABLE' ? 2 : 0,
        outletTypes: isCenter ? [] : ['TWO_PIN', 'USB_C'],
        extensionCordRecommended: false,
        activeHolderMasked: status === 'IN_USE' ? '2023****' : null,
        lastVerifiedAt: null,
        ports: [],
      });
      id += 1;
    }
  }
  return desks;
}

describe('Round 18 Level 2 BuildingCutaway3D & Level 3 RoomBlueprint3D Parity', () => {
  it('steps TQB (floors 1..5 podium vs 6..10 tower) and D8 (floors 1..3 podium vs 4..11 tower) floor slabs to match Level 1 massing', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    const tqbPodium = computeCutawayFloorDimensions('TQB', 5, 13.9, 8.7);
    const tqbTower = computeCutawayFloorDimensions('TQB', 6, 13.9, 8.7);
    expect(tqbPodium.isTowerFloor).toBe(false);
    expect(tqbTower.isTowerFloor).toBe(true);
    expect(tqbTower.width).toBeCloseTo(13.9 * 0.62, 1);
    expect(tqbTower.depth).toBeCloseTo(8.7 * 0.58, 1);

    const d8Podium = computeCutawayFloorDimensions('D8', 3, 12, 8);
    const d8Tower = computeCutawayFloorDimensions('D8', 4, 12, 8);
    expect(d8Podium.isTowerFloor).toBe(false);
    expect(d8Tower.isTowerFloor).toBe(true);
    expect(d8Tower.width).toBeLessThan(d8Podium.width);
    expect(d8Tower.depth).toBeLessThan(d8Podium.depth);

    const palette = readSpatialThemePalette();
    const tqbBuilding = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'TQB')!;
    const { container, unmount } = render(
      <BuildingCutaway3D
        building={tqbBuilding}
        selectedFloorNumber={3}
        onSelectFloor={vi.fn()}
        buildingRooms={TQB_ROOMS}
        buildingCounters={TQB_COUNTERS}
        onSelectRoom={vi.fn()}
        palette={palette}
      />,
    );

    const floorGroups = Array.from(container.querySelectorAll('group[name^="floor-"]'));
    expect(floorGroups).toHaveLength(10);

    const floor5 = container.querySelector('group[name="floor-5"]')!;
    const floor6 = container.querySelector('group[name="floor-6"]')!;
    const floor5Scale = (floor5.querySelector('mesh')?.getAttribute('scale') ?? '')
      .split(',')
      .map(Number);
    const floor6Scale = (floor6.querySelector('mesh')?.getAttribute('scale') ?? '')
      .split(',')
      .map(Number);
    expect(floor6Scale[0]).toBeLessThan(floor5Scale[0]!);
    expect(floor6Scale[2]).toBeLessThan(floor5Scale[2]!);

    expect(container.querySelector('group[name="selected-floor-rim-3"]')).not.toBeNull();
    expect(container.querySelector('group[name="rooftop-crown"]')).not.toBeNull();
    expect(container.querySelector('group[name="lending-counter-TQB-T3"]')).not.toBeNull();
    expect(container.querySelector('group[name="lending-counter-TQB-T4"]')).not.toBeNull();
    expect(container.querySelectorAll('gridhelper')).toHaveLength(0);
    // Ensure zero data-* attributes leak onto R3F Three.js primitives (prevents WebGL crash).
    for (const threeEl of container.querySelectorAll('group, mesh')) {
      for (const attr of Array.from(threeEl.attributes)) {
        expect(attr.name.startsWith('data-')).toBe(false);
      }
    }

    unmount();
  });

  it('binds BuildingCutaway3D and RoomBlueprint3D architectural palettes to parent building in Light & Dark modes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    expect(resolveRoomBuildingCode({ buildingCode: '', code: 'D3,5-201' })).toBe('D3-5');
    expect(resolveRoomBuildingCode({ buildingCode: 'TQB', code: 'TQB-501' })).toBe('TQB');

    const tqbLightArch = getBuildingArchitecturalPalette('TQB', false);
    const d9LightArch = getBuildingArchitecturalPalette('D9', false);
    expect(tqbLightArch.glass.getHexString()).not.toBe(d9LightArch.glass.getHexString());

    document.documentElement.setAttribute('data-theme', 'dark');
    const darkPalette = readSpatialThemePalette();
    const tqbDarkArch = getBuildingArchitecturalPalette('TQB', true);
    expect(tqbDarkArch.wall.getHexString()).not.toBe(tqbLightArch.wall.getHexString());

    const d9Building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D9')!;
    const cutaway = render(
      <BuildingCutaway3D
        building={d9Building}
        selectedFloorNumber={1}
        onSelectFloor={vi.fn()}
        buildingRooms={TQB_ROOMS}
        buildingCounters={[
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
        ]}
        onSelectRoom={vi.fn()}
        palette={darkPalette}
      />,
    );
    expect(cutaway.container.querySelector('group[name="building-cutaway-D9"]')).not.toBeNull();
    expect(cutaway.container.querySelector('group[name="lending-counter-D9-T1"]')).not.toBeNull();
    cutaway.unmount();
  });

  it('renders 36-desk RoomBlueprint3D with shared geometries/materials, laptops, socket strips, bookshelves, and disposes deterministically under StrictMode', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    const geomDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    const texDisposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');

    const palette = readSpatialThemePalette();
    const lectureRoom: RoomDetailItem = {
      code: 'D9-306',
      nameVi: 'Giảng đường D9-306',
      nameEn: 'Hall D9-306',
      nameJa: 'D9-306大講義室',
      buildingCode: 'D9',
      floorNumber: 3,
      roomProfile: 'LECTURE_TIERED',
      capacitySeats: 144,
      layoutWidth: 4,
      layoutHeight: 9,
      noiseLevel: 'MODERATE',
      hasNearWindow: true,
    };

    const desks36 = make36Desks();
    const roomRender = render(
      <StrictMode>
        <RoomBlueprint3D
          room={lectureRoom}
          desks={desks36}
          selectedDeskId={1}
          activeUserDeskId={4}
          onSelectDesk={vi.fn()}
          palette={palette}
          reducedMotion
          hasActiveFilter
        />
      </StrictMode>,
    );

    expect(roomRender.container.querySelector('group[name="room-blueprint-D9"]')).not.toBeNull();
    expect(roomRender.container.querySelector('group[name="room-chalkboard"]')).not.toBeNull();
    expect(roomRender.container.querySelector('group[name="window-bay"]')).not.toBeNull();
    expect(roomRender.container.querySelectorAll('group[name^="socket-strip-"]').length).toBe(18);
    expect(roomRender.container.querySelectorAll('group[name="desk-laptop"]').length).toBe(6);
    // Shared geometries across all 36 desks keep child <boxGeometry> allocations at zero inside desks.
    expect(roomRender.container.querySelectorAll('boxgeometry')).toHaveLength(0);
    expect(roomRender.container.querySelectorAll('gridhelper')).toHaveLength(0);

    // Ensure zero data-* attributes leak onto R3F Three.js primitives in Level 3.
    for (const threeEl of roomRender.container.querySelectorAll('group, mesh')) {
      for (const attr of Array.from(threeEl.attributes)) {
        expect(attr.name.startsWith('data-')).toBe(false);
      }
    }

    roomRender.unmount();
    expect(geomDisposeSpy).toHaveBeenCalled();
    expect(matDisposeSpy).toHaveBeenCalled();
    expect(texDisposeSpy).toHaveBeenCalled();

    // Library room renders multi-toned bookshelves
    const libraryRender = render(
      <RoomBlueprint3D
        room={{
          ...lectureRoom,
          code: 'TQB-301',
          buildingCode: 'TQB',
          roomProfile: 'LIBRARY_STUDY',
        }}
        desks={desks36.slice(0, 8)}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectDesk={vi.fn()}
        palette={palette}
        reducedMotion
      />,
    );
    expect(libraryRender.container.querySelector('group[name="room-blueprint-TQB"]')).not.toBeNull();
    expect(libraryRender.container.querySelector('group[name="room-bookshelves"]')).not.toBeNull();
    libraryRender.unmount();

    const nonJsdomR3fErrors = consoleErrorSpy.mock.calls.filter((args) => {
      const msg = String(args[0] ?? '');
      return (
        !msg.includes('is unrecognized in this browser') &&
        !msg.includes('is using incorrect casing') &&
        !msg.includes('React does not recognize the `%s` prop on a DOM element') &&
        !msg.includes('Received `true` for a non-boolean attribute')
      );
    });
    expect(nonJsdomR3fErrors).toEqual([]);
  });

  it('does not add FLOOR_CUTAWAY_GAP to stair-core or rear-curtain-glass when top floor is selected', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    const palette = readSpatialThemePalette();
    const tqbBuilding = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'TQB')!;

    const topFloorRender = render(
      <BuildingCutaway3D
        building={tqbBuilding}
        selectedFloorNumber={10}
        onSelectFloor={vi.fn()}
        buildingRooms={TQB_ROOMS}
        buildingCounters={TQB_COUNTERS}
        onSelectRoom={vi.fn()}
        palette={palette}
      />,
    );
    const topStairScale = (
      topFloorRender.container
        .querySelector('mesh[name="stair-core"]')
        ?.getAttribute('scale') ?? ''
    )
      .split(',')
      .map(Number);
    const topGlassScale = (
      topFloorRender.container
        .querySelector('mesh[name="rear-curtain-glass-tower"]')
        ?.getAttribute('scale') ?? ''
    )
      .split(',')
      .map(Number);
    topFloorRender.unmount();

    const midFloorRender = render(
      <BuildingCutaway3D
        building={tqbBuilding}
        selectedFloorNumber={9}
        onSelectFloor={vi.fn()}
        buildingRooms={TQB_ROOMS}
        buildingCounters={TQB_COUNTERS}
        onSelectRoom={vi.fn()}
        palette={palette}
      />,
    );
    const midStairScale = (
      midFloorRender.container
        .querySelector('mesh[name="stair-core"]')
        ?.getAttribute('scale') ?? ''
    )
      .split(',')
      .map(Number);
    const midGlassScale = (
      midFloorRender.container
        .querySelector('mesh[name="rear-curtain-glass-tower"]')
        ?.getAttribute('scale') ?? ''
    )
      .split(',')
      .map(Number);
    midFloorRender.unmount();

    expect(topStairScale[1]).toBeCloseTo(24.8, 2);
    expect(midStairScale[1]).toBeCloseTo(25.9, 2);
    expect(topGlassScale[1]!).toBeLessThan(midGlassScale[1]!);
  });

  it('keeps Dark mode terrazzo and oak wood material albedos well-lit in Level 2 and Level 3', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    document.documentElement.setAttribute('data-theme', 'dark');
    const darkPalette = readSpatialThemePalette();

    const texturedDarkMaterials: THREE.MeshStandardMaterial[] = [];
    const origDispose = THREE.Material.prototype.dispose;
    vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (
      this: THREE.Material,
    ) {
      if (this instanceof THREE.MeshStandardMaterial && this.map) {
        texturedDarkMaterials.push(this);
      }
      origDispose.call(this);
    });

    const tqbBuilding = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'TQB')!;
    const cutaway = render(
      <BuildingCutaway3D
        building={tqbBuilding}
        selectedFloorNumber={3}
        onSelectFloor={vi.fn()}
        buildingRooms={TQB_ROOMS}
        buildingCounters={TQB_COUNTERS}
        onSelectRoom={vi.fn()}
        palette={darkPalette}
      />,
    );
    cutaway.unmount();

    const roomRender = render(
      <RoomBlueprint3D
        room={{
          code: 'TQB-301',
          nameVi: 'Phòng đọc TQB-301',
          nameEn: 'Reading Hall TQB-301',
          nameJa: 'TQB-301閲覧室',
          buildingCode: 'TQB',
          floorNumber: 3,
          roomProfile: 'LIBRARY_STUDY',
          capacitySeats: 120,
          layoutWidth: 4,
          layoutHeight: 4,
          noiseLevel: 'QUIET',
          hasNearWindow: true,
        }}
        desks={make36Desks().slice(0, 8)}
        selectedDeskId={null}
        activeUserDeskId={null}
        onSelectDesk={vi.fn()}
        palette={darkPalette}
        reducedMotion
      />,
    );
    roomRender.unmount();

    expect(texturedDarkMaterials.length).toBeGreaterThanOrEqual(6);
    const srgb = new THREE.Color();
    let warmOakCount = 0;
    for (const mat of texturedDarkMaterials) {
      mat.color.getRGB(srgb, THREE.SRGBColorSpace);
      // Every textured surface in Dark mode must stay clearly above deep bgSurface (rgb 21, 30, 41).
      expect(Math.max(srgb.r, srgb.g, srgb.b)).toBeGreaterThan(0.25);
      if (srgb.r > 0.6 && srgb.r > srgb.b) {
        warmOakCount += 1;
      }
    }
    expect(warmOakCount).toBeGreaterThanOrEqual(4);
  });

  it('R23 P3 fail-first: localizes BuildingCutaway3D floor plates (F1-F5 en / 1F-5F ja / T1-T5 vi), BuildingBlueprint2D roof floor chip, and RoomBlueprint3D fallback landmarkLabels', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const drawnTexts: string[] = [];
    const mockCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn((text: string) => {
        drawnTexts.push(text);
      }),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const palette = readSpatialThemePalette();
    const d9Building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D9')!;

    // English BuildingCutaway3D -> F1..F5, never T1..T5
    const enCutaway = render(
      <I18nProvider initialLanguage="en">
        <BuildingCutaway3D
          building={d9Building}
          selectedFloorNumber={3}
          onSelectFloor={vi.fn()}
          buildingRooms={[]}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </I18nProvider>,
    );
    expect(drawnTexts).toEqual(expect.arrayContaining(['F1', 'F2', 'F3', 'F4', 'F5']));
    expect(drawnTexts).not.toContain('T1');
    enCutaway.unmount();

    // Japanese BuildingCutaway3D -> 1F..5F, never T1..T5
    drawnTexts.length = 0;
    const jaCutaway = render(
      <I18nProvider initialLanguage="ja">
        <BuildingCutaway3D
          building={d9Building}
          selectedFloorNumber={3}
          onSelectFloor={vi.fn()}
          buildingRooms={[]}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </I18nProvider>,
    );
    expect(drawnTexts).toEqual(expect.arrayContaining(['1F', '2F', '3F', '4F', '5F']));
    expect(drawnTexts).not.toContain('T1');
    jaCutaway.unmount();

    // RoomBlueprint3D with omitted landmarkLabels -> uses localized getSpatialCopy('ja').level3
    drawnTexts.length = 0;
    const jaCopy = getSpatialCopy('ja').level3;
    const jaRoom = render(
      <I18nProvider initialLanguage="ja">
        <RoomBlueprint3D
          room={{
            code: 'D9-306',
            nameVi: 'D9-306',
            nameEn: 'D9-306',
            nameJa: 'D9-306',
            buildingCode: 'D9',
            floorNumber: 3,
            roomProfile: 'LECTURE_TIERED',
            capacitySeats: 144,
            layoutWidth: 4,
            layoutHeight: 4,
            noiseLevel: 'MODERATE',
            hasNearWindow: true,
          }}
          desks={make36Desks().slice(0, 4)}
          selectedDeskId={null}
          activeUserDeskId={null}
          onSelectDesk={vi.fn()}
          palette={palette}
          reducedMotion
        />
      </I18nProvider>,
    );
    expect(drawnTexts).toEqual(
      expect.arrayContaining([
        jaCopy.entranceDoorLabel,
        jaCopy.corridorPowerWallLabel,
        jaCopy.windowWallLandmarkLabel,
        jaCopy.podiumBoardLabel,
      ]),
    );
    expect(drawnTexts).not.toContain('ENTRANCE DOOR');
    jaRoom.unmount();

    // BuildingBlueprint2D roof crown uses floorChipLabel ('T5' in vi, 'F5' in en, '5F' in ja)
    const viBp = render(
      <I18nProvider initialLanguage="vi">
        <BuildingBlueprint2D
          mode="2d"
          buildings={[d9Building]}
          selectedBuildingCode="D9"
          selectedFloorNumber={3}
          onSelectFloor={vi.fn()}
          buildingRooms={[]}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          ariaLabel="D9 blueprint"
        />
      </I18nProvider>,
    );
    expect(screen.getByText('T5')).toBeTruthy();
    expect(screen.queryByText('5F')).toBeNull();
    viBp.unmount();
  });

  it('R24 S5: renders 2:1 floor badges clear of right slab edge with opaque cutout material and camera-facing useFrame sync', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    const palette = readSpatialThemePalette();
    const tcBuilding = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'TC')!;

    const { container, unmount } = render(
      <I18nProvider initialLanguage="vi">
        <BuildingCutaway3D
          building={tcBuilding}
          selectedFloorNumber={2}
          onSelectFloor={vi.fn()}
          buildingRooms={[]}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </I18nProvider>,
    );

    const floor1Group = container.querySelector('group[name="floor-1"]');
    expect(floor1Group).not.toBeNull();
    const floorMeshes = Array.from(floor1Group!.querySelectorAll('mesh'));
    const badgeMesh = floorMeshes.find((m) =>
      (m.getAttribute('position') ?? '').includes('8.7'),
    );
    expect(badgeMesh).toBeTruthy();
    expect(badgeMesh?.getAttribute('rotation')).toBe('-0.22,0.6,0.12');

    const badgeMat = badgeMesh?.querySelector('meshbasicmaterial');
    expect(badgeMat).not.toBeNull();
    expect(badgeMat?.getAttribute('alphatest')).toBe('0.5');
    expect(badgeMat?.getAttribute('opacity')).toBe('1');

    // Invoke registered useFrame callbacks with a mock camera quaternion (guards safely in jsdom, and copies when quaternion exists)
    const camQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0.55, 0.1));
    for (const cb of frameState.callbacks) {
      expect(() =>
        cb({ clock: { elapsedTime: 0 }, camera: { quaternion: camQuat } }, 0.016),
      ).not.toThrow();
    }

    const badgeQuat = new THREE.Quaternion();
    (badgeMesh as unknown as { quaternion: THREE.Quaternion }).quaternion = badgeQuat;
    for (const cb of frameState.callbacks) {
      cb({ clock: { elapsedTime: 0 }, camera: { quaternion: camQuat } }, 0.016);
    }
    expect(badgeQuat.equals(camQuat)).toBe(true);

    unmount();
  });

  it('R27b T1: mounts D8 11F BuildingCutaway3D under StrictMode with merged static meshes, safe useFrame scaling, and deterministic disposal', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installMockCanvasContext();
    const geomDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const matDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');

    const palette = readSpatialThemePalette();
    const d8Building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D8')!;
    const { container, unmount } = render(
      <StrictMode>
        <BuildingCutaway3D
          building={d8Building}
          selectedFloorNumber={1}
          onSelectFloor={vi.fn()}
          buildingRooms={TQB_ROOMS.map((r) => ({ ...r, buildingCode: 'D8', floorNumber: 2, viewOnly: true }))}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </StrictMode>,
    );

    expect(container.querySelectorAll('group[name^="floor-"]')).toHaveLength(11);
    expect(container.querySelector('mesh[name="cutaway-merged-walls"]')).not.toBeNull();
    expect(container.querySelector('mesh[name="cutaway-merged-parapet"]')).not.toBeNull();
    expect(container.querySelector('mesh[name="cutaway-merged-balustrades"]')).not.toBeNull();

    for (const cb of frameState.callbacks) {
      expect(() =>
        cb(
          {
            clock: { elapsedTime: 0 },
            camera: { quaternion: new THREE.Quaternion() },
          },
          0.016,
        ),
      ).not.toThrow();
    }

    unmount();
    expect(geomDisposeSpy).toHaveBeenCalled();
    expect(matDisposeSpy).toHaveBeenCalled();
  });
});
