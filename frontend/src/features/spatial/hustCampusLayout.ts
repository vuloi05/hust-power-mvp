import type { BuildingZone, RoomProfile } from '../../api/types';
import type {
  CampusBuildingItem,
  CampusPolygon,
  DeskItem,
  NormalizedRoomQuery,
  RoomDetailItem,
} from './contracts';

export interface CampusBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly scaleMetersPerUnit: number;
}

export type StreetSide = 'NORTH' | 'WEST' | 'EAST' | 'INTERNAL_SOUTH' | 'SOUTH';

export interface CampusStreet {
  readonly id: string;
  readonly nameKey: 'daiCoViet' | 'giaiPhong' | 'tranDaiNghia' | 'taQuangBuu' | 'leThanhNghi';
  readonly side: StreetSide;
  readonly points: readonly (readonly [number, number])[];
  readonly width: number;
}

export type GateLandmarkType = 'PARABOL_ARCH' | 'GATE_ARCH';

export interface CampusGate {
  readonly id: string;
  readonly nameKey: 'parabolGate' | 'mainGate1' | 'tdnGate';
  readonly road: string;
  readonly position: readonly [number, number];
  readonly rotationY: number;
  readonly landmarkType: GateLandmarkType;
}

export type CampusLandmarkType = 'PLAZA' | 'WATER' | 'STADIUM';

export interface CampusLandmark {
  readonly id: string;
  readonly nameKey: 'c1Plaza' | 'hoTien' | 'hustStadium';
  readonly type: CampusLandmarkType;
  readonly position: readonly [number, number];
  readonly footprint: readonly [number, number];
  readonly rotationY?: number;
  readonly polygon?: CampusPolygon;
}

export interface NearestPowerLinkResult {
  readonly building: CampusBuildingItem;
  readonly distanceMeters: number;
  readonly walkMinutes: number;
}

export interface PositionedDeskGeometry {
  readonly desk: DeskItem;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly width: number;
  readonly depth: number;
  readonly elevationStep: number;
  readonly isCenterNoOutlet: boolean;
  readonly isWallZone: boolean;
  readonly isWindowZone: boolean;
}

export interface RoomBlueprintGeometry {
  readonly profile: RoomProfile;
  readonly roomWidth: number;
  readonly roomDepth: number;
  readonly hasPodium: boolean;
  readonly hasChalkboard: boolean;
  readonly hasBookshelves: boolean;
  readonly isGroupPodLayout: boolean;
  readonly hasWindowWall: boolean;
  readonly windowSide: 'east';
  readonly corridorWallSide: 'west';
  readonly doorPosition: { readonly x: number; readonly z: number; readonly width: number };
  readonly librarianDeskPosition: { readonly x: number; readonly z: number } | null;
  readonly aisleOffsetsX: readonly number[];
  readonly desks: readonly PositionedDeskGeometry[];
}

const DEG_TO_RAD = Math.PI / 180;

export function rotateLocalPoint(
  x: number,
  z: number,
  rotationY: number,
): readonly [number, number] {
  const cosR = Math.cos(rotationY);
  const sinR = Math.sin(rotationY);
  return [
    Math.round((x * cosR + z * sinR) * 100) / 100,
    Math.round((-x * sinR + z * cosR) * 100) / 100,
  ];
}

export function rotateLocalPolygon(
  polygon: CampusPolygon,
  rotationY: number,
): CampusPolygon {
  return polygon.map(([x, z]) => rotateLocalPoint(x, z, rotationY));
}

function makeRectPolygon(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): CampusPolygon {
  return [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ];
}

// Tangent-plane North-up scale derived from OpenStreetMap HUST campus data (1 unit = 6.0 m).
export const HUST_CAMPUS_BOUNDS: CampusBounds = {
  minX: -68,
  maxX: 68,
  minZ: -64,
  maxZ: 64,
  scaleMetersPerUnit: 6.0,
};

export const HUST_STREETS: readonly CampusStreet[] = [
  {
    id: 'dai-co-viet',
    nameKey: 'daiCoViet',
    side: 'NORTH',
    points: [
      [-64, -52.5],
      [-30, -54.0],
      [-4, -56.5],
      [44, -63.8],
    ],
    width: 4.8,
  },
  {
    id: 'giai-phong',
    nameKey: 'giaiPhong',
    side: 'WEST',
    points: [
      [-58.5, -62],
      [-59.0, 0],
      [-59.5, 62],
    ],
    width: 5.2,
  },
  {
    id: 'tran-dai-nghia',
    nameKey: 'tranDaiNghia',
    side: 'EAST',
    points: [
      [-14.5, -51.5],
      [1.5, -42.5],
      [13.0, -27.0],
      [13.0, -7.0],
      [10.0, 4.0],
      [-1.0, 18.0],
      [-3.5, 31.0],
      [1.5, 52.0],
    ],
    width: 3.4,
  },
  {
    id: 'ta-quang-buu',
    nameKey: 'taQuangBuu',
    side: 'INTERNAL_SOUTH',
    points: [
      [44.0, -63.8],
      [41.0, -22.0],
      [40.0, 10.0],
      [53.4, 25.7],
      [66.0, 42.0],
    ],
    width: 3.8,
  },
  {
    id: 'le-thanh-nghi',
    nameKey: 'leThanhNghi',
    side: 'SOUTH',
    points: [
      [-59.5, 52.5],
      [1.5, 52.2],
      [23.6, 52.1],
      [53.4, 25.7],
      [68.0, 24.5],
    ],
    width: 4.4,
  },
];

export const HUST_GATES: readonly CampusGate[] = [
  {
    id: 'parabol-gate',
    nameKey: 'parabolGate',
    road: 'Giai Phong',
    position: [-53.5, -6.8],
    rotationY: Math.PI / 2,
    landmarkType: 'PARABOL_ARCH',
  },
  {
    id: 'main-gate-1',
    nameKey: 'mainGate1',
    road: 'Dai Co Viet',
    position: [-30.5, -52.5],
    rotationY: 0,
    landmarkType: 'GATE_ARCH',
  },
  {
    id: 'tdn-gate',
    nameKey: 'tdnGate',
    road: 'Tran Dai Nghia',
    position: [11.0, -6.5],
    rotationY: -Math.PI / 2,
    landmarkType: 'GATE_ARCH',
  },
];

export const HUST_TQB_PLAZA_POLYGON: CampusPolygon = [
  [6.75, 3.82],
  [4.39, 3.76],
  [4.44, 1.57],
  [-4.73, 1.36],
  [-4.77, 3.04],
  [-6.99, 2.99],
  [-6.73, -3.18],
  [-6.07, -3.82],
  [6.07, -3.69],
  [6.95, -2.75],
];

export const HUST_TQB_PLAZA_CENTER: readonly [number, number] = [-13.1, -1.8];

export const HUST_LANDMARKS: readonly CampusLandmark[] = [
  {
    id: 'c1-plaza',
    nameKey: 'c1Plaza',
    type: 'PLAZA',
    position: [-30.6, -29.4],
    footprint: [10.9, 17.6],
    polygon: [
      [-4.75, -8.76],
      [-5.29, -8.16],
      [-5.54, 8.14],
      [-5.14, 8.62],
      [-4.75, 8.74],
      [4.59, 8.81],
      [5.11, 8.3],
      [5.36, -7.44],
      [5.14, -8.07],
      [4.1, -8.63],
    ],
  },
  {
    id: 'ho-tien',
    nameKey: 'hoTien',
    type: 'WATER',
    position: [-26.8, 10.1],
    footprint: [10.8, 13.7],
    polygon: [
      [5.25, -4.76],
      [4.45, -5.67],
      [3.08, -6.12],
      [-3.06, -6.88],
      [-4.36, -6.1],
      [-4.95, -4.66],
      [-5.39, 2.39],
      [-5.1, 4.88],
      [-3.76, 6.12],
      [-2.97, 6.32],
      [2.56, 6.85],
      [3.98, 6.37],
      [4.86, 4.56],
    ],
  },
  {
    id: 'hust-stadium',
    nameKey: 'hustStadium',
    type: 'STADIUM',
    position: [51.3, 45.2],
    footprint: [24.4, 24.7],
    rotationY: 42 * DEG_TO_RAD,
  },
];

const C1_POLYGON: CampusPolygon = [
  [-13.53, -0.67],
  [-2.37, -0.63],
  [-2.36, -2.55],
  [1.39, -2.54],
  [1.38, -0.62],
  [14.15, -0.53],
  [14.14, 2.34],
  [7.7, 2.59],
  [7.7, 1.67],
  [0.91, 1.64],
  [0.91, 2.23],
  [-2.21, 2.21],
  [-2.21, 1.54],
  [-10.73, 1.5],
  [-10.73, 2.22],
  [-13.55, 2.21],
  [-13.55, 1.31],
  [-14.16, 1.31],
  [-14.16, 0.41],
  [-13.53, 0.41],
];

const C2_POLYGON: CampusPolygon = [
  [2.88, -6.04],
  [-2.84, -6.13],
  [-3.01, 5.06],
  [-2.49, 5.07],
  [-2.5, 6.03],
  [2.69, 6.11],
];

const C7_POLYGON: CampusPolygon = [
  [-4.83, -7.73],
  [-4.84, -4.32],
  [1.13, -4.31],
  [1.12, -1.68],
  [-4.82, -1.69],
  [-4.83, 1.48],
  [1.07, 1.49],
  [1.06, 4.28],
  [-5.01, 4.27],
  [-5.02, 7.65],
  [4.92, 7.67],
  [4.97, -7.7],
];

const C7_NORTH_TOWER_POLYGON: CampusPolygon = [
  [1.12, -1.68],
  [4.94, -1.67],
  [4.95, -4.32],
  [3.45, -4.33],
  [3.45, -5.96],
  [1.13, -5.97],
];

const C7_SOUTH_TOWER_POLYGON: CampusPolygon = [
  [1.07, 1.49],
  [4.94, 1.5],
  [4.93, 4.39],
  [3.14, 4.39],
  [3.14, 5.85],
  [1.06, 5.85],
];

const D3_POLYGON: CampusPolygon = [
  [-6.01, -1.72],
  [-6.06, 1.77],
  [-4.05, 1.8],
  [-4.05, 1.47],
  [5.98, 1.59],
  [6.01, -0.75],
  [5.44, -1.39],
  [3.19, -1.42],
  [3.19, -0.8],
  [-4.14, -0.89],
  [-4.13, -1.69],
];

const D3_5_POLYGON: CampusPolygon = [
  [1.28, -3.21],
  [-1.29, -3.23],
  [-1.35, 2.08],
  [-0.76, 2.08],
  [-0.78, 3.22],
  [0.12, 3.23],
  [0.47, 2.75],
  [0.84, 2.08],
  [1.23, 1.48],
];

const D5_POLYGON: CampusPolygon = [
  [-5.04, -1.46],
  [-5.07, 1.3],
  [5.01, 1.41],
  [5.04, -0.82],
  [-3.04, -0.9],
  [-3.04, -1.44],
  [-3.62, -1.45],
];

const D4_POLYGON: CampusPolygon = [
  [-3.82, 1.58],
  [3.71, 1.82],
  [3.82, -1.8],
  [0.73, -1.89],
  [0.67, -0.07],
  [-3.76, -0.2],
];

const D6_POLYGON: CampusPolygon = [
  [-5.16, -1.64],
  [5.09, -1.47],
  [5.08, 1.65],
  [2.5, 0.54],
  [-5.2, 0.36],
];

