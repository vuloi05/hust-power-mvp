import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import { BuildingBlueprint2D } from './BuildingBlueprint2D';
import {
  BuildingCutaway3D,
  computeCutawayFloorRoomPlacements,
} from './BuildingCutaway3D';
import { CampusScene3D } from './CampusScene3D';
import { FloorBlueprint2D } from './FloorBlueprint2D';
import { createRoomPlaqueTexture, DrawCallReporter, FloorPlanWorld3D } from './FloorPlan3DScene';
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
  useThree: (selector?: (state: { camera: Record<string, never>; gl: { domElement: HTMLCanvasElement; info: { render: { calls: number } } }; invalidate: () => void }) => unknown) => {
    const state = {
      camera: {},
      gl: { domElement: document.createElement('canvas'), info: { render: { calls: 0 } } },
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
    expect(campusResult.container.querySelectorAll('instancedmesh')).toHaveLength(9);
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
    // Main draws + instanced draws + shadow pass draws must stay comfortably <= 160
    expect(darkMeshes.length + darkInstanced.length + darkShadowCasters.length).toBeLessThanOrEqual(140);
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
    expect(instancedBefore).toHaveLength(9);

    const spies = instancedBefore.map((node) => {
      const setMatrixAt = vi.fn();
      const instanceMatrix = { needsUpdate: false };
      Object.assign(node, { setMatrixAt, instanceMatrix });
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
    expect(instancedAfter).toHaveLength(9);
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
    expect(tqbRender.container.querySelectorAll('sprite')).toHaveLength(0);
    const instancedBefore = Array.from(tqbRender.container.querySelectorAll('instancedmesh'));
    expect(instancedBefore).toHaveLength(14);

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
    expect(instancedAfter).toHaveLength(14);
    spies.forEach((entry, idx) => {
      expect(instancedAfter[idx]).toBe(entry.node);
      expect(entry.setMatrixAt).toHaveBeenCalled();
      expect(entry.instanceMatrix.needsUpdate).toBe(true);
    });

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
    expect(d9Render.container.querySelectorAll('instancedmesh')).toHaveLength(14);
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

    // Check corridor-facing plaque Z and elevated row-2 plaque Y
    const parsePos = (name: string): [number, number, number] => {
      const el = view.container.querySelector(`mesh[name="${name}"]`);
      expect(el).not.toBeNull();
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

    // Row 1 (z = -3.7, corridorSign = 1): plaque sits on +Z corridor side of bay (closer to z=0)
    expect(row1PlaqueZ).toBeGreaterThan(-3.7);
    expect(row1PlaqueZ).toBeLessThan(0);
    expect(row1bPlaqueZ).toBeCloseTo(row1PlaqueZ, 3);
    // Row 2 (z = +3.7, corridorSign = -1): plaque sits on -Z corridor side of bay (closer to z=0) & higher Y
    expect(row2PlaqueZ).toBeLessThan(3.7);
    expect(row2PlaqueZ).toBeGreaterThan(0);
    expect(row2bPlaqueZ).toBeCloseTo(row2PlaqueZ, 3);
    expect(row2PlaqueY).toBeGreaterThan(row1PlaqueY);
    expect(row2bPlaqueY).toBeGreaterThan(row1bPlaqueY);

    // Attach setMatrixAt spies on the 14 instancedMeshes and trigger rerender to inspect desk/chair/modesty Z transforms
    const instanced = Array.from(view.container.querySelectorAll('instancedmesh'));
    expect(instanced).toHaveLength(14);
    const deskTopCalls: Array<{ idx: number; z: number }> = [];
    const frameCalls: Array<{ idx: number; z: number }> = [];
    const chairCalls: Array<{ idx: number; z: number }> = [];

    instanced.forEach((node, meshIdx) => {
      const setMatrixAt = vi.fn((i: number, m: THREE.Matrix4) => {
        const z = m.elements[14]!;
        if (meshIdx === 1) deskTopCalls.push({ idx: i, z });
        if (meshIdx === 2) frameCalls.push({ idx: i, z });
        if (meshIdx === 3) chairCalls.push({ idx: i, z });
      });
      Object.assign(node, { setMatrixAt, setColorAt: vi.fn(), instanceMatrix: { needsUpdate: false } });
    });

    view.rerender(
      <StrictMode>
        <>
          <DrawCallReporter hostRef={hostRef} />
          <FloorPlanWorld3D
            buildingCode="D9"
            rooms={syntheticRooms}
            activeUserDeskId={900}
            onSelectRoom={vi.fn()}
            palette={lightPalette}
            reducedMotion
          />
        </>
      </StrictMode>,
    );

    expect(deskTopCalls).toHaveLength(4);
    expect(chairCalls).toHaveLength(8);
    expect(frameCalls).toHaveLength(20);

    // Desks 0 & 1 are row 1 (corridorSign = 1): chair + backrest sit at +Z (> deskZ), modesty bar sits at -Z (< deskZ)
    for (const row1DeskIdx of [0, 1]) {
      const deskZ = deskTopCalls[row1DeskIdx]!.z;
      const seatZ = chairCalls[row1DeskIdx * 2]!.z;
      const backZ = chairCalls[row1DeskIdx * 2 + 1]!.z;
      const modestyZ = frameCalls[row1DeskIdx * 5 + 4]!.z;
      expect(seatZ).toBeGreaterThan(deskZ);
      expect(backZ).toBeGreaterThan(seatZ);
      expect(modestyZ).toBeLessThan(deskZ);
    }

    // Desks 2 & 3 are row 2 (corridorSign = -1): chair + backrest mirror to -Z (< deskZ), modesty bar mirrors to +Z (> deskZ)
    for (const row2DeskIdx of [2, 3]) {
      const deskZ = deskTopCalls[row2DeskIdx]!.z;
      const seatZ = chairCalls[row2DeskIdx * 2]!.z;
      const backZ = chairCalls[row2DeskIdx * 2 + 1]!.z;
      const modestyZ = frameCalls[row2DeskIdx * 5 + 4]!.z;
      expect(seatZ).toBeLessThan(deskZ);
      expect(backZ).toBeLessThan(seatZ);
      expect(modestyZ).toBeGreaterThan(deskZ);
    }

    // DrawCallReporter reports rendered draw calls <= 120 (total primitive meshes + instanced meshes stay well under budget)
    const renderedMeshes = view.container.querySelectorAll('mesh, instancedmesh').length;
    expect(renderedMeshes).toBeLessThanOrEqual(120);
    for (const cb of frameState.callbacks) {
      cb(
        {
          clock: { elapsedTime: 1 },
          gl: { info: { render: { calls: renderedMeshes } } },
        } as unknown as { clock: { elapsedTime: number } },
        0.016,
      );
    }
    await Promise.resolve();
    const reportedDrawCalls = Number.parseInt(hostEl.getAttribute('data-draw-calls') ?? '', 10);
    expect(Number.isFinite(reportedDrawCalls)).toBe(true);
    expect(reportedDrawCalls).toBeLessThanOrEqual(120);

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
          gl: { info: { render: { calls: renderedMeshes } } },
        } as unknown as { clock: { elapsedTime: number } },
        0.016,
      );
    }
    await Promise.resolve();
    expect(Number.parseInt(hostEl.getAttribute('data-draw-calls') ?? '', 10)).toBeLessThanOrEqual(
      120,
    );
    view3d.unmount();

    // 3) BuildingCutaway3D clusters 13 TC-T5 rooms into 2 non-overlapping rows with instanced mini-desks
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
    ).toHaveLength(2);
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
});
