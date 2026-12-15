import type { CampusBuildingItem, RoomDetailItem, SpatialLevel } from './contracts';

export interface CameraPreset {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly minDistance: number;
  readonly maxDistance: number;
}

export interface BoundingBox3D {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface CameraFitResult extends CameraPreset {
  readonly distance: number;
}

export interface CameraPresetParams {
  readonly level: SpatialLevel;
  readonly hasSelectedBuilding: boolean;
  readonly buildingMapX: number | null;
  readonly buildingMapZ: number | null;
  readonly buildingFloors: number | null;
  readonly buildingWidth?: number | null;
  readonly buildingDepth?: number | null;
  readonly selectedFloorNumber: number | null;
  readonly floorRoomCount?: number | null;
  readonly hasSelectedRoom: boolean;
  readonly roomLayoutWidth?: number | null;
  readonly roomLayoutHeight?: number | null;
  readonly viewportAspect?: number;
}

export const CAMPUS_DEFAULT_CAMERA_POSITION: readonly [number, number, number] = [2, 84, 78];
export const CAMPUS_DEFAULT_CAMERA_TARGET: readonly [number, number, number] = [2, 0, 11];
export const CAMPUS_CAMERA_FOV = 42;

const FLOOR_BAY_WIDTH = 6.2;
const FLOOR_BAY_DEPTH = 5.0;
const FLOOR_GAP_X = 2.8;
const FLOOR_CORRIDOR_GAP_Z = 2.4;
// 6.2 units between adjacent pair outer bays prevents Row 1/Row 2 plaque overlap on 4-row floors (e.g. TC T5) while raised South plaques clear walls.
const FLOOR_PAIR_AISLE_Z = 6.2;
export const FLOOR_BAY_MAX_COLS = 4;

export interface FloorGridLayout {
  readonly cols: number;
  readonly rows: number;
  readonly pairCount: number;
  readonly spanWidth: number;
  readonly spanDepth: number;
  readonly corridorZs: readonly number[];
  readonly rowZs: readonly number[];
}

export interface FloorRowPlacementCoords {
  readonly row: number;
  readonly col: number;
  readonly rowCount: number;
  readonly x: number;
  readonly z: number;
  readonly corridorSign: 1 | -1;
}

export function computeFloorGridLayout(roomCountInput: number): FloorGridLayout {
  const roomCount = Math.max(1, Math.floor(roomCountInput));
  if (roomCount <= 3) {
    const cols = roomCount;
    return {
      cols,
      rows: 1,
      pairCount: 1,
      spanWidth: cols * (FLOOR_BAY_WIDTH + FLOOR_GAP_X) + 2.4,
      spanDepth: FLOOR_BAY_DEPTH + 3.4,
      corridorZs: [FLOOR_BAY_DEPTH * 0.5 + 1.0],
      rowZs: [0],
    };
  }

  const cols = roomCount <= 8 ? Math.ceil(roomCount / 2) : FLOOR_BAY_MAX_COLS;
  const rows = Math.ceil(roomCount / cols);
  const pairCount = Math.ceil(rows / 2);

  if (rows === 2) {
    return {
      cols,
      rows: 2,
      pairCount: 1,
      spanWidth: cols * (FLOOR_BAY_WIDTH + FLOOR_GAP_X) + 2.4,
      spanDepth: FLOOR_BAY_DEPTH * 2 + FLOOR_CORRIDOR_GAP_Z + 2.8,
      corridorZs: [0],
      rowZs: [
        -(FLOOR_BAY_DEPTH * 0.5 + FLOOR_CORRIDOR_GAP_Z * 0.5),
        FLOOR_BAY_DEPTH * 0.5 + FLOOR_CORRIDOR_GAP_Z * 0.5,
      ],
    };
  }

  const pairPitch = FLOOR_BAY_DEPTH * 2 + FLOOR_CORRIDOR_GAP_Z + FLOOR_PAIR_AISLE_Z;
  const rawRowZs: number[] = [];
  const rawCorridorZs: number[] = [];
  for (let p = 0; p < pairCount; p += 1) {
    const corridorCenter = p * pairPitch;
    rawCorridorZs.push(corridorCenter);
    rawRowZs.push(corridorCenter - (FLOOR_BAY_DEPTH * 0.5 + FLOOR_CORRIDOR_GAP_Z * 0.5));
    if (rawRowZs.length < rows) {
      rawRowZs.push(corridorCenter + (FLOOR_BAY_DEPTH * 0.5 + FLOOR_CORRIDOR_GAP_Z * 0.5));
    }
  }

  const minRowZ = rawRowZs[0] ?? 0;
  const maxRowZ = rawRowZs[rawRowZs.length - 1] ?? 0;
  const centerZ = (minRowZ + maxRowZ) * 0.5;
  const rowZs = rawRowZs.map((z) => round2(z - centerZ));
  const corridorZs = rawCorridorZs.map((z) => round2(z - centerZ));

  return {
    cols,
    rows,
    pairCount,
    spanWidth: cols * (FLOOR_BAY_WIDTH + FLOOR_GAP_X) + 2.4,
    spanDepth: round2(maxRowZ - minRowZ + FLOOR_BAY_DEPTH + 3.4),
    corridorZs,
    rowZs,
  };
}

export function getFloorRowPlacementCoords(
  layout: FloorGridLayout,
  index: number,
  totalRooms: number,
): FloorRowPlacementCoords {
  const row = layout.rows === 1 ? 0 : Math.floor(index / layout.cols);
  const col = layout.rows === 1 ? index : index % layout.cols;
  const isLastRow = row === layout.rows - 1;
  const remainder = totalRooms % layout.cols;
  const rowCount =
    layout.rows === 1 ? totalRooms : isLastRow && remainder !== 0 ? remainder : layout.cols;
  const totalRowW = rowCount * FLOOR_BAY_WIDTH + Math.max(0, rowCount - 1) * FLOOR_GAP_X;
  const x = -totalRowW / 2 + FLOOR_BAY_WIDTH / 2 + col * (FLOOR_BAY_WIDTH + FLOOR_GAP_X);
  const z = layout.rowZs[row] ?? 0;
  const corridorSign: 1 | -1 = layout.rows === 1 || row % 2 === 0 ? 1 : -1;
  return { row, col, rowCount, x, z, corridorSign };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeVec3(v: readonly [number, number, number]): readonly [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-6) {
    return [0, 0.72, 0.693];
  }
  return [v[0] / len, v[1] / len, v[2] / len];
}

function crossVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): readonly [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dotVec3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Fits an axis-aligned 3D bounding box completely inside a perspective camera frustum
 * for the given FOV, viewport aspect ratio, and padding factor.
 */
export function computeBoundingBoxCameraFit(
  bounds: BoundingBox3D,
  fovDeg: number,
  aspect: number,
  paddingFactor = 1.15,
  viewDirection: readonly [number, number, number] = [0, 0.76, 0.85],
): CameraFitResult {
  const safeMinX = Number.isFinite(bounds.minX) ? bounds.minX : -5;
  const safeMaxX = Number.isFinite(bounds.maxX) ? Math.max(safeMinX + 0.5, bounds.maxX) : 5;
  const safeMinY = Number.isFinite(bounds.minY) ? bounds.minY : 0;
  const safeMaxY = Number.isFinite(bounds.maxY) ? Math.max(safeMinY + 0.5, bounds.maxY) : 2;
  const safeMinZ = Number.isFinite(bounds.minZ) ? bounds.minZ : -5;
  const safeMaxZ = Number.isFinite(bounds.maxZ) ? Math.max(safeMinZ + 0.5, bounds.maxZ) : 5;

  const cx = (safeMinX + safeMaxX) * 0.5;
  const cy = (safeMinY + safeMaxY) * 0.5;
  const cz = (safeMinZ + safeMaxZ) * 0.5;

  const safeFovDeg = Number.isFinite(fovDeg) ? Math.min(120, Math.max(12, fovDeg)) : CAMPUS_CAMERA_FOV;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.5;
  const safePad = Number.isFinite(paddingFactor) && paddingFactor > 0 ? paddingFactor : 1.15;

  const fovRad = (safeFovDeg * Math.PI) / 180;
  const tanHalfV = Math.tan(fovRad * 0.5);
  const tanHalfH = tanHalfV * safeAspect;

  const back = normalizeVec3(viewDirection);
  const fwd: readonly [number, number, number] = [-back[0], -back[1], -back[2]];
  const worldUp: readonly [number, number, number] =
    Math.abs(dotVec3(fwd, [0, 1, 0])) > 0.98 ? [0, 0, -1] : [0, 1, 0];
  const right = normalizeVec3(crossVec3(fwd, worldUp));
  const up = normalizeVec3(crossVec3(right, fwd));

  let requiredDistance = 4;
  for (const px of [safeMinX, safeMaxX]) {
    for (const py of [safeMinY, safeMaxY]) {
      for (const pz of [safeMinZ, safeMaxZ]) {
        const rel: readonly [number, number, number] = [px - cx, py - cy, pz - cz];
        const rx = Math.abs(dotVec3(rel, right));
        const ry = Math.abs(dotVec3(rel, up));
        const rz = dotVec3(rel, fwd);

        const distForH = (rx * safePad) / tanHalfH - rz;
        const distForV = (ry * safePad) / tanHalfV - rz;
        const minFront = 1.5 - rz;
        requiredDistance = Math.max(requiredDistance, distForH, distForV, minFront);
      }
    }
  }

  const distance = round2(requiredDistance);
  return {
    position: [
      round2(cx + back[0] * distance),
      round2(cy + back[1] * distance),
      round2(cz + back[2] * distance),
    ],
    target: [round2(cx), round2(cy), round2(cz)],
    distance,
    minDistance: Math.max(4, round2(distance * 0.35)),
    maxDistance: Math.max(28, round2(distance * 2.4)),
  };
}

export function computeCampusFramingScale(viewportAspect?: number): number {
  if (
    viewportAspect === undefined ||
    !Number.isFinite(viewportAspect) ||
    viewportAspect <= 0
  ) {
    return 1;
  }
  if (viewportAspect < 2.05) {
    return Math.min(1.9, Math.max(1, 1.9 / Math.max(0.65, viewportAspect)));
  }
  if (viewportAspect > 2.4) {
    return 1 + 0.08 * Math.min(1, (viewportAspect - 2.4) / 0.8);
  }
  return 1;
}

export function computeCampusFogRange(framingScale: number): {
  readonly near: number;
  readonly far: number;
} {
  const safeScale =
    Number.isFinite(framingScale) && framingScale > 0 ? framingScale : 1;
  return {
    near: Math.round(215 * safeScale),
    far: Math.round(410 * safeScale),
  };
}

export function buildCameraPresetKey(
  level: SpatialLevel,
  selectedBuilding: CampusBuildingItem | null,
  selectedFloorNumber: number | null,
  room: RoomDetailItem | null,
  floorRoomCount?: number | null,
): string {
  return [
    level,
    selectedBuilding?.code ?? '',
    selectedBuilding?.mapX ?? '',
    selectedBuilding?.mapZ ?? '',
    selectedBuilding?.floors ?? '',
    selectedBuilding?.height ?? '',
    selectedFloorNumber ?? '',
    level === 'floor' ? (floorRoomCount ?? '') : '',
    room?.code ?? '',
    room?.layoutWidth ?? '',
    room?.layoutHeight ?? '',
  ].join('|');
}

export function getCameraPreset(params: CameraPresetParams): CameraPreset {
  if (params.level === 'building') {
    if (params.viewportAspect !== undefined && Number.isFinite(params.viewportAspect) && params.viewportAspect > 0) {
      const slabW = Math.min(22, Math.max(12, params.buildingWidth ?? 16));
      const slabD = Math.min(14, Math.max(8, params.buildingDepth ?? 9));
      const floors = Math.max(1, Math.min(12, params.buildingFloors ?? 5));
      const totalHeight = floors * 2.4 + 2.2;
      const fitted = computeBoundingBoxCameraFit(
        {
          minX: -slabW * 0.56,
          maxX: slabW * 0.56 + (floors >= 7 ? 8.8 : floors >= 2 ? 7.4 : 3.2),
          minY: floors >= 7 ? -1.4 : -0.4,
          maxY: totalHeight,
          minZ: -slabD * 0.56,
          maxZ: slabD * 0.56 + 0.8,
        },
        CAMPUS_CAMERA_FOV,
        params.viewportAspect,
        1.18,
        [0.65, 0.54, 0.86],
      );
      return {
        position: fitted.position,
        target: fitted.target,
        minDistance: Math.max(10, fitted.minDistance),
        maxDistance: Math.max(64, fitted.maxDistance),
      };
    }
    const floorCenterY = ((params.selectedFloorNumber ?? 2) - 1) * 2.2 + 2.4;
    const baseDist = Math.max(22, (params.buildingFloors ?? 5) * 3.4);
    return {
      position: [baseDist * 0.72, floorCenterY + baseDist * 0.52, baseDist * 0.85],
      target: [0, floorCenterY, 0],
      minDistance: 10,
      maxDistance: 64,
    };
  }

  if (params.level === 'floor') {
    const layout = computeFloorGridLayout(params.floorRoomCount ?? 3);
    const aspect =
      params.viewportAspect !== undefined &&
      Number.isFinite(params.viewportAspect) &&
      params.viewportAspect > 0
        ? params.viewportAspect
        : 1.5;
    const padZ =
      layout.rows === 1
        ? 4.4
        : layout.rows === 2
          ? 5.8
          : layout.rows === 3
            ? 4.2
            : 6.22;
    const fitted = computeBoundingBoxCameraFit(
      {
        minX: -layout.spanWidth * 0.5 - 0.6,
        maxX: layout.spanWidth * 0.5 + 0.6,
        minY: 0,
        maxY: 2.5,
        minZ: -layout.spanDepth * 0.5 - 1.0,
        maxZ: layout.spanDepth * 0.5 + padZ,
      },
      CAMPUS_CAMERA_FOV,
      aspect,
      0.972,
      [0, 1.88, 0.17],
    );
    return {
      position: fitted.position,
      target: fitted.target,
      minDistance: Math.max(4, fitted.minDistance),
      maxDistance: Math.max(48, fitted.maxDistance),
    };
  }

  if (params.level === 'room' && params.hasSelectedRoom) {
    if (params.viewportAspect !== undefined && Number.isFinite(params.viewportAspect) && params.viewportAspect > 0) {
      const roomW = Math.max(8, (params.roomLayoutWidth ?? 4) * 2.2 + 3.5);
      const roomD = Math.max(8, (params.roomLayoutHeight ?? 5) * 1.55 + 4.8);
      const fitted = computeBoundingBoxCameraFit(
        {
          minX: -roomW * 0.54,
          maxX: roomW * 0.54,
          minY: 0,
          maxY: 2.2,
          minZ: -roomD * 0.54,
          maxZ: roomD * 0.54,
        },
        CAMPUS_CAMERA_FOV,
        params.viewportAspect,
        1.16,
        [0, 0.84, 0.82],
      );
      return {
        position: fitted.position,
        target: fitted.target,
        minDistance: Math.max(6, fitted.minDistance),
        maxDistance: Math.max(36, fitted.maxDistance),
      };
    }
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
      position: [params.buildingMapX + 24, 38, params.buildingMapZ + 46],
      target: [params.buildingMapX, 1.8, params.buildingMapZ],
      minDistance: 18,
      maxDistance: 175,
    };
  }

  const framingScale = computeCampusFramingScale(params.viewportAspect);
  const round1 = (value: number): number => Math.round(value * 10) / 10;
  return {
    position: [
      CAMPUS_DEFAULT_CAMERA_POSITION[0],
      round1(CAMPUS_DEFAULT_CAMERA_POSITION[1] * framingScale),
      round1(
        CAMPUS_DEFAULT_CAMERA_TARGET[2] +
          (CAMPUS_DEFAULT_CAMERA_POSITION[2] - CAMPUS_DEFAULT_CAMERA_TARGET[2]) * framingScale,
      ),
    ],
    target: CAMPUS_DEFAULT_CAMERA_TARGET,
    minDistance: 24,
    maxDistance: Math.round(Math.max(210, 210 * framingScale)),
  };
}