const D7_POLYGON: CampusPolygon = [
  [2.81, -3.62],
  [-3.68, 1.62],
  [-5.12, 1.55],
  [-5.23, 3.35],
  [-2.83, 3.51],
  [5.08, -3.1],
  [4.5, -3.6],
];

const D8_POLYGON: CampusPolygon = [
  [-5.4, -1.89],
  [5.44, -1.6],
  [5.38, 1.93],
  [-5.44, 1.75],
];

const D9_POLYGON: CampusPolygon = [
  [-7.34, -2.31],
  [-5.45, -2.21],
  [-5.5, -1.18],
  [2.98, -0.68],
  [3.01, -1.14],
  [5.59, -0.99],
  [5.67, -2.26],
  [7.54, -2.15],
  [7.29, 2.25],
  [3, 2.01],
  [3.03, 1.64],
  [-5.66, 1.14],
  [-5.68, 1.44],
  [-7.55, 1.32],
];

const TQB_POLYGON: CampusPolygon = [
  [-6.79, -2.71],
  [-4.57, -2.66],
  [-4.53, -4.33],
  [4.64, -4.13],
  [4.59, -1.94],
  [6.95, -1.88],
  [6.8, 4.4],
  [-6.94, 4.09],
];

const TQB_TOWER_POLYGON: CampusPolygon = [
  [-4.1, -1.8],
  [4.1, -1.65],
  [4.0, 2.95],
  [-4.18, 2.8],
];

const B1_POLYGON: CampusPolygon = [
  [-5.82, -4.79],
  [-2.27, -0.69],
  [-0.33, -1.24],
  [1.68, -0.51],
  [5.85, -4.18],
  [7.22, -2.63],
  [1.62, 2.3],
  [2.2, 2.96],
  [0.01, 4.88],
  [-7.37, -3.42],
];

const B1_TOWER_POLYGON: CampusPolygon = [
  [3.66, -2.25],
  [1.68, -0.51],
  [-0.5, 1.28],
  [-3.69, -2.4],
  [-5.24, -1.02],
  [0.01, 4.88],
  [2.2, 2.96],
  [1.62, 2.3],
  [5.02, -0.69],
];

const TC_POLYGON: CampusPolygon = [
  [6.77, -0.44],
  [0.23, -7.72],
  [-1.29, -6.36],
  [-1.68, -6.79],
  [-6.96, -2.1],
  [-5.82, -0.83],
  [-6.27, -0.43],
  [-2.41, 3.87],
  [-5, 6.17],
  [-3.63, 7.7],
  [0.87, 3.71],
  [-0.31, 2.39],
  [-0.62, 2.67],
  [-3.96, -1.04],
  [0.07, -4.63],
  [5.14, 1.01],
];

