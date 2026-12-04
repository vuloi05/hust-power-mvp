import type { CampusBuildingItem, RoomDetailItem, SpatialLevel } from './contracts';

export interface CameraPreset {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly minDistance: number;
  readonly maxDistance: number;
}

export interface CameraPresetParams {
  readonly level: SpatialLevel;
  readonly hasSelectedBuilding: boolean;
  readonly buildingMapX: number | null;
  readonly buildingMapZ: number | null;
  readonly buildingFloors: number | null;
  readonly selectedFloorNumber: number | null;
  readonly hasSelectedRoom: boolean;
}

export function buildCameraPresetKey(
  level: SpatialLevel,
  selectedBuilding: CampusBuildingItem | null,
  selectedFloorNumber: number | null,
  room: RoomDetailItem | null,
): string {
  return [
    level,
    selectedBuilding?.code ?? '',
    selectedBuilding?.mapX ?? '',
    selectedBuilding?.mapZ ?? '',
    selectedBuilding?.floors ?? '',
    selectedBuilding?.height ?? '',
    selectedFloorNumber ?? '',
    room?.code ?? '',
    room?.layoutWidth ?? '',
    room?.layoutHeight ?? '',
  ].join('|');
}

export function getCameraPreset(params: CameraPresetParams): CameraPreset {
  if (params.level === 'building') {
    const floorCenterY = ((params.selectedFloorNumber ?? 2) - 1) * 2.2 + 2.4;
    const baseDist = Math.max(22, (params.buildingFloors ?? 5) * 3.4);
    return {
      position: [baseDist * 0.72, floorCenterY + baseDist * 0.52, baseDist * 0.85],
      target: [0, floorCenterY, 0],
      minDistance: 10,
      maxDistance: 64,
    };
  }

  if (params.level === 'room' && params.hasSelectedRoom) {
    return {
      position: [0, 12.5, 13.5],
      target: [0, 0.3, 0],
      minDistance: 6,
      maxDistance: 32,
    };
  }

  if (
    params.hasSelectedBuilding &&
    params.buildingMapX !== null &&
    params.buildingMapZ !== null
  ) {
    return {
      position: [params.buildingMapX + 26, 36, params.buildingMapZ + 44],
      target: [params.buildingMapX, 1.5, params.buildingMapZ],
      minDistance: 18,
      maxDistance: 150,
    };
  }

  return {
    position: [0, 58, 72],
    target: [0, 0, 2],
    minDistance: 22,
    maxDistance: 155,
  };
}

export function computeZoomedCameraPosition(params: {
  readonly currentPosition: readonly [number, number, number];
  readonly currentTarget: readonly [number, number, number];
  readonly fallbackPosition: readonly [number, number, number];
  readonly fallbackTarget: readonly [number, number, number];
  readonly zoomFactor: number;
  readonly minDistance: number;
  readonly maxDistance: number;
}): readonly [number, number, number] {
  const [px, py, pz] = params.currentPosition;
  const [tx, ty, tz] = params.currentTarget;
  let dx = px - tx;
  let dy = py - ty;
  let dz = pz - tz;
  let len = Math.hypot(dx, dy, dz);

  if (!Number.isFinite(len) || len < 1e-5) {
    dx = params.fallbackPosition[0] - params.fallbackTarget[0];
    dy = params.fallbackPosition[1] - params.fallbackTarget[1];
    dz = params.fallbackPosition[2] - params.fallbackTarget[2];
    len = Math.hypot(dx, dy, dz);
  }

  if (!Number.isFinite(len) || len < 1e-5) {
    return params.fallbackPosition;
  }

  const safeFactor =
    Number.isFinite(params.zoomFactor) && params.zoomFactor > 0 ? params.zoomFactor : 1;
  const clampedDistance = Math.min(
    params.maxDistance,
    Math.max(params.minDistance, len * safeFactor),
  );
  const scale = clampedDistance / len;

  return [tx + dx * scale, ty + dy * scale, tz + dz * scale];
}
