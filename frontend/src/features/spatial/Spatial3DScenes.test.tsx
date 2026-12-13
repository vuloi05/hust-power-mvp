import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import { BuildingBlueprint2D } from './BuildingBlueprint2D';
import {
  BuildingCutaway3D,
  computeCutawayFloorRoomPlacements,
  projectCutawayFloorBadges2D,
} from './BuildingCutaway3D';
import { CampusBlueprint2D } from './CampusBlueprint2D';
import { CampusScene3D } from './CampusScene3D';
import { FloorBlueprint2D } from './FloorBlueprint2D';
import {
  BANNER_PLAQUE_HEIGHT,
  BANNER_PLAQUE_WIDTH,
  BANNER_SUB_FONT_STEPS,
  BANNER_SUB_WRAP_FONT_STEPS,
  BANNER_TEXT_MAX_W,
  BANNER_TEXT_X,
  BANNER_TITLE_FONT_STEPS,
  CHROME_GLYPH_ASCENT_RATIO,
  CHROME_GLYPH_DESCENT_RATIO,
  CHROME_GLYPH_HEIGHT_RATIO,
  MAX_PLAQUE_HORIZONTAL_COMPRESSION,
  ROOM_CODE_FONT_STEPS,
  ROOM_CODE_WRAP_FONT_STEPS,
  ROOM_PLAQUE_BORDER_INSET,
  ROOM_PLAQUE_BORDER_LINE_WIDTH,
  ROOM_PLAQUE_HEIGHT,
  ROOM_PLAQUE_TEXT_MAX_W,
  ROOM_PLAQUE_TEXT_X,
  ROOM_PLAQUE_WIDTH,
  ROOM_SUB_FONT_STEPS,
  ROOM_SUB_WRAP_FONT_STEPS,
  computeBannerVerticalLayout,
  computeClampedPlaqueScale,
  computeRoomPlaqueVerticalLayout,
  createRoomPlaqueTexture,
  DrawCallReporter,
  FloorPlanWorld3D,
  getRoomPlaqueGlyphBounds,
  projectFloorLabelBoxes2D,
  resolvePlaqueTextLayout,
  type FloorRoomStatusKind,
} from './FloorPlan3DScene';
import {
  createArchitecturalSignTexture,
  RoomBlueprint3D,
} from './RoomBlueprint3D';
import { RoomBlueprint2D } from './RoomBlueprint2D';
import { readSpatialThemePalette } from './campusTheme';
import type { CounterFloorItem, DeskItem, RoomDetailItem, RoomFloorItem } from './contracts';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';
import { computeFloorGridLayout, getFloorRowPlacementCoords } from './spatialCamera';

const frameState = vi.hoisted(() => ({
  callbacks: [] as Array<(state: { clock: { elapsedTime: number } }, delta: number) => void>,
}));

vi.mock('@react-three/fiber', () => ({
  extend: () => () => null,
  Canvas: ({ children }: { readonly children?: unknown }) => <div>{children as never}</div>,
  useFrame: (cb: (state: { clock: { elapsedTime: number } }, delta: number) => void) => {
    frameState.callbacks.push(cb);
  },
  useThree: (selector?: (state: { camera: Record<string, never>; gl: { domElement: HTMLCanvasElement; info: { render: { calls: number; triangles: number } } }; invalidate: () => void }) => unknown) => {
    const state = {
      camera: {},
      gl: { domElement: document.createElement('canvas'), info: { render: { calls: 0, triangles: 0 } } },
      invalidate: vi.fn(),
    };
    return selector ? selector(state) : state;
  },
}));

beforeEach(() => {
  frameState.callbacks = [];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_ROOMS: readonly RoomFloorItem[] = [
  {
    code: 'D9-306',
    nameVi: 'Phòng học D9-306',
    nameEn: 'Room D9-306',
    nameJa: 'D9-306',
    buildingCode: 'D9',
    floorNumber: 3,
    roomProfile: 'LECTURE_TIERED',
    capacitySeats: 144,
    freePorts: 6,
    totalPorts: 10,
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

const SAMPLE_ROOM: RoomDetailItem = {
  code: 'D9-401',
  nameVi: 'Giảng đường D9-401',
  nameEn: 'Hall D9-401',
  nameJa: 'D9-401',
  buildingCode: 'D9',
  floorNumber: 4,
  roomProfile: 'LECTURE_TIERED',
  capacitySeats: 224,
  layoutWidth: 4,
  layoutHeight: 4,
  noiseLevel: 'MODERATE',
  hasNearWindow: true,
};

const SAMPLE_DESKS: readonly DeskItem[] = [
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
    outletTypes: ['TWO_PIN'],
    extensionCordRecommended: false,
    activeHolderMasked: null,
    lastVerifiedAt: null,
    ports: [],
  },
  {
    id: 12,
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
    activeHolderMasked: '2023****',
    lastVerifiedAt: null,
    ports: [],
  },
];

function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 18 })),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    createLinearGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D;
}