export const HUST_DEFAULT_BUILDINGS: readonly CampusBuildingItem[] = [
  {
    code: 'D9',
    nameVi: 'Giảng đường D9',
    nameEn: 'Lecture Hall D9',
    nameJa: 'D9講義棟',
    zone: 'SOUTHEAST_LECTURE' satisfies BuildingZone,
    powerLinkEnabled: true,
    lendingCounterCode: 'D9-T1',
    floors: 5,
    mapX: -13.3,
    mapZ: 15.4,
    footprintW: 15.1,
    footprintD: 4.6,
    height: 3.9,
    rotationY: -3.3 * DEG_TO_RAD,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
    footprintPolygon: D9_POLYGON,
    parts: [
      {
        id: 'd9-plinth',
        kind: 'plinth',
        polygon: D9_POLYGON,
        yStart: 0,
        yEnd: 0.24,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd9-main',
        kind: 'wing',
        polygon: D9_POLYGON,
        yStart: 0.24,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'd9-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.7, 2.7, -1.65, -0.65), -3.3 * DEG_TO_RAD),
        yStart: 0,
        yEnd: 0.82,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd9-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.1, 2.1, -1.75, -0.8), -3.3 * DEG_TO_RAD),
        yStart: 0.82,
        yEnd: 1.08,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd9-cornice',
        kind: 'roof-core',
        polygon: D9_POLYGON,
        yStart: 3.9,
        yEnd: 4.1,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd9-roof-core',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.2, 2.2, -0.45, 0.95), -3.3 * DEG_TO_RAD),
        yStart: 4.1,
        yEnd: 4.48,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd9-hvac-w',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-6.9, -5.8, -1.35, 0.55), -3.3 * DEG_TO_RAD),
        yStart: 3.9,
        yEnd: 4.28,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd9-hvac-e',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(5.8, 7.0, -1.35, 0.7), -3.3 * DEG_TO_RAD),
        yStart: 3.9,
        yEnd: 4.28,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      '5-story H-wing lecture hall south of TQB Library',
      'Large tiered halls D9-306, D9-401, D9-501',
    ],
    architecturalCueKeys: [
      'building.d9.cue_lecture_slab',
      'building.d9.cue_large_halls',
    ],
    totalDesks: 95,
    availablePortsCount: 44,
    nearbyCountersCount: 1,
  },
  {
    code: 'TQB',
    nameVi: 'Thư viện Tạ Quang Bửu',
    nameEn: 'Ta Quang Buu Library',
    nameJa: 'タ・クアン・ブー図書館',
    zone: 'TA_QUANG_BUU_AXIS',
    powerLinkEnabled: true,
    lendingCounterCode: 'TQB-T3 / TQB-T4',
    floors: 10,
    mapX: -13.3,
    mapZ: 3.9,
    footprintW: 13.9,
    footprintD: 8.7,
    height: 8.0,
    rotationY: 1.3 * DEG_TO_RAD,
    roofStyle: 'stepped',
    silhouetteType: 'LIBRARY_PODIUM_TOWER',
    footprintPolygon: TQB_POLYGON,
    parts: [
      {
        id: 'tqb-plinth',
        kind: 'plinth',
        polygon: TQB_POLYGON,
        yStart: 0,
        yEnd: 0.26,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'tqb-podium',
        kind: 'podium',
        polygon: TQB_POLYGON,
        yStart: 0.26,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'tqb-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(-4.3, 4.3, -5.35, -4.15), 1.3 * DEG_TO_RAD),
        yStart: 0,
        yEnd: 1.32,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'tqb-portico-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(-4.1, 4.1, -5.25, -4.15), 1.3 * DEG_TO_RAD),
        yStart: 1.32,
        yEnd: 1.68,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'tqb-tower',
        kind: 'tower',
        polygon: TQB_TOWER_POLYGON,
        yStart: 3.9,
        yEnd: 8.0,
        floors: 5,
        material: 'glass',
      },
      {
        id: 'tqb-crown',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-4.05, 4.05, -1.75, 2.85), 1.3 * DEG_TO_RAD),
        yStart: 8.0,
        yEnd: 8.36,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'tqb-mechanical-core',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.6, 2.6, -0.7, 1.7), 1.3 * DEG_TO_RAD),
        yStart: 8.36,
        yEnd: 8.78,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      '10-story iconic library (37,000 m2)',
      'Reading and self-study floors T3-T5',
    ],
    architecturalCueKeys: [
      'building.tqb.cue_library_size',
      'building.tqb.cue_study_floors',
    ],
    totalDesks: 76,
    availablePortsCount: 52,
    nearbyCountersCount: 2,
  },
  {
    code: 'D4',
    nameVi: 'Giảng đường D4',
    nameEn: 'Lecture Hall D4',
    nameJa: 'D4講義棟',
    zone: 'WEST_LECTURE',
    powerLinkEnabled: true,
    lendingCounterCode: 'D4-T1',
    floors: 5,
    mapX: -49.0,
    mapZ: 7.5,
    footprintW: 7.6,
    footprintD: 3.7,
    height: 3.9,
    rotationY: -1.8 * DEG_TO_RAD,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
    footprintPolygon: D4_POLYGON,
    parts: [
      {
        id: 'd4-plinth',
        kind: 'plinth',
        polygon: D4_POLYGON,
        yStart: 0,
        yEnd: 0.22,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd4-main',
        kind: 'wing',
        polygon: D4_POLYGON,
        yStart: 0.22,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'd4-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.7, -0.4, -0.7, 0.05), -1.8 * DEG_TO_RAD),
        yStart: 0,
        yEnd: 0.72,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd4-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.8, -0.35, -0.78, 0.05), -1.8 * DEG_TO_RAD),
        yStart: 0.72,
        yEnd: 0.98,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd4-cornice',
        kind: 'roof-core',
        polygon: D4_POLYGON,
        yStart: 3.9,
        yEnd: 4.08,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd4-roof-core',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(0.9, 3.35, -1.45, 1.25), -1.8 * DEG_TO_RAD),
        yStart: 4.08,
        yEnd: 4.42,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd4-hvac-w',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-3.1, -1.7, 0.2, 1.2), -1.8 * DEG_TO_RAD),
        yStart: 4.08,
        yEnd: 4.32,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'D4-D6-D8 cluster near Parabol Gate',
      'Compact 40-seat classrooms',
    ],
    architecturalCueKeys: [
      'building.d4.cue_cluster_parabol',
      'building.d4.cue_compact_rooms',
    ],
    totalDesks: 10,
    availablePortsCount: 6,
    nearbyCountersCount: 1,
  },
  {
    code: 'TC',
    nameVi: 'Tòa nhà TC',
    nameEn: 'TC Lecture Hall',
    nameJa: 'TC講義棟',
    zone: 'SOUTHEAST_CORNER',
    powerLinkEnabled: true,
    lendingCounterCode: 'TC-T1',
    floors: 5,
    mapX: 27.9,
    mapZ: 35.8,
    footprintW: 13.7,
    footprintD: 15.4,
    height: 3.9,
    rotationY: -42.0 * DEG_TO_RAD,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
    footprintPolygon: TC_POLYGON,
    parts: [
      {
        id: 'tc-plinth',
        kind: 'plinth',
        polygon: TC_POLYGON,
        yStart: 0,
        yEnd: 0.22,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'tc-main',
        kind: 'wing',
        polygon: TC_POLYGON,
        yStart: 0.22,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'tc-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(-3.1, -1.7, -2.2, 0.6), -42.0 * DEG_TO_RAD),
        yStart: 0,
        yEnd: 0.92,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'tc-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(-3.1, -1.5, -2.0, 0.4), -42.0 * DEG_TO_RAD),
        yStart: 0.92,
        yEnd: 1.18,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'tc-cornice',
        kind: 'roof-core',
        polygon: TC_POLYGON,
        yStart: 3.9,
        yEnd: 4.08,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'tc-roof-core',
        kind: 'roof-core',
        polygon: [
          [-2.2, -4.6],
          [0.2, -6.7],
          [1.6, -5.2],
          [-0.8, -3.1],
        ],
        yStart: 4.08,
        yEnd: 4.44,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      '94A Le Thanh Nghi southeast corner',
      'Medium halls like TC-204 (156 seats)',
    ],
    architecturalCueKeys: [
      'building.tc.cue_le_thanh_nghi',
      'building.tc.cue_medium_halls',
    ],
    totalDesks: 18,
    availablePortsCount: 12,
    nearbyCountersCount: 1,
  },
  {
    code: 'C1',
    nameVi: 'Tòa nhà C1 (Hành chính Trung tâm)',
    nameEn: 'Building C1 (Administration)',
    nameJa: 'C1棟（本部管理棟）',
    zone: 'CENTRAL_NORTH',
    powerLinkEnabled: false,
    floors: 4,
    mapX: -30.5,
    mapZ: -44.3,
    footprintW: 28.3,
    footprintD: 5.2,
    height: 3.2,
    rotationY: 0,
    roofStyle: 'stepped',
    silhouetteType: 'C1_WINGED_HALL',
    footprintPolygon: C1_POLYGON,
    parts: [
      {
        id: 'c1-plinth',
        kind: 'plinth',
        polygon: C1_POLYGON,
        yStart: 0,
        yEnd: 0.28,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'c1-main',
        kind: 'wing',
        polygon: C1_POLYGON,
        yStart: 0.28,
        yEnd: 3.2,
        floors: 4,
        material: 'masonry',
      },
      {
        id: 'c1-portico-steps',
        kind: 'portico',
        polygon: makeRectPolygon(-2.35, 1.35, 1.55, 2.85),
        yStart: 0,
        yEnd: 0.9,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'c1-portico-canopy',
        kind: 'canopy',
        polygon: makeRectPolygon(-2.4, 1.4, 1.55, 2.75),
        yStart: 0.9,
        yEnd: 1.24,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'c1-cornice',
        kind: 'roof-core',
        polygon: C1_POLYGON,
        yStart: 3.2,
        yEnd: 3.42,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'c1-roof-crown',
        kind: 'roof-core',
        polygon: makeRectPolygon(-2.35, 1.38, -2.5, 2.2),
        yStart: 3.42,
        yEnd: 3.78,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'Soviet Constructivism 1965 horizontal wings',
      'Facing C1 Plaza and Dai Co Viet axis',
    ],
    architecturalCueKeys: [
      'building.c1.cue_constructivism',
      'building.c1.cue_c1_plaza',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'C2',
    nameVi: 'Hội trường C2',
    nameEn: 'C2 Auditorium',
    nameJa: 'C2講堂',
    zone: 'CENTRAL_NORTH',
    powerLinkEnabled: false,
    floors: 3,
    mapX: -44.7,
    mapZ: -32.3,
    footprintW: 5.9,
    footprintD: 12.2,
    height: 2.5,
    rotationY: 0,
    roofStyle: 'sloped',
    silhouetteType: 'AUDITORIUM_BLOCK',
    footprintPolygon: C2_POLYGON,
    parts: [
      {
        id: 'c2-plinth',
        kind: 'plinth',
        polygon: C2_POLYGON,
        yStart: 0,
        yEnd: 0.22,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'c2-main',
        kind: 'podium',
        polygon: C2_POLYGON,
        yStart: 0.22,
        yEnd: 2.2,
        floors: 3,
        material: 'masonry',
      },
      {
        id: 'c2-east-portico',
        kind: 'portico',
        polygon: makeRectPolygon(2.45, 3.45, -1.5, 1.5),
        yStart: 0,
        yEnd: 0.68,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'c2-east-canopy',
        kind: 'canopy',
        polygon: makeRectPolygon(2.55, 3.55, -1.6, 1.6),
        yStart: 0.68,
        yEnd: 0.96,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'c2-sloped-roof-tier1',
        kind: 'roof-core',
        polygon: makeRectPolygon(-2.75, 2.55, -5.8, 5.75),
        yStart: 2.2,
        yEnd: 2.58,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'c2-sloped-roof-tier2',
        kind: 'roof-core',
        polygon: makeRectPolygon(-1.65, 1.55, -4.6, 4.55),
        yStart: 2.58,
        yEnd: 2.95,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'c2-crown',
        kind: 'roof-core',
        polygon: makeRectPolygon(-0.85, 0.85, -2.8, 2.8),
        yStart: 2.95,
        yEnd: 3.18,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'Sloped auditorium roof adjacent west of C1 Plaza',
    ],
    architecturalCueKeys: [
      'building.c2.cue_auditorium_roof',
      'building.c2.cue_east_c1',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'C7',
    nameVi: 'Tòa nhà C7 (SAHEP Thông minh)',
    nameEn: 'Building C7 (Smart SAHEP)',
    nameJa: 'C7棟（スマートSAHEP棟）',
    zone: 'NORTHEAST',
    powerLinkEnabled: false,
    floors: 9,
    mapX: 2.4,
    mapZ: -17.3,
    footprintW: 10.0,
    footprintD: 15.4,
    height: 7.2,
    rotationY: 0,
    roofStyle: 'stepped',
    silhouetteType: 'E_SHAPED_TOWER',
    footprintPolygon: C7_POLYGON,
    parts: [
      {
        id: 'c7-plinth',
        kind: 'plinth',
        polygon: C7_POLYGON,
        yStart: 0,
        yEnd: 0.24,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'c7-e-base',
        kind: 'podium',
        polygon: C7_POLYGON,
        yStart: 0.24,
        yEnd: 4.8,
        floors: 6,
        material: 'glass',
      },
      {
        id: 'c7-east-cladding-spine',
        kind: 'wing',
        polygon: makeRectPolygon(3.8, 4.95, -7.7, 7.65),
        yStart: 0.24,
        yEnd: 4.88,
        floors: 6,
        material: 'cladding',
      },
      {
        id: 'c7-louvre-n',
        kind: 'louvre',
        polygon: makeRectPolygon(-4.85, -3.9, -7.85, -7.65),
        yStart: 0.6,
        yEnd: 4.7,
        floors: 6,
        material: 'cladding',
      },
      {
        id: 'c7-louvre-c',
        kind: 'louvre',
        polygon: makeRectPolygon(-4.85, -3.9, -1.85, -1.62),
        yStart: 0.6,
        yEnd: 4.7,
        floors: 6,
        material: 'cladding',
      },
      {
        id: 'c7-louvre-s',
        kind: 'louvre',
        polygon: makeRectPolygon(-5.0, -4.0, 7.55, 7.8),
        yStart: 0.6,
        yEnd: 4.7,
        floors: 6,
        material: 'cladding',
      },
      {
        id: 'c7-east-canopy',
        kind: 'canopy',
        polygon: makeRectPolygon(4.9, 6.05, -1.5, 1.5),
        yStart: 0.82,
        yEnd: 1.12,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'c7-tower-north',
        kind: 'tower',
        polygon: C7_NORTH_TOWER_POLYGON,
        yStart: 4.8,
        yEnd: 7.2,
        floors: 3,
        material: 'glass',
      },
      {
        id: 'c7-tower-south',
        kind: 'tower',
        polygon: C7_SOUTH_TOWER_POLYGON,
        yStart: 4.8,
        yEnd: 7.2,
        floors: 3,
        material: 'glass',
      },
      {
        id: 'c7-penthouse-n',
        kind: 'roof-core',
        polygon: makeRectPolygon(1.5, 4.5, -4.0, -2.2),
        yStart: 7.2,
        yEnd: 7.65,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'c7-penthouse-s',
        kind: 'roof-core',
        polygon: makeRectPolygon(1.5, 4.5, 1.9, 3.8),
        yStart: 7.2,
        yEnd: 7.65,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      '9 floors + 1 basement (2023)',
      'E-shape footprint near 2 Tran Dai Nghia',
    ],
    architecturalCueKeys: [
      'building.c7.cue_floors_basement',
      'building.c7.cue_e_shape',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'D3',
    nameVi: 'Giảng đường D3',
    nameEn: 'Lecture Hall D3',
    nameJa: 'D3講義棟',
    zone: 'EAST_LECTURE',
    powerLinkEnabled: false,
    floors: 5,
    mapX: 1.9,
    mapZ: -2.3,
    footprintW: 12.1,
    footprintD: 3.5,
    height: 3.9,
    rotationY: 0,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB',
    footprintPolygon: D3_POLYGON,
    parts: [
      {
        id: 'd3-plinth',
        kind: 'plinth',
        polygon: D3_POLYGON,
        yStart: 0,
        yEnd: 0.2,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd3-main',
        kind: 'wing',
        polygon: D3_POLYGON,
        yStart: 0.2,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'd3-canopy-n',
        kind: 'canopy',
        polygon: makeRectPolygon(-1.6, 1.6, -1.35, -0.7),
        yStart: 0.72,
        yEnd: 0.96,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd3-canopy-court',
        kind: 'canopy',
        polygon: makeRectPolygon(-1.6, 1.6, 1.45, 2.05),
        yStart: 0.72,
        yEnd: 0.96,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd3-cornice',
        kind: 'roof-core',
        polygon: D3_POLYGON,
        yStart: 3.9,
        yEnd: 4.08,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd3-roof',
        kind: 'roof-core',
        polygon: makeRectPolygon(-2.0, 2.0, -0.6, 0.9),
        yStart: 4.08,
        yEnd: 4.42,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'East cluster lecture slab near Tran Dai Nghia gate',
    ],
    architecturalCueKeys: [
      'building.d3.cue_east_slab',
      'building.d3.cue_tran_dai_nghia',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'D3-5',
    nameVi: 'Giảng đường D3-5',
    nameEn: 'Connector Hall D3-5',
    nameJa: 'D3-5連絡講義棟',
    zone: 'EAST_LECTURE',
    powerLinkEnabled: false,
    floors: 5,
    mapX: 6.6,
    mapZ: 2.5,
    footprintW: 2.6,
    footprintD: 6.5,
    height: 3.9,
    rotationY: 0,
    roofStyle: 'flat',
    silhouetteType: 'CONNECTOR_BRIDGE',
    footprintPolygon: D3_5_POLYGON,
    parts: [
      {
        id: 'd35-pier-n',
        kind: 'podium',
        polygon: makeRectPolygon(-1.0, 1.0, -2.9, -1.6),
        yStart: 0,
        yEnd: 0.78,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd35-pier-s',
        kind: 'podium',
        polygon: [
          [-1.0, 1.3],
          [0.9, 1.3],
          [0.7, 2.5],
          [-1.0, 2.5],
        ],
        yStart: 0,
        yEnd: 0.78,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd35-bridge',
        kind: 'wing',
        polygon: D3_5_POLYGON,
        yStart: 0.78,
        yEnd: 3.9,
        floors: 4,
        material: 'masonry',
      },
      {
        id: 'd35-stair-glass',
        kind: 'tower',
        polygon: makeRectPolygon(-1.35, -0.75, -1.0, 1.0),
        yStart: 0.78,
        yEnd: 3.9,
        floors: 4,
        material: 'glass',
      },
      {
        id: 'd35-cornice',
        kind: 'roof-core',
        polygon: D3_5_POLYGON,
        yStart: 3.9,
        yEnd: 4.12,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd35-roof-core',
        kind: 'roof-core',
        polygon: makeRectPolygon(-0.85, 0.75, -1.1, 0.9),
        yStart: 4.12,
        yEnd: 4.38,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'Connector wing linking D3 and D5',
      'Rooms D3,5-xxx',
    ],
    architecturalCueKeys: [
      'building.d3_5.cue_connector',
      'building.d3_5.cue_room_prefix',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'D5',
    nameVi: 'Giảng đường D5',
    nameEn: 'Lecture Hall D5',
    nameJa: 'D5講義棟',
    zone: 'EAST_LECTURE',
    powerLinkEnabled: false,
    floors: 5,
    mapX: 0.8,
    mapZ: 5.4,
    footprintW: 10.1,
    footprintD: 2.9,
    height: 3.9,
    rotationY: 0,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB',
    footprintPolygon: D5_POLYGON,
    parts: [
      {
        id: 'd5-plinth',
        kind: 'plinth',
        polygon: D5_POLYGON,
        yStart: 0,
        yEnd: 0.2,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd5-main',
        kind: 'wing',
        polygon: D5_POLYGON,
        yStart: 0.2,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'd5-canopy-court',
        kind: 'canopy',
        polygon: makeRectPolygon(-1.5, 1.5, -1.4, -0.8),
        yStart: 0.72,
        yEnd: 0.96,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd5-cornice',
        kind: 'roof-core',
        polygon: D5_POLYGON,
        yStart: 3.9,
        yEnd: 4.08,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd5-roof',
        kind: 'roof-core',
        polygon: makeRectPolygon(-1.8, 1.8, -0.6, 0.8),
        yStart: 4.08,
        yEnd: 4.42,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'Parallel south of D3 along Tran Dai Nghia',
    ],
    architecturalCueKeys: [
      'building.d5.cue_parallel_d3',
      'building.d5.cue_tran_dai_nghia',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'D6',
    nameVi: 'Giảng đường D6',
    nameEn: 'Lecture Hall D6',
    nameJa: 'D6講義棟',
    zone: 'WEST_LECTURE',
    powerLinkEnabled: false,
    floors: 4,
    mapX: -38.3,
    mapZ: 6.5,
    footprintW: 10.3,
    footprintD: 3.3,
    height: 3.2,
    rotationY: 1.3 * DEG_TO_RAD,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB',
    footprintPolygon: D6_POLYGON,
    parts: [
      {
        id: 'd6-plinth',
        kind: 'plinth',
        polygon: D6_POLYGON,
        yStart: 0,
        yEnd: 0.2,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd6-main',
        kind: 'wing',
        polygon: D6_POLYGON,
        yStart: 0.2,
        yEnd: 3.2,
        floors: 4,
        material: 'masonry',
      },
      {
        id: 'd6-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(2.85, 4.8, 0.45, 1.38), 1.3 * DEG_TO_RAD),
        yStart: 0,
        yEnd: 0.68,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd6-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(2.8, 4.9, 0.5, 1.45), 1.3 * DEG_TO_RAD),
        yStart: 0.68,
        yEnd: 0.92,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd6-cornice',
        kind: 'roof-core',
        polygon: D6_POLYGON,
        yStart: 3.2,
        yEnd: 3.36,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd6-roof',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-1.6, 2.0, -1.1, 0.05), 1.3 * DEG_TO_RAD),
        yStart: 3.36,
        yEnd: 3.62,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'Parallel north of D8 in D4-D6-D8 cluster',
    ],
    architecturalCueKeys: [
      'building.d6.cue_parallel_d4',
      'building.d6.cue_cluster',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'D7',
    nameVi: 'Giảng đường D7',
    nameEn: 'Lecture Hall D7',
    nameJa: 'D7講義棟',
    zone: 'SOUTHEAST_LECTURE',
    powerLinkEnabled: false,
    floors: 5,
    mapX: 0.2,
    mapZ: 10.4,
    footprintW: 10.3,
    footprintD: 4.0,
    height: 3.9,
    rotationY: 39.8 * DEG_TO_RAD,
    roofStyle: 'flat',
    silhouetteType: 'LECTURE_SLAB',
    footprintPolygon: D7_POLYGON,
    parts: [
      {
        id: 'd7-plinth',
        kind: 'plinth',
        polygon: D7_POLYGON,
        yStart: 0,
        yEnd: 0.2,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd7-main',
        kind: 'wing',
        polygon: D7_POLYGON,
        yStart: 0.2,
        yEnd: 3.9,
        floors: 5,
        material: 'masonry',
      },
      {
        id: 'd7-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(-1.6, 1.6, 1.2, 2.0), 39.8 * DEG_TO_RAD),
        yStart: 0.72,
        yEnd: 0.96,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'd7-cornice',
        kind: 'roof-core',
        polygon: D7_POLYGON,
        yStart: 3.9,
        yEnd: 4.08,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd7-roof-core',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-2.1, 2.1, -0.8, 0.8), 39.8 * DEG_TO_RAD),
        yStart: 4.08,
        yEnd: 4.42,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      'Diagonal lecture slab along Tran Dai Nghia northeast of D9',
    ],
    architecturalCueKeys: [
      'building.d7.cue_paired_d9',
      'building.d7.cue_ho_tien',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'D8',
    nameVi: 'Tòa nhà D8 (Công nghệ cao)',
    nameEn: 'Building D8 (High-Tech)',
    nameJa: 'D8棟（先端技術棟）',
    zone: 'WEST_LECTURE',
    powerLinkEnabled: false,
    floors: 11,
    mapX: -38.7,
    mapZ: 12.8,
    footprintW: 10.9,
    footprintD: 3.8,
    height: 8.8,
    rotationY: -1.5 * DEG_TO_RAD,
    roofStyle: 'stepped',
    silhouetteType: 'MODERN_HIGHRISE',
    footprintPolygon: D8_POLYGON,
    parts: [
      {
        id: 'd8-plinth',
        kind: 'plinth',
        polygon: D8_POLYGON,
        yStart: 0,
        yEnd: 0.24,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd8-podium',
        kind: 'podium',
        polygon: D8_POLYGON,
        yStart: 0.24,
        yEnd: 2.4,
        floors: 3,
        material: 'cladding',
      },
      {
        id: 'd8-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(1.8, 4.4, -2.35, -1.45), -1.5 * DEG_TO_RAD),
        yStart: 0.24,
        yEnd: 1.05,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'd8-tower',
        kind: 'tower',
        polygon: rotateLocalPolygon(makeRectPolygon(-4.9, 4.95, -1.52, 1.56), -1.5 * DEG_TO_RAD),
        yStart: 2.4,
        yEnd: 8.8,
        floors: 8,
        material: 'glass',
      },
      {
        id: 'd8-crown',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-4.9, 4.95, -1.52, 1.56), -1.5 * DEG_TO_RAD),
        yStart: 8.8,
        yEnd: 9.14,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd8-penthouse-w',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(-3.2, -0.8, -0.95, 0.95), -1.5 * DEG_TO_RAD),
        yStart: 9.14,
        yEnd: 9.54,
        floors: 1,
        material: 'parapet',
      },
      {
        id: 'd8-penthouse-e',
        kind: 'roof-core',
        polygon: rotateLocalPolygon(makeRectPolygon(0.8, 3.2, -0.95, 0.95), -1.5 * DEG_TO_RAD),
        yStart: 9.14,
        yEnd: 9.54,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      '11-story lecture and research tower',
      'Tallest D-zone building',
    ],
    architecturalCueKeys: [
      'building.d8.cue_highrise',
      'building.d8.cue_tallest_d_zone',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
  {
    code: 'B1',
    nameVi: 'Tòa nhà B1 (SoICT)',
    nameEn: 'Building B1 (SoICT)',
    nameJa: 'B1棟（情報通信技術学部）',
    zone: 'NORTHEAST',
    powerLinkEnabled: false,
    floors: 10,
    mapX: 29.8,
    mapZ: 2.8,
    footprintW: 14.6,
    footprintD: 9.7,
    height: 8.0,
    rotationY: -41.7 * DEG_TO_RAD,
    roofStyle: 'stepped',
    silhouetteType: 'PODIUM_TOWER',
    footprintPolygon: B1_POLYGON,
    parts: [
      {
        id: 'b1-plinth',
        kind: 'plinth',
        polygon: B1_POLYGON,
        yStart: 0,
        yEnd: 0.24,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'b1-podium',
        kind: 'podium',
        polygon: B1_POLYGON,
        yStart: 0.24,
        yEnd: 3.2,
        floors: 4,
        material: 'cladding',
      },
      {
        id: 'b1-portico',
        kind: 'portico',
        polygon: rotateLocalPolygon(makeRectPolygon(3.0, 4.05, -3.85, -1.35), -41.7 * DEG_TO_RAD),
        yStart: 0,
        yEnd: 0.8,
        floors: 1,
        material: 'stone',
      },
      {
        id: 'b1-canopy',
        kind: 'canopy',
        polygon: rotateLocalPolygon(makeRectPolygon(3.1, 4.1, -3.9, -1.3), -41.7 * DEG_TO_RAD),
        yStart: 0.8,
        yEnd: 1.12,
        floors: 1,
        material: 'accent',
      },
      {
        id: 'b1-tower',
        kind: 'tower',
        polygon: B1_TOWER_POLYGON,
        yStart: 3.2,
        yEnd: 8.0,
        floors: 6,
        material: 'glass',
      },
      {
        id: 'b1-crown',
        kind: 'roof-core',
        polygon: [
          [2.0, -1.2],
          [0.0, 0.6],
          [-2.8, -1.8],
          [-0.8, 2.2],
          [3.2, -0.4],
        ],
        yStart: 8.0,
        yEnd: 8.52,
        floors: 1,
        material: 'parapet',
      },
    ],
    architecturalCues: [
      '17 Ta Quang Buu',
      'School of Information and Communication Technology',
    ],
    architecturalCueKeys: [
      'building.b1.cue_address',
      'building.b1.cue_soict',
    ],
    totalDesks: 0,
    availablePortsCount: 0,
    nearbyCountersCount: 0,
  },
];

const CONTEXTUAL_BUILDING_CODES = new Set<string>([
  'C1',
  'C2',
  'C7',
  'D3',
  'D3-5',
  'D5',
  'D6',
  'D7',
  'D8',
  'B1',
]);

const KNOWN_BUILDING_CODES = new Set<string>([
  'D9',
  'TQB',
  'D4',
  'TC',
  ...CONTEXTUAL_BUILDING_CODES,
]);

const WALKING_METERS_PER_MINUTE = 75;
const TIERED_STEP_METERS = 0.08;

function normalizeBuildingAlias(rawCode: string): string {
  const collapsed = rawCode.trim().toUpperCase().replace(/\s+/g, '');
  if (collapsed === 'D3,5' || collapsed === 'D3.5' || collapsed === 'D35') {
    return 'D3-5';
  }
  return collapsed;
}

export function isContextualBuildingCode(buildingCode: string | null): boolean {
  if (!buildingCode) {
    return false;
  }
  return CONTEXTUAL_BUILDING_CODES.has(normalizeBuildingAlias(buildingCode));
}

export function findNearestPowerLinkBuilding(
  sourceCodeOrBuilding: string | CampusBuildingItem,
  buildings: readonly CampusBuildingItem[] = HUST_DEFAULT_BUILDINGS,
): NearestPowerLinkResult | null {
  if (buildings.length === 0) {
    return null;
  }

  const activeBuildings = buildings.filter((building) => building.powerLinkEnabled);
  if (activeBuildings.length === 0) {
    return null;
  }

  let sourceBuilding: CampusBuildingItem | undefined;
  if (typeof sourceCodeOrBuilding === 'string') {
    const normalizedCode = normalizeBuildingAlias(sourceCodeOrBuilding);
    if (!normalizedCode) {
      return null;
    }
    sourceBuilding = buildings.find(
      (candidate) => normalizeBuildingAlias(candidate.code) === normalizedCode,
    );
    if (!sourceBuilding) {
      return null;
    }
  } else {
    sourceBuilding = sourceCodeOrBuilding;
  }

  if (!Number.isFinite(sourceBuilding.mapX) || !Number.isFinite(sourceBuilding.mapZ)) {
    return null;
  }

  if (sourceBuilding.powerLinkEnabled) {
    return {
      building: sourceBuilding,
      distanceMeters: 0,
      walkMinutes: 0,
    };
  }

  let bestResult: NearestPowerLinkResult | null = null;
  for (const candidate of activeBuildings) {
    if (!Number.isFinite(candidate.mapX) || !Number.isFinite(candidate.mapZ)) {
      continue;
    }
    const dx = candidate.mapX - sourceBuilding.mapX;
    const dz = candidate.mapZ - sourceBuilding.mapZ;
    const distanceMeters =
      Math.round(Math.hypot(dx, dz) * HUST_CAMPUS_BOUNDS.scaleMetersPerUnit * 10) / 10;
    if (!Number.isFinite(distanceMeters)) {
      continue;
    }
    const walkMinutes =
      distanceMeters <= 0 ? 0 : Math.max(1, Math.round(distanceMeters / WALKING_METERS_PER_MINUTE));

    if (!bestResult) {
      bestResult = { building: candidate, distanceMeters, walkMinutes };
      continue;
    }

    if (distanceMeters < bestResult.distanceMeters) {
      bestResult = { building: candidate, distanceMeters, walkMinutes };
    } else if (
      distanceMeters === bestResult.distanceMeters &&
      candidate.availablePortsCount > bestResult.building.availablePortsCount
    ) {
      bestResult = { building: candidate, distanceMeters, walkMinutes };
    } else if (
      distanceMeters === bestResult.distanceMeters &&
      candidate.availablePortsCount === bestResult.building.availablePortsCount &&
      candidate.code.localeCompare(bestResult.building.code) < 0
    ) {
      bestResult = { building: candidate, distanceMeters, walkMinutes };
    }
  }

  return bestResult;
}

function parseFloorDigit(segment: string): number | null {
  const match = segment.match(/(\d)/);
  if (!match || !match[1]) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function normalizeDeskCode(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const match = upper.match(/^([A-Z]+)0*(\d+)$/);
  if (match && match[1] && match[2]) {
    return `${match[1]}${Number.parseInt(match[2], 10)}`;
  }
  return upper;
}

export function normalizeRoomSearchQuery(rawQuery: string): NormalizedRoomQuery {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      raw: rawQuery,
      canonicalRoomCode: '',
      buildingCode: null,
      floorNumber: null,
      isContextualBuilding: false,
    };
  }

  const upperCompact = trimmed.toUpperCase().replace(/\s+/g, ' ');
  const asciiFolded = upperCompact
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'D');

  // Handle B1 auditorium aliases: "B1-HOI-TRUONG", "Hội trường B1", "B1 Auditorium"
  if (
    /^B1[\s\-./]*HOI[\s\-./]*TRUONG$/.test(asciiFolded) ||
    /^HOI[\s\-./]*TRUONG[\s\-./]*B1$/.test(asciiFolded) ||
    /^B1[\s\-./]*AUDITORIUM$/.test(asciiFolded)
  ) {
    return {
      raw: rawQuery,
      canonicalRoomCode: 'B1-HOI-TRUONG',
      buildingCode: 'B1',
      floorNumber: 3,
      isContextualBuilding: true,
    };
  }

  // Handle ROOM-DESK queries such as "D9-306-A01", "D9-306 A1", "TQB-301-B02", "D3,5-201-A1"
  const roomDeskMatch = upperCompact.match(/^(.+?\d{2,3}[A-Z]?)[\s-]+([A-Z]\d{1,2})$/);
  if (roomDeskMatch && roomDeskMatch[1] && roomDeskMatch[2]) {
    const roomQuery = normalizeRoomSearchQuery(roomDeskMatch[1]);
    if (roomQuery.buildingCode !== null) {
      return {
        ...roomQuery,
        raw: rawQuery,
        deskCode: normalizeDeskCode(roomDeskMatch[2]),
      };
    }
  }

  // Handle D3,5 / D3-5 connector patterns such as "D3,5-201", "d3, 5 201", "D3,5"
  const d35Match = upperCompact.match(/^D3\s*[,.\-/]\s*5(?:\s*[- ]\s*([A-Z]?\d{3}[A-Z]?))?$/);
  if (d35Match) {
    const suffixRaw = d35Match[1];
    if (!suffixRaw) {
      return {
        raw: rawQuery,
        canonicalRoomCode: 'D3-5',
        buildingCode: 'D3-5',
        floorNumber: null,
        isContextualBuilding: true,
      };
    }
    const normalizedSuffix = suffixRaw.replace(/^([A-Z]?\d{3})([A-Z])$/, (_, core: string, split: string) => `${core}${split.toLowerCase()}`);
    return {
      raw: rawQuery,
      canonicalRoomCode: `D3-5-${normalizedSuffix}`,
      buildingCode: 'D3-5',
      floorNumber: parseFloorDigit(normalizedSuffix),
      isContextualBuilding: true,
    };
  }

  // Handle TQB rooms and counters: "TQB-P301", "TQB P.301", "TQB T4", "TQB-301"
  const tqbCounterMatch = upperCompact.match(/^TQB[\s\-./]*T(\d+)$/);
  if (tqbCounterMatch && tqbCounterMatch[1]) {
    const floor = Number.parseInt(tqbCounterMatch[1], 10);
    return {
      raw: rawQuery,
      canonicalRoomCode: `TQB-T${tqbCounterMatch[1]}`,
      buildingCode: 'TQB',
      floorNumber: Number.isFinite(floor) ? floor : null,
      isContextualBuilding: false,
    };
  }

  const tqbRoomMatch = upperCompact.match(/^TQB[\s\-./]*(?:P\.?\s*)?(\d{3})([A-Z]?)$/);
  if (tqbRoomMatch && tqbRoomMatch[1]) {
    const splitSuffix = tqbRoomMatch[2] ? tqbRoomMatch[2].toLowerCase() : '';
    const roomNum = `${tqbRoomMatch[1]}${splitSuffix}`;
    return {
      raw: rawQuery,
      canonicalRoomCode: `TQB-${roomNum}`,
      buildingCode: 'TQB',
      floorNumber: parseFloorDigit(roomNum),
      isContextualBuilding: false,
    };
  }

  // Handle generic HUST building + room/counter patterns:
  // "d9 306", "D9306", "TC204", "D9-T1", "C7-E301", "c7 e401", "B1-301A"
  const roomMatch = upperCompact.match(
    /^(TQB|D9|D8|D7|D6|D5|D4|D3|C7|C2|C1|TC|B1)(?:[\s\-.]+|(?=[ET]?\d))([A-Z]?)(?:\.?)(\d{1,3})([A-Z]?)$/,
  );
  if (roomMatch && roomMatch[1] && roomMatch[3]) {
    const buildingCode = roomMatch[1];
    const wingOrCounterPrefix = roomMatch[2] ?? '';
    const digits = roomMatch[3];
    const splitSuffix = roomMatch[4] ? roomMatch[4].toLowerCase() : '';

    // TQB "P." prefix fallback if matched via generic regex
    const cleanedPrefix =
      buildingCode === 'TQB' && wingOrCounterPrefix === 'P' ? '' : wingOrCounterPrefix;

    const canonicalRoomCode = `${buildingCode}-${cleanedPrefix}${digits}${splitSuffix}`;
    return {
      raw: rawQuery,
      canonicalRoomCode,
      buildingCode,
      floorNumber: parseFloorDigit(digits),
      isContextualBuilding: isContextualBuildingCode(buildingCode),
    };
  }

  // Pure building code lookup
  const pureBuilding = normalizeBuildingAlias(upperCompact);
  if (KNOWN_BUILDING_CODES.has(pureBuilding)) {
    return {
      raw: rawQuery,
      canonicalRoomCode: pureBuilding,
      buildingCode: pureBuilding,
      floorNumber: null,
      isContextualBuilding: isContextualBuildingCode(pureBuilding),
    };
  }

  // Unknown building/query — sanitize spacing safely without guessing a HUST building
  const fallbackCanonical = upperCompact.replace(/\s+/g, '-');
  return {
    raw: rawQuery,
    canonicalRoomCode: fallbackCanonical,
    buildingCode: null,
    floorNumber: null,
    isContextualBuilding: false,
  };
}

export function buildRoomDeskGeometry(
  room: RoomDetailItem,
  desks: readonly DeskItem[],
): RoomBlueprintGeometry {
  const profile = room.roomProfile;
  const isLectureTiered = profile === 'LECTURE_TIERED';
  const isCompact = profile === 'CLASSROOM_COMPACT';
  const isLibraryStudy = profile === 'LIBRARY_STUDY';
  const isLibraryGroup = profile === 'LIBRARY_GROUP';

  const baseWidth =
    Number.isFinite(room.layoutWidth) && room.layoutWidth > 0 ? room.layoutWidth : 4;
  const baseHeight =
    Number.isFinite(room.layoutHeight) && room.layoutHeight > 0 ? room.layoutHeight : 5;

  const maxGridX = desks.reduce(
    (acc, desk) => (Number.isFinite(desk.gridX) ? Math.max(acc, desk.gridX) : acc),
    baseWidth,
  );
  const maxGridY = desks.reduce(
    (acc, desk) => (Number.isFinite(desk.gridY) ? Math.max(acc, desk.gridY) : acc),
    baseHeight,
  );
  const cols = Math.max(2, Math.round(maxGridX));
  const rows = Math.max(2, Math.round(maxGridY));

  const deskWidth = isLibraryGroup ? 2.1 : isLibraryStudy ? 1.85 : 1.55;
  const deskDepth = isLibraryGroup ? 1.35 : 0.92;
  const colSpacing = isLibraryGroup ? 2.85 : isLibraryStudy ? 2.45 : 2.15;
  const rowSpacing = isLibraryGroup ? 2.15 : 1.5;

  // Separate wall/window columns from unpowered center block for lecture halls
  const hasCenterAisles = isLectureTiered && cols >= 3;
  const aisleGap = hasCenterAisles ? 0.55 : 0;

  const hasExplicitElevation = desks.some(
    (desk) => Number.isFinite(desk.elevationLevel) && desk.elevationLevel > 0,
  );
  const maxExplicitElevation = desks.reduce(
    (maxVal, desk) =>
      Number.isFinite(desk.elevationLevel) ? Math.max(maxVal, desk.elevationLevel) : maxVal,
    0,
  );

  const totalSpanX = (cols - 1) * colSpacing + (hasCenterAisles ? aisleGap * 2 : 0);
  const totalSpanZ = (rows - 1) * rowSpacing;
  const podiumDepthReserve = isLectureTiered || isCompact ? 2.6 : 1.0;

  const roomWidth = Math.max(8, totalSpanX + deskWidth + 2.4);
  const roomDepth = Math.max(8, totalSpanZ + deskDepth + podiumDepthReserve + 1.8);

  const positionedDesks: PositionedDeskGeometry[] = desks.map((desk) => {
    const safeGridX = Number.isFinite(desk.gridX) ? desk.gridX : 1;
    const safeGridY = Number.isFinite(desk.gridY) ? desk.gridY : 1;
    const safeElevation =
      Number.isFinite(desk.elevationLevel) && desk.elevationLevel >= 0 ? desk.elevationLevel : 0;

    const colIndex = safeGridX - 1;
    const rowIndex = safeGridY - 1;

    let extraAisleShift = 0;
    if (hasCenterAisles) {
      if (safeGridX === 1) {
        extraAisleShift = -aisleGap;
      } else if (safeGridX >= cols) {
        extraAisleShift = aisleGap;
      }
    }

    const worldX = colIndex * colSpacing - (cols - 1) * colSpacing * 0.5 + extraAisleShift;
    const worldZ = rowIndex * rowSpacing - totalSpanZ * 0.5 + podiumDepthReserve * 0.35;

    let elevationStep = 0;
    if (isLectureTiered) {
      if (hasExplicitElevation) {
        elevationStep =
          maxExplicitElevation >= 1 ? safeElevation * TIERED_STEP_METERS : safeElevation;
      } else {
        elevationStep = Math.max(0, rowIndex) * TIERED_STEP_METERS;
      }
    }

    return {
      desk,
      worldX,
      worldY: elevationStep,
      worldZ,
      width: deskWidth,
      depth: deskDepth,
      elevationStep,
      isCenterNoOutlet: desk.zone === 'CENTER_NO_OUTLET' || !desk.hasOutlet,
      isWallZone: desk.zone === 'WALL_OUTLET',
      isWindowZone: desk.zone === 'WINDOW_OUTLET',
    };
  });

  const aisleOffsetsX: number[] = [];
  if (hasCenterAisles) {
    const leftEdgeX = -((cols - 1) * colSpacing * 0.5) - aisleGap + colSpacing * 0.5;
    const rightEdgeX = ((cols - 1) * colSpacing * 0.5) + aisleGap - colSpacing * 0.5;
    aisleOffsetsX.push(leftEdgeX, rightEdgeX);
  }

  return {
    profile,
    roomWidth,
    roomDepth,
    hasPodium: isLectureTiered || isCompact,
    hasChalkboard: isLectureTiered || isCompact,
    hasBookshelves: isLibraryStudy || isLibraryGroup,
    isGroupPodLayout: isLibraryGroup,
    hasWindowWall: room.hasNearWindow,
    windowSide: 'east',
    corridorWallSide: 'west',
    doorPosition: {
      x: -roomWidth * 0.5,
      z: -roomDepth * 0.5 + 1.45,
      width: 1.25,
    },
    librarianDeskPosition:
      isLibraryStudy || isLibraryGroup
        ? { x: 0, z: -roomDepth * 0.5 + 1.15 }
        : null,
    aisleOffsetsX,
    desks: positionedDesks,
  };
}

export type CampusZoneKind = 'lawn' | 'plaza' | 'walkway' | 'courtyard';
export type CampusLawnTone = 'light' | 'mid' | 'dark';

export interface CampusSurfaceZone {
  readonly id: string;
  readonly kind: CampusZoneKind;
  readonly polygon: CampusPolygon;
  readonly tone?: CampusLawnTone;
}

export interface CampusParkingZone {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly rotationY: number;
  readonly stallCount: number;
}

export interface CampusSportsCourt {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly rotationY: number;
  readonly kind: 'basketball' | 'volleyball';
}

export interface UrbanContextBlock {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly rotationY: number;
  readonly tone: 0 | 1;
}

export interface CampusTreePlacement {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  /** 0 = broad shade (Xa cu), 1 = slender avenue (Sao den), 2 = ornamental palm (Cau vua) */
  readonly species: 0 | 1 | 2;
}

export interface CampusShrubPlacement {
  readonly x: number;
  readonly z: number;
  readonly scaleX: number;
  readonly scaleZ: number;
  readonly rotationY: number;
}

export interface CampusBenchPlacement {
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
}

export interface CampusLampPlacement {
  readonly x: number;
  readonly z: number;
}

export const HUST_CAMPUS_ZONES: readonly CampusSurfaceZone[] = [
  // Landscaped campus lawns with organic tonal variation (never a single flat green sheet)
  {
    id: 'lawn-nw-c1',
    kind: 'lawn',
    tone: 'light',
    polygon: [
      [-55.5, -50.2],
      [-15.2, -50.2],
      [-15.2, -16.0],
      [-55.5, -16.0],
    ],
  },
  {
    id: 'lawn-ne-c7',
    kind: 'lawn',
    tone: 'mid',
    polygon: [
      [-13.0, -52.0],
      [38.5, -58.0],
      [38.5, 10.5],
      [11.0, 10.5],
      [-13.0, -16.0],
    ],
  },
  {
    id: 'lawn-central-west',
    kind: 'lawn',
    tone: 'mid',
    polygon: [
      [-55.5, -16.0],
      [-3.5, -16.0],
      [-3.5, 25.0],
      [-55.5, 25.0],
    ],
  },
  {
    id: 'lawn-south-quad',
    kind: 'lawn',
    tone: 'dark',
    polygon: [
      [-55.5, 25.0],
      [21.5, 25.0],
      [21.5, 49.0],
      [-55.5, 49.0],
    ],
  },
  {
    id: 'lawn-se-stadium',
    kind: 'lawn',
    tone: 'light',
    polygon: [
      [21.5, 25.0],
      [40.5, 12.0],
      [64.5, 42.0],
      [64.5, 61.5],
      [21.5, 61.5],
    ],
  },
  // Pedestrian ceremonial spines, courtyards & Ho Tien lakeside promenade
  {
    id: 'walkway-c1-spine',
    kind: 'walkway',
    polygon: [
      [-32.2, -51.5],
      [-28.8, -51.5],
      [-28.4, 3.2],
      [-32.0, 3.2],
    ],
  },
  {
    id: 'walkway-parabol-spine',
    kind: 'walkway',
    polygon: [
      [-53.8, -8.3],
      [-33.5, -8.3],
      [-19.5, -3.4],
      [10.2, -7.8],
      [10.2, -5.1],
      [-19.5, -0.5],
      [-33.5, -5.4],
      [-53.8, -5.4],
    ],
  },
  {
    id: 'walkway-parabol-ho-tien',
    kind: 'walkway',
    polygon: [
      [-53.5, -6.2],
      [-33.5, 7.8],
      [-34.6, 10.2],
      [-54.6, -4.0],
    ],
  },
  {
    id: 'walkway-ho-tien-loop',
    kind: 'plaza',
    polygon: [
      [-33.5, 2.0],
      [-20.1, 2.0],
      [-20.1, 18.0],
      [-33.5, 18.0],
    ],
  },
  {
    id: 'walkway-tqb-d9-south',
    kind: 'walkway',
    polygon: [
      [-16.2, 7.8],
      [-10.4, 7.8],
      [-10.4, 22.8],
      [-16.2, 22.8],
    ],
  },
  {
    id: 'walkway-d9-tdn',
    kind: 'walkway',
    polygon: [
      [-6.0, 14.3],
      [0.4, 16.9],
      [-0.4, 19.2],
      [-6.8, 16.5],
    ],
  },
  {
    id: 'courtyard-d3-d5',
    kind: 'courtyard',
    polygon: [
      [-4.2, -0.9],
      [5.4, -0.8],
      [5.4, 4.1],
      [-4.2, 4.0],
    ],
  },
  {
    id: 'courtyard-c7-n',
    kind: 'courtyard',
    polygon: [
      [-4.8, -4.3],
      [1.1, -4.3],
      [1.1, -1.7],
      [-4.8, -1.7],
    ],
  },
  {
    id: 'courtyard-c7-s',
    kind: 'courtyard',
    polygon: [
      [-4.8, 1.5],
      [1.1, 1.5],
      [1.1, 4.2],
      [-4.8, 4.2],
    ],
  },
  {
    id: 'courtyard-tc',
    kind: 'courtyard',
    polygon: rotateLocalPolygon(makeRectPolygon(-2.2, 4.5, -2.5, 2.5), -42.0 * DEG_TO_RAD).map(
      ([dx, dz]) => [27.9 + dx, 35.8 + dz] as const,
    ),
  },
  {
    id: 'courtyard-b1',
    kind: 'courtyard',
    polygon: rotateLocalPolygon(makeRectPolygon(2.0, 6.2, -4.6, 0.4), -41.7 * DEG_TO_RAD).map(
      ([dx, dz]) => [29.8 + dx, 2.8 + dz] as const,
    ),
  },
];

export const HUST_PARKING_ZONES: readonly CampusParkingZone[] = [
  {
    id: 'parking-c2-west',
    x: -50.2,
    z: -32.2,
    width: 3.4,
    depth: 9.6,
    rotationY: 0,
    stallCount: 6,
  },
  {
    id: 'parking-d9-south',
    x: -13.3,
    z: 24.4,
    width: 10.0,
    depth: 3.4,
    rotationY: 0,
    stallCount: 6,
  },
  {
    id: 'parking-tc-west',
    x: 14.5,
    z: 32.5,
    width: 6.2,
    depth: 3.4,
    rotationY: 0,
    stallCount: 4,
  },
];

export const HUST_SPORTS_COURTS: readonly CampusSportsCourt[] = [
  {
    id: 'court-svd-west',
    x: 34.2,
    z: 54.4,
    width: 9.2,
    depth: 5.2,
    rotationY: 42 * DEG_TO_RAD,
    kind: 'basketball',
  },
  {
    id: 'court-south-quad',
    x: -27.0,
    z: 41.5,
    width: 8.6,
    depth: 4.8,
    rotationY: 0,
    kind: 'volleyball',
  },
];

export const HUST_URBAN_CONTEXT_BLOCKS: readonly UrbanContextBlock[] = [
  // North of Dai Co Viet (z <= -70)
  { id: 'ctx-n-01', x: -86, z: -74, width: 11, depth: 9, height: 1.2, rotationY: -0.05, tone: 0 },
  { id: 'ctx-n-02', x: -64, z: -73, width: 10, depth: 8, height: 1.9, rotationY: -0.04, tone: 1 },
  { id: 'ctx-n-03', x: -42, z: -74, width: 12, depth: 9, height: 2.3, rotationY: -0.06, tone: 0 },
  { id: 'ctx-n-04', x: -18, z: -76, width: 11, depth: 8, height: 1.5, rotationY: -0.08, tone: 1 },
  { id: 'ctx-n-05', x: 6, z: -79, width: 12, depth: 10, height: 2.5, rotationY: -0.1, tone: 0 },
  { id: 'ctx-n-06', x: 32, z: -83, width: 11, depth: 9, height: 1.8, rotationY: -0.11, tone: 1 },
  { id: 'ctx-n-07', x: 58, z: -84, width: 12, depth: 9, height: 2.4, rotationY: -0.08, tone: 0 },
  { id: 'ctx-n-08', x: 84, z: -82, width: 11, depth: 10, height: 1.4, rotationY: 0.04, tone: 1 },
  { id: 'ctx-n-09', x: -72, z: -94, width: 13, depth: 10, height: 2.1, rotationY: 0, tone: 1 },
  { id: 'ctx-n-10', x: -34, z: -96, width: 13, depth: 11, height: 2.6, rotationY: -0.04, tone: 0 },
  { id: 'ctx-n-11', x: 4, z: -98, width: 12, depth: 9, height: 1.3, rotationY: -0.08, tone: 1 },
  { id: 'ctx-n-12', x: 42, z: -100, width: 13, depth: 10, height: 2.5, rotationY: -0.06, tone: 0 },
  { id: 'ctx-n-13', x: 80, z: -102, width: 12, depth: 10, height: 1.7, rotationY: 0, tone: 1 },
  // West of Giai Phong (x <= -71)
  { id: 'ctx-w-01', x: -74, z: -48, width: 9, depth: 11, height: 1.6, rotationY: 0, tone: 1 },
  { id: 'ctx-w-02', x: -75, z: -26, width: 10, depth: 12, height: 2.3, rotationY: 0, tone: 0 },
  { id: 'ctx-w-03', x: -74, z: -4, width: 9, depth: 10, height: 2.4, rotationY: 0, tone: 1 },
  { id: 'ctx-w-04', x: -75, z: 18, width: 10, depth: 11, height: 1.4, rotationY: 0, tone: 0 },
  { id: 'ctx-w-05', x: -76, z: 42, width: 10, depth: 12, height: 2.1, rotationY: 0, tone: 1 },
  { id: 'ctx-w-06', x: -76, z: 66, width: 11, depth: 11, height: 1.1, rotationY: 0, tone: 0 },
  { id: 'ctx-w-07', x: -96, z: -38, width: 11, depth: 12, height: 2.4, rotationY: 0.03, tone: 0 },
  { id: 'ctx-w-08', x: -96, z: -10, width: 10, depth: 11, height: 1.7, rotationY: 0, tone: 1 },
  { id: 'ctx-w-09', x: -96, z: 20, width: 11, depth: 12, height: 2.5, rotationY: -0.02, tone: 0 },
  { id: 'ctx-w-10', x: -96, z: 50, width: 10, depth: 11, height: 1.8, rotationY: 0, tone: 1 },
  // East of Ta Quang Buu & Tran Dai Nghia (x >= 55 north, x >= 76 south)
  { id: 'ctx-e-01', x: 58, z: -54, width: 10, depth: 11, height: 1.8, rotationY: -0.06, tone: 0 },
  { id: 'ctx-e-02', x: 57, z: -30, width: 9, depth: 12, height: 2.3, rotationY: -0.04, tone: 1 },
  { id: 'ctx-e-03', x: 57, z: -6, width: 10, depth: 11, height: 1.3, rotationY: -0.05, tone: 0 },
  { id: 'ctx-e-04', x: 76, z: 16, width: 11, depth: 11, height: 2.2, rotationY: 0.28, tone: 1 },
  { id: 'ctx-e-05', x: 82, z: 44, width: 10, depth: 12, height: 1.4, rotationY: 0.12, tone: 0 },
  { id: 'ctx-e-06', x: 84, z: -44, width: 12, depth: 11, height: 2.4, rotationY: 0, tone: 1 },
  { id: 'ctx-e-07', x: 84, z: -16, width: 11, depth: 12, height: 1.9, rotationY: 0, tone: 0 },
  { id: 'ctx-e-08', x: 96, z: 22, width: 12, depth: 11, height: 2.5, rotationY: 0, tone: 1 },
  { id: 'ctx-e-09', x: 98, z: 54, width: 11, depth: 11, height: 1.5, rotationY: 0, tone: 0 },
  // South of Le Thanh Nghi & SVD Bach Khoa (z >= 68)
  { id: 'ctx-s-01', x: -72, z: 86, width: 11, depth: 10, height: 1.5, rotationY: 0, tone: 1 },
  { id: 'ctx-s-02', x: -46, z: 72, width: 12, depth: 9, height: 2.1, rotationY: 0, tone: 0 },
  { id: 'ctx-s-03', x: -20, z: 71, width: 11, depth: 9, height: 1.2, rotationY: 0, tone: 1 },
  { id: 'ctx-s-04', x: 6, z: 72, width: 12, depth: 10, height: 2.4, rotationY: 0, tone: 0 },
  { id: 'ctx-s-05', x: 32, z: 75, width: 10, depth: 9, height: 1.7, rotationY: 0.08, tone: 1 },
  { id: 'ctx-s-06', x: 62, z: 76, width: 11, depth: 9, height: 2.1, rotationY: 0.14, tone: 0 },
  { id: 'ctx-s-07', x: 88, z: 78, width: 10, depth: 10, height: 1.2, rotationY: 0, tone: 1 },
  { id: 'ctx-s-08', x: -56, z: 94, width: 13, depth: 10, height: 2.2, rotationY: 0, tone: 0 },
  { id: 'ctx-s-09', x: -26, z: 94, width: 12, depth: 10, height: 2.6, rotationY: 0, tone: 1 },
  { id: 'ctx-s-10', x: 6, z: 95, width: 13, depth: 11, height: 1.9, rotationY: 0, tone: 0 },
  { id: 'ctx-s-11', x: 38, z: 96, width: 12, depth: 10, height: 2.3, rotationY: 0, tone: 1 },
  { id: 'ctx-s-12', x: 70, z: 96, width: 12, depth: 10, height: 1.6, rotationY: 0, tone: 0 },
];

// Every tree coordinate is verified clear of all 14 building footprints, Ho Tien, parking bays, and streets.
export const HUST_CAMPUS_TREES: readonly CampusTreePlacement[] = [
  // Dai Co Viet northern avenue (species 1 slender avenue + species 0 broad shade)
  { x: -50, z: -48.5, scale: 1.12, species: 0 },
  { x: -41, z: -48.8, scale: 1.08, species: 1 },
  { x: -25, z: -49.2, scale: 1.14, species: 0 },
  { x: -20, z: -50.2, scale: 1.04, species: 1 },
  { x: 1, z: -50.5, scale: 1.06, species: 1 },
  { x: 12, z: -51.2, scale: 1.16, species: 0 },
  { x: 24, z: -53.2, scale: 1.06, species: 1 },
  { x: 34, z: -55.8, scale: 1.1, species: 0 },
  // Giai Phong western avenue & Parabol Gate approach
  { x: -53.5, z: -44, scale: 1.14, species: 0 },
  { x: -53.5, z: -33, scale: 1.1, species: 1 },
  { x: -53.5, z: -21, scale: 1.05, species: 0 },
  { x: -53.5, z: 18, scale: 1.12, species: 0 },
  { x: -53.5, z: 32, scale: 1.06, species: 1 },
  { x: -53.5, z: 44, scale: 1.08, species: 0 },
  { x: -45, z: -10.5, scale: 1.0, species: 2 },
  { x: -45, z: -1.5, scale: 1.04, species: 2 },
  // Quang truong C1 flanks (ornamental palms species 2 + avenue trees species 1)
  { x: -38.5, z: -36.5, scale: 1.08, species: 2 },
  { x: -38.5, z: -29.5, scale: 1.04, species: 2 },
  { x: -38.5, z: -23.0, scale: 1.1, species: 1 },
  { x: -23.0, z: -36.5, scale: 1.06, species: 2 },
  { x: -23.0, z: -29.5, scale: 1.04, species: 2 },
  { x: -23.0, z: -23.0, scale: 1.12, species: 1 },
  // Ho Tien lakeside & central quad
  { x: -35.0, z: -0.5, scale: 1.12, species: 0 },
  { x: -23.2, z: -0.5, scale: 1.06, species: 2 },
  { x: -18.2, z: 10.5, scale: 1.08, species: 2 },
  { x: -34.5, z: 20.5, scale: 1.1, species: 0 },
  { x: -20.5, z: 20.5, scale: 1.04, species: 1 },
  { x: -23.5, z: -17.5, scale: 1.14, species: 0 },
  { x: -12.5, z: -24.5, scale: 1.06, species: 1 },
  { x: -8.5, z: -14.5, scale: 1.02, species: 2 },
  { x: -18.5, z: -10.5, scale: 1.08, species: 2 },
  { x: 17.0, z: -22.5, scale: 1.06, species: 0 },
  { x: 20.5, z: -15.0, scale: 1.12, species: 1 },
  // Tran Dai Nghia, B1, D9 South, TC & Le Thanh Nghi
  { x: 17.5, z: -2.0, scale: 1.08, species: 1 },
  { x: 17.5, z: 12.0, scale: 1.04, species: 0 },
  { x: 10.5, z: 22.0, scale: 1.1, species: 1 },
  { x: 6.5, z: 32.0, scale: 1.06, species: 0 },
  { x: 12.0, z: 44.0, scale: 1.12, species: 1 },
  { x: -22.0, z: 29.5, scale: 1.08, species: 0 },
  { x: -36.0, z: 29.5, scale: 1.06, species: 1 },
  { x: -45.0, z: 22.0, scale: 1.1, species: 0 },
  { x: 34.5, z: -32.0, scale: 1.1, species: 0 },
  { x: 34.5, z: -16.0, scale: 1.05, species: 1 },
  { x: 35.5, z: 19.0, scale: 1.14, species: 0 },
  { x: 46.5, z: 28.0, scale: 1.04, species: 1 },
  { x: -9.5, z: 47.0, scale: 1.12, species: 0 },
  { x: -40.0, z: 47.0, scale: 1.06, species: 1 },
];

export const HUST_CAMPUS_SHRUBS: readonly CampusShrubPlacement[] = [
  { x: -36.5, z: -33.0, scaleX: 1.2, scaleZ: 2.6, rotationY: 0 },
  { x: -24.8, z: -33.0, scaleX: 1.2, scaleZ: 2.6, rotationY: 0 },
  { x: -36.5, z: -25.5, scaleX: 1.2, scaleZ: 2.4, rotationY: 0 },
  { x: -24.8, z: -25.5, scaleX: 1.2, scaleZ: 2.4, rotationY: 0 },
  { x: -36.5, z: 2.6, scaleX: 2.2, scaleZ: 0.9, rotationY: 0 },
  { x: -36.5, z: 17.5, scaleX: 2.2, scaleZ: 0.9, rotationY: 0 },
  { x: -21.1, z: 4.8, scaleX: 0.8, scaleZ: 1.8, rotationY: 0 },
  { x: -19.5, z: 10.5, scaleX: 1.6, scaleZ: 0.9, rotationY: 0 },
  { x: -26.8, z: 1.6, scaleX: 2.6, scaleZ: 0.9, rotationY: 0 },
  { x: -26.8, z: 18.6, scaleX: 2.8, scaleZ: 0.9, rotationY: 0 },
  { x: -49.5, z: -10.8, scaleX: 2.2, scaleZ: 0.8, rotationY: 0 },
  { x: -49.5, z: -2.8, scaleX: 2.2, scaleZ: 0.8, rotationY: 0 },
  { x: -17.8, z: -4.2, scaleX: 2.2, scaleZ: 0.8, rotationY: 0 },
  { x: -8.6, z: -4.2, scaleX: 2.2, scaleZ: 0.8, rotationY: 0 },
  { x: 0.5, z: 1.5, scaleX: 2.4, scaleZ: 0.9, rotationY: 0 },
  { x: 18.2, z: 32.5, scaleX: 1.1, scaleZ: 2.4, rotationY: 0 },
];

export const HUST_CAMPUS_BENCHES: readonly CampusBenchPlacement[] = [
  { x: -32.8, z: 2.6, rotationY: Math.PI / 4 },
  { x: -32.8, z: 17.6, rotationY: (Math.PI * 3) / 4 },
  { x: -21.2, z: 7.2, rotationY: -Math.PI / 2 },
  { x: -21.3, z: 13.8, rotationY: -Math.PI / 2 },
  { x: -26.8, z: 2.2, rotationY: 0 },
  { x: -26.8, z: 17.8, rotationY: Math.PI },
  { x: -35.8, z: -30.5, rotationY: Math.PI / 2 },
  { x: -25.4, z: -30.5, rotationY: -Math.PI / 2 },
  { x: -17.5, z: -1.8, rotationY: Math.PI / 2 },
  { x: -8.8, z: -1.8, rotationY: -Math.PI / 2 },
  { x: -1.2, z: 1.5, rotationY: Math.PI / 2 },
  { x: 2.4, z: 1.5, rotationY: -Math.PI / 2 },
];

export const HUST_CAMPUS_LAMPS: readonly CampusLampPlacement[] = [
  { x: -36.0, z: -38.0 },
  { x: -36.0, z: -22.0 },
  { x: -25.0, z: -38.0 },
  { x: -25.0, z: -22.0 },
  { x: -20.0, z: -4.2 },
  { x: -6.2, z: -4.2 },
  { x: -20.6, z: 10.0 },
  { x: -32.8, z: 1.8 },
  { x: -32.8, z: 18.4 },
  { x: -51.0, z: -10.5 },
  { x: -51.0, z: -3.0 },
  { x: -27.0, z: -49.2 },
  { x: -34.0, z: -49.2 },
  { x: 9.8, z: -10.5 },
  { x: 8.8, z: -1.2 },
  { x: -3.5, z: 16.5 },
  { x: 19.0, z: 10.0 },
  { x: 34.0, z: 16.0 },
  { x: 20.0, z: 44.5 },
  { x: -45.0, z: 16.0 },
  { x: -45.0, z: 47.0 },
  { x: -15.0, z: 47.0 },
];

export type CampusBoundaryZoneId =
  | 'central-west'
  | 'east-b1'
  | 'southeast-tc'
  | 'stadium-complex';

export interface CampusBoundaryPolygon {
  readonly id: CampusBoundaryZoneId;
  readonly osmWayId: string;
  readonly polygon: CampusPolygon;
}

export interface CampusGateOpening {
  readonly id: string;
  readonly gateId: string;
  readonly zoneId: CampusBoundaryZoneId;
  readonly road: string;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
  readonly center: readonly [number, number];
  readonly width: number;
}

export interface CampusFenceSegment {
  readonly id: string;
  readonly zoneId: CampusBoundaryZoneId;
  readonly start: readonly [number, number];
  readonly end: readonly [number, number];
  readonly length: number;
}

export interface CampusBollardPlacement {
  readonly x: number;
  readonly z: number;
}

export interface CampusWayfindingPlacement {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
}

interface BoundaryEdgeRule {
  readonly openingId?: string;
  readonly gateId?: string;
  readonly road?: string;
  readonly flushWallBuildingCode?: string;
}

interface BoundarySpec {
  readonly id: CampusBoundaryZoneId;
  readonly osmWayId: string;
  readonly vertices: readonly (readonly [number, number])[];
  readonly edgeRules: Readonly<Record<number, BoundaryEdgeRule>>;
}

const CAMPUS_BOUNDARY_SPECS: readonly BoundarySpec[] = [
  {
    id: 'central-west',
    osmWayId: 'way/1189683385',
    vertices: [
      [-55.6, -49.8], // 0 -> 1: NW corner along Dai Co Viet
      [-35.5, -50.8], // 1 -> 2: Main Gate 1 opening (x in [-35.5, -25.5])
      [-25.5, -51.2], // 2 -> 3: along Dai Co Viet to TDN junction
      [-18.6, -51.5], // 3 -> 4: along Tran Dai Nghia
      [-0.8, -40.8],  // 4 -> 5: along Tran Dai Nghia
      [10.4, -26.5],  // 5 -> 6: along Tran Dai Nghia east of C7
      [10.4, -9.0],   // 6 -> 7: TDN Gate opening (z in [-9.0, -4.9])
      [10.4, -4.9],   // 7 -> 8: along Tran Dai Nghia south of TDN Gate
      [8.45, 2.75],   // 8 -> 9: D3-5 flush facade along Tran Dai Nghia
      [7.9, 4.3],     // 9 -> 10: D3-5 SE corner
      [5.5, 7.3],     // 10 -> 11: D7 NE corner
      [2.2, 10.7],    // 11 -> 12: along Tran Dai Nghia SE of D7/D9
      [-3.2, 17.6],   // 12 -> 13: along Tran Dai Nghia
      [-5.7, 31.0],   // 13 -> 14: along Tran Dai Nghia
      [-2.0, 49.3],   // 14 -> 15: along Le Thanh Nghi
      [-25.0, 49.4],  // 15 -> 16: Le Thanh Nghi pedestrian opening
      [-30.0, 49.4],  // 16 -> 17: along Le Thanh Nghi to SW corner
      [-56.2, 49.4],  // 17 -> 18: along Giai Phong to Parabol setback
      [-55.8, -4.5],  // 18 -> 19: Parabol setback south return
      [-53.5, -4.5],  // 19 -> 20: Parabol Gate opening (z in [-10.0, -4.5])
      [-53.5, -10.0], // 20 -> 21: Parabol setback north return
      [-55.8, -10.0], // 21 -> 0: along Giai Phong to NW corner
    ],
    edgeRules: {
      1: { openingId: 'opening-main-gate-1', gateId: 'main-gate-1', road: 'Dai Co Viet' },
      6: { openingId: 'opening-tdn-gate', gateId: 'tdn-gate', road: 'Tran Dai Nghia' },
      8: { flushWallBuildingCode: 'D3-5' },
      9: { flushWallBuildingCode: 'D3-5' },
      10: { flushWallBuildingCode: 'D7' },
      15: { openingId: 'opening-ltn-central', gateId: 'ltn-gate', road: 'Le Thanh Nghi' },
      19: { openingId: 'opening-parabol-gate', gateId: 'parabol-gate', road: 'Giai Phong' },
    },
  },
  {
    id: 'east-b1',
    osmWayId: 'way/1189683387',
    vertices: [
      [-9.5, -53.0],
      [40.6, -60.4],
      [37.8, -22.0],
      [37.7, 0.5],
      [37.7, 5.0],
      [36.8, 11.8],
      [11.4, 12.2],
      [15.2, -4.9],
      [15.2, -9.0],
      [15.2, -27.5],
      [3.8, -43.2],
    ],
    edgeRules: {
      3: { openingId: 'opening-b1-tqb', gateId: 'b1-tqb-access', road: 'Ta Quang Buu' },
      7: { openingId: 'opening-b1-tdn', gateId: 'b1-tdn-access', road: 'Tran Dai Nghia' },
    },
  },
  {
    id: 'southeast-tc',
    osmWayId: 'way/1189683393',
    vertices: [
      [3.4, 22.0],
      [39.5, 22.0],
      [46.2, 26.8],
      [38.8, 34.4],
      [33.5, 39.2],
      [22.8, 49.0],
      [3.2, 49.0],
      [-0.8, 31.5],
    ],
    edgeRules: {
      3: { openingId: 'opening-tc-ltn', gateId: 'tc-ltn-access', road: 'Le Thanh Nghi' },
    },
  },
  {
    id: 'stadium-complex',
    osmWayId: 'way/210721031',
    vertices: [
      [26.2, 53.5],
      [38.0, 43.0],
      [42.0, 39.5],
      [52.8, 29.8],
      [66.2, 45.6],
      [50.6, 63.6],
      [32.5, 61.2],
    ],
    edgeRules: {
      1: { openingId: 'opening-stadium-ltn', gateId: 'stadium-ltn-access', road: 'Le Thanh Nghi' },
    },
  },
];

export const HUST_CAMPUS_BOUNDARY_POLYGONS: readonly CampusBoundaryPolygon[] =
  CAMPUS_BOUNDARY_SPECS.map((spec) => ({
    id: spec.id,
    osmWayId: spec.osmWayId,
    polygon: spec.vertices,
  }));

export const HUST_GATE_OPENINGS: readonly CampusGateOpening[] = CAMPUS_BOUNDARY_SPECS.flatMap(
  (spec) => {
    const openings: CampusGateOpening[] = [];
    for (let i = 0; i < spec.vertices.length; i += 1) {
      const rule = spec.edgeRules[i];
      if (!rule?.openingId || !rule.gateId || !rule.road) {
        continue;
      }
      const start = spec.vertices[i]!;
      const end = spec.vertices[(i + 1) % spec.vertices.length]!;
      openings.push({
        id: rule.openingId,
        gateId: rule.gateId,
        zoneId: spec.id,
        road: rule.road,
        start,
        end,
        center: [(start[0] + end[0]) * 0.5, (start[1] + end[1]) * 0.5],
        width: Math.round(Math.hypot(end[0] - start[0], end[1] - start[1]) * 100) / 100,
      });
    }
    return openings;
  },
);

export const HUST_PERIMETER_FENCE_SEGMENTS: readonly CampusFenceSegment[] =
  CAMPUS_BOUNDARY_SPECS.flatMap((spec) => {
    const segments: CampusFenceSegment[] = [];
    for (let i = 0; i < spec.vertices.length; i += 1) {
      const rule = spec.edgeRules[i];
      if (rule?.openingId || rule?.flushWallBuildingCode) {
        continue;
      }
      const start = spec.vertices[i]!;
      const end = spec.vertices[(i + 1) % spec.vertices.length]!;
      const length = Math.round(Math.hypot(end[0] - start[0], end[1] - start[1]) * 100) / 100;
      segments.push({
        id: `${spec.id}-seg-${i}`,
        zoneId: spec.id,
        start,
        end,
        length,
      });
    }
    return segments;
  });

export const HUST_SIDEWALK_BOLLARDS: readonly CampusBollardPlacement[] = [
  // Cong Parabol forecourt & Giai Phong crossing
  { x: -55.4, z: -10.8 },
  { x: -55.4, z: -3.7 },
  { x: -52.2, z: -9.6 },
  { x: -52.2, z: -4.1 },
  // Main Gate 1 / Dai Co Viet crossing
  { x: -35.8, z: -50.2 },
  { x: -34.2, z: -50.2 },
  { x: -26.8, z: -50.2 },
  { x: -25.2, z: -50.2 },
  // TDN Gate crossing
  { x: 9.8, z: -9.3 },
  { x: 9.8, z: -4.6 },
  // C1 Plaza & TQB forecourt pedestrian safety bollards
  { x: -33.2, z: -39.2 },
  { x: -27.8, z: -39.2 },
  { x: -16.8, z: -6.2 },
  { x: -9.6, z: -6.2 },
  // Le Thanh Nghi south crossing
  { x: -30.5, z: 48.6 },
  { x: -24.5, z: 48.6 },
];

export const HUST_WAYFINDING_POLES: readonly CampusWayfindingPlacement[] = [
  { id: 'wf-parabol-fork', x: -49.2, z: -6.8, rotationY: Math.PI / 2 },
  { id: 'wf-c1-plaza-north', x: -34.8, z: -41.0, rotationY: 0 },
  { id: 'wf-tqb-cross', x: -19.2, z: -4.2, rotationY: 0.45 },
  { id: 'wf-ho-tien-ne', x: -22.2, z: 1.8, rotationY: -Math.PI / 4 },
  { id: 'wf-tdn-gate-in', x: 8.6, z: -7.0, rotationY: -Math.PI / 2 },
  { id: 'wf-d9-south', x: -16.8, z: 20.5, rotationY: 0 },
  { id: 'wf-b1-entry', x: 35.8, z: -3.0, rotationY: -Math.PI / 2 },
  { id: 'wf-tc-court', x: 20.5, z: 32.8, rotationY: -Math.PI / 4 },
];

export function isPointInPolygon(
  px: number,
  pz: number,
  polygon: CampusPolygon,
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i]![0];
    const zi = polygon[i]![1];
    const xj = polygon[j]![0];
    const zj = polygon[j]![1];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

export function distancePointToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-12) {
    return Math.hypot(px - ax, pz - az);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

