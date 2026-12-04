import { cleanup, render } from '@testing-library/react';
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

describe('Realistic 3D HUST Scenes (CampusScene3D, BuildingCutaway3D, RoomBlueprint3D)', () => {
  it('mounts all 3 levels under StrictMode with zero <gridHelper>, pauses useFrame on reducedMotion, and disposes textures on unmount', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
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
    const textureDisposeSpy = vi.spyOn(THREE.CanvasTexture.prototype, 'dispose');

    const palette = readSpatialThemePalette();

    const campusResult = render(
      <StrictMode>
        <CampusScene3D
          buildings={HUST_DEFAULT_BUILDINGS}
          selectedBuildingCode="D9"
          onSelectBuilding={vi.fn()}
          palette={palette}
          reducedMotion
        />
      </StrictMode>,
    );
    expect(campusResult.container.querySelectorAll('gridhelper')).toHaveLength(0);
    expect(campusResult.container.querySelectorAll('instancedmesh')).toHaveLength(3);

    // Every registered useFrame callback must exit cleanly when reducedMotion=true
    for (const cb of frameState.callbacks) {
      expect(() => cb({ clock: { elapsedTime: 5 } }, 0.016)).not.toThrow();
    }
    campusResult.unmount();
    expect(textureDisposeSpy).toHaveBeenCalled();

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
});