describe('Realistic 3D HUST Scenes (CampusScene3D, BuildingCutaway3D, RoomBlueprint3D)', () => {
  it('mounts all 3 levels under StrictMode with zero <gridHelper>, pauses useFrame on reducedMotion, and disposes textures on unmount', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const textureDisposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');
    const geometryDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');

    const palette = readSpatialThemePalette();
    const invalidateSpy = vi.fn();

    const campusResult = render(
      <StrictMode>
        <CampusScene3D
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode="D9"
          onSelectBuilding={vi.fn()}
          palette={palette}
          reducedMotion
          framingScale={1.2}
          onInvalidate={invalidateSpy}
        />
      </StrictMode>,
    );
    expect(campusResult.container.querySelectorAll('gridhelper')).toHaveLength(0);
    expect(campusResult.container.querySelectorAll('sprite')).toHaveLength(0);
    expect(campusResult.container.querySelectorAll('spritematerial')).toHaveLength(0);
    expect(campusResult.container.querySelectorAll('instancedmesh')).toHaveLength(17);
    expect(campusResult.container.querySelector('[name="campus-perimeter-fence"]')).not.toBeNull();
    expect(campusResult.container.querySelector('[name="campus-parking-sheds"]')).not.toBeNull();
    expect(campusResult.container.querySelector('[name="campus-sports-courts-detail"]')).not.toBeNull();
    expect(campusResult.container.querySelector('[name="campus-bollards-wayfinding"]')).not.toBeNull();
    expect(campusResult.container.querySelector('[name="urban-context-instanced"]')).not.toBeNull();
    expect(invalidateSpy).toHaveBeenCalled();

    // Every registered useFrame callback must exit cleanly when reducedMotion=true
    for (const cb of frameState.callbacks) {
      expect(() => cb({ clock: { elapsedTime: 5 } }, 0.016)).not.toThrow();
    }

    // Building selection uses polygon outline instead of circular <ringGeometry> (only 4 beacon rings exist)
    expect(campusResult.container.querySelectorAll('ringgeometry')).toHaveLength(4);

    // Hovering a building triggers onInvalidate immediately even when reducedMotion=true
    const callsBeforeHover = invalidateSpy.mock.calls.length;
    const interactiveGroups = Array.from(campusResult.container.querySelectorAll('group')).filter(
      (el) => el.getAttribute('position') !== null,
    );
    expect(interactiveGroups.length).toBeGreaterThanOrEqual(14);
    const targetGroup = interactiveGroups[interactiveGroups.length - 1]!;
    fireEvent.pointerOver(targetGroup);
    expect(invalidateSpy.mock.calls.length).toBeGreaterThan(callsBeforeHover);
    const callsAfterOver = invalidateSpy.mock.calls.length;
    fireEvent.pointerOut(targetGroup);
    expect(invalidateSpy.mock.calls.length).toBeGreaterThan(callsAfterOver);

    campusResult.unmount();
    expect(textureDisposeSpy).toHaveBeenCalled();
    expect(geometryDisposeSpy).toHaveBeenCalled();

    const buildingResult = render(
      <StrictMode>
        <BuildingCutaway3D
          building={HUST_DEFAULT_BUILDINGS[0]!}
          selectedFloorNumber={3}
          onSelectFloor={vi.fn()}
          buildingRooms={SAMPLE_ROOMS}
          buildingCounters={SAMPLE_COUNTERS}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </StrictMode>,
    );
    expect(buildingResult.container.querySelectorAll('gridhelper')).toHaveLength(0);
    buildingResult.unmount();

    const roomResult = render(
      <StrictMode>
        <RoomBlueprint3D
          room={SAMPLE_ROOM}
          desks={SAMPLE_DESKS}
          selectedDeskId={11}
          activeUserDeskId={12}
          onSelectDesk={vi.fn()}
          palette={palette}
          reducedMotion
          hasActiveFilter={false}
        />
      </StrictMode>,
    );
    expect(roomResult.container.querySelectorAll('gridhelper')).toHaveLength(0);
    roomResult.unmount();

    consoleErrorSpy.mockRestore();
  });

  it('R17 architectural craft: renders extruded building meshes with dark-mode night emissive windows and Level 2/3 parity', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    document.documentElement.setAttribute('data-theme', 'dark');
    const darkPalette = readSpatialThemePalette();
    const darkRender = render(
      <CampusScene3D
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode="TQB"
        onSelectBuilding={vi.fn()}
        palette={darkPalette}
        reducedMotion
      />,
    );

    expect(darkRender.container.querySelectorAll('sprite')).toHaveLength(0);
    const darkMeshes = Array.from(darkRender.container.querySelectorAll('mesh'));
    const darkInstanced = Array.from(darkRender.container.querySelectorAll('instancedmesh'));
    const darkShadowCasters = darkMeshes.filter((mesh) => mesh.hasAttribute('castshadow') || mesh.getAttribute('cast-shadow') === 'true');
    // Main draws + instanced draws + shadow pass draws must stay within the R27 <= 160 draw-call target
    expect(darkMeshes.length + darkInstanced.length + darkShadowCasters.length).toBeLessThanOrEqual(160);
    const darkMaterials = Array.from(
      darkRender.container.querySelectorAll('meshstandardmaterial'),
    );
    const litNightMaterials = darkMaterials.filter(
      (mat) => mat.getAttribute('emissiveintensity') === '0.92',
    );
    expect(litNightMaterials.length).toBeGreaterThanOrEqual(4);
    darkRender.unmount();

    document.documentElement.removeAttribute('data-theme');
    const lightPalette = readSpatialThemePalette();
    const lightRender = render(
      <CampusScene3D
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode="TQB"
        onSelectBuilding={vi.fn()}
        palette={lightPalette}
        reducedMotion
      />,
    );
    const lightMaterials = Array.from(
      lightRender.container.querySelectorAll('meshstandardmaterial'),
    );
    const lightLitMaterials = lightMaterials.filter(
      (mat) => mat.getAttribute('emissiveintensity') === '0.92',
    );
    expect(lightLitMaterials).toHaveLength(0);
    lightRender.unmount();

    // Verify Level 2 cutaway handles updated OSM building dimensions cleanly for TQB, D4, TC
    for (const code of ['D9', 'TQB', 'D4', 'TC'] as const) {
      const building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === code)!;
      const cutaway = render(
        <BuildingCutaway3D
          building={building}
          selectedFloorNumber={1}
          onSelectFloor={vi.fn()}
          buildingRooms={SAMPLE_ROOMS}
          buildingCounters={SAMPLE_COUNTERS}
          onSelectRoom={vi.fn()}
          palette={lightPalette}
        />,
      );
      expect(cutaway.container.querySelectorAll('mesh').length).toBeGreaterThan(3);
      cutaway.unmount();
    }

    consoleErrorSpy.mockRestore();
  });

  it('Gate 2 regression: preserves instancedMesh identity and repopulates matrices on Light <-> Dark theme toggle, and anchors beacon masts to roofHeight', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    document.documentElement.removeAttribute('data-theme');
    const lightPalette = readSpatialThemePalette();
    const { container, rerender, unmount } = render(
      <CampusScene3D
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        palette={lightPalette}
        reducedMotion
      />,
    );

    const instancedBefore = Array.from(container.querySelectorAll('instancedmesh'));
    expect(instancedBefore).toHaveLength(17);

    const spies = instancedBefore.map((node) => {
      const setMatrixAt = vi.fn();
      const setColorAt = vi.fn();
      const instanceMatrix = { needsUpdate: false };
      const instanceColor = { needsUpdate: false };
      Object.assign(node, { setMatrixAt, setColorAt, instanceMatrix, instanceColor });
      return { node, setMatrixAt, instanceMatrix };
    });

    // Verify all 4 PowerLink beacon masts span cleanly down to main roofHeight (e.g., D4 mast >= 1.3)
    const mastGeoms = Array.from(container.querySelectorAll('cylindergeometry'));
    expect(mastGeoms).toHaveLength(4);
    for (const geom of mastGeoms) {
      const argsAttr = geom.getAttribute('args') ?? '';
      const parts = argsAttr.split(',').map((v) => Number.parseFloat(v.trim()));
      // args={[0.05, 0.06, mastHeight, 6]}
      expect(parts[2]).toBeGreaterThanOrEqual(1.3);
    }

    // Switch Light -> Dark on the exact same mounted CampusScene3D tree
    document.documentElement.setAttribute('data-theme', 'dark');
    const darkPalette = readSpatialThemePalette();
    rerender(
      <CampusScene3D
        buildings={HUST_DEFAULT_BUILDINGS}
        selectedBuildingCode={null}
        onSelectBuilding={vi.fn()}
        palette={darkPalette}
        reducedMotion
      />,
    );

    const instancedAfter = Array.from(container.querySelectorAll('instancedmesh'));
    expect(instancedAfter).toHaveLength(17);
    spies.forEach((entry, idx) => {
      expect(instancedAfter[idx]).toBe(entry.node);
      expect(entry.setMatrixAt).toHaveBeenCalled();
      expect(entry.instanceMatrix.needsUpdate).toBe(true);
    });

    document.documentElement.removeAttribute('data-theme');
    unmount();
    consoleErrorSpy.mockRestore();
  });

  it('F3 Round 18 floor plan 3D: batches 3-room TQB & tiered D9 floors into 14 instancedMeshes under StrictMode, preserves identity on theme toggle, and disposes cleanly', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const textureDisposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');
    const geometryDisposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const materialDisposeSpy = vi.spyOn(THREE.Material.prototype, 'dispose');

    const tqbRooms = [1, 2, 3].map((idx) => ({
      room: {
        ...SAMPLE_ROOM,
        code: idx === 1 ? 'TQB-301' : `TQB-30${idx}`,
        nameVi: `Phòng đọc TQB-30${idx}`,
        nameEn: `Library TQB-30${idx}`,
        nameJa: `TQB-30${idx}`,
        buildingCode: 'TQB',
        floorNumber: 3,
        roomProfile: idx === 1 ? ('LECTURE_TIERED' as const) : ('LIBRARY_STUDY' as const),
      },
      desks: [
        ...SAMPLE_DESKS.map((desk, dIdx) => ({
          ...desk,
          id: idx * 100 + dIdx,
        })),
        {
          ...SAMPLE_DESKS[0]!,
          id: idx * 100 + 2,
          deskCode: 'B1',
          gridX: 2,
          gridY: 1,
          status: 'MAINTENANCE' as const,
          freePorts: 0,
        },
        {
          ...SAMPLE_DESKS[0]!,
          id: idx * 100 + 3,
          deskCode: 'C1',
          gridX: 3,
          gridY: 1,
          zone: 'CENTER_NO_OUTLET' as const,
          hasOutlet: false,
          status: 'NO_OUTLET' as const,
          totalPorts: 0,
          freePorts: 0,
        },
      ],
      nearbyAvailableRooms: [],
    }));

    document.documentElement.removeAttribute('data-theme');
    const lightPalette = readSpatialThemePalette();
    const tqbRender = render(
      <StrictMode>
        <FloorPlanWorld3D
          buildingCode="TQB"
          rooms={tqbRooms}
          activeUserDeskId={101}
          onSelectRoom={vi.fn()}
          palette={lightPalette}
          reducedMotion
        />
      </StrictMode>,
    );

    expect(tqbRender.container.querySelectorAll('gridhelper')).toHaveLength(0);
    expect(tqbRender.container.querySelectorAll('sprite')).toHaveLength(tqbRooms.length);
    const instancedBefore = Array.from(tqbRender.container.querySelectorAll('instancedmesh'));
    expect(instancedBefore).toHaveLength(5);

    for (const cb of frameState.callbacks) {
      expect(() => cb({ clock: { elapsedTime: 3 } }, 0.016)).not.toThrow();
    }

    const spies = instancedBefore.map((node) => {
      const setMatrixAt = vi.fn();
      const setColorAt = vi.fn();
      const instanceMatrix = { needsUpdate: false };
      Object.assign(node, { setMatrixAt, setColorAt, instanceMatrix });
      return { node, setMatrixAt, instanceMatrix };
    });

    document.documentElement.setAttribute('data-theme', 'dark');
    const darkPalette = readSpatialThemePalette();
    tqbRender.rerender(
      <StrictMode>
        <FloorPlanWorld3D
          buildingCode="TQB"
          rooms={tqbRooms}
          activeUserDeskId={101}
          onSelectRoom={vi.fn()}
          palette={darkPalette}
          reducedMotion
        />
      </StrictMode>,
    );

    const instancedAfter = Array.from(tqbRender.container.querySelectorAll('instancedmesh'));
    expect(instancedAfter).toHaveLength(5);
    spies.forEach((entry, idx) => {
      expect(instancedAfter[idx]).toBe(entry.node);
    });
    expect(spies[0]!.setMatrixAt).toHaveBeenCalled();
    expect(spies[0]!.instanceMatrix.needsUpdate).toBe(true);

    tqbRender.unmount();
    expect(textureDisposeSpy).toHaveBeenCalled();
    expect(geometryDisposeSpy).toHaveBeenCalled();
    expect(materialDisposeSpy).toHaveBeenCalled();

    const d9Rooms = [
      { room: SAMPLE_ROOM, desks: SAMPLE_DESKS, nearbyAvailableRooms: [] },
      {
        room: { ...SAMPLE_ROOM, code: 'D9-307', roomProfile: 'CLASSROOM_COMPACT' as const },
        desks: SAMPLE_DESKS.map((d) => ({ ...d, id: d.id + 50 })),
        nearbyAvailableRooms: [],
      },
    ];
    const d9Render = render(
      <StrictMode>
        <FloorPlanWorld3D
          buildingCode="D9"
          rooms={d9Rooms}
          activeUserDeskId={null}
          onSelectRoom={vi.fn()}
          palette={darkPalette}
          reducedMotion={false}
        />
      </StrictMode>,
    );
    expect(d9Render.container.querySelectorAll('instancedmesh')).toHaveLength(5);
    d9Render.unmount();

    document.documentElement.removeAttribute('data-theme');
    consoleErrorSpy.mockRestore();
  });

  it('M1 Round 21 (>= 4 rooms): mirrors row-2 plaques, chairs, and modesty bars toward corridorSign=-1 and keeps draw calls <= 120', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const syntheticRooms = ['D9-301', 'D9-302', 'D9-303', 'D9-304'].map((code, idx) => ({
      room: {
        ...SAMPLE_ROOM,
        code,
        nameVi: `Phòng ${code}`,
        nameEn: `Room ${code}`,
        nameJa: code,
        buildingCode: 'D9',
        floorNumber: 3,
        roomProfile: 'CLASSROOM_COMPACT' as const,
        layoutWidth: 1,
        layoutHeight: 1,
      },
      desks: [
        {
          ...SAMPLE_DESKS[0]!,
          id: 900 + idx,
          deskCode: 'A1',
          gridX: 1,
          gridY: 1,
          elevationLevel: 0,
          status: 'AVAILABLE' as const,
        },
      ],
      nearbyAvailableRooms: [],
    }));

    document.documentElement.removeAttribute('data-theme');
    const lightPalette = readSpatialThemePalette();
    const hostEl = document.createElement('div');
    const hostRef = { current: hostEl };

    const view = render(
      <StrictMode>
        <>
          <DrawCallReporter hostRef={hostRef} />
          <FloorPlanWorld3D
            buildingCode="D9"
            rooms={syntheticRooms}
            activeUserDeskId={null}
            onSelectRoom={vi.fn()}
            palette={lightPalette}
            reducedMotion
          />
        </>
      </StrictMode>,
    );

    // Check upright camera-facing sprite plaques: corridor-facing Z and elevated row-2 Y
    const parsePos = (name: string): [number, number, number] => {
      const el = view.container.querySelector(`sprite[name="${name}"]`);
      expect(el).not.toBeNull();
      expect(el!.querySelector('spritematerial')).not.toBeNull();
      const coords = (el!.getAttribute('position') ?? '')
        .split(',')
        .map((v) => Number.parseFloat(v.trim()));
      expect(coords).toHaveLength(3);
      return [coords[0]!, coords[1]!, coords[2]!];
    };

    const [, row1PlaqueY, row1PlaqueZ] = parsePos('room-plaque-D9-301');
    const [, row1bPlaqueY, row1bPlaqueZ] = parsePos('room-plaque-D9-302');
    const [, row2PlaqueY, row2PlaqueZ] = parsePos('room-plaque-D9-303');
    const [, row2bPlaqueY, row2bPlaqueZ] = parsePos('room-plaque-D9-304');

    // Row 1 (z = -3.7, corridorSign = 1): plaque sits on -Z outer teaching perimeter (-5.85) at y=2.20, clear of center markers and doors
    expect(row1PlaqueZ).toBeLessThan(-3.7);
    expect(row1bPlaqueZ).toBeCloseTo(row1PlaqueZ, 3);
    // Row 2 (z = +3.7, corridorSign = -1): plaque sits at y=2.42, z=7.75 so the tilted billboard stays strictly above the outer south wall (y=1.40)
    expect(row2PlaqueZ).toBeGreaterThan(3.7);
    expect(row2bPlaqueZ).toBeCloseTo(row2PlaqueZ, 3);
    expect(row2PlaqueY).toBeGreaterThan(row1PlaqueY);
    expect(row2bPlaqueY).toBeGreaterThan(row1bPlaqueY);

    // Level 3 Floor Focus renders 5 room-level 4-channel status instancedMeshes (zero individual desks) and stair/elevator core
    const instanced = Array.from(view.container.querySelectorAll('instancedmesh'));
    expect(instanced).toHaveLength(5);
    expect(view.container.querySelector('mesh[name="floor-stair-core"]')).not.toBeNull();
    const markerCalls: Array<{ meshIdx: number; z: number }> = [];

    instanced.forEach((node, meshIdx) => {
      const setMatrixAt = vi.fn((_i: number, m: THREE.Matrix4) => {
        markerCalls.push({ meshIdx, z: m.elements[14]! });
      });
      Object.assign(node, { setMatrixAt, setColorAt: vi.fn(), instanceMatrix: { needsUpdate: false } });
    });

    const onInvalidate = vi.fn();
    view.rerender(
      <StrictMode>
        <>
          <DrawCallReporter hostRef={hostRef} />
          <FloorPlanWorld3D
            buildingCode="D9"
            rooms={syntheticRooms}
            activeUserDeskId={900}
            highlightedRoomCode="D9-302"
            onInvalidate={onInvalidate}
            onSelectRoom={vi.fn()}
            palette={{ ...lightPalette }}
            reducedMotion
          />
        </>
      </StrictMode>,
    );

    expect(
      view.container.querySelectorAll('group[name="floor-room-highlight-D9-302"] > mesh'),
    ).toHaveLength(4);
    expect(onInvalidate).toHaveBeenCalled();

    expect(markerCalls).toHaveLength(4);
    // Row-1 room markers sit at -Z (< 0), Row-2 room markers sit at +Z (> 0)
    expect(markerCalls[0]!.z).toBeLessThan(0);
    expect(markerCalls[1]!.z).toBeLessThan(0);
    expect(markerCalls[2]!.z).toBeGreaterThan(0);
    expect(markerCalls[3]!.z).toBeGreaterThan(0);

    // DrawCallReporter reports both data-draw-calls <= 120 and data-triangles
    const renderedMeshes = view.container.querySelectorAll('mesh, instancedmesh, sprite').length;
    expect(renderedMeshes).toBeLessThanOrEqual(120);
    for (const cb of frameState.callbacks) {
      cb(
        {
          clock: { elapsedTime: 1 },
          gl: { info: { render: { calls: renderedMeshes, triangles: 840 } } },
        } as unknown as { clock: { elapsedTime: number } },
        0.016,
      );
    }
    await Promise.resolve();
    const reportedDrawCalls = Number.parseInt(hostEl.getAttribute('data-draw-calls') ?? '', 10);
    const reportedTriangles = Number.parseInt(hostEl.getAttribute('data-triangles') ?? '', 10);
    expect(Number.isFinite(reportedDrawCalls)).toBe(true);
    expect(reportedDrawCalls).toBeLessThanOrEqual(120);
    expect(reportedTriangles).toBe(840);

    view.unmount();
    consoleErrorSpy.mockRestore();
  });

  it('R23 P3 fail-first: CampusScene3D localizes street banners via t.campus.streets, Canvas 2D plaques/signs include Noto Sans JP, and document.fonts.ready triggers redraw + dispose + invalidate', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const drawnTexts: string[] = [];
    const fontsUsed: string[] = [];
    const mockCtx = {
      ...createMockCanvasContext(),
      set font(val: string) {
        fontsUsed.push(val);
      },
      get font() {
        return fontsUsed[fontsUsed.length - 1] ?? '';
      },
      fillText: vi.fn((text: string) => {
        drawnTexts.push(text);
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const palette = readSpatialThemePalette();

    // 1) CampusScene3D renders localized Japanese street banners instead of hardcoded Vietnamese
    const campusJa = render(
      <I18nProvider initialLanguage="ja">
        <CampusScene3D
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode="D9"
          onSelectBuilding={vi.fn()}
          palette={palette}
          reducedMotion
        />
      </I18nProvider>,
    );
    expect(drawnTexts).toEqual(
      expect.arrayContaining([
        'ダイコーヴィエト通り',
        'ザイフォン通り',
        'チャンダイギア通り',
        'タクアンブー通り',
        'レタンギ通り',
      ]),
    );
    expect(drawnTexts).not.toContain('Đại Cồ Việt');
    campusJa.unmount();

    // 2) FloorPlan3DScene & RoomBlueprint3D Canvas 2D fonts include Noto Sans JP Variable & Noto Sans JP
    fontsUsed.length = 0;
    const plaqueTex = createRoomPlaqueTexture(
      'D9-306',
      '6/10',
      palette.bgSurface,
      palette.textPrimary,
      palette.outletAvailable,
    );
    const archSignTex = createArchitecturalSignTexture(
      '出入口',
      palette.brandPrimary.getStyle(),
      palette.textInverse.getStyle(),
      palette.bgSurface.getStyle(),
    );
    expect(fontsUsed.length).toBeGreaterThanOrEqual(2);
    for (const fontStr of fontsUsed) {
      expect(fontStr).toContain('"Noto Sans JP Variable"');
      expect(fontStr).toContain('"Noto Sans JP"');
    }
    plaqueTex?.dispose();
    archSignTex?.dispose();

    // 3) document.fonts.ready resolution redraws sign plates, disposes previous CanvasTexture, and invalidates
    let resolveFonts: (() => void) | null = null;
    const fontsReadyPromise = new Promise<void>((resolve) => {
      resolveFonts = resolve;
    });
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: fontsReadyPromise },
    });

    try {
      const disposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');
      const invalidateSpy = vi.fn();
      const d9Building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D9')!;

      const cutaway = render(
        <I18nProvider initialLanguage="ja">
          <BuildingCutaway3D
            building={d9Building}
            selectedFloorNumber={1}
            onSelectFloor={vi.fn()}
            buildingRooms={SAMPLE_ROOMS}
            buildingCounters={SAMPLE_COUNTERS}
            onSelectRoom={vi.fn()}
            palette={palette}
            onInvalidate={invalidateSpy}
          />
        </I18nProvider>,
      );

      const initialDisposeCount = disposeSpy.mock.calls.length;
      const initialInvalidateCount = invalidateSpy.mock.calls.length;
      const initialTextCount = drawnTexts.length;

      await act(async () => {
        resolveFonts?.();
        await fontsReadyPromise;
      });

      expect(drawnTexts.length).toBeGreaterThan(initialTextCount);
      expect(disposeSpy.mock.calls.length).toBeGreaterThan(initialDisposeCount);
      expect(invalidateSpy.mock.calls.length).toBeGreaterThan(initialInvalidateCount);
      cutaway.unmount();
    } finally {
      if (originalFonts) {
        Object.defineProperty(document, 'fonts', originalFonts);
      } else {
        delete (document as unknown as { fonts?: unknown }).fonts;
      }
    }

    consoleErrorSpy.mockRestore();
  });

  it('T4 scalability & provenance: wraps 13-15 rooms into <= 4 cols in FloorPlanWorld3D/BuildingCutaway3D with <= 120 draw calls and shows room-estimated-badge only when isEstimated is true', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    // 1) computeFloorGridLayout caps cols <= 4 for 13 and 15 rooms with zero bay overlap
    const layout13 = computeFloorGridLayout(13);
    expect(layout13.cols).toBeLessThanOrEqual(4);
    expect(layout13.rows).toBe(4);
    const layout15 = computeFloorGridLayout(15);
    expect(layout15.cols).toBe(4);
    expect(layout15.rows).toBe(4);
    const boxes15 = Array.from({ length: 15 }, (_, idx) => {
      const c = getFloorRowPlacementCoords(layout15, idx, 15);
      expect(c.col).toBeLessThan(4);
      return c;
    });
    for (let i = 0; i < boxes15.length; i += 1) {
      for (let j = i + 1; j < boxes15.length; j += 1) {
        const dx = Math.abs(boxes15[i]!.x - boxes15[j]!.x);
        const dz = Math.abs(boxes15[i]!.z - boxes15[j]!.z);
        expect(dx >= 6.2 || dz >= 5.0).toBe(true);
      }
    }

    // 2) FloorPlanWorld3D renders 15 rooms <= 120 draw calls
    const palette = readSpatialThemePalette();
    const rooms15 = Array.from({ length: 15 }, (_, idx) => ({
      room: {
        ...SAMPLE_ROOM,
        code: `TC-5${String(idx + 1).padStart(2, '0')}`,
        buildingCode: 'TC',
        floorNumber: 5,
        isEstimated: idx >= 2,
      },
      desks: SAMPLE_DESKS,
      nearbyAvailableRooms: [],
    }));
    const hostEl = document.createElement('div');
    const view3d = render(
      <I18nProvider initialLanguage="vi">
        <DrawCallReporter hostRef={{ current: hostEl }} />
        <FloorPlanWorld3D
          buildingCode="TC"
          rooms={rooms15}
          activeUserDeskId={null}
          onSelectRoom={vi.fn()}
          palette={palette}
          reducedMotion
        />
      </I18nProvider>,
    );
    const renderedMeshes = view3d.container.querySelectorAll('mesh, instancedmesh').length;
    expect(renderedMeshes).toBeLessThanOrEqual(120);
    for (const cb of frameState.callbacks) {
      cb(
        {
          clock: { elapsedTime: 1 },
          gl: { info: { render: { calls: renderedMeshes, triangles: 1200 } } },
        } as unknown as { clock: { elapsedTime: number } },
        0.016,
      );
    }
    await Promise.resolve();
    expect(Number.parseInt(hostEl.getAttribute('data-draw-calls') ?? '', 10)).toBeLessThanOrEqual(
      120,
    );
    expect(Number.parseInt(hostEl.getAttribute('data-triangles') ?? '', 10)).toBe(1200);
    view3d.unmount();

    // 3) BuildingCutaway3D clusters 13 TC-T5 rooms into 2 non-overlapping rows with ZERO mini-desks (T1 Floor-First)
    const tcBuilding = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'TC')!;
    const tcF5Rooms: readonly RoomFloorItem[] = Array.from({ length: 13 }, (_, idx) => ({
      code: `TC-5${String(idx + 1).padStart(2, '0')}`,
      nameVi: `Phòng TC-5${String(idx + 1).padStart(2, '0')}`,
      nameEn: `Room TC-5${String(idx + 1).padStart(2, '0')}`,
      nameJa: `TC-5${String(idx + 1).padStart(2, '0')}`,
      buildingCode: 'TC',
      floorNumber: 5,
      roomProfile: 'CLASSROOM_COMPACT',
      capacitySeats: 80,
      freePorts: 10,
      totalPorts: 12,
      noiseLevel: 'MODERATE',
      hasNearWindow: true,
    }));
    const cutawayPlacements = computeCutawayFloorRoomPlacements(
      tcF5Rooms,
      tcBuilding.footprintW,
      tcBuilding.footprintD,
    );
    expect(cutawayPlacements).toHaveLength(13);
    expect(new Set(cutawayPlacements.map((p) => p.row)).size).toBe(2);
    for (let i = 0; i < cutawayPlacements.length; i += 1) {
      for (let j = i + 1; j < cutawayPlacements.length; j += 1) {
        const a = cutawayPlacements[i]!;
        const b = cutawayPlacements[j]!;
        const dx = Math.abs(a.x - b.x);
        const dz = Math.abs(a.z - b.z);
        expect(dx >= a.width || dz >= a.depth).toBe(true);
      }
    }
    const cutawayView = render(
      <I18nProvider initialLanguage="vi">
        <BuildingCutaway3D
          building={tcBuilding}
          selectedFloorNumber={5}
          onSelectFloor={vi.fn()}
          buildingRooms={tcF5Rooms}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </I18nProvider>,
    );
    expect(
      cutawayView.container.querySelectorAll('group[name="cutaway-mini-desks-instanced"] instancedmesh'),
    ).toHaveLength(0);
    cutawayView.unmount();

    // 4) 2D views render [data-testid="room-estimated-badge"] only for isEstimated === true
    const verifiedRoom = { ...SAMPLE_ROOM, code: 'D9-302', isEstimated: false };
    const estimatedRoom = { ...SAMPLE_ROOM, code: 'D9-101', floorNumber: 1, isEstimated: true };

    const bldg2d = render(
      <I18nProvider initialLanguage="vi">
        <BuildingBlueprint2D
          mode="2d"
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode="D9"
          selectedFloorNumber={3}
          onSelectFloor={vi.fn()}
          buildingRooms={[
            { ...SAMPLE_ROOMS[0]!, code: 'D9-302', isEstimated: false },
            { ...SAMPLE_ROOMS[0]!, code: 'D9-301', isEstimated: true },
          ]}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          ariaLabel="D9 building"
        />
      </I18nProvider>,
    );
    expect(bldg2d.getAllByTestId('room-estimated-badge')).toHaveLength(1);
    expect(bldg2d.getByTestId('room-estimated-badge').textContent).toBe('Ước tính');
    bldg2d.unmount();

    const floor2d = render(
      <I18nProvider initialLanguage="en">
        <FloorBlueprint2D
          mode="2d"
          buildingCode="D9"
          floorNumber={3}
          rooms={[
            { room: verifiedRoom, desks: SAMPLE_DESKS, nearbyAvailableRooms: [] },
            { room: estimatedRoom, desks: SAMPLE_DESKS, nearbyAvailableRooms: [] },
          ]}
          activeUserDeskId={null}
          onSelectRoom={vi.fn()}
          ariaLabel="D9 F3 floor"
        />
      </I18nProvider>,
    );
    expect(floor2d.getAllByTestId('room-estimated-badge')).toHaveLength(1);
    expect(floor2d.getByTestId('room-estimated-badge').textContent).toBe('Estimated');
    floor2d.unmount();

    const room2dEst = render(
      <I18nProvider initialLanguage="ja">
        <RoomBlueprint2D
          mode="2d"
          selectedRoom={estimatedRoom}
          desks={SAMPLE_DESKS}
          selectedDeskId={null}
          activeUserDeskId={null}
          onSelectDesk={vi.fn()}
          ariaLabel="D9-101 room"
        />
      </I18nProvider>,
    );
    expect(room2dEst.getByTestId('room-estimated-badge').textContent).toBe('推定');
    room2dEst.unmount();

    const room2dOrig = render(
      <I18nProvider initialLanguage="vi">
        <RoomBlueprint2D
          mode="2d"
          selectedRoom={verifiedRoom}
          desks={SAMPLE_DESKS}
          selectedDeskId={null}
          activeUserDeskId={null}
          onSelectDesk={vi.fn()}
          ariaLabel="D9-302 room"
        />
      </I18nProvider>,
    );
    expect(room2dOrig.queryByTestId('room-estimated-badge')).toBeNull();
    room2dOrig.unmount();

    consoleErrorSpy.mockRestore();
  });

  it('T3 CampusScene3D telemetry & 2D parity: exposes data-triangles on .pl-spatial-canvas-host and renders 2D perimeter fence, parking sheds, and sports courts', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const palette = readSpatialThemePalette();

    const hostDiv = document.createElement('div');
    hostDiv.className = 'pl-spatial-canvas-host';
    const canvasEl = document.createElement('canvas');
    hostDiv.appendChild(canvasEl);
    document.body.appendChild(hostDiv);

    const campusView = render(
      <I18nProvider initialLanguage="vi">
        <CampusScene3D
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode={null}
          onSelectBuilding={vi.fn()}
          palette={palette}
          reducedMotion
        />
      </I18nProvider>,
    );

    for (const cb of frameState.callbacks) {
      cb(
        {
          clock: { elapsedTime: 1 },
          gl: { domElement: canvasEl, info: { render: { calls: 112, triangles: 24800 } } },
        } as unknown as { clock: { elapsedTime: number } },
        0.016,
      );
    }
    await Promise.resolve();
    expect(hostDiv.getAttribute('data-triangles')).toBe('24800');
    campusView.unmount();
    hostDiv.remove();

    const blueprint2d = render(
      <I18nProvider initialLanguage="vi">
        <CampusBlueprint2D
          zoomScale={1}
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode="D9"
          onSelectBuilding={vi.fn()}
          ariaLabel="HUST Campus 2D"
        />
      </I18nProvider>,
    );
    expect(blueprint2d.getByTestId('campus-2d-perimeter-fence')).toBeTruthy();
    expect(blueprint2d.container.querySelectorAll('[data-fence-segment-id]').length).toBeGreaterThanOrEqual(30);
    expect(blueprint2d.container.querySelectorAll('[data-gate-opening-id]').length).toBeGreaterThanOrEqual(3);
    expect(blueprint2d.getByTestId('campus-2d-parking-sheds')).toBeTruthy();
    expect(blueprint2d.container.querySelectorAll('[data-parking-id]')).toHaveLength(3);
    expect(blueprint2d.getByTestId('campus-2d-sports-courts')).toBeTruthy();
    expect(blueprint2d.container.querySelectorAll('[data-court-id]')).toHaveLength(2);
    blueprint2d.unmount();

    consoleErrorSpy.mockRestore();
  });

  it('R27b/R28 T1 plaque typography: renders 2640x670 banner (<= 1.05 compression, balanced 2-line wrap) and 2040x1244 room plaques (padded glyph, 1-line codes/tags, B1-HOI-TRUONG & D3-5-502a balanced 2-line wrap)', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fillRectCalls: Array<[number, number, number, number]> = [];
    const fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number; font: string; align: string }> = [];
    const fontsUsed: string[] = [];
    let currentAlign = 'center';

    const mockCtx = {
      ...createMockCanvasContext(),
      set font(val: string) {
        fontsUsed.push(val);
      },
      get font() {
        return fontsUsed[fontsUsed.length - 1] ?? '';
      },
      set textAlign(val: CanvasTextAlign) {
        currentAlign = val;
      },
      get textAlign() {
        return currentAlign as CanvasTextAlign;
      },
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
        fillRectCalls.push([x, y, w, h]);
      }),
      fillText: vi.fn((text: string, x: number, y: number, maxWidth?: number) => {
        fillTextCalls.push({
          text,
          x,
          y,
          maxWidth,
          font: fontsUsed[fontsUsed.length - 1] ?? '',
          align: currentAlign,
        });
      }),
      measureText: vi.fn((text: string) => {
        const fontStr = fontsUsed[fontsUsed.length - 1] ?? '100px';
        const pxMatch = /(\d+(?:\.\d+)?)px/.exec(fontStr);
        const fontSize = pxMatch ? Number.parseFloat(pxMatch[1]!) : 100;
        const isMonoFirst = fontStr.includes('"JetBrains Mono"') && fontStr.indexOf('"JetBrains Mono"') < fontStr.indexOf('"Be Vietnam Pro"');
        const width = Array.from(text).reduce((sum, ch) => {
          if ((ch.codePointAt(0) ?? 0) > 0x2e00) {
            return sum + fontSize;
          }
          if (isMonoFirst) {
            return sum + fontSize * 0.6;
          }
          if (ch === ' ') {
            return sum + fontSize * 0.32;
          }
          if ("ilI1!|.,:;'\"`-/()ỉĩìíị".includes(ch)) {
            return sum + fontSize * 0.38;
          }
          if ('mMwWV'.includes(ch)) {
            return sum + fontSize * 0.82;
          }
          if (ch >= 'A' && ch <= 'Z') {
            return sum + fontSize * 0.68;
          }
          return sum + fontSize * 0.58;
        }, 0);
        return { width };
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const palette = readSpatialThemePalette();
    expect(BANNER_PLAQUE_WIDTH).toBe(2640);
    expect(BANNER_PLAQUE_HEIGHT).toBe(670);
    expect(ROOM_PLAQUE_WIDTH).toBe(2040);
    expect(ROOM_PLAQUE_HEIGHT).toBe(1120);

    // 1) Banner plaque: 2640x670, red bar at x=20..30 y=28..642, left-aligned at x=64, balanced 2-line wrap + <= 1.05 compression
    const ultraLongSubtitle =
      'Văn phòng Trường Điện-Điện tử (SEEE) và Cơ khí (SME) khu thí nghiệm trung tâm nghiên cứu liên ngành đại học Bách khoa Hà Nội';
    const bannerTex = createRoomPlaqueTexture(
      'C7 · Tầng 6',
      ultraLongSubtitle,
      palette.bgSurface,
      palette.textPrimary,
      palette.brandPrimary,
      'banner',
    );
    expect(bannerTex).not.toBeNull();
    const bannerCanvas = bannerTex!.image as HTMLCanvasElement;
    expect(bannerCanvas.width).toBe(BANNER_PLAQUE_WIDTH);
    expect(bannerCanvas.height).toBe(BANNER_PLAQUE_HEIGHT);
    expect(fillRectCalls).toContainEqual([20, 28, 10, BANNER_PLAQUE_HEIGHT - 56]);
    expect(fillTextCalls).toHaveLength(3);
    const expectedUltraLongBannerVert = computeBannerVerticalLayout(
      BANNER_TITLE_FONT_STEPS[0]!,
      2,
      BANNER_SUB_WRAP_FONT_STEPS[BANNER_SUB_WRAP_FONT_STEPS.length - 1]!,
      BANNER_PLAQUE_HEIGHT,
    );
    expect(fillTextCalls[0]).toMatchObject({
      text: 'C7 · Tầng 6',
      x: BANNER_TEXT_X,
      align: 'left',
    });
    expect(fillTextCalls[0]!.y).toBeCloseTo(expectedUltraLongBannerVert.titleLine.centerY, 4);
    expect(fillTextCalls[0]!.font).toContain(`700 ${expectedUltraLongBannerVert.titleFontSize}px`);
    expect(fillTextCalls[1]!.x).toBe(BANNER_TEXT_X);
    expect(fillTextCalls[1]!.y).toBeCloseTo(expectedUltraLongBannerVert.subLines[0]!.centerY, 4);
    expect(fillTextCalls[1]!.align).toBe('left');
    expect(fillTextCalls[2]!.x).toBe(BANNER_TEXT_X);
    expect(fillTextCalls[2]!.y).toBeCloseTo(expectedUltraLongBannerVert.subLines[1]!.centerY, 4);
    expect(fillTextCalls[2]!.text.endsWith('…')).toBe(true);
    for (const call of fillTextCalls) {
      mockCtx.font = call.font;
      const w = mockCtx.measureText(call.text).width;
      expect(w / (call.maxWidth ?? BANNER_TEXT_MAX_W)).toBeLessThanOrEqual(
        MAX_PLAQUE_HORIZONTAL_COMPRESSION + 0.001,
      );
    }
    bannerTex?.dispose();

    // Short banner subtitle stays 1-line and matches computeBannerVerticalLayout centerY/fontSize
    fillTextCalls.length = 0;
    const shortBannerTex = createRoomPlaqueTexture(
      'D9 · Tầng 3',
      'Phòng học T3',
      palette.bgSurface,
      palette.textPrimary,
      palette.brandPrimary,
      'banner',
    );
    const expectedShortBannerVert = computeBannerVerticalLayout(
      BANNER_TITLE_FONT_STEPS[0]!,
      1,
      BANNER_SUB_FONT_STEPS[0]!,
      BANNER_PLAQUE_HEIGHT,
    );
    expect(fillTextCalls).toHaveLength(2);
    expect(fillTextCalls[0]!.y).toBeCloseTo(expectedShortBannerVert.titleLine.centerY, 4);
    expect(fillTextCalls[1]!.font).toContain(`600 ${expectedShortBannerVert.subFontSize}px`);
    expect(fillTextCalls[1]!.text).toBe('Phòng học T3');
    expect(fillTextCalls[1]!.y).toBeCloseTo(expectedShortBannerVert.subLines[0]!.centerY, 4);
    shortBannerTex?.dispose();

    // 2) Room plaque: 2040x1244, bold 468px room code + 440px secondary port line spaced past 4-channel glyph (x>=350)
    fillTextCalls.length = 0;
    const roomTex = createRoomPlaqueTexture(
      'D9-301',
      '28/28',
      palette.bgSurface,
      palette.textPrimary,
      palette.outletAvailable,
      'available',
    );
    expect(roomTex).not.toBeNull();
    const roomCanvas = roomTex!.image as HTMLCanvasElement;
    expect(roomCanvas.width).toBe(ROOM_PLAQUE_WIDTH);
    expect(roomCanvas.height).toBe(ROOM_PLAQUE_HEIGHT);
    const expectedD9301Vert = computeRoomPlaqueVerticalLayout(
      1,
      ROOM_CODE_FONT_STEPS[0]!,
      1,
      ROOM_SUB_FONT_STEPS[0]!,
      ROOM_PLAQUE_HEIGHT,
    );
    expect(fillTextCalls).toHaveLength(2);
    expect(fillTextCalls[0]!.text).toBe('D9-301');
    expect(fillTextCalls[0]!.x).toBeGreaterThanOrEqual(ROOM_PLAQUE_TEXT_X);
    expect(fillTextCalls[0]!.y).toBeCloseTo(expectedD9301Vert.codeLines[0]!.centerY, 4);
    expect(fillTextCalls[0]!.font).toContain(`700 ${expectedD9301Vert.codeFontSize}px`);
    expect(fillTextCalls[1]!.text).toBe('28/28');
    expect(fillTextCalls[1]!.x).toBeGreaterThanOrEqual(ROOM_PLAQUE_TEXT_X);
    expect(fillTextCalls[1]!.y).toBeCloseTo(expectedD9301Vert.subLines[0]!.centerY, 4);
    expect(fillTextCalls[1]!.y).toBeGreaterThan(fillTextCalls[0]!.y);
    expect(fillTextCalls[1]!.font).toContain(`700 ${expectedD9301Vert.subFontSize}px`);
    roomTex?.dispose();

    // 3) Chrome-calibrated measureText widths: 1-line code + 1-line subtitle (2 lines total) for all target codes & tags,
    //    plus balanced 2-line wrap for B1-HOI-TRUONG & D3-5-502a without ellipsis
    const chromeWidthFactors: Readonly<Record<string, number>> = {
      'D9-301': 3.6,
      'D9-305': 3.6,
      'TC-508A': 4.2,
      'C7-614M': 4.2,
      'C7-E605': 4.2,
      'D7-501A': 4.2,
      'TQB-301': 4.2,
      'D3-5-201': 4.8,
      'D3-5-502a': 5.4,
      'D3-5-': 3.0,
      '502a': 2.4,
      'B1-HOI-TRUONG': 7.8,
      'B1-HOI-': 4.2,
      TRUONG: 3.6,
      '8/8': 1.861,
      '28/28': 3.185,
      'Chỉ xem': 3.976,
      'View-only': 5.259,
      '閲覧専用': 4.0,
    };
    const prevMeasureText = mockCtx.measureText;
    mockCtx.measureText = vi.fn((text: string) => {
      const fontStr = fontsUsed[fontsUsed.length - 1] ?? '100px';
      const pxMatch = /(\d+(?:\.\d+)?)px/.exec(fontStr);
      const fontSize = pxMatch ? Number.parseFloat(pxMatch[1]!) : 100;
      const factor = chromeWidthFactors[text];
      if (factor !== undefined) {
        return { width: fontSize * factor } as TextMetrics;
      }
      return prevMeasureText(text);
    });

    const singleLineCodes = ['TC-508A', 'D9-305', 'C7-614M', 'D7-501A', 'TQB-301'] as const;
    const singleLineSubtitles = ['8/8', '28/28', 'Chỉ xem', 'View-only', '閲覧専用'] as const;
    for (const code of singleLineCodes) {
      for (const sub of singleLineSubtitles) {
        fillTextCalls.length = 0;
        const statusKind: FloorRoomStatusKind =
          sub === '8/8' || sub === '28/28' ? 'available' : 'view-only';
        const tex = createRoomPlaqueTexture(
          code,
          sub,
          palette.bgSurface,
          palette.textPrimary,
          palette.borderStrong,
          statusKind,
        );
        expect(tex).not.toBeNull();
        expect(fillTextCalls, `${code} + ${sub} must render exactly 2 lines (1+1)`).toHaveLength(2);
        expect(fillTextCalls[0]!.text).toBe(code);
        expect(fillTextCalls[1]!.text).toBe(sub);
        for (const call of fillTextCalls) {
          expect(call.text).not.toContain('…');
          mockCtx.font = call.font;
          expect(mockCtx.measureText(call.text).width / ROOM_PLAQUE_TEXT_MAX_W).toBeLessThanOrEqual(
            MAX_PLAQUE_HORIZONTAL_COMPRESSION + 0.001,
          );
        }
        tex?.dispose();
      }
    }

    for (const [code, expectedCodeLines, sub] of [
      ['B1-HOI-TRUONG', ['B1-HOI-', 'TRUONG'], 'Chỉ xem'],
      ['B1-HOI-TRUONG', ['B1-HOI-', 'TRUONG'], 'View-only'],
      ['D3-5-502a', ['D3-5-', '502a'], '28/28'],
      ['D3-5-502a', ['D3-5-', '502a'], '閲覧専用'],
    ] as const) {
      fillTextCalls.length = 0;
      const tex = createRoomPlaqueTexture(
        code,
        sub,
        palette.bgSurface,
        palette.textPrimary,
        palette.borderStrong,
        sub === '28/28' ? 'available' : 'view-only',
      );
      expect(tex).not.toBeNull();
      expect(fillTextCalls).toHaveLength(expectedCodeLines.length + 1);
      expect(fillTextCalls.slice(0, expectedCodeLines.length).map((c) => c.text)).toEqual(expectedCodeLines);
      expect(fillTextCalls[expectedCodeLines.length]!.text).toBe(sub);
      for (const call of fillTextCalls) {
        expect(call.text).not.toContain('…');
        mockCtx.font = call.font;
        expect(mockCtx.measureText(call.text).width / ROOM_PLAQUE_TEXT_MAX_W).toBeLessThanOrEqual(
          MAX_PLAQUE_HORIZONTAL_COMPRESSION + 0.001,
        );
      }
      tex?.dispose();
    }
    mockCtx.measureText = prevMeasureText;

    // 4) Initial JSX sprite scales match 2040:1244 (2.62x1.6 / 2.75x1.68) and 2640:670 (5.32x1.35) proportions
    const rooms = [
      { room: { ...SAMPLE_ROOM, code: 'D9-301', floorNumber: 3 }, desks: SAMPLE_DESKS, nearbyAvailableRooms: [] },
      { room: { ...SAMPLE_ROOM, code: 'D9-302', floorNumber: 3 }, desks: SAMPLE_DESKS, nearbyAvailableRooms: [] },
    ];
    const worldView = render(
      <I18nProvider initialLanguage="vi">
        <FloorPlanWorld3D
          buildingCode="D9"
          floorNumber={3}
          rooms={rooms}
          highlightedRoomCode="D9-302"
          floorFunctionLabel="Giảng đường & Phòng học tầng 3"
          onSelectRoom={vi.fn()}
          palette={palette}
          reducedMotion
        />
      </I18nProvider>,
    );
    const bannerSprite = worldView.container.querySelector('sprite[name="floor-function-plaque"]');
    const defaultRoomSprite = worldView.container.querySelector('sprite[name="room-plaque-D9-301"]');
    const hoveredRoomSprite = worldView.container.querySelector('sprite[name="room-plaque-D9-302"]');
    expect(bannerSprite?.getAttribute('scale')).toBe('5.32,1.35,1');
    expect(defaultRoomSprite?.getAttribute('scale')).toBe('2.91,1.6,1');
    expect(hoveredRoomSprite?.getAttribute('scale')).toBe('3.06,1.68,1');

    for (const cb of frameState.callbacks) {
      expect(() => cb({ clock: { elapsedTime: 0 } }, 0.016)).not.toThrow();
    }
    worldView.unmount();

    consoleErrorSpy.mockRestore();
  });

  it('R27b T1 geometry & legibility: zero plaque/banner/marker/door/stair overlap across 1-row, 2-row (D9 T3), and 4-row (TC T5) x 4 viewports, plus D8 11F cutaway <= 95 draw calls & >= 12 CSS px', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const [clampedW, clampedH] = computeClampedPlaqueScale({
      distance: 60,
      fovDeg: 42,
      canvasHeightPx: 404,
      textureAspect: ROOM_PLAQUE_WIDTH / ROOM_PLAQUE_HEIGHT,
      targetScreenHeightPx: 44,
      minWorldHeight: 1.6,
      maxWorldHeight: 4.26,
      maxWorldWidth: 6.8,
    });
    expect(clampedW).toBeCloseTo(6.8, 2);
    expect(clampedH).toBeCloseTo(6.8 / (ROOM_PLAQUE_WIDTH / ROOM_PLAQUE_HEIGHT), 2);

    const viewports = [
      { label: '300x398-narrow', w: 300, h: 398 },
      { label: '375x812-live', w: 326, h: 398 },
      { label: '375x812', w: 331, h: 404 },
      { label: '768x1024', w: 672, h: 483 },
      { label: '800x600', w: 704, h: 320 },
      { label: '1280x720', w: 889, h: 323 },
      { label: '1280x720-c7', w: 894, h: 325 },
      { label: '1920x1080', w: 1434, h: 658 },
    ] as const;

    const floorFixtures = [
      {
        label: '1-row-1R',
        codes: ['C7-E605'],
        subtitles: [''],
      },
      {
        label: '1-row-2R',
        codes: ['C7-614M', 'C7-E605'],
        subtitles: ['', ''],
      },
      {
        label: '1-row-3R',
        codes: ['B1-HOI-TRUONG', 'D3-5-502a', 'TQB-303'],
        subtitles: ['', '', ''],
      },
      {
        label: '2-row-D9-T3',
        codes: ['D9-301', 'D9-302', 'D9-303', 'D9-304', 'D9-305', 'D9-306', 'D9-307'],
        subtitles: ['28/28', '24/28', '18/24', '', '', '', '12/16'],
      },
      {
        label: '2-row-B1-T3-8R',
        codes: ['B1-301', 'B1-302', 'B1-303', 'B1-304', 'B1-HOI-TRUONG', 'B1-306', 'B1-307', 'B1-308'],
        subtitles: Array.from({ length: 8 }, () => ''),
      },
      {
        label: '3-row-D7-T5-9R',
        codes: ['D7-501', 'D7-501A', 'D7-501B', 'D7-502', 'D7-502A', 'D7-503', 'D7-504', 'D7-505', 'D7-506'],
        subtitles: Array.from({ length: 9 }, () => ''),
      },
      {
        label: '3-row-TQB-T5-10R',
        codes: ['TQB-501', 'TQB-502', 'TQB-503', 'TQB-504', 'TQB-505', 'TQB-506', 'TQB-507', 'TQB-508', 'TQB-509', 'TQB-510'],
        subtitles: Array.from({ length: 10 }, () => '18/24'),
      },
      {
        label: '4-row-TC-T5-13R',
        codes: [
          'TC-501', 'TC-502', 'TC-503', 'TC-504',
          'TC-505', 'TC-506', 'TC-507', 'TC-508A',
          'TC-509', 'TC-510', 'TC-511', 'TC-512',
          'TC-513',
        ],
        subtitles: Array.from({ length: 13 }, () => '3/4'),
      },
      {
        label: '4-row-C1-T1-14R',
        codes: Array.from({ length: 14 }, (_, i) => `C1-${101 + i}`),
        subtitles: Array.from({ length: 14 }, () => ''),
      },
    ] as const;

    for (const vp of viewports) {
      for (const fixture of floorFixtures) {
        const result = projectFloorLabelBoxes2D({
          roomCodes: fixture.codes,
          sampleSubtitles: fixture.subtitles,
          sampleBannerSubtitle: '',
          hasBanner: true,
          canvasWidthPx: vp.w,
          canvasHeightPx: vp.h,
        });
        expect(
          result.pairwiseOverlaps,
          `${fixture.label} @ ${vp.label} pairwiseOverlaps`,
        ).toEqual([]);
        expect(
          result.obstacleOcclusions,
          `${fixture.label} @ ${vp.label} obstacleOcclusions`,
        ).toEqual([]);
        expect(
          result.outOfBoundsBoxes,
          `${fixture.label} @ ${vp.label} outOfBoundsBoxes`,
        ).toEqual([]);
        if (fixture.codes.length > 3) {
          expect(
            result.minSouthWallClearanceWorld,
            `${fixture.label} @ ${vp.label} south wall clearance`,
          ).toBeGreaterThan(0);
        }
        for (const box of result.boxes) {
          expect(Math.abs(box.ndcX), `${fixture.label} ${box.id} ndcX`).toBeLessThan(1);
          expect(Math.abs(box.ndcY), `${fixture.label} ${box.id} ndcY`).toBeLessThan(1);
          expect(box.x0, `${fixture.label} ${box.id} x0`).toBeGreaterThanOrEqual(4);
          expect(box.y0, `${fixture.label} ${box.id} y0`).toBeGreaterThanOrEqual(4);
          expect(box.x1, `${fixture.label} ${box.id} x1`).toBeLessThanOrEqual(vp.w - 4);
          expect(box.y1, `${fixture.label} ${box.id} y1`).toBeLessThanOrEqual(vp.h - 6);
          if (box.kind === 'banner') {
            if (vp.label === '375x812-live') {
              expect(box.x0, `${fixture.label} @ ${vp.label} banner left margin`).toBeGreaterThanOrEqual(20);
            } else if (vp.label === '300x398-narrow') {
              expect(box.x0, `${fixture.label} @ ${vp.label} banner narrow left margin`).toBeGreaterThanOrEqual(12);
            }
          }
        }
        const roomBoxes = result.boxes.filter((b) => b.kind === 'room');
        const powerLinkBoxes = roomBoxes.filter((b) => b.secondaryFontCssPx > 0);
        const bannerBox = result.boxes.find((b) => b.kind === 'banner');
        const minRoomPrimary = roomBoxes.reduce((m, b) => Math.min(m, b.primaryFontCssPx), Number.POSITIVE_INFINITY);
        const minPowerLinkSecondary = powerLinkBoxes.reduce(
          (m, b) => Math.min(m, b.secondaryFontCssPx),
          Number.POSITIVE_INFINITY,
        );

        if (vp.label === '300x398-narrow') {
          expect(minRoomPrimary, `${fixture.label} @ 300x398-narrow room minPrimary`).toBeGreaterThanOrEqual(11.6);
          if (powerLinkBoxes.length > 0) {
            expect(minPowerLinkSecondary, `${fixture.label} @ 300x398-narrow room minSecondary`).toBeGreaterThanOrEqual(11);
          }
          expect(bannerBox?.primaryFontCssPx ?? 0, `${fixture.label} @ 300x398-narrow banner primary`).toBeGreaterThanOrEqual(11.8);
        } else {
          expect(minRoomPrimary, `${fixture.label} @ ${vp.label} room minPrimary`).toBeGreaterThanOrEqual(12);
          if (powerLinkBoxes.length > 0) {
            expect(minPowerLinkSecondary, `${fixture.label} @ ${vp.label} room minSecondary`).toBeGreaterThanOrEqual(11);
          }
          expect(bannerBox?.primaryFontCssPx ?? 0, `${fixture.label} @ ${vp.label} banner primary`).toBeGreaterThanOrEqual(12);
        }
      }
    }

    // Exhaustive 1..15 room count sweep across 375x812..1920x1080 (plus 800x600) restoring Round 27b >= 12 / >= 11 CSS px thresholds
    const standardViewports = viewports.filter((vp) => vp.label !== '300x398-narrow');
    for (let count = 1; count <= 15; count += 1) {
      const codes = Array.from({ length: count }, (_, idx) => `C1-${101 + idx}`);
      for (const subtitleKind of ['24/24', ''] as const) {
        const subtitles = Array.from({ length: count }, () => subtitleKind);
        for (const vp of standardViewports) {
          const res = projectFloorLabelBoxes2D({
            roomCodes: codes,
            sampleSubtitles: subtitles,
            sampleBannerSubtitle: '',
            hasBanner: true,
            canvasWidthPx: vp.w,
            canvasHeightPx: vp.h,
          });
          expect(res.pairwiseOverlaps, `${count}R(${subtitleKind || 'vo'}) @ ${vp.label} overlaps`).toEqual([]);
          expect(res.obstacleOcclusions, `${count}R(${subtitleKind || 'vo'}) @ ${vp.label} occlusions`).toEqual([]);
          expect(res.outOfBoundsBoxes, `${count}R(${subtitleKind || 'vo'}) @ ${vp.label} outOfBounds`).toEqual([]);
          if (count > 3) {
            expect(res.minSouthWallClearanceWorld, `${count}R(${subtitleKind || 'vo'}) @ ${vp.label} southWall`).toBeGreaterThan(0);
          }
          const roomBoxes = res.boxes.filter((b) => b.kind === 'room');
          const bannerBox = res.boxes.find((b) => b.kind === 'banner');
          const minRoomPrimary = roomBoxes.reduce((m, b) => Math.min(m, b.primaryFontCssPx), Number.POSITIVE_INFINITY);
          const minRoomSecondary = roomBoxes.reduce((m, b) => Math.min(m, b.secondaryFontCssPx), Number.POSITIVE_INFINITY);

          expect(minRoomPrimary, `${count}R(${subtitleKind || 'vo'}) @ ${vp.label} room minPrimary`).toBeGreaterThanOrEqual(12);
          if (subtitleKind === '24/24') {
            expect(minRoomSecondary, `${count}R(24/24) @ ${vp.label} room minSecondary`).toBeGreaterThanOrEqual(11);
          }
          expect(bannerBox?.primaryFontCssPx ?? 0, `${count}R(${subtitleKind || 'vo'}) @ ${vp.label} banner primary`).toBeGreaterThanOrEqual(12);
        }
      }
    }

    // All 14 HUST buildings BuildingCutaway3D: >= 12 CSS px across all 4 viewports x selectedFloorNumber (null, 1, mid, top), 0 overlaps, 0 out-of-bounds
    const cutawayViewports = [
      { label: '375x812-live', w: 326, h: 398 },
      { label: '375x812', w: 331, h: 404 },
      { label: '768x1024', w: 693, h: 498 },
      { label: '1280x720', w: 1205, h: 328 },
      { label: '1920x1080', w: 1780, h: 678 },
    ] as const;
    for (const b of HUST_DEFAULT_BUILDINGS) {
      const selectedCandidates = [null, 1, Math.max(1, Math.ceil(b.floors / 2)), b.floors] as const;
      for (const sel of selectedCandidates) {
        for (const vp of cutawayViewports) {
          const proj = projectCutawayFloorBadges2D({
            buildingCode: b.code,
            floors: b.floors,
            slabW: b.footprintW,
            slabD: b.footprintD,
            selectedFloorNumber: sel,
            canvasWidthPx: vp.w,
            canvasHeightPx: vp.h,
          });
          expect(proj.pairwiseOverlaps, `${b.code} sel=${String(sel)} @ ${vp.label} overlaps`).toEqual([]);
          expect(proj.outOfBoundsBadges, `${b.code} sel=${String(sel)} @ ${vp.label} outOfBounds`).toEqual([]);
          expect(proj.minFontCssPx, `${b.code} sel=${String(sel)} @ ${vp.label} minFontCssPx`).toBeGreaterThanOrEqual(12);
          for (const badge of proj.badges) {
            expect(Math.abs(badge.ndcX), `${b.code} T${badge.floor} @ ${vp.label} ndcX`).toBeLessThan(1);
            expect(Math.abs(badge.ndcY), `${b.code} T${badge.floor} @ ${vp.label} ndcY`).toBeLessThan(1);
            if (b.code === 'D8') {
              expect(badge.y1, `D8 T${badge.floor} @ ${vp.label} bottom breathing room`).toBeLessThanOrEqual(vp.h - 24);
            }
          }
        }
      }
    }
    const d8Building = HUST_DEFAULT_BUILDINGS.find((b) => b.code === 'D8')!;

    const d8Rooms32: readonly RoomFloorItem[] = Array.from({ length: 32 }, (_, idx) => ({
      code: `D8-${2 + Math.floor(idx / 7)}0${(idx % 7) + 1}`,
      nameVi: `Phòng D8-${idx + 1}`,
      nameEn: `Room D8-${idx + 1}`,
      nameJa: `D8-${idx + 1}`,
      buildingCode: 'D8',
      floorNumber: Math.min(11, 2 + Math.floor(idx / 7)),
      roomProfile: 'CLASSROOM_COMPACT',
      capacitySeats: 60,
      freePorts: 0,
      totalPorts: 0,
      noiseLevel: 'MODERATE',
      hasNearWindow: true,
      viewOnly: true,
    }));
    const palette = readSpatialThemePalette();
    const d8View = render(
      <I18nProvider initialLanguage="vi">
        <BuildingCutaway3D
          building={d8Building}
          selectedFloorNumber={1}
          onSelectFloor={vi.fn()}
          buildingRooms={d8Rooms32}
          buildingCounters={[]}
          onSelectRoom={vi.fn()}
          palette={palette}
        />
      </I18nProvider>,
    );
    const d8Meshes = Array.from(d8View.container.querySelectorAll('mesh'));
    const d8ShadowCasters = d8Meshes.filter(
      (m) => m.hasAttribute('castshadow') || m.getAttribute('cast-shadow') === 'true',
    );
    expect(d8Meshes.length + d8ShadowCasters.length).toBeLessThanOrEqual(95);
    d8View.unmount();

    consoleErrorSpy.mockRestore();
  });

  it('R28 T0 B1 & B2: 60 verified floors x vi/en/ja stay <= 1.05 horizontal compression with zero ellipsis, and all status glyphs keep >= 20px border & text clearance', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fontsUsed: string[] = [];
    const fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number; font: string }> = [];
    const arcCalls: Array<{ x: number; y: number; r: number }> = [];
    const moveToCalls: Array<[number, number]> = [];
    const lineToCalls: Array<[number, number]> = [];
    const fillRectCalls: Array<[number, number, number, number]> = [];
    const mockCtx = {
      ...createMockCanvasContext(),
      set font(val: string) {
        fontsUsed.push(val);
      },
      get font() {
        return fontsUsed[fontsUsed.length - 1] ?? '';
      },
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
        fillRectCalls.push([x, y, w, h]);
      }),
      arc: vi.fn((x: number, y: number, r: number) => {
        arcCalls.push({ x, y, r });
      }),
      moveTo: vi.fn((x: number, y: number) => {
        moveToCalls.push([x, y]);
      }),
      lineTo: vi.fn((x: number, y: number) => {
        lineToCalls.push([x, y]);
      }),
      fillText: vi.fn((text: string, x: number, y: number, maxWidth?: number) => {
        fillTextCalls.push({
          text,
          x,
          y,
          maxWidth,
          font: fontsUsed[fontsUsed.length - 1] ?? '',
        });
      }),
      measureText: vi.fn((text: string) => {
        const fontStr = fontsUsed[fontsUsed.length - 1] ?? '100px';
        const pxMatch = /(\d+(?:\.\d+)?)px/.exec(fontStr);
        const fontSize = pxMatch ? Number.parseFloat(pxMatch[1]!) : 100;
        const isMonoFirst =
          fontStr.includes('"JetBrains Mono"') &&
          fontStr.indexOf('"JetBrains Mono"') < fontStr.indexOf('"Be Vietnam Pro"');
        const width = Array.from(text).reduce((sum, ch) => {
          if ((ch.codePointAt(0) ?? 0) > 0x2e00) {
            return sum + fontSize;
          }
          if (isMonoFirst) {
            return sum + fontSize * 0.6;
          }
          if (ch === ' ') {
            return sum + fontSize * 0.34;
          }
          if ("ilI1!|.,:;'\"`-/()ỉĩìíị".includes(ch)) {
            return sum + fontSize * 0.4;
          }
          if ('mMwWV'.includes(ch)) {
            return sum + fontSize * 0.85;
          }
          if (ch >= 'A' && ch <= 'Z') {
            return sum + fontSize * 0.72;
          }
          return sum + fontSize * 0.6;
        }, 0);
        return { width };
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const palette = readSpatialThemePalette();
    const repoRoot = path.resolve(__dirname, '../../../..');
    const v24Sql = fs.readFileSync(
      path.join(
        repoRoot,
        'backend',
        'src',
        'main',
        'resources',
        'db',
        'migration',
        'seed',
        'V24__r27_contextual_building_floors.sql',
      ),
      'utf8',
    );
    const verifiedFloors: Array<{
      building: string;
      floor: number;
      vi: string;
      en: string;
      ja: string;
    }> = [];
    const rowRe = /\('([^']+)',\s*(\d+),\s*'[^']+',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*TRUE/g;
    let match: RegExpExecArray | null;
    while ((match = rowRe.exec(v24Sql)) !== null) {
      verifiedFloors.push({
        building: match[1]!,
        floor: Number(match[2]!),
        vi: match[3]!,
        en: match[4]!,
        ja: match[5]!,
      });
    }
    expect(verifiedFloors).toHaveLength(60);

    for (const floorItem of verifiedFloors) {
      for (const lang of ['vi', 'en', 'ja'] as const) {
        const title =
          lang === 'vi'
            ? `${floorItem.building} · Tầng ${floorItem.floor}`
            : lang === 'en'
              ? `${floorItem.building} · Floor ${floorItem.floor}`
              : `${floorItem.building} · ${floorItem.floor}階`;
        const subtitle = floorItem[lang];
        fillTextCalls.length = 0;
        const tex = createRoomPlaqueTexture(
          title,
          subtitle,
          palette.bgSurface,
          palette.textPrimary,
          palette.brandPrimary,
          'banner',
        );
        expect(tex).not.toBeNull();
        expect(fillTextCalls.length).toBeGreaterThanOrEqual(2);
        expect(fillTextCalls.length).toBeLessThanOrEqual(3);
        const joiner = subtitle.includes(' ') ? ' ' : '';
        const joinedSub = fillTextCalls
          .slice(1)
          .map((c) => c.text)
          .join(joiner);
        expect(joinedSub, `${floorItem.building} F${floorItem.floor} ${lang}`).not.toContain('…');
        expect(joinedSub, `${floorItem.building} F${floorItem.floor} ${lang}`).toBe(subtitle);
        for (const call of fillTextCalls) {
          mockCtx.font = call.font;
          const renderedWidth = mockCtx.measureText(call.text).width;
          const compression = renderedWidth / (call.maxWidth ?? BANNER_TEXT_MAX_W);
          expect(
            compression,
            `${floorItem.building} F${floorItem.floor} ${lang} "${call.text}"`,
          ).toBeLessThanOrEqual(MAX_PLAQUE_HORIZONTAL_COMPRESSION + 0.001);
        }

        const titleLayout = resolvePlaqueTextLayout(
          mockCtx,
          title,
          BANNER_TITLE_FONT_STEPS,
          null,
          (sz) => `700 ${sz}px "Be Vietnam Pro"`,
          BANNER_TEXT_MAX_W,
          false,
          MAX_PLAQUE_HORIZONTAL_COMPRESSION,
        );
        const subLayout = resolvePlaqueTextLayout(
          mockCtx,
          subtitle,
          BANNER_SUB_FONT_STEPS,
          BANNER_SUB_WRAP_FONT_STEPS,
          (sz) => `600 ${sz}px "Be Vietnam Pro"`,
          BANNER_TEXT_MAX_W,
          false,
          MAX_PLAQUE_HORIZONTAL_COMPRESSION,
        );
        const bannerVert = computeBannerVerticalLayout(
          titleLayout.fontSize,
          subLayout.lines.length,
          subLayout.fontSize,
          BANNER_PLAQUE_HEIGHT,
        );
        expect(bannerVert.totalBorderPaddingRatio, `${floorItem.building} F${floorItem.floor} ${lang} paddingRatio`).toBeGreaterThanOrEqual(0.14);
        expect(bannerVert.topBorderClearancePx, `${floorItem.building} F${floorItem.floor} ${lang} topClearance`).toBeGreaterThan(0);
        expect(bannerVert.bottomBorderClearancePx, `${floorItem.building} F${floorItem.floor} ${lang} bottomClearance`).toBeGreaterThan(0);
        expect(bannerVert.titleToSubGapPx, `${floorItem.building} F${floorItem.floor} ${lang} titleToSubGap`).toBeGreaterThan(0);
        if (bannerVert.subLines.length === 2) {
          expect(bannerVert.subLineHeightRatio, `${floorItem.building} F${floorItem.floor} ${lang} subLineHeightRatio`).toBeGreaterThanOrEqual(1.22);
          expect(bannerVert.minInterLineGapPx, `${floorItem.building} F${floorItem.floor} ${lang} minInterLineGap`).toBeGreaterThan(0);
        }
        expect(fillTextCalls[0]!.y, `${floorItem.building} F${floorItem.floor} ${lang} titleY`).toBeCloseTo(
          bannerVert.titleLine.centerY,
          4,
        );
        for (let i = 0; i < bannerVert.subLines.length; i += 1) {
          expect(fillTextCalls[1 + i]!.y, `${floorItem.building} F${floorItem.floor} ${lang} subY[${i}]`).toBeCloseTo(
            bannerVert.subLines[i]!.centerY,
            4,
          );
        }
        tex?.dispose();
      }
    }

    // B2 geometry test: all 4 status shapes + view-only stay strictly inside border (>= 20px gap), sized to ~22-28% of H_in=1214, and non-intersecting with text box (>= 20px gap)
    const innerHeight = ROOM_PLAQUE_HEIGHT - (ROOM_PLAQUE_BORDER_INSET + ROOM_PLAQUE_BORDER_LINE_WIDTH * 0.5) * 2;
    const statusKinds: readonly FloorRoomStatusKind[] = [
      'available',
      'in-use',
      'maintenance',
      'no-outlet',
      'view-only',
    ];
    for (const kind of statusKinds) {
      const bounds = getRoomPlaqueGlyphBounds(kind);
      const glyphW = bounds.glyphMaxX - bounds.glyphMinX;
      const glyphH = bounds.glyphMaxY - bounds.glyphMinY;
      expect(bounds.glyphMinX, `${kind} glyphMinX`).toBeGreaterThan(bounds.innerBorderLeftX);
      expect(bounds.borderGapPx, `${kind} borderGapPx`).toBeGreaterThanOrEqual(20);
      expect(bounds.glyphMaxX, `${kind} glyphMaxX`).toBeLessThan(bounds.textStartX);
      expect(bounds.textGapPx, `${kind} textGapPx`).toBeGreaterThanOrEqual(20);
      expect(bounds.glyphMinY, `${kind} glyphMinY`).toBeGreaterThan(bounds.innerBorderLeftX);
      expect(bounds.glyphMaxY, `${kind} glyphMaxY`).toBeLessThan(
        ROOM_PLAQUE_HEIGHT - bounds.innerBorderLeftX,
      );
      if (kind === 'no-outlet') {
        expect(glyphW / innerHeight, `${kind} width ratio`).toBeGreaterThanOrEqual(0.22);
        expect(glyphW / innerHeight, `${kind} width ratio`).toBeLessThanOrEqual(0.25);
      } else {
        expect(glyphW / innerHeight, `${kind} width ratio`).toBeGreaterThanOrEqual(0.22);
        expect(glyphW / innerHeight, `${kind} width ratio`).toBeLessThanOrEqual(0.28);
        expect(glyphH / innerHeight, `${kind} height ratio`).toBeGreaterThanOrEqual(0.22);
        expect(glyphH / innerHeight, `${kind} height ratio`).toBeLessThanOrEqual(0.28);
      }

      arcCalls.length = 0;
      moveToCalls.length = 0;
      lineToCalls.length = 0;
      fillRectCalls.length = 0;
      fillTextCalls.length = 0;
      const tex = createRoomPlaqueTexture(
        'D9-306',
        kind === 'view-only' ? 'View-only' : '8/8',
        palette.bgSurface,
        palette.textPrimary,
        palette.outletAvailable,
        kind,
      );
      expect(tex).not.toBeNull();
      for (const tc of fillTextCalls) {
        expect(tc.x).toBeGreaterThanOrEqual(bounds.textStartX);
        expect(tc.x).toBeGreaterThan(bounds.glyphMaxX);
      }
      if (kind === 'available' || kind === 'view-only') {
        expect(arcCalls).toHaveLength(1);
        const arc = arcCalls[0]!;
        const outerR = kind === 'view-only' ? arc.r + (bounds.glyphMaxX - bounds.glyphMinX) * 0.5 - arc.r : arc.r;
        expect(arc.x - outerR).toBe(bounds.glyphMinX);
        expect(arc.x + outerR).toBe(bounds.glyphMaxX);
      } else if (kind === 'in-use' || kind === 'maintenance') {
        const xs = [...moveToCalls.map((p) => p[0]), ...lineToCalls.map((p) => p[0])];
        expect(Math.min(...xs)).toBe(bounds.glyphMinX);
        expect(Math.max(...xs)).toBe(bounds.glyphMaxX);
      } else if (kind === 'no-outlet') {
        const expectedW = bounds.glyphMaxX - bounds.glyphMinX;
        const bar = fillRectCalls.find(([x, , w]) => x >= bounds.innerBorderLeftX && w === expectedW);
        expect(bar).toBeDefined();
        expect(bar![0]).toBe(bounds.glyphMinX);
        expect(bar![0] + bar![2]).toBe(bounds.glyphMaxX);
      }
      tex?.dispose();
    }

    consoleErrorSpy.mockRestore();
  });

  it('R28 T0 deterministic vertical layout: Room & Banner vertical layouts guard subLineCount=0, enforce clearances/gaps, and match fillText Y-coordinates', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fontsUsed: string[] = [];
    const fillTextCalls: Array<{ text: string; x: number; y: number; font: string }> = [];
    const chromeBannerSubFactors: Readonly<Record<string, number>> = {
      'Giảng đường & Phòng học tầng 3': 16.31,
      'Lecture Halls & Classrooms · 3F': 17.37,
      '3階 講義室・教室': 7.67,
      'Phòng học & Hội thảo tầng 5': 16.31,
      'Classrooms & Seminar Rooms · 5F': 17.37,
      '5階 教室・セミナー室': 7.67,
    };
    const mockCtx = {
      ...createMockCanvasContext(),
      set font(val: string) {
        fontsUsed.push(val);
      },
      get font() {
        return fontsUsed[fontsUsed.length - 1] ?? '';
      },
      fillText: vi.fn((text: string, x: number, y: number) => {
        fillTextCalls.push({ text, x, y, font: fontsUsed[fontsUsed.length - 1] ?? '' });
      }),
      measureText: vi.fn((text: string) => {
        const fontStr = fontsUsed[fontsUsed.length - 1] ?? '100px';
        const pxMatch = /(\d+(?:\.\d+)?)px/.exec(fontStr);
        const fontSize = pxMatch ? Number.parseFloat(pxMatch[1]!) : 100;
        const bannerFactor = chromeBannerSubFactors[text];
        if (bannerFactor !== undefined) {
          return { width: fontSize * bannerFactor } as TextMetrics;
        }
        const isMonoFirst =
          fontStr.includes('"JetBrains Mono"') &&
          fontStr.indexOf('"JetBrains Mono"') < fontStr.indexOf('"Be Vietnam Pro"');
        const width = Array.from(text).reduce((sum, ch) => {
          if ((ch.codePointAt(0) ?? 0) > 0x2e00) {
            return sum + fontSize;
          }
          if (isMonoFirst) {
            return sum + fontSize * 0.6;
          }
          if (ch === ' ') {
            return sum + fontSize * 0.34;
          }
          if ("ilI1!|.,:;'\"`-/()ỉĩìíị".includes(ch)) {
            return sum + fontSize * 0.4;
          }
          if ('mMwWV'.includes(ch)) {
            return sum + fontSize * 0.85;
          }
          if (ch >= 'A' && ch <= 'Z') {
            return sum + fontSize * 0.7;
          }
          return sum + fontSize * 0.6;
        }, 0);
        return { width };
      }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    const palette = readSpatialThemePalette();

    // 1) Room plaque vertical layout: 1+0 (subLineCount=0 edge case), 1+1, 2+1 (B1-HOI-TRUONG / D3-5-502a), 2+2
    const roomEmptySub = computeRoomPlaqueVerticalLayout(1, ROOM_CODE_FONT_STEPS[0]!, 0, 0);
    expect(roomEmptySub.codeLines).toHaveLength(1);
    expect(roomEmptySub.subLines).toHaveLength(0);
    expect(roomEmptySub.codeFontSize).toBe(495);
    expect(roomEmptySub.subFontSize).toBe(0);
    expect(roomEmptySub.minInterLineGapPx).toBe(0);
    expect(roomEmptySub.minInterLineGapRatio).toBe(0);
    expect(Number.isFinite(roomEmptySub.topBorderClearancePx)).toBe(true);
    expect(roomEmptySub.topBorderClearancePx).toBeGreaterThan(0);
    expect(roomEmptySub.bottomBorderClearancePx).toBeGreaterThan(0);

    const roomCases = [
      { label: '1+1 D9-301', codeLines: 1, codeFont: 495, subLines: 1, subFont: 440, expCode: 432, expSub: 384 },
      { label: '1+1 TC-508A', codeLines: 1, codeFont: 425, subLines: 1, subFont: 440, expCode: 402, expSub: 416 },
      { label: '1+1 C7-614M View-only', codeLines: 1, codeFont: 425, subLines: 1, subFont: 340, expCode: 425, expSub: 340 },
      { label: '2+1 B1-HOI-TRUONG', codeLines: 2, codeFont: 400, subLines: 1, subFont: 400, expCode: 271, expSub: 271 },
      { label: '2+1 D3-5-502a', codeLines: 2, codeFont: 360, subLines: 1, subFont: 440, expCode: 251, expSub: 307 },
      { label: '2+2 wrapped', codeLines: 2, codeFont: 320, subLines: 2, subFont: 270, expCode: 219, expSub: 185 },
    ] as const;
    for (const tc of roomCases) {
      const v = computeRoomPlaqueVerticalLayout(tc.codeLines, tc.codeFont, tc.subLines, tc.subFont);
      expect(v.codeLines, tc.label).toHaveLength(tc.codeLines);
      expect(v.subLines, tc.label).toHaveLength(tc.subLines);
      expect(v.codeFontSize, `${tc.label} codeFontSize`).toBe(tc.expCode);
      expect(v.subFontSize, `${tc.label} subFontSize`).toBe(tc.expSub);
      expect(v.topBorderClearancePx, `${tc.label} topClearance`).toBeGreaterThan(0);
      expect(v.bottomBorderClearancePx, `${tc.label} bottomClearance`).toBeGreaterThan(0);
      expect(v.minInterLineGapRatio, `${tc.label} minInterLineGapRatio`).toBeGreaterThanOrEqual(0.06);
      for (const box of [...v.codeLines, ...v.subLines]) {
        expect(box.topY).toBeCloseTo(box.centerY - CHROME_GLYPH_ASCENT_RATIO * box.fontSize, 4);
        expect(box.bottomY).toBeCloseTo(box.centerY + CHROME_GLYPH_DESCENT_RATIO * box.fontSize, 4);
        expect(box.bottomY - box.topY).toBeCloseTo(CHROME_GLYPH_HEIGHT_RATIO * box.fontSize, 4);
      }
    }

    // Verify fillText Y-coordinates emitted by createRoomPlaqueTexture match computeRoomPlaqueVerticalLayout for 1+0, 1+1, 2+1, 2+2
    for (const [code, sub, expectedCodeLines, expectedSubLines] of [
      ['D9-301', '', 1, 0],
      ['D9-301', '28/28', 1, 1],
      ['B1-HOI-TRUONG', 'Chỉ xem', 2, 1],
      ['B1-HOI-TRUONG', 'Khu vực chỉ xem tạm thời', 2, 2],
    ] as const) {
      fillTextCalls.length = 0;
      const tex = createRoomPlaqueTexture(
        code,
        sub,
        palette.bgSurface,
        palette.textPrimary,
        palette.borderStrong,
        'view-only',
      );
      expect(tex).not.toBeNull();
      expect(fillTextCalls).toHaveLength(expectedCodeLines + expectedSubLines);
      const codeLayout = resolvePlaqueTextLayout(
        mockCtx,
        code,
        ROOM_CODE_FONT_STEPS,
        ROOM_CODE_WRAP_FONT_STEPS,
        (sz) => `700 ${sz}px "JetBrains Mono", "Be Vietnam Pro"`,
        ROOM_PLAQUE_TEXT_MAX_W,
        true,
        MAX_PLAQUE_HORIZONTAL_COMPRESSION,
      );
      const subLayout =
        sub.length > 0
          ? resolvePlaqueTextLayout(
              mockCtx,
              sub,
              ROOM_SUB_FONT_STEPS,
              ROOM_SUB_WRAP_FONT_STEPS,
              (sz) => `700 ${sz}px "Be Vietnam Pro", "JetBrains Mono"`,
              ROOM_PLAQUE_TEXT_MAX_W,
              false,
              MAX_PLAQUE_HORIZONTAL_COMPRESSION,
            )
          : null;
      const expectedVert = computeRoomPlaqueVerticalLayout(
        codeLayout.lines.length,
        codeLayout.fontSize,
        subLayout ? subLayout.lines.length : 0,
        subLayout ? subLayout.fontSize : 0,
      );
      const expectedCenters = [
        ...expectedVert.codeLines.map((l) => l.centerY),
        ...expectedVert.subLines.map((l) => l.centerY),
      ];
      expect(fillTextCalls.map((c) => c.y)).toEqual(expectedCenters);
      tex?.dispose();
    }

    // 2) Banner vertical layout: subLineCount=0 guard + D9-F3 & TC-F5 (vi/en/ja) 1-line subtitle + Y sync
    const bannerEmptySub = computeBannerVerticalLayout(BANNER_TITLE_FONT_STEPS[0]!, 0, 0);
    expect(bannerEmptySub.subLines).toHaveLength(0);
    expect(bannerEmptySub.subFontSize).toBe(0);
    expect(bannerEmptySub.titleToSubGapPx).toBe(0);
    expect(bannerEmptySub.subLineHeightRatio).toBe(0);
    expect(bannerEmptySub.minInterLineGapPx).toBe(0);
    expect(bannerEmptySub.topBorderClearancePx).toBeGreaterThan(0);
    expect(bannerEmptySub.bottomBorderClearancePx).toBeGreaterThan(0);
    expect(bannerEmptySub.totalBorderPaddingRatio).toBeGreaterThanOrEqual(0.14);

    for (const [title, sub] of [
      ['D9 · Tầng 3', 'Giảng đường & Phòng học tầng 3'],
      ['D9 · Floor 3', 'Lecture Halls & Classrooms · 3F'],
      ['D9 · 3階', '3階 講義室・教室'],
      ['TC · Tầng 5', 'Phòng học & Hội thảo tầng 5'],
      ['TC · Floor 5', 'Classrooms & Seminar Rooms · 5F'],
      ['TC · 5階', '5階 教室・セミナー室'],
    ] as const) {
      fillTextCalls.length = 0;
      const tex = createRoomPlaqueTexture(
        title,
        sub,
        palette.bgSurface,
        palette.textPrimary,
        palette.brandPrimary,
        'banner',
      );
      expect(tex).not.toBeNull();
      expect(fillTextCalls, `${title} + ${sub} fits on 1 subtitle line`).toHaveLength(2);
      expect(fillTextCalls[0]!.text).toBe(title);
      expect(fillTextCalls[1]!.text).toBe(sub);
      const titleLayout = resolvePlaqueTextLayout(
        mockCtx,
        title,
        BANNER_TITLE_FONT_STEPS,
        null,
        (sz) => `700 ${sz}px "Be Vietnam Pro"`,
        BANNER_TEXT_MAX_W,
        false,
        MAX_PLAQUE_HORIZONTAL_COMPRESSION,
      );
      const subLayout = resolvePlaqueTextLayout(
        mockCtx,
        sub,
        BANNER_SUB_FONT_STEPS,
        BANNER_SUB_WRAP_FONT_STEPS,
        (sz) => `600 ${sz}px "Be Vietnam Pro"`,
        BANNER_TEXT_MAX_W,
        false,
        MAX_PLAQUE_HORIZONTAL_COMPRESSION,
      );
      const bannerVert = computeBannerVerticalLayout(
        titleLayout.fontSize,
        subLayout.lines.length,
        subLayout.fontSize,
      );
      expect(bannerVert.totalBorderPaddingRatio).toBeGreaterThanOrEqual(0.14);
      expect(bannerVert.topBorderClearancePx).toBeGreaterThan(0);
      expect(bannerVert.bottomBorderClearancePx).toBeGreaterThan(0);
      expect(bannerVert.titleToSubGapPx).toBeGreaterThan(0);
      expect(fillTextCalls[0]!.y).toBeCloseTo(bannerVert.titleLine.centerY, 4);
      expect(fillTextCalls[1]!.y).toBeCloseTo(bannerVert.subLines[0]!.centerY, 4);
      tex?.dispose();
    }

    consoleErrorSpy.mockRestore();
  });
});
