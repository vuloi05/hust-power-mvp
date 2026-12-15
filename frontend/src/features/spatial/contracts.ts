import type {
  BuildingFloorSummaryDto,
  BuildingSummary,
  ContextualRoomGuidance,
  DeskNode,
  NoiseLevel,
  RoomDetail,
  RoomMapDetail,
  RoomProfile,
  ShiftCode,
} from '../../api/types';

export type SpatialViewMode = '3d' | 'isometric' | '2d';
export type SpatialLevel = 'campus' | 'building' | 'floor' | 'room';

export type SpatialRendererReason =
  | 'webgl-ready'
  | 'webgl-unavailable'
  | 'webgl-context-lost'
  | 'webgl-error'
  | 'user-selected';

export type CampusPolygon = readonly (readonly [number, number])[];

export interface CampusBuildingPart {
  readonly id: string;
  readonly kind:
    | 'podium'
    | 'tower'
    | 'wing'
    | 'portico'
    | 'roof-core'
    | 'canopy'
    | 'louvre'
    | 'plinth';
  readonly polygon: CampusPolygon;
  readonly yStart: number;
  readonly yEnd: number;
  readonly floors: number;
  readonly material: 'masonry' | 'glass' | 'accent' | 'stone' | 'parapet' | 'cladding';
}

export interface CampusBuildingItem extends BuildingSummary {
  readonly lendingCounterCode?: string;
  readonly nearestActiveBuildingCode?: string;
  readonly nearestActiveDistanceMeters?: number;
  readonly rotationY?: number;
  readonly roofStyle?: 'flat' | 'sloped' | 'stepped';
  readonly footprintPolygon?: CampusPolygon;
  readonly parts?: readonly CampusBuildingPart[];
}

export interface RoomFloorItem {
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly roomProfile: RoomProfile;
  readonly capacitySeats: number | null;
  readonly freePorts?: number;
  readonly totalPorts?: number;
  readonly noiseLevel: NoiseLevel;
  readonly hasNearWindow: boolean;
  readonly isEstimated?: boolean;
  readonly viewOnly?: boolean;
  readonly sourceRef?: string | null;
}

export interface CounterFloorItem {
  readonly id: number;
  readonly code: string;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly availableBatteries: number;
  readonly totalBatteries: number;
  readonly availableExtensionCords: number;
  readonly totalExtensionCords: number;
}

export interface RoomDetailItem extends RoomDetail {
  readonly resolvedShiftCode?: ShiftCode;
  readonly previewNextShift?: boolean;
  readonly contextualGuidance?: ContextualRoomGuidance | null;
}

export type SpatialStageErrorKind =
  | 'building-not-found'
  | 'floor-out-of-range'
  | 'room-not-found';

export interface SpatialStageErrorState {
  readonly kind: SpatialStageErrorKind;
  readonly buildingCode?: string;
  readonly floorNumber?: number | null;
  readonly rawFloorInput?: string | null;
  readonly roomCode?: string;
  readonly maxFloors?: number;
}

export interface DeskItem extends DeskNode {
  readonly isSelected?: boolean;
  readonly isUserActive?: boolean;
  readonly matchesFilter?: boolean;
}

export interface CampusLandmarkGuidance {
  readonly building: CampusBuildingItem;
  readonly nearestActiveBuildingCode: string;
  readonly distanceMeters: number;
  readonly walkMinutes: number;
  readonly matchedRoomCode?: string;
}

export interface NormalizedRoomQuery {
  readonly raw: string;
  readonly canonicalRoomCode: string;
  readonly deskCode?: string | null;
  readonly buildingCode: string | null;
  readonly floorNumber: number | null;
  readonly isContextualBuilding: boolean;
}

export interface RoomLandmarkLabels {
  readonly podiumBoard: string;
  readonly librarianZone: string;
  readonly entranceDoor: string;
  readonly corridorPowerWall: string;
  readonly windowWall: string;
}

export interface SpatialStageProps {
  readonly level: SpatialLevel;
  readonly viewMode: SpatialViewMode;
  readonly onViewModeChange: (mode: SpatialViewMode, reason: SpatialRendererReason) => void;
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly onSelectBuilding: (buildingCode: string) => void;
  readonly selectedFloorNumber: number | null;
  readonly onSelectFloor: (floorNumber: number) => void;
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly floorMapRooms?: readonly RoomMapDetail[];
  readonly floorMapMeta?: BuildingFloorSummaryDto | null;
  readonly floorMapViewOnly?: boolean;
  readonly floorMapContextualGuidance?: ContextualRoomGuidance | null;
  readonly floorMapError?: string | null;
  readonly onRetryFloorMap?: () => void;
  readonly stageError?: SpatialStageErrorState | null;
  readonly selectedRoom: RoomDetailItem | null;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectDesk: (deskId: number) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly onBackToCampus: () => void;
  readonly onBackToBuilding: () => void;
  readonly onBackToFloor?: () => void;
  readonly onRetryRoom?: () => void;
  readonly onJumpToNearestActive: (targetBuildingCode: string) => void;
  readonly contextualLandmark?: CampusLandmarkGuidance | null;
  readonly hasActiveDeskFilter?: boolean;
  readonly isInspectorOpen?: boolean;
  readonly isLoading?: boolean;
  readonly isCollapsedMobile?: boolean;
  readonly onToggleCollapseMobile?: () => void;
  readonly isCameraOpen?: boolean;
  readonly onToggleCamera?: () => void;
  readonly focusStageSeq?: number;
  readonly className?: string;
}
