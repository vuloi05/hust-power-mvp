import { cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BuildingCutaway3D } from './BuildingCutaway3D';
import { CampusScene3D } from './CampusScene3D';
import { RoomBlueprint3D } from './RoomBlueprint3D';
import { readSpatialThemePalette } from './campusTheme';
import type { CounterFloorItem, DeskItem, RoomDetailItem, RoomFloorItem } from './contracts';
import { HUST_DEFAULT_BUILDINGS } from './hustCampusLayout';

const frameState = vi.hoisted(() => ({
  callbacks: [] as Array<(state: { clock: { elapsedTime: number } }, delta: number) => void>,
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: (cb: (state: { clock: { elapsedTime: number } }, delta: number) => void) => {
    frameState.callbacks.push(cb);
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
});