export interface ClampedPlaqueScaleParams {
  readonly distance: number;
  readonly fovDeg: number;
  readonly canvasHeightPx: number;
  readonly textureAspect: number;
  readonly targetScreenHeightPx: number;
  readonly minWorldHeight: number;
  readonly maxWorldHeight: number;
  readonly maxWorldWidth: number;
}

export function computeClampedPlaqueScale({
  distance,
  fovDeg,
  canvasHeightPx,
  textureAspect,
  targetScreenHeightPx,
  minWorldHeight,
  maxWorldHeight,
  maxWorldWidth,
}: ClampedPlaqueScaleParams): readonly [number, number, number] {
  const safeDist = Number.isFinite(distance) && distance > 0 ? distance : 20;
  const safeFov = Number.isFinite(fovDeg) && fovDeg > 0 ? fovDeg : CAMPUS_CAMERA_FOV;
  const safeCanvasH =
    Number.isFinite(canvasHeightPx) && canvasHeightPx > 0 ? canvasHeightPx : 400;
  const safeAspect = Number.isFinite(textureAspect) && textureAspect > 0 ? textureAspect : 2;

  const worldPerPx = (2 * safeDist * Math.tan((safeFov * Math.PI) / 360)) / safeCanvasH;
  const desiredWorldH = targetScreenHeightPx * worldPerPx;
  const effectiveMaxH = Math.min(maxWorldHeight, maxWorldWidth / safeAspect);
  const clampedH = Math.min(effectiveMaxH, Math.max(minWorldHeight, desiredWorldH));
  return [clampedH * safeAspect, clampedH, 1];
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
