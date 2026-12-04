import type { BuildingZone, RoomProfile } from '../../api/types';
import type {
  CampusBuildingItem,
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
  readonly points: readonly [readonly [number, number], readonly [number, number]];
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

export const HUST_CAMPUS_BOUNDS: CampusBounds = {
  minX: -62,
  maxX: 62,
  minZ: -62,
  maxZ: 62,
  scaleMetersPerUnit: 4.2,
};

export const HUST_STREETS: readonly CampusStreet[] = [
  {
    id: 'dai-co-viet',
    nameKey: 'daiCoViet',
    side: 'NORTH',
    points: [
      [-64, -56],
      [64, -56],
    ],
    width: 5.5,
  },
  {
    id: 'giai-phong',
    nameKey: 'giaiPhong',
    side: 'WEST',
    points: [
      [-56, -64],
      [-56, 64],
    ],
    width: 6.0,
  },
  {
    id: 'tran-dai-nghia',
    nameKey: 'tranDaiNghia',
    side: 'EAST',
    points: [
      [56, -64],
      [56, 64],
    ],
    width: 4.2,
  },
  {
    id: 'ta-quang-buu',
    nameKey: 'taQuangBuu',
    side: 'INTERNAL_SOUTH',
    points: [
      [-56, 24],
      [56, 24],
    ],
    width: 4.0,
  },
  {
    id: 'le-thanh-nghi',
    nameKey: 'leThanhNghi',
    side: 'SOUTH',
    points: [
      [-64, 57],
      [64, 57],
    ],
    width: 4.8,
  },
];

export const HUST_GATES: readonly CampusGate[] = [
  {
    id: 'parabol-gate',
    nameKey: 'parabolGate',
    road: 'Giai Phong',
    position: [-50, -34],
    rotationY: Math.PI / 2,
    landmarkType: 'PARABOL_ARCH',
  },
  {
    id: 'main-gate-1',
    nameKey: 'mainGate1',
    road: 'Dai Co Viet',
    position: [-12, -53],
    rotationY: 0,
    landmarkType: 'GATE_ARCH',
  },
  {
    id: 'tdn-gate',
    nameKey: 'tdnGate',
    road: 'Tran Dai Nghia',
    position: [53, -8],
    rotationY: -Math.PI / 2,
    landmarkType: 'GATE_ARCH',
  },
];

export const HUST_LANDMARKS: readonly CampusLandmark[] = [
  {
    id: 'c1-plaza',
    nameKey: 'c1Plaza',
    type: 'PLAZA',
    position: [-16, -34],
    footprint: [24, 14],
  },
  {
    id: 'ho-tien',
    nameKey: 'hoTien',
    type: 'WATER',
    position: [-10, -8],
    footprint: [18, 12],
  },
  {
    id: 'hust-stadium',
    nameKey: 'hustStadium',
    type: 'STADIUM',
    position: [-8, 40],
    footprint: [32, 22],
  },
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
    mapX: 18,
    mapZ: 10,
    footprintW: 16,
    footprintD: 7.5,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
    architecturalCues: [
      '5-story lecture slab paired behind TQB with D7',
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
    mapX: -2,
    mapZ: 14,
    footprintW: 20,
    footprintD: 14,
    height: 10.2,
    silhouetteType: 'LIBRARY_PODIUM_TOWER',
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
    mapX: -36,
    mapZ: -18,
    footprintW: 14,
    footprintD: 7,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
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
    mapX: 38,
    mapZ: 44,
    footprintW: 16,
    footprintD: 9,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB_HIGHLIGHT',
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
    mapX: -12,
    mapZ: -43,
    footprintW: 34,
    footprintD: 8,
    height: 4.2,
    silhouetteType: 'C1_WINGED_HALL',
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
    mapX: 12,
    mapZ: -42,
    footprintW: 12,
    footprintD: 10,
    height: 3.4,
    silhouetteType: 'AUDITORIUM_BLOCK',
    architecturalCues: [
      'Sloped auditorium roof adjacent east of C1',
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
    mapX: 36,
    mapZ: -34,
    footprintW: 18,
    footprintD: 16,
    height: 9.2,
    silhouetteType: 'E_SHAPED_TOWER',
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
    mapX: 36,
    mapZ: -12,
    footprintW: 15,
    footprintD: 7,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB',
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
    mapX: 36,
    mapZ: -4,
    footprintW: 11,
    footprintD: 8,
    height: 5.0,
    silhouetteType: 'CONNECTOR_BRIDGE',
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
    mapX: 36,
    mapZ: 4,
    footprintW: 15,
    footprintD: 7,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB',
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
    floors: 5,
    mapX: -36,
    mapZ: -6,
    footprintW: 14,
    footprintD: 7,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB',
    architecturalCues: [
      'Parallel south of D4 in D4-D6-D8 cluster',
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
    mapX: 16,
    mapZ: -2,
    footprintW: 13,
    footprintD: 6.5,
    height: 5.0,
    silhouetteType: 'LECTURE_SLAB',
    architecturalCues: [
      'Paired with D9 behind TQB Library near Ho Tien',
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
    mapX: -36,
    mapZ: 8,
    footprintW: 16,
    footprintD: 9,
    height: 11.0,
    silhouetteType: 'MODERN_HIGHRISE',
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
    zone: 'SOUTHWEST',
    powerLinkEnabled: false,
    floors: 10,
    mapX: -34,
    mapZ: 34,
    footprintW: 16,
    footprintD: 12,
    height: 10.0,
    silhouetteType: 'PODIUM_TOWER',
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
