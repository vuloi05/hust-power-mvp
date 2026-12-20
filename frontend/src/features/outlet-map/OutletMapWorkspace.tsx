import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkInDesk,
  getBuildings,
  getCurrentShifts,
  getFloorMap,
  getRoomMap,
  getRooms,
  isAbortError,
  leaveDesk,
  reportDesk,
  sanitizeShiftCode,
} from '../../api';
import { ApiError } from '../../api/problemDetail';
import type {
  BuildingSummary,
  CameraStatusUpdateEvent,
  CurrentShiftsResponse,
  FloorMapResponse,
  OutletType,
  ReportableDeskStatus,
  RoomCameraOverlayItem,
  RoomMapDetail,
  RoomSummary,
  ShiftCode,
  VisionDeskUpdateEvent,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import { useClock } from '../../config/clock';
import { pickLocalizedName, useI18n } from '../../i18n';
import { useLocation, useNavigate, useParams } from '../../router';
import {
  HUST_DEFAULT_BUILDINGS,
  SpatialStage,
  findNearestPowerLinkBuilding,
  isContextualBuildingCode,
  normalizeDeskCode,
  normalizeRoomSearchQuery,
  type CampusBuildingItem,
  type CampusLandmarkGuidance,
  type CounterFloorItem,
  type DeskItem,
  type SpatialLevel,
  type SpatialRendererReason,
  type SpatialStageErrorState,
  type SpatialViewMode,
} from '../spatial';
import type { WorkspaceController } from '../workspace';
import { useAuth } from '../auth';
import { DeskInspectorDrawer } from './DeskInspectorDrawer';
import {
  OutletFilterBar,
  type CodeAutocompleteItem,
  type OutletFilterState,
} from './OutletFilterBar';
import { ShiftStatusBar } from './ShiftStatusBar';
import {
  VISION_POLL_FALLBACK_INTERVAL_MS,
  useRoomVisionSse,
  type EventSourceFactory,
} from '../vision/useRoomVisionSse';

const LazyRoomCameraPanel = lazy(() =>
  import('../vision/RoomCameraPanel').then((mod) => ({
    default: mod.RoomCameraPanel,
  })),
);

export interface OutletMapWorkspaceProps {
  readonly workspace: WorkspaceController;
  readonly legendSlot?: React.ReactNode;
  readonly eventSourceFactory?: EventSourceFactory;
}

const INITIAL_FILTERS: OutletFilterState = {
  buildingCode: '',
  onlyAvailable: false,
  minFreePorts: undefined,
  outletType: '',
  searchQuery: '',
};

const SPATIAL_VIEW_MODE_STORAGE_KEY = 'powerlink.spatial.viewMode';
const SHIFT_BOUNDARY_BUFFER_MS = 250;
const CLOCK_SKEW_MIN_BACKOFF_MS = 10_000;
const MAX_SHIFT_TIMER_DELAY_MS = 21_600_000;
const VISIBILITY_REFRESH_THROTTLE_MS = 1000;
const HUST_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BUILDING_BY_CODE = new Map<string, CampusBuildingItem>(
  HUST_DEFAULT_BUILDINGS.map((item) => [item.code.toUpperCase(), item]),
);

export const SHIFT_RETRY_BACKOFF_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000];

export function getShiftRefreshRetryDelayMs(retryAttempt: number): number | null {
  if (
    !Number.isInteger(retryAttempt) ||
    retryAttempt < 0 ||
    retryAttempt >= SHIFT_RETRY_BACKOFF_MS.length
  ) {
    return null;
  }
  return SHIFT_RETRY_BACKOFF_MS[retryAttempt] ?? null;
}

// Sorted [hour, minute] boundaries in Asia/Ho_Chi_Minh (ICT, fixed UTC+7)
// covering every shift start/end and 15-minute early check-in grace edge.
const HUST_SHIFT_BOUNDARIES_ICT: readonly (readonly [number, number])[] = [
  [6, 30],
  [6, 45],
  [9, 5],
  [9, 15],
  [9, 20],
  [11, 35],
  [11, 50],
  [12, 15],
  [12, 30],
  [14, 50],
  [15, 0],
  [15, 5],
  [17, 30],
  [17, 35],
  [17, 45],
  [21, 30],
];

function computeNextHustBoundaryMs(nowMs: number): number {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const ictMs = safeNowMs + HUST_UTC_OFFSET_MS;
  const ictDayStartMs = Math.floor(ictMs / ONE_DAY_MS) * ONE_DAY_MS;

  for (const [hour, minute] of HUST_SHIFT_BOUNDARIES_ICT) {
    const boundaryMs =
      ictDayStartMs + (hour * 60 + minute) * 60_000 - HUST_UTC_OFFSET_MS;
    if (boundaryMs > safeNowMs) {
      return boundaryMs;
    }
  }

  const [firstHour, firstMinute] = HUST_SHIFT_BOUNDARIES_ICT[0]!;
  return (
    ictDayStartMs +
    ONE_DAY_MS +
    (firstHour * 60 + firstMinute) * 60_000 -
    HUST_UTC_OFFSET_MS
  );
}

export function computeNextShiftBoundaryDelayMs(
  shiftsData: CurrentShiftsResponse | null,
  nowMs: number,
): number {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const rawBoundary = shiftsData?.nextBoundaryAt;
  const parsedBoundaryMs =
    typeof rawBoundary === 'string' && rawBoundary.trim().length > 0
      ? Date.parse(rawBoundary)
      : Number.NaN;

  if (Number.isFinite(parsedBoundaryMs) && parsedBoundaryMs > safeNowMs) {
    const delayMs = parsedBoundaryMs - safeNowMs + SHIFT_BOUNDARY_BUFFER_MS;
    return Math.min(
      MAX_SHIFT_TIMER_DELAY_MS,
      Math.max(SHIFT_BOUNDARY_BUFFER_MS, delayMs),
    );
  }

  // When client clock is ahead of server (nextBoundaryAt <= nowMs), enforce a safe
  // fallback boundary + minimum backoff so clock skew never causes a 250ms loop.
  const hasClockSkewStaleBoundary =
    Number.isFinite(parsedBoundaryMs) && parsedBoundaryMs <= safeNowMs;
  const fallbackBoundaryMs = computeNextHustBoundaryMs(safeNowMs);
  const fallbackDelayMs = fallbackBoundaryMs - safeNowMs + SHIFT_BOUNDARY_BUFFER_MS;
  const minDelayMs = hasClockSkewStaleBoundary
    ? CLOCK_SKEW_MIN_BACKOFF_MS
    : SHIFT_BOUNDARY_BUFFER_MS;

  return Math.min(
    MAX_SHIFT_TIMER_DELAY_MS,
    Math.max(minDelayMs, fallbackDelayMs),
  );
}

function readStoredSpatialViewMode(): SpatialViewMode {
  if (typeof window === 'undefined') {
    return '3d';
  }
  try {
    const stored = window.localStorage.getItem(SPATIAL_VIEW_MODE_STORAGE_KEY);
    if (stored === '2d' || stored === '3d') {
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return '3d';
}

function writeStoredSpatialViewMode(mode: SpatialViewMode): void {
  if (typeof window === 'undefined' || (mode !== '2d' && mode !== '3d')) {
    return;
  }
  try {
    window.localStorage.setItem(SPATIAL_VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write errors in restricted environments.
  }
}

function matchesDeskFilter(
  desk: DeskItem,
  onlyAvailable: boolean,
  minFreePorts: 1 | 2 | 3 | undefined,
  outletType: OutletType | '',
): boolean {
  if (onlyAvailable && (desk.status !== 'AVAILABLE' || desk.freePorts <= 0)) {
    return false;
  }
  if (minFreePorts !== undefined && desk.freePorts < minFreePorts) {
    return false;
  }
  if (outletType && !desk.outletTypes.includes(outletType)) {
    return false;
  }
  return true;
}

interface ParsedFloorRoute {
  readonly buildingCode: string;
  readonly rawFloorInput: string;
  readonly floorNumber: number | null;
}

function parseFloorRouteFromPathname(pathname: string): ParsedFloorRoute | null {
  const match = pathname.match(/^\/map\/([^/]+)\/floor\/([^/]+)\/?$/);
  if (!match || !match[1] || !match[2]) {
    return null;
  }
  try {
    const buildingCode = decodeURIComponent(match[1]);
    const rawFloorInput = decodeURIComponent(match[2]);
    const floorNumber = /^\d+$/.test(rawFloorInput.trim())
      ? Number.parseInt(rawFloorInput.trim(), 10)
      : null;
    return {
      buildingCode,
      rawFloorInput,
      floorNumber,
    };
  } catch {
    return null;
  }
}

function resolveCanonicalBuildingCode(
  rawCode: string,
  buildings: readonly CampusBuildingItem[],
): string | null {
  const trimmed = rawCode.trim();
  if (!trimmed) {
    return null;
  }
  const upper = trimmed.toUpperCase();
  const normalized = /^D3\s*[,.\-/]\s*5$/.test(upper) ? 'D3-5' : upper;
  const fromActive = buildings.find((item) => item.code.toUpperCase() === normalized);
  if (fromActive) {
    return fromActive.code;
  }
  const fromDefaults = DEFAULT_BUILDING_BY_CODE.get(normalized);
  return fromDefaults ? fromDefaults.code : null;
}

export function OutletMapWorkspace({
  workspace,
  legendSlot,
  eventSourceFactory,
}: OutletMapWorkspaceProps) {
  const { language, t } = useI18n();
  const auth = useAuth();
  const { nowMs } = useClock();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const routeParams = useParams<{
    buildingCode?: string;
    floorNumber?: string;
    roomCode?: string;
  }>();
  const isMapRoute = pathname === '/map' || pathname.startsWith('/map/');
  const {
    apiClient,
    counters,
    activeDesk,
    setActiveDesk,
    requireStudentIdentity,
    handleApiError,
    setActionBanner,
    handleLeaveActiveDesk,
    isLeavingDesk,
    deskMutationSeq,
    setPreferredCounterId,
    jumpToLending,
    roomJumpTarget,
    acknowledgeRoomJump,
    rateLimitRemainingSeconds,
  } = workspace;

  const [level, setLevel] = useState<SpatialLevel>('campus');
  const [viewMode, setViewMode] = useState<SpatialViewMode>(() => readStoredSpatialViewMode());
  const [isCollapsedMobile, setIsCollapsedMobile] = useState<boolean>(false);

  const [shiftsData, setShiftsData] = useState<CurrentShiftsResponse | null>(null);
  const [selectedShiftCode, setSelectedShiftCode] = useState<string>('');
  const [resolvedShiftCode, setResolvedShiftCode] = useState<ShiftCode | undefined>(undefined);
  const [previewNextShift, setPreviewNextShift] = useState<boolean>(false);

  const [rawBuildings, setRawBuildings] = useState<readonly BuildingSummary[]>([]);
  const [rooms, setRooms] = useState<readonly RoomSummary[]>([]);
  const [excludedViewOnlyCount, setExcludedViewOnlyCount] = useState<number>(0);
  const [buildingRooms, setBuildingRooms] = useState<readonly RoomSummary[]>([]);
  const [floorMap, setFloorMap] = useState<FloorMapResponse | null>(null);
  const [floorMapError, setFloorMapError] = useState<string | null>(null);
  const [stageError, setStageError] = useState<SpatialStageErrorState | null>(null);
  const [roomMap, setRoomMap] = useState<RoomMapDetail | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);

  const [filters, setFilters] = useState<OutletFilterState>(INITIAL_FILTERS);
  const [searchInput, setSearchInput] = useState<string>('');
  const [isResultsCollapsed, setIsResultsCollapsed] = useState<boolean>(false);
  const [showAllMatchingRooms, setShowAllMatchingRooms] = useState<boolean>(false);
  const [selectedBuildingCode, setSelectedBuildingCode] = useState<string | null>(null);
  const [selectedFloorNumber, setSelectedFloorNumber] = useState<number | null>(null);
  const [selectedDeskId, setSelectedDeskId] = useState<number | null>(null);
  const [contextualLandmark, setContextualLandmark] =
    useState<CampusLandmarkGuidance | null>(null);

  const activeCameraRoomScope = level === 'room' ? (roomMap?.room.code ?? null) : null;
  const [prevCameraRoomScope, setPrevCameraRoomScope] = useState<string | null>(activeCameraRoomScope);
  if (prevCameraRoomScope !== activeCameraRoomScope) {
    setPrevCameraRoomScope(activeCameraRoomScope);
    if (isCameraOpen) {
      setIsCameraOpen(false);
    }
  }

  const [prevMapPathname, setPrevMapPathname] = useState<string>(pathname);
  if (prevMapPathname !== pathname) {
    setPrevMapPathname(pathname);
    if (
      isMapRoute &&
      !routeParams.buildingCode &&
      !routeParams.floorNumber &&
      !routeParams.roomCode &&
      pathname === '/map' &&
      (level !== 'campus' || roomMap !== null || selectedDeskId !== null)
    ) {
      setLevel('campus');
      setStageError(null);
      setSelectedFloorNumber(null);
      setFloorMap(null);
      setFloorMapError(null);
      setRoomMap(null);
      setContextualLandmark(null);
      setSelectedBuildingCode(null);
      setSelectedDeskId(null);
    }
  }

  const [isLoadingMap, setIsLoadingMap] = useState<boolean>(false);
  const [hasLoadedRoomsOnce, setHasLoadedRoomsOnce] = useState<boolean>(false);
  const [isCheckingIn, setIsCheckingIn] = useState<boolean>(false);
  const [isSwitchingDesk, setIsSwitchingDesk] = useState<boolean>(false);
  const [activeDeskPortInfo, setActiveDeskPortInfo] = useState<{
    readonly deskId: number;
    readonly count: number;
  } | null>(null);
  const [isReporting, setIsReporting] = useState<boolean>(false);
  const [reportSuccess, setReportSuccess] = useState<boolean>(false);
  const [roomsLoadError, setRoomsLoadError] = useState<string | null>(null);

  const tRef = useRef(t);
  const nowMsRef = useRef(nowMs);
  const unmountAbortRef = useRef<AbortController | null>(null);
  const checkingInRef = useRef<boolean>(false);
  const switchingDeskRef = useRef<boolean>(false);
  const reportingRef = useRef<boolean>(false);
  const lastHandledJumpSeqRef = useRef<number>(0);
  const lastHandledDeskMutationSeqRef = useRef<number>(deskMutationSeq);
  const shiftsAbortRef = useRef<AbortController | null>(null);
  const shiftsSeqRef = useRef<number>(0);
  const shiftRetryTimeoutRef = useRef<number | null>(null);
  const shiftBoundaryFallbackTimeoutRef = useRef<number | null>(null);
  const shiftRetryAttemptRef = useRef<number>(0);
  const shiftsDataRef = useRef<CurrentShiftsResponse | null>(shiftsData);
  const lastShiftVisibilitySyncMsRef = useRef<number>(Number.NEGATIVE_INFINITY);
  const buildingsAbortRef = useRef<AbortController | null>(null);
  const buildingsSeqRef = useRef<number>(0);
  const roomsAbortRef = useRef<AbortController | null>(null);
  const roomsSeqRef = useRef<number>(0);
  const roomDetailAbortRef = useRef<AbortController | null>(null);
  const roomDetailSeqRef = useRef<number>(0);
  const floorMapAbortRef = useRef<AbortController | null>(null);
  const floorMapSeqRef = useRef<number>(0);
  const buildingRoomsAbortRef = useRef<AbortController | null>(null);
  const buildingRoomsSeqRef = useRef<number>(0);
  const roomsRef = useRef<readonly RoomSummary[]>([]);
  const filtersRef = useRef(filters);
  const selectedShiftCodeRef = useRef(selectedShiftCode);
  const levelRef = useRef(level);
  const selectedBuildingCodeRef = useRef(selectedBuildingCode);
  const selectedFloorNumberRef = useRef(selectedFloorNumber);
  const roomMapRef = useRef(roomMap);
  const selectedDeskIdRef = useRef(selectedDeskId);
  const lastSyncedMapPathRef = useRef<string | null>(
    isMapRoute &&
      !routeParams.buildingCode &&
      !routeParams.floorNumber &&
      !routeParams.roomCode &&
      pathname === '/map'
      ? pathname
      : null,
  );

  const navigateMapUrl = useCallback(
    (targetPath: string, replace = false) => {
      if (!isMapRoute) {
        return;
      }
      lastSyncedMapPathRef.current = targetPath;
      navigate(targetPath, { replace });
    },
    [isMapRoute, navigate],
  );

  const handleSelectDesk = useCallback((deskId: number | null) => {
    setSelectedDeskId(deskId);
    setReportSuccess(false);
  }, []);

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    nowMsRef.current = nowMs;
  }, [nowMs]);

  useEffect(() => {
    shiftsDataRef.current = shiftsData;
  }, [shiftsData]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    filtersRef.current = filters;
    selectedShiftCodeRef.current = selectedShiftCode;
    levelRef.current = level;
    selectedBuildingCodeRef.current = selectedBuildingCode;
    selectedFloorNumberRef.current = selectedFloorNumber;
    roomMapRef.current = roomMap;
    selectedDeskIdRef.current = selectedDeskId;
  }, [
    filters,
    level,
    roomMap,
    selectedBuildingCode,
    selectedDeskId,
    selectedFloorNumber,
    selectedShiftCode,
  ]);

  const refreshCurrentShiftsRef = useRef<() => Promise<void>>(async () => {});

  const clearShiftRetryTimer = useCallback(() => {
    if (typeof window === 'undefined') {
      shiftRetryTimeoutRef.current = null;
      shiftBoundaryFallbackTimeoutRef.current = null;
      return;
    }
    if (shiftRetryTimeoutRef.current !== null) {
      window.clearTimeout(shiftRetryTimeoutRef.current);
      shiftRetryTimeoutRef.current = null;
    }
    if (shiftBoundaryFallbackTimeoutRef.current !== null) {
      window.clearTimeout(shiftBoundaryFallbackTimeoutRef.current);
      shiftBoundaryFallbackTimeoutRef.current = null;
    }
  }, []);

  const scheduleShiftRefreshRetry = useCallback(() => {
    if (unmountAbortRef.current?.signal.aborted || typeof window === 'undefined') {
      return;
    }
    clearShiftRetryTimer();
    const retryDelayMs = getShiftRefreshRetryDelayMs(shiftRetryAttemptRef.current);
    if (retryDelayMs !== null) {
      shiftRetryAttemptRef.current += 1;
      shiftRetryTimeoutRef.current = window.setTimeout(() => {
        shiftRetryTimeoutRef.current = null;
        void refreshCurrentShiftsRef.current();
      }, retryDelayMs);
      return;
    }
    if (shiftsDataRef.current !== null) {
      const fallbackDelayMs = computeNextShiftBoundaryDelayMs(
        shiftsDataRef.current,
        nowMsRef.current(),
      );
      shiftBoundaryFallbackTimeoutRef.current = window.setTimeout(() => {
        shiftBoundaryFallbackTimeoutRef.current = null;
        shiftRetryAttemptRef.current = 0;
        void refreshCurrentShiftsRef.current();
      }, fallbackDelayMs);
    }
  }, [clearShiftRetryTimer]);

  useEffect(() => {
    const unmountController = new AbortController();
    unmountAbortRef.current = unmountController;
    return () => {
      unmountController.abort();
      clearShiftRetryTimer();
      shiftsAbortRef.current?.abort();
      buildingsAbortRef.current?.abort();
      roomsAbortRef.current?.abort();
      roomDetailAbortRef.current?.abort();
      floorMapAbortRef.current?.abort();
      buildingRoomsAbortRef.current?.abort();
    };
  }, [clearShiftRetryTimer]);

  const buildings = useMemo<readonly CampusBuildingItem[]>(() => {
    const baseList =
      rawBuildings.length > 0 ? rawBuildings : HUST_DEFAULT_BUILDINGS;
    return baseList.map((building) => {
      const layoutSpec = DEFAULT_BUILDING_BY_CODE.get(building.code.toUpperCase());
      const matchingCounters = counters.filter(
        (counter) => counter.buildingCode === building.code,
      );
      const lendingCounterCode =
        matchingCounters.length > 0
          ? matchingCounters.map((c) => c.code).join(' / ')
          : undefined;
      if (!layoutSpec) {
        return {
          ...building,
          lendingCounterCode,
        };
      }
      return {
        ...building,
        mapX: layoutSpec.mapX,
        mapZ: layoutSpec.mapZ,
        footprintW: layoutSpec.footprintW,
        footprintD: layoutSpec.footprintD,
        height: layoutSpec.height,
        floors: building.floors > 0 ? building.floors : layoutSpec.floors,
        silhouetteType: layoutSpec.silhouetteType,
        rotationY: layoutSpec.rotationY,
        footprintPolygon: layoutSpec.footprintPolygon,
        parts: layoutSpec.parts,
        lendingCounterCode,
      };
    });
  }, [counters, rawBuildings]);

  const activeBuildingCodes = useMemo<readonly string[]>(() => {
    if (rawBuildings.length === 0) {
      return [];
    }
    return rawBuildings.filter((b) => b.powerLinkEnabled).map((b) => b.code);
  }, [rawBuildings]);

  const viewOnlyBuildingCodes = useMemo<readonly string[]>(() => {
    const source = rawBuildings.length > 0 ? rawBuildings : buildings;
    return source
      .filter((b) => Boolean(b.viewOnly ?? !b.powerLinkEnabled))
      .map((b) => b.code);
  }, [buildings, rawBuildings]);

  const buildingCounters = useMemo<readonly CounterFloorItem[]>(() => {
    if (!selectedBuildingCode) {
      return [];
    }
    return counters.filter((c) => c.buildingCode === selectedBuildingCode);
  }, [counters, selectedBuildingCode]);

  const enrichedDesks = useMemo<readonly DeskItem[]>(() => {
    const sourceDesks = roomMap?.desks ?? [];
    return sourceDesks.map((desk) => ({
      ...desk,
      isSelected: desk.id === selectedDeskId,
      isUserActive: activeDesk?.status === 'ACTIVE' && activeDesk.deskId === desk.id,
      matchesFilter: matchesDeskFilter(
        desk,
        filters.onlyAvailable,
        filters.minFreePorts,
        filters.outletType,
      ),
    }));
  }, [
    activeDesk,
    filters.minFreePorts,
    filters.onlyAvailable,
    filters.outletType,
    roomMap?.desks,
    selectedDeskId,
  ]);

  const selectedDesk = useMemo<DeskItem | null>(
    () => enrichedDesks.find((d) => d.id === selectedDeskId) ?? null,
    [enrichedDesks, selectedDeskId],
  );

  const refreshBuildings = useCallback(async () => {
    buildingsAbortRef.current?.abort();
    const controller = new AbortController();
    buildingsAbortRef.current = controller;
    const seq = ++buildingsSeqRef.current;

    try {
      const nextBuildings = await getBuildings(apiClient, controller.signal);
      if (controller.signal.aborted || seq !== buildingsSeqRef.current) {
        return;
      }
      setRawBuildings(nextBuildings);
    } catch {
      // Preserve last known building summaries on transient background refresh failure.
    }
  }, [apiClient]);

  // Reload rooms whenever filter criteria or selectedShiftCode change.
  const refreshFilteredRooms = useCallback(
    async (
      nextFilters: OutletFilterState,
      shiftCodeValue: string,
      externalSignal?: AbortSignal,
      options?: { readonly background?: boolean },
    ) => {
      const isBackground = Boolean(options?.background);
      roomsAbortRef.current?.abort();
      const controller = new AbortController();
      roomsAbortRef.current = controller;
      const seq = ++roomsSeqRef.current;

      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort();
          return null;
        }
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }

      if (!isBackground) {
        setIsLoadingMap(true);
      }
      try {
        const result = await getRooms(
          {
            buildingCode: nextFilters.buildingCode || undefined,
            shiftCode: sanitizeShiftCode(shiftCodeValue),
            onlyAvailable: nextFilters.onlyAvailable || undefined,
            minFreePorts: nextFilters.minFreePorts,
            outletType: nextFilters.outletType || undefined,
            query: nextFilters.searchQuery || undefined,
          },
          apiClient,
          controller.signal,
        );
        if (controller.signal.aborted || seq !== roomsSeqRef.current) {
          return null;
        }
        setRooms(result.rooms);
        setExcludedViewOnlyCount(result.excludedViewOnlyCount);
        setResolvedShiftCode(result.resolvedShiftCode);
        setPreviewNextShift(result.previewNextShift);
        setRoomsLoadError(null);
        return result;
      } catch (error) {
        if (
          !isBackground &&
          !isAbortError(error) &&
          !controller.signal.aborted &&
          seq === roomsSeqRef.current
        ) {
          const banner = handleApiError(error, 'public');
          setRoomsLoadError(banner?.message ?? tRef.current.problemCodes.NETWORK_ERROR);
        }
        return null;
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
        if (seq === roomsSeqRef.current) {
          if (!isBackground) {
            setIsLoadingMap(false);
          }
          setHasLoadedRoomsOnce(true);
        }
      }
    },
    [apiClient, handleApiError],
  );

  const loadRoomDetail = useCallback(
    async (
      roomCode: string,
      shiftOverride?: string,
      targetDeskId?: number,
      syncUrlMode: 'none' | 'push' | 'replace' = 'none',
    ): Promise<RoomMapDetail | null> => {
      roomDetailAbortRef.current?.abort();
      const controller = new AbortController();
      roomDetailAbortRef.current = controller;
      const seq = ++roomDetailSeqRef.current;
      floorMapAbortRef.current?.abort();
      floorMapSeqRef.current += 1;

      setIsLoadingMap(true);
      setReportSuccess(false);
      try {
        const detail = await getRoomMap(
          roomCode,
          sanitizeShiftCode(shiftOverride ?? selectedShiftCode),
          apiClient,
          controller.signal,
        );
        if (controller.signal.aborted || seq !== roomDetailSeqRef.current) {
          return null;
        }
        setRoomMap(detail);
        setStageError(null);
        setSelectedBuildingCode(detail.room.buildingCode);
        setSelectedFloorNumber(detail.room.floorNumber);
        setLevel('room');
        setContextualLandmark(null);
        const currentFilters = filtersRef.current;
        if (currentFilters.buildingCode !== detail.room.buildingCode) {
          const nextFilters: OutletFilterState = {
            ...currentFilters,
            buildingCode: detail.room.buildingCode,
          };
          filtersRef.current = nextFilters;
          setFilters(nextFilters);
          void refreshFilteredRooms(nextFilters, shiftOverride ?? selectedShiftCode);
        }
        if (targetDeskId !== undefined) {
          setSelectedDeskId(targetDeskId);
        } else {
          setSelectedDeskId(null);
        }
        setReportSuccess(false);
        if (detail.resolvedShiftCode) {
          setResolvedShiftCode(detail.resolvedShiftCode);
        }
        if (detail.previewNextShift !== undefined) {
          setPreviewNextShift(detail.previewNextShift);
        }
        if (syncUrlMode !== 'none') {
          navigateMapUrl(
            `/map/${encodeURIComponent(detail.room.buildingCode)}/${encodeURIComponent(detail.room.code)}`,
            syncUrlMode === 'replace',
          );
        }
        return detail;
      } catch (error) {
        if (!isAbortError(error) && !controller.signal.aborted && seq === roomDetailSeqRef.current) {
          if (
            error instanceof ApiError &&
            (error.status === 404 || error.code === 'RESOURCE_NOT_FOUND')
          ) {
            setRoomMap(null);
            setLevel('room');
            setStageError({
              kind: 'room-not-found',
              buildingCode: selectedBuildingCodeRef.current ?? '',
              roomCode,
            });
          } else {
            handleApiError(error, 'public');
          }
        }
        return null;
      } finally {
        if (seq === roomDetailSeqRef.current) {
          setIsLoadingMap(false);
        }
      }
    },
    [apiClient, handleApiError, navigateMapUrl, refreshFilteredRooms, selectedShiftCode],
  );

  const loadFloorMap = useCallback(
    async (
      buildingCode: string,
      floorNumber: number,
      shiftOverride?: string,
      syncUrlMode: 'none' | 'push' | 'replace' = 'none',
    ): Promise<FloorMapResponse | null> => {
      roomDetailAbortRef.current?.abort();
      roomDetailSeqRef.current += 1;
      floorMapAbortRef.current?.abort();
      const controller = new AbortController();
      floorMapAbortRef.current = controller;
      const seq = ++floorMapSeqRef.current;

      setSelectedBuildingCode(buildingCode);
      setSelectedFloorNumber(floorNumber);
      setLevel('floor');
      setStageError(null);
      setRoomMap(null);
      setContextualLandmark(null);
      handleSelectDesk(null);
      setFloorMapError(null);
      setIsLoadingMap(true);
      const currentFilters = filtersRef.current;
      if (currentFilters.buildingCode !== buildingCode) {
        const nextFilters: OutletFilterState = {
          ...currentFilters,
          buildingCode,
        };
        filtersRef.current = nextFilters;
        setFilters(nextFilters);
        void refreshFilteredRooms(nextFilters, shiftOverride ?? selectedShiftCode);
      }
      if (syncUrlMode !== 'none') {
        navigateMapUrl(
          `/map/${encodeURIComponent(buildingCode)}/floor/${floorNumber}`,
          syncUrlMode === 'replace',
        );
      }

      try {
        const data = await getFloorMap(
          buildingCode,
          floorNumber,
          sanitizeShiftCode(shiftOverride ?? selectedShiftCode),
          apiClient,
          controller.signal,
        );
        if (controller.signal.aborted || seq !== floorMapSeqRef.current) {
          return null;
        }
        setFloorMap(data);
        setFloorMapError(null);
        return data;
      } catch (error) {
        if (!isAbortError(error) && !controller.signal.aborted && seq === floorMapSeqRef.current) {
          setFloorMap(null);
          setFloorMapError(
            error instanceof Error ? error.message : t.spatial.blueprint.floorPlanError,
          );
        }
        return null;
      } finally {
        if (seq === floorMapSeqRef.current) {
          setIsLoadingMap(false);
        }
      }
    },
    [
      apiClient,
      handleSelectDesk,
      navigateMapUrl,
      refreshFilteredRooms,
      selectedShiftCode,
      t.spatial.blueprint.floorPlanError,
    ],
  );

  // Load initial shifts, buildings, and rooms on mount.
  useEffect(() => {
    const controller = new AbortController();
    const initialShiftsSeq = ++shiftsSeqRef.current;
    const initialRoomsSeq = ++roomsSeqRef.current;

    async function loadInitial() {
      setIsLoadingMap(true);
      const [shiftRes, buildingsRes, roomsRes] = await Promise.allSettled([
        getCurrentShifts(apiClient, controller.signal),
        getBuildings(apiClient, controller.signal),
        getRooms({}, apiClient, controller.signal),
      ]);

      if (controller.signal.aborted || unmountAbortRef.current?.signal.aborted) {
        return;
      }

      if (shiftsSeqRef.current === initialShiftsSeq) {
        if (shiftRes.status === 'fulfilled') {
          shiftRetryAttemptRef.current = 0;
          clearShiftRetryTimer();
          setShiftsData(shiftRes.value);
        } else if (!isAbortError(shiftRes.reason)) {
          scheduleShiftRefreshRetry();
        }
      }

      if (buildingsRes.status === 'fulfilled') {
        setRawBuildings(buildingsRes.value);
      }

      if (roomsSeqRef.current === initialRoomsSeq) {
        if (roomsRes.status === 'fulfilled') {
          setRooms(roomsRes.value.rooms);
          setExcludedViewOnlyCount(roomsRes.value.excludedViewOnlyCount);
          setResolvedShiftCode(roomsRes.value.resolvedShiftCode);
          setPreviewNextShift(roomsRes.value.previewNextShift);
          setRoomsLoadError(null);
        } else if (!isAbortError(roomsRes.reason)) {
          const banner = handleApiError(roomsRes.reason, 'public');
          setRoomsLoadError(banner?.message ?? tRef.current.problemCodes.NETWORK_ERROR);
        }
        setIsLoadingMap(false);
        setHasLoadedRoomsOnce(true);
      }
    }

    void loadInitial();
    return () => controller.abort();
  }, [apiClient, clearShiftRetryTimer, handleApiError, scheduleShiftRefreshRetry]);

  const loadBuildingOverviewRooms = useCallback(
    async (buildingCode: string, shiftCodeValue: string) => {
      buildingRoomsAbortRef.current?.abort();
      const controller = new AbortController();
      buildingRoomsAbortRef.current = controller;
      const seq = ++buildingRoomsSeqRef.current;

      try {
        const result = await getRooms(
          {
            buildingCode,
            shiftCode: sanitizeShiftCode(shiftCodeValue),
          },
          apiClient,
          controller.signal,
        );
        if (controller.signal.aborted || seq !== buildingRoomsSeqRef.current) {
          return;
        }
        setBuildingRooms(result.rooms);
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || seq !== buildingRoomsSeqRef.current) {
          return;
        }
        // Fallback to filtering current rooms list by buildingCode if dedicated fetch fails.
        setBuildingRooms(roomsRef.current.filter((r) => r.buildingCode === buildingCode));
      }
    },
    [apiClient],
  );

  const loadBuildingOverviewRoomsRef = useRef(loadBuildingOverviewRooms);
  const loadFloorMapRef = useRef(loadFloorMap);
  const loadRoomDetailRef = useRef(loadRoomDetail);

  useEffect(() => {
    loadBuildingOverviewRoomsRef.current = loadBuildingOverviewRooms;
    loadFloorMapRef.current = loadFloorMap;
    loadRoomDetailRef.current = loadRoomDetail;
  }, [loadBuildingOverviewRooms, loadFloorMap, loadRoomDetail]);

  const refreshCurrentShifts = useCallback(async () => {
    clearShiftRetryTimer();
    shiftsAbortRef.current?.abort();
    const controller = new AbortController();
    shiftsAbortRef.current = controller;
    const seq = ++shiftsSeqRef.current;

    try {
      const nextShifts = await getCurrentShifts(apiClient, controller.signal);
      if (
        controller.signal.aborted ||
        unmountAbortRef.current?.signal.aborted ||
        seq !== shiftsSeqRef.current
      ) {
        return;
      }
      shiftRetryAttemptRef.current = 0;
      clearShiftRetryTimer();
      setShiftsData(nextShifts);

      const activeFilters = filtersRef.current;
      const activeShiftCode = selectedShiftCodeRef.current;
      const activeLevel = levelRef.current;
      const activeRoomMap = roomMapRef.current;
      const activeFloorNumber = selectedFloorNumberRef.current;
      const activeBuildingCode =
        selectedBuildingCodeRef.current ??
        activeRoomMap?.room.buildingCode ??
        (activeFilters.buildingCode || null);
      const activeDeskId = selectedDeskIdRef.current;

      const syncTasks: Promise<unknown>[] = [
        refreshBuildings(),
        refreshFilteredRooms(activeFilters, activeShiftCode),
      ];
      if (
        activeBuildingCode &&
        (activeLevel === 'building' || activeLevel === 'floor' || selectedBuildingCodeRef.current !== null)
      ) {
        syncTasks.push(
          loadBuildingOverviewRoomsRef.current(activeBuildingCode, activeShiftCode),
        );
      }
      if (activeLevel === 'floor' && activeBuildingCode && activeFloorNumber !== null) {
        syncTasks.push(
          loadFloorMapRef.current(activeBuildingCode, activeFloorNumber, activeShiftCode),
        );
      }
      if (activeLevel === 'room' && activeRoomMap) {
        syncTasks.push(
          loadRoomDetailRef.current(
            activeRoomMap.room.code,
            activeShiftCode,
            activeDeskId ?? undefined,
          ),
        );
      }
      await Promise.allSettled(syncTasks);
    } catch (error) {
      if (
        isAbortError(error) ||
        controller.signal.aborted ||
        unmountAbortRef.current?.signal.aborted ||
        seq !== shiftsSeqRef.current
      ) {
        return;
      }
      scheduleShiftRefreshRetry();
    }
  }, [
    apiClient,
    clearShiftRetryTimer,
    refreshBuildings,
    refreshFilteredRooms,
    scheduleShiftRefreshRetry,
  ]);

  useEffect(() => {
    refreshCurrentShiftsRef.current = refreshCurrentShifts;
  }, [refreshCurrentShifts]);

  // Schedule deterministic refresh right after the next shift or grace boundary.
  useEffect(() => {
    if (!shiftsData || typeof window === 'undefined') {
      return undefined;
    }
    const delayMs = computeNextShiftBoundaryDelayMs(shiftsData, nowMs());
    const timeoutId = window.setTimeout(() => {
      void refreshCurrentShiftsRef.current();
    }, delayMs);
    return () => {
      window.clearTimeout(timeoutId);
      clearShiftRetryTimer();
    };
  }, [clearShiftRetryTimer, nowMs, shiftsData]);

  // Keep visibilitychange listener ref-stable across filter/room navigation changes.
  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const currentNowMs = nowMsRef.current();
      if (
        currentNowMs - lastShiftVisibilitySyncMsRef.current <
        VISIBILITY_REFRESH_THROTTLE_MS
      ) {
        return;
      }
      lastShiftVisibilitySyncMsRef.current = currentNowMs;
      void refreshCurrentShiftsRef.current();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Handle cross-tab jump from PinnedActiveBar once without replaying on tab switches.
  useEffect(() => {
    if (!roomJumpTarget || roomJumpTarget.seq === lastHandledJumpSeqRef.current) {
      return;
    }
    const target = roomJumpTarget;
    lastHandledJumpSeqRef.current = target.seq;
    async function runRoomJump() {
      await Promise.resolve();
      acknowledgeRoomJump(target.seq);
      await loadRoomDetail(target.roomCode, selectedShiftCode, target.deskId, 'replace');
    }
    void runRoomJump();
  }, [acknowledgeRoomJump, loadRoomDetail, roomJumpTarget, selectedShiftCode]);

  const buildContextualGuidance = useCallback(
    (
      buildingCode: string,
      matchedRoomCode?: string,
      explicitNearestCode?: string,
      explicitDistanceMeters?: number,
    ): CampusLandmarkGuidance | null => {
      const targetBuilding =
        buildings.find((b) => b.code === buildingCode) ??
        HUST_DEFAULT_BUILDINGS.find((b) => b.code === buildingCode);
      if (!targetBuilding) {
        return null;
      }
      const nearest = findNearestPowerLinkBuilding(targetBuilding, buildings);
      const nearestCode =
        nearest?.building.code ?? explicitNearestCode ?? 'D9';
      const distanceMeters =
        nearest?.distanceMeters ?? explicitDistanceMeters ?? 120;
      const walkMinutes =
        nearest?.walkMinutes ?? Math.max(1, Math.round(distanceMeters / 75));
      return {
        building: targetBuilding,
        nearestActiveBuildingCode: nearestCode,
        distanceMeters,
        walkMinutes,
        matchedRoomCode,
      };
    },
    [buildings],
  );

  const applyBuildingSelection = useCallback(
    (buildingCode: string, syncUrl: boolean, clearSearch = false) => {
      roomDetailAbortRef.current?.abort();
      roomDetailSeqRef.current += 1;
      floorMapAbortRef.current?.abort();
      floorMapSeqRef.current += 1;
      setFloorMap(null);
      setFloorMapError(null);

      if (clearSearch) {
        setSearchInput('');
      }

      const canonicalCode = resolveCanonicalBuildingCode(buildingCode, buildings);
      if (!canonicalCode) {
        buildingRoomsAbortRef.current?.abort();
        buildingRoomsSeqRef.current += 1;
        setSelectedBuildingCode(buildingCode);
        setSelectedFloorNumber(null);
        setRoomMap(null);
        setContextualLandmark(null);
        setLevel('building');
        setStageError({
          kind: 'building-not-found',
          buildingCode,
        });
        handleSelectDesk(null);
        if (syncUrl) {
          navigateMapUrl(`/map/${encodeURIComponent(buildingCode)}`);
        }
        return;
      }

      const target = buildings.find((b) => b.code === canonicalCode);
      setStageError(null);
      setSelectedBuildingCode(canonicalCode);
      handleSelectDesk(null);

      if (syncUrl) {
        navigateMapUrl(`/map/${encodeURIComponent(canonicalCode)}`);
      }

      const currentFilters = filtersRef.current;
      const isViewOnly = Boolean(
        target ? (target.viewOnly ?? !target.powerLinkEnabled) : isContextualBuildingCode(canonicalCode),
      );
      setContextualLandmark(isViewOnly ? buildContextualGuidance(canonicalCode) : null);
      setLevel('building');
      setSelectedFloorNumber(null);
      setRoomMap(null);
      const nextFilters: OutletFilterState = {
        ...currentFilters,
        buildingCode: canonicalCode,
        ...(clearSearch ? { searchQuery: '' } : {}),
      };
      filtersRef.current = nextFilters;
      setFilters(nextFilters);
      setIsResultsCollapsed(false);
      setShowAllMatchingRooms(false);
      void refreshFilteredRooms(nextFilters, selectedShiftCode);
      void loadBuildingOverviewRooms(canonicalCode, selectedShiftCode);
    },
    [
      buildContextualGuidance,
      buildings,
      handleSelectDesk,
      loadBuildingOverviewRooms,
      navigateMapUrl,
      refreshFilteredRooms,
      selectedShiftCode,
    ],
  );

  const handleSelectBuilding = useCallback(
    (buildingCode: string) => {
      applyBuildingSelection(buildingCode, true, true);
    },
    [applyBuildingSelection],
  );

  const resetToCampusLevel = useCallback(
    (syncUrl: boolean) => {
      roomDetailAbortRef.current?.abort();
      roomDetailSeqRef.current += 1;
      floorMapAbortRef.current?.abort();
      floorMapSeqRef.current += 1;
      buildingRoomsAbortRef.current?.abort();
      buildingRoomsSeqRef.current += 1;
      setLevel('campus');
      setStageError(null);
      setSelectedFloorNumber(null);
      setFloorMap(null);
      setFloorMapError(null);
      setRoomMap(null);
      setContextualLandmark(null);
      setSelectedBuildingCode(null);
      handleSelectDesk(null);

      const currentFilters = filtersRef.current;
      if (
        currentFilters.buildingCode !== '' ||
        currentFilters.searchQuery !== '' ||
        searchInput !== ''
      ) {
        setSearchInput('');
        const nextFilters: OutletFilterState = {
          ...currentFilters,
          buildingCode: '',
          searchQuery: '',
        };
        filtersRef.current = nextFilters;
        setFilters(nextFilters);
        void refreshFilteredRooms(nextFilters, selectedShiftCode);
      }

      if (syncUrl) {
        navigateMapUrl('/map');
      }
    },
    [
      handleSelectDesk,
      navigateMapUrl,
      refreshFilteredRooms,
      searchInput,
      selectedShiftCode,
    ],
  );

  const handleBackToCampus = useCallback(() => {
    resetToCampusLevel(true);
  }, [resetToCampusLevel]);

  // Sync URL (/map, /map/:buildingCode, /map/:buildingCode/floor/:floorNumber, /map/:buildingCode/:roomCode) on F5 reload or Back/Forward popstate.
  useEffect(() => {
    if (!isMapRoute) {
      return undefined;
    }
    if (roomJumpTarget && roomJumpTarget.seq !== lastHandledJumpSeqRef.current) {
      lastSyncedMapPathRef.current = pathname;
      return undefined;
    }
    if (lastSyncedMapPathRef.current === pathname) {
      return undefined;
    }

    const parsedFloorFromPath = parseFloorRouteFromPathname(pathname);
    const rawBuilding = routeParams.buildingCode ?? parsedFloorFromPath?.buildingCode;
    const rawFloorInput = routeParams.floorNumber ?? parsedFloorFromPath?.rawFloorInput;
    const paramFloorNumber =
      rawFloorInput !== undefined
        ? /^\d+$/.test(rawFloorInput.trim())
          ? Number.parseInt(rawFloorInput.trim(), 10)
          : null
        : parsedFloorFromPath?.floorNumber ?? null;
    const paramRoom =
      routeParams.roomCode && routeParams.roomCode !== 'floor'
        ? routeParams.roomCode
        : undefined;

    let cancelled = false;
    async function syncFromUrl() {
      await Promise.resolve();
      if (cancelled) {
        return;
      }
      // Record synced path only after surviving StrictMode/microtask cancellation so aborted runs never suppress the active sync.
      lastSyncedMapPathRef.current = pathname;

      if (rawBuilding && rawFloorInput !== undefined) {
        const canonicalBuilding = resolveCanonicalBuildingCode(rawBuilding, buildings);
        if (!canonicalBuilding) {
          setSelectedBuildingCode(rawBuilding);
          setSelectedFloorNumber(null);
          setRoomMap(null);
          setFloorMap(null);
          setLevel('building');
          setStageError({ kind: 'building-not-found', buildingCode: rawBuilding });
          return;
        }
        const buildingObj = buildings.find((b) => b.code === canonicalBuilding);
        const maxFloors = Math.max(1, buildingObj?.floors ?? 5);
        if (
          paramFloorNumber === null ||
          !Number.isInteger(paramFloorNumber) ||
          paramFloorNumber < 1 ||
          paramFloorNumber > maxFloors
        ) {
          setSelectedBuildingCode(canonicalBuilding);
          setSelectedFloorNumber(null);
          setFloorMap(null);
          setFloorMapError(null);
          setRoomMap(null);
          setLevel('floor');
          setStageError({
            kind: 'floor-out-of-range',
            buildingCode: canonicalBuilding,
            floorNumber: paramFloorNumber,
            rawFloorInput,
            maxFloors,
          });
          return;
        }
        await loadFloorMap(canonicalBuilding, paramFloorNumber, selectedShiftCode, 'none');
        if (!cancelled) {
          void loadBuildingOverviewRooms(canonicalBuilding, selectedShiftCode);
        }
        return;
      }
      if (paramRoom) {
        const canonicalBuilding = rawBuilding
          ? resolveCanonicalBuildingCode(rawBuilding, buildings)
          : null;
        if (rawBuilding && !canonicalBuilding) {
          setSelectedBuildingCode(rawBuilding);
          setSelectedFloorNumber(null);
          setRoomMap(null);
          setLevel('building');
          setStageError({ kind: 'building-not-found', buildingCode: rawBuilding });
          return;
        }
        if (canonicalBuilding) {
          setSelectedBuildingCode(canonicalBuilding);
        }
        const normalizedRoomQuery = normalizeRoomSearchQuery(paramRoom);
        const targetRoomCode = normalizedRoomQuery.canonicalRoomCode || paramRoom;
        const loaded = await loadRoomDetail(targetRoomCode, selectedShiftCode, undefined, 'none');
        if (!cancelled && !loaded && canonicalBuilding) {
          setStageError({
            kind: 'room-not-found',
            buildingCode: canonicalBuilding,
            roomCode: targetRoomCode,
          });
          setLevel('room');
        }
        if (!cancelled && canonicalBuilding) {
          void loadBuildingOverviewRooms(canonicalBuilding, selectedShiftCode);
        }
        return;
      }
      if (rawBuilding) {
        applyBuildingSelection(rawBuilding, false, true);
        return;
      }
      resetToCampusLevel(false);
    }

    void syncFromUrl();
    return () => {
      cancelled = true;
    };
  }, [
    applyBuildingSelection,
    buildings,
    isMapRoute,
    loadBuildingOverviewRooms,
    loadFloorMap,
    loadRoomDetail,
    pathname,
    resetToCampusLevel,
    roomJumpTarget,
    routeParams.buildingCode,
    routeParams.floorNumber,
    routeParams.roomCode,
    selectedShiftCode,
  ]);

  const handleFiltersChange = useCallback(
    (nextFilters: OutletFilterState) => {
      const currentFilters = filtersRef.current;
      if (level !== 'campus' && nextFilters.buildingCode !== currentFilters.buildingCode) {
        if (nextFilters.buildingCode === '') {
          resetToCampusLevel(true);
        } else {
          applyBuildingSelection(nextFilters.buildingCode, true, false);
        }
        return;
      }
      filtersRef.current = nextFilters;
      setFilters(nextFilters);
      setIsResultsCollapsed(false);
      setShowAllMatchingRooms(false);
      void refreshFilteredRooms(nextFilters, selectedShiftCode);
      if (nextFilters.buildingCode && level === 'campus') {
        setSelectedBuildingCode(nextFilters.buildingCode);
        const target = buildings.find((b) => b.code === nextFilters.buildingCode);
        const isViewOnly = Boolean(
          target
            ? (target.viewOnly ?? !target.powerLinkEnabled)
            : isContextualBuildingCode(nextFilters.buildingCode),
        );
        setContextualLandmark(
          isViewOnly ? buildContextualGuidance(nextFilters.buildingCode) : null,
        );
      } else if (!nextFilters.buildingCode && level === 'campus' && !contextualLandmark) {
        setSelectedBuildingCode(null);
      }
    },
    [
      applyBuildingSelection,
      buildContextualGuidance,
      buildings,
      contextualLandmark,
      level,
      refreshFilteredRooms,
      resetToCampusLevel,
      selectedShiftCode,
    ],
  );

  const handleShiftSelect = useCallback(
    (nextShiftCode: string) => {
      setSelectedShiftCode(nextShiftCode);
      void refreshFilteredRooms(filters, nextShiftCode);
      if (selectedBuildingCode && (level === 'building' || level === 'floor')) {
        void loadBuildingOverviewRooms(selectedBuildingCode, nextShiftCode);
      }
      if (selectedBuildingCode && selectedFloorNumber !== null && level === 'floor') {
        void loadFloorMap(selectedBuildingCode, selectedFloorNumber, nextShiftCode);
      }
      if (roomMap && level === 'room') {
        void loadRoomDetail(roomMap.room.code, nextShiftCode, selectedDeskId ?? undefined);
      }
    },
    [
      filters,
      level,
      loadBuildingOverviewRooms,
      loadFloorMap,
      loadRoomDetail,
      refreshFilteredRooms,
      roomMap,
      selectedBuildingCode,
      selectedDeskId,
      selectedFloorNumber,
    ],
  );

  const handleSearchSubmit = useCallback(
    async (rawQuery: string) => {
      const trimmedRaw = rawQuery.trim();
      if (roomMap && trimmedRaw) {
        const upperTrimmed = trimmedRaw.toUpperCase();
        const normalizedDirect = normalizeDeskCode(upperTrimmed);
        const roomPrefix = `${roomMap.room.code.toUpperCase()}-`;
        const strippedFromRoom = upperTrimmed.startsWith(roomPrefix)
          ? normalizeDeskCode(upperTrimmed.slice(roomPrefix.length))
          : null;
        const directDesk = roomMap.desks.find((d) => {
          const normDesk = normalizeDeskCode(d.deskCode);
          return (
            d.deskCode.toUpperCase() === upperTrimmed ||
            normDesk === normalizedDirect ||
            `${roomMap.room.code}-${d.deskCode}`.toUpperCase() === upperTrimmed ||
            (strippedFromRoom !== null && normDesk === strippedFromRoom)
          );
        });
        if (directDesk) {
          handleSelectDesk(directDesk.id);
          return;
        }
      }
      const normalized = normalizeRoomSearchQuery(rawQuery);
      const resolvedQueryBuilding = normalized.buildingCode
        ? resolveCanonicalBuildingCode(normalized.buildingCode, buildings)
        : null;
      const nextFilters: OutletFilterState = {
        ...filters,
        ...(resolvedQueryBuilding && resolvedQueryBuilding !== filters.buildingCode
          ? { buildingCode: resolvedQueryBuilding }
          : {}),
        searchQuery: normalized.canonicalRoomCode || trimmedRaw,
      };
      filtersRef.current = nextFilters;
      setFilters(nextFilters);
      setIsResultsCollapsed(false);
      setShowAllMatchingRooms(false);

      const searchPromise = refreshFilteredRooms(nextFilters, selectedShiftCode);
      const searchSeq = roomsSeqRef.current;
      const result = await searchPromise;
      if (searchSeq !== roomsSeqRef.current) {
        return;
      }
      const guidance = result?.contextualGuidance ?? null;

      if (result && result.rooms.length > 0) {
        const exactMatch =
          result.rooms.find(
            (r) =>
              r.code.toUpperCase() === normalized.canonicalRoomCode.toUpperCase(),
          ) ??
          (!guidance && result.rooms.length === 1 ? result.rooms[0] : undefined);

        if (exactMatch) {
          if (exactMatch.buildingCode && exactMatch.buildingCode !== nextFilters.buildingCode) {
            const syncedFilters: OutletFilterState = {
              ...nextFilters,
              buildingCode: exactMatch.buildingCode,
            };
            filtersRef.current = syncedFilters;
            setFilters(syncedFilters);
          }
          const detail = await loadRoomDetail(exactMatch.code, selectedShiftCode, undefined, 'push');
          if (detail && normalized.deskCode) {
            const targetDesk = detail.desks.find(
              (d) => normalizeDeskCode(d.deskCode) === normalizeDeskCode(normalized.deskCode!),
            );
            if (targetDesk) {
              handleSelectDesk(targetDesk.id);
            }
          }
          void loadBuildingOverviewRooms(exactMatch.buildingCode, selectedShiftCode);
          return;
        }
      }

      if (guidance) {
        applyBuildingSelection(guidance.buildingCode, true, false);
        setContextualLandmark(
          buildContextualGuidance(
            guidance.buildingCode,
            guidance.queriedCode || normalized.canonicalRoomCode,
            guidance.nearestActiveBuildingCode,
            guidance.distanceMeters,
          ),
        );
        return;
      }

      if (normalized.buildingCode) {
        applyBuildingSelection(normalized.buildingCode, true, false);
        if (normalized.isContextualBuilding) {
          setContextualLandmark(
            buildContextualGuidance(
              normalized.buildingCode,
              normalized.canonicalRoomCode,
            ),
          );
        }
      }
    },
    [
      applyBuildingSelection,
      buildContextualGuidance,
      buildings,
      filters,
      handleSelectDesk,
      loadBuildingOverviewRooms,
      loadRoomDetail,
      refreshFilteredRooms,
      roomMap,
      selectedShiftCode,
    ],
  );

  const handleSelectCounter = useCallback(
    (counterId: number) => {
      setPreferredCounterId(counterId);
      jumpToLending();
    },
    [jumpToLending, setPreferredCounterId],
  );

  const effectiveBuildingCode =
    level !== 'campus'
      ? (selectedBuildingCode ??
        roomMap?.room.buildingCode ??
        floorMap?.buildingCode ??
        (filters.buildingCode || null))
      : null;

  const handleClearFilters = useCallback(() => {
    setSearchInput('');
    const nextFilters: OutletFilterState = {
      ...INITIAL_FILTERS,
      buildingCode: effectiveBuildingCode ?? '',
    };
    filtersRef.current = nextFilters;
    setFilters(nextFilters);
    setContextualLandmark(null);
    if (level === 'campus') {
      setSelectedBuildingCode(null);
    }
    void refreshFilteredRooms(nextFilters, selectedShiftCode);
  }, [effectiveBuildingCode, level, refreshFilteredRooms, selectedShiftCode]);

  const handleViewModeChange = useCallback(
    (mode: SpatialViewMode, reason: SpatialRendererReason) => {
      setViewMode(mode);
      if (reason === 'user-selected') {
        writeStoredSpatialViewMode(mode);
      }
    },
    [],
  );

  const handleJumpToNearestActive = useCallback(
    (targetBuildingCode: string) => {
      handleSelectBuilding(targetBuildingCode);
    },
    [handleSelectBuilding],
  );

  const syncWorkspaceAfterDeskMutation = useCallback(
    async (options?: { readonly skipRoomMap?: boolean; readonly targetDeskId?: number | null }) => {
      const targetBuilding =
        selectedBuildingCode ?? roomMap?.room.buildingCode ?? (filters.buildingCode || null);
      const tasks: Promise<unknown>[] = [
        refreshBuildings(),
        refreshFilteredRooms(filters, selectedShiftCode),
      ];
      if (targetBuilding) {
        tasks.push(loadBuildingOverviewRooms(targetBuilding, selectedShiftCode));
      }
      if (level === 'floor' && targetBuilding && selectedFloorNumber !== null) {
        tasks.push(loadFloorMap(targetBuilding, selectedFloorNumber, selectedShiftCode));
      }
      if (!options?.skipRoomMap && roomMap && level === 'room') {
        const nextDeskId =
          options?.targetDeskId !== undefined ? options.targetDeskId : selectedDeskId;
        tasks.push(
          loadRoomDetail(roomMap.room.code, selectedShiftCode, nextDeskId ?? undefined),
        );
      }
      await Promise.allSettled(tasks);
    },
    [
      filters,
      level,
      loadBuildingOverviewRooms,
      loadFloorMap,
      loadRoomDetail,
      refreshBuildings,
      refreshFilteredRooms,
      roomMap,
      selectedBuildingCode,
      selectedDeskId,
      selectedFloorNumber,
      selectedShiftCode,
    ],
  );

  // Sync open room map, rooms list, and building counters when PinnedActiveBar triggers Leave Desk.
  useEffect(() => {
    if (deskMutationSeq === 0 || deskMutationSeq === lastHandledDeskMutationSeqRef.current) {
      return;
    }
    lastHandledDeskMutationSeqRef.current = deskMutationSeq;
    void syncWorkspaceAfterDeskMutation();
  }, [deskMutationSeq, syncWorkspaceAfterDeskMutation]);

  const handleCheckIn = useCallback(
    async (deskId: number, portCount: number) => {
      if (checkingInRef.current) {
        return;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return;
      }
      const signal = unmountAbortRef.current?.signal;
      checkingInRef.current = true;
      setIsCheckingIn(true);
      try {
        const session = await checkInDesk(
          deskId,
          {
            studentCode: identity.studentCode,
            portCount,
          },
          apiClient,
          signal,
        );
        if (signal?.aborted) {
          return;
        }
        setActiveDesk(session);
        setActiveDeskPortInfo({ deskId: session.deskId, count: portCount });
        setActionBanner(null);
        await syncWorkspaceAfterDeskMutation({ targetDeskId: deskId });
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) {
          return;
        }
        handleApiError(error, 'student');
        if (
          error instanceof ApiError &&
          (error.status === 409 ||
            error.code === 'NO_FREE_PORTS' ||
            error.code === 'ACTIVE_LIMIT_REACHED' ||
            error.code === 'INVALID_STATE_TRANSITION')
        ) {
          await Promise.allSettled([
            workspace.refreshStudentState(identity.studentCode, signal),
            syncWorkspaceAfterDeskMutation({ targetDeskId: deskId }),
          ]);
        }
      } finally {
        checkingInRef.current = false;
        if (!signal?.aborted) {
          setIsCheckingIn(false);
        }
      }
    },
    [
      apiClient,
      handleApiError,
      requireStudentIdentity,
      setActionBanner,
      setActiveDesk,
      syncWorkspaceAfterDeskMutation,
      workspace,
    ],
  );

  const handleSwitchDesk = useCallback(
    async (newDeskId: number, portCount: number) => {
      if (switchingDeskRef.current) {
        return;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return;
      }
      if (!activeDesk || activeDesk.status !== 'ACTIVE') {
        await handleCheckIn(newDeskId, portCount);
        return;
      }
      const oldDesk = activeDesk;
      const signal = unmountAbortRef.current?.signal;
      switchingDeskRef.current = true;
      setIsSwitchingDesk(true);
      try {
        await leaveDesk(
          oldDesk.deskId,
          { studentCode: identity.studentCode, sessionId: oldDesk.sessionId },
          apiClient,
          signal,
        );
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) {
          switchingDeskRef.current = false;
          return;
        }
        handleApiError(error, 'student');
        if (
          error instanceof ApiError &&
          (error.status === 409 || error.code === 'INVALID_STATE_TRANSITION')
        ) {
          await Promise.allSettled([
            workspace.refreshStudentState(identity.studentCode, signal),
            syncWorkspaceAfterDeskMutation({ targetDeskId: newDeskId }),
          ]);
        }
        switchingDeskRef.current = false;
        setIsSwitchingDesk(false);
        return;
      }

      try {
        const newSession = await checkInDesk(
          newDeskId,
          {
            studentCode: identity.studentCode,
            portCount,
          },
          apiClient,
          signal,
        );
        if (signal?.aborted) {
          return;
        }
        setActiveDesk(newSession);
        setActiveDeskPortInfo({ deskId: newSession.deskId, count: portCount });
        setActionBanner({
          kind: 'info',
          message: tRef.current.outletMap.switchDeskSuccess(
            oldDesk.deskCode,
            newSession.deskCode,
            newSession.roomCode,
          ),
        });
        await syncWorkspaceAfterDeskMutation({ targetDeskId: newDeskId });
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) {
          return;
        }
        setActiveDesk(null);
        setActiveDeskPortInfo(null);
        const banner = handleApiError(error, 'student');
        if (banner) {
          setActionBanner({
            ...banner,
            message: `${tRef.current.outletMap.switchDeskCheckInFailedAfterLeave(oldDesk.deskCode)} ${banner.message}`,
          });
        }
        await syncWorkspaceAfterDeskMutation({ targetDeskId: newDeskId });
      } finally {
        switchingDeskRef.current = false;
        if (!signal?.aborted) {
          setIsSwitchingDesk(false);
        }
      }
    },
    [
      activeDesk,
      apiClient,
      handleApiError,
      handleCheckIn,
      requireStudentIdentity,
      setActionBanner,
      setActiveDesk,
      syncWorkspaceAfterDeskMutation,
      workspace,
    ],
  );

  const handleLeaveFromInspector = useCallback(async () => {
    await handleLeaveActiveDesk();
  }, [handleLeaveActiveDesk]);

  const handleReportDesk = useCallback(
    async (deskId: number, reportedStatus: ReportableDeskStatus, note?: string) => {
      if (reportingRef.current) {
        return;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return;
      }
      const signal = unmountAbortRef.current?.signal;
      reportingRef.current = true;
      setIsReporting(true);
      setReportSuccess(false);
      try {
        const updatedDesk = await reportDesk(
          deskId,
          {
            studentCode: identity.studentCode,
            reportedStatus,
            note,
          },
          apiClient,
          signal,
        );
        if (signal?.aborted) {
          return;
        }
        setRoomMap((prev) => {
          if (!prev) {
            return prev;
          }
          return {
            ...prev,
            desks: prev.desks.map((d) => (d.id === updatedDesk.id ? updatedDesk : d)),
          };
        });
        setReportSuccess(true);
        setActionBanner(null);
        await syncWorkspaceAfterDeskMutation({ skipRoomMap: true });
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) {
          return;
        }
        handleApiError(error, 'student');
        if (
          error instanceof ApiError &&
          (error.status === 409 ||
            error.code === 'NO_FREE_PORTS' ||
            error.code === 'ACTIVE_LIMIT_REACHED' ||
            error.code === 'INVALID_STATE_TRANSITION')
        ) {
          await Promise.allSettled([
            workspace.refreshStudentState(identity.studentCode, signal),
            syncWorkspaceAfterDeskMutation({ targetDeskId: deskId }),
          ]);
        }
      } finally {
        reportingRef.current = false;
        if (!signal?.aborted) {
          setIsReporting(false);
        }
      }
    },
    [
      apiClient,
      handleApiError,
      requireStudentIdentity,
      setActionBanner,
      syncWorkspaceAfterDeskMutation,
      workspace,
    ],
  );

  const stageRooms = useMemo(() => {
    if (!selectedBuildingCode) {
      return [];
    }
    if (buildingRooms.length > 0 && buildingRooms[0]?.buildingCode === selectedBuildingCode) {
      return buildingRooms;
    }
    return rooms.filter((r) => r.buildingCode === selectedBuildingCode);
  }, [buildingRooms, rooms, selectedBuildingCode]);

  const matchingFilteredDesksCount = useMemo(
    () => enrichedDesks.filter((d) => d.matchesFilter !== false).length,
    [enrichedDesks],
  );

  const hasActiveDeskFilter =
    filters.onlyAvailable ||
    filters.minFreePorts !== undefined ||
    filters.outletType !== '';

  const filteredMatchingRooms = useMemo(() => {
    const base = hasActiveDeskFilter ? rooms.filter((r) => !r.viewOnly) : rooms;
    return [...base].sort((a, b) => {
      const freeDiff = (b.freePorts ?? 0) - (a.freePorts ?? 0);
      if (freeDiff !== 0) {
        return freeDiff;
      }
      return a.code.localeCompare(b.code);
    });
  }, [hasActiveDeskFilter, rooms]);

  const shouldShowMatchingRooms =
    hasLoadedRoomsOnce &&
    !roomsLoadError &&
    filteredMatchingRooms.length > 0 &&
    level !== 'room' &&
    ((level === 'campus' &&
      (filters.buildingCode !== '' || hasActiveDeskFilter || filters.searchQuery !== '')) ||
      (level !== 'campus' && (hasActiveDeskFilter || filters.searchQuery !== '')));

  const visibleMatchingRooms = showAllMatchingRooms
    ? filteredMatchingRooms
    : filteredMatchingRooms.slice(0, 6);

  const roomFreePortsCount = useMemo(() => {
    if (!roomMap) {
      return 0;
    }
    return (roomMap.desks ?? []).reduce(
      (sum, desk) => sum + (desk.status === 'AVAILABLE' ? desk.freePorts : 0),
      0,
    );
  }, [roomMap]);

  const isRoomOutOfOutlets =
    level === 'room' &&
    roomMap !== null &&
    !roomMap.viewOnly &&
    !roomMap.room.viewOnly &&
    (roomMap.desks ?? []).length > 0 &&
    roomFreePortsCount === 0;

  const isDeskFilterEmpty =
    level === 'room' &&
    roomMap !== null &&
    !roomMap.viewOnly &&
    !roomMap.room.viewOnly &&
    !isRoomOutOfOutlets &&
    matchingFilteredDesksCount === 0;

  const suggestedRooms = useMemo(() => {
    if (!roomMap) {
      return [];
    }
    if (roomMap.nearbyAvailableRooms.length > 0) {
      return roomMap.nearbyAvailableRooms;
    }
    return rooms
      .filter((r) => r.code !== roomMap.room.code && (r.freePorts ?? 0) > 0)
      .slice(0, 3);
  }, [roomMap, rooms]);

  const selectedRoomForStage = useMemo(
    () =>
      roomMap
        ? {
            ...roomMap.room,
            hasCamera: Boolean(roomMap.hasCamera ?? roomMap.room.hasCamera),
            viewOnly: roomMap.viewOnly ?? roomMap.room.viewOnly,
            contextualGuidance: roomMap.contextualGuidance ?? null,
            resolvedShiftCode: roomMap.resolvedShiftCode,
            previewNextShift: roomMap.previewNextShift,
          }
        : null,
    [roomMap],
  );

  const activeUserDeskId =
    activeDesk?.status === 'ACTIVE' ? activeDesk.deskId : null;

  const handleSearchSubmitProp = useCallback(
    (q: string) => {
      void handleSearchSubmit(q);
    },
    [handleSearchSubmit],
  );

  const handleSelectFloorFromStage = useCallback(
    (floorNum: number) => {
      const targetBuilding =
        selectedBuildingCode ??
        roomMap?.room.buildingCode ??
        (filters.buildingCode || activeBuildingCodes[0] || 'D9');
      void loadFloorMap(targetBuilding, floorNum, selectedShiftCode, 'push');
    },
    [
      activeBuildingCodes,
      filters.buildingCode,
      loadFloorMap,
      roomMap,
      selectedBuildingCode,
      selectedShiftCode,
    ],
  );

  const handleRetryFloorMap = useCallback(() => {
    if (selectedBuildingCode && selectedFloorNumber !== null) {
      void loadFloorMap(selectedBuildingCode, selectedFloorNumber, selectedShiftCode, 'none');
    }
  }, [loadFloorMap, selectedBuildingCode, selectedFloorNumber, selectedShiftCode]);

  const codeSuggestions = useMemo<readonly CodeAutocompleteItem[]>(() => {
    const seen = new Set<string>();
    const items: CodeAutocompleteItem[] = [];
    for (const r of rooms) {
      if (!seen.has(r.code)) {
        seen.add(r.code);
        const isViewOnlyRoom = Boolean(r.viewOnly);
        items.push({
          code: r.code,
          label: isViewOnlyRoom
            ? `${r.buildingCode} · ${pickLocalizedName(language, r)} (${t.spatial.contextualCard.viewOnlyBadge})`
            : `${r.buildingCode} · ${pickLocalizedName(language, r)} (${r.freePorts ?? 0}/${r.totalPorts ?? 0})`,
        });
      }
    }
    if (roomMap) {
      for (const desk of roomMap.desks) {
        if (!seen.has(desk.deskCode)) {
          seen.add(desk.deskCode);
          items.push({
            code: desk.deskCode,
            label: `${roomMap.room.code}-${desk.deskCode} · ${t.outletMap.deskStatuses[desk.status]}`,
          });
        }
      }
    }
    return items;
  }, [
    language,
    roomMap,
    rooms,
    t.outletMap.deskStatuses,
    t.spatial.contextualCard.viewOnlyBadge,
  ]);

  const isMapAuthenticated = auth.isProvided
    ? auth.status === 'authenticated' && auth.user !== null
    : true;

  const handleSelectRoomFromStage = useCallback(
    (code: string) => {
      void loadRoomDetail(code, selectedShiftCode, undefined, 'push');
    },
    [loadRoomDetail, selectedShiftCode],
  );

  const handleBackToFloor = useCallback(() => {
    const targetBuilding = selectedBuildingCode ?? roomMap?.room.buildingCode;
    const targetFloor = selectedFloorNumber ?? roomMap?.room.floorNumber;
    if (targetBuilding && targetFloor !== undefined && targetFloor !== null) {
      void loadFloorMap(targetBuilding, targetFloor, selectedShiftCode, 'push');
    }
  }, [loadFloorMap, roomMap, selectedBuildingCode, selectedFloorNumber, selectedShiftCode]);

  const handleBackToBuilding = useCallback(() => {
    roomDetailAbortRef.current?.abort();
    roomDetailSeqRef.current += 1;
    floorMapAbortRef.current?.abort();
    floorMapSeqRef.current += 1;
    setLevel('building');
    setStageError(null);
    setSelectedFloorNumber(null);
    setFloorMap(null);
    setFloorMapError(null);
    setRoomMap(null);
    handleSelectDesk(null);
    if (selectedBuildingCode) {
      const target = buildings.find((b) => b.code === selectedBuildingCode);
      const isViewOnly = Boolean(
        target
          ? (target.viewOnly ?? !target.powerLinkEnabled)
          : isContextualBuildingCode(selectedBuildingCode),
      );
      setContextualLandmark(isViewOnly ? buildContextualGuidance(selectedBuildingCode) : null);
      navigateMapUrl(`/map/${encodeURIComponent(selectedBuildingCode)}`);
      void loadBuildingOverviewRooms(selectedBuildingCode, selectedShiftCode);
    }
  }, [
    buildContextualGuidance,
    buildings,
    handleSelectDesk,
    loadBuildingOverviewRooms,
    navigateMapUrl,
    selectedBuildingCode,
    selectedShiftCode,
  ]);

  const handleRetryRoom = useCallback(() => {
    if (stageError?.roomCode) {
      void loadRoomDetail(stageError.roomCode, selectedShiftCode, undefined, 'none');
    } else if (roomMap?.room.code) {
      void loadRoomDetail(roomMap.room.code, selectedShiftCode, undefined, 'none');
    }
  }, [loadRoomDetail, roomMap, selectedShiftCode, stageError]);

  const handleToggleCollapseMobile = useCallback(() => {
    setIsCollapsedMobile((prev) => !prev);
  }, []);

  const handleToggleCamera = useCallback(() => {
    setIsCameraOpen((prev) => !prev);
  }, []);

  const handleCloseCamera = useCallback(() => {
    setIsCameraOpen(false);
  }, []);

  const handleVisionOverlaysUpdate = useCallback(
    (overlays: readonly RoomCameraOverlayItem[]) => {
      if (overlays.length === 0) {
        return;
      }
      roomDetailAbortRef.current?.abort();
      roomDetailSeqRef.current += 1;
      setRoomMap((prev) => {
        if (!prev) {
          return prev;
        }
        const byId = new Map<number, RoomCameraOverlayItem>();
        const byCode = new Map<string, RoomCameraOverlayItem>();
        for (const item of overlays) {
          byId.set(item.deskId, item);
          byCode.set(item.deskCode, item);
        }
        return {
          ...prev,
          desks: prev.desks.map((desk) => {
            const overlay = byId.get(desk.id) ?? byCode.get(desk.deskCode);
            if (!overlay) {
              return desk;
            }
            const nextFreePorts =
              overlay.provenance === 'CAMERA'
                ? overlay.effectiveStatus === 'IN_USE'
                  ? 0
                  : overlay.effectiveStatus === 'AVAILABLE' &&
                      desk.freePorts === 0 &&
                      desk.totalPorts > 0
                    ? desk.totalPorts
                    : desk.freePorts
                : desk.freePorts;
            return {
              ...desk,
              status: overlay.effectiveStatus,
              freePorts: nextFreePorts,
              provenance: overlay.provenance,
              visionStatus: overlay.visionStatus,
              visionObservedAt: overlay.observedAt,
              ...(overlay.advisoryFlag !== undefined
                ? { advisoryFlag: overlay.advisoryFlag }
                : {}),
            };
          }),
        };
      });
    },
    [],
  );

  const refreshFloorMapSilently = useCallback(
    async (buildingCode: string, floorNumber: number, shiftCodeValue: string) => {
      floorMapAbortRef.current?.abort();
      const controller = new AbortController();
      floorMapAbortRef.current = controller;
      const seq = ++floorMapSeqRef.current;

      try {
        const data = await getFloorMap(
          buildingCode,
          floorNumber,
          sanitizeShiftCode(shiftCodeValue),
          apiClient,
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          unmountAbortRef.current?.signal.aborted ||
          seq !== floorMapSeqRef.current ||
          levelRef.current !== 'floor' ||
          selectedBuildingCodeRef.current !== buildingCode ||
          selectedFloorNumberRef.current !== floorNumber
        ) {
          return;
        }
        setFloorMap(data);
        setFloorMapError(null);
      } catch {
        // Preserve existing floor map on transient background refresh failure.
      }
    },
    [apiClient],
  );

  const refreshRoomMapSilently = useCallback(
    async (roomCode: string, shiftCodeValue: string) => {
      roomDetailAbortRef.current?.abort();
      const controller = new AbortController();
      roomDetailAbortRef.current = controller;
      const seq = ++roomDetailSeqRef.current;

      try {
        const detail = await getRoomMap(
          roomCode,
          sanitizeShiftCode(shiftCodeValue),
          apiClient,
          controller.signal,
        );
        if (
          controller.signal.aborted ||
          unmountAbortRef.current?.signal.aborted ||
          seq !== roomDetailSeqRef.current ||
          levelRef.current !== 'room' ||
          roomMapRef.current?.room.code !== detail.room.code
        ) {
          return;
        }
        setRoomMap(detail);
        if (detail.resolvedShiftCode) {
          setResolvedShiftCode(detail.resolvedShiftCode);
        }
        if (detail.previewNextShift !== undefined) {
          setPreviewNextShift(detail.previewNextShift);
        }
      } catch {
        // Preserve existing room map on transient background refresh failure.
      }
    },
    [apiClient],
  );

  const refreshVisionWorkspaceState = useCallback(async () => {
    if (unmountAbortRef.current?.signal.aborted) {
      return;
    }
    const activeLevel = levelRef.current;
    const activeRoom = roomMapRef.current;
    const activeBuilding = selectedBuildingCodeRef.current;
    const activeFloor = selectedFloorNumberRef.current;
    const activeFilters = filtersRef.current;
    const activeShift = selectedShiftCodeRef.current;

    const tasks: Promise<unknown>[] = [
      refreshBuildings(),
      refreshFilteredRooms(activeFilters, activeShift, undefined, { background: true }),
    ];

    if (activeLevel === 'room' && activeRoom) {
      tasks.push(refreshRoomMapSilently(activeRoom.room.code, activeShift));
    } else if (activeLevel === 'floor' && activeBuilding && activeFloor !== null) {
      tasks.push(refreshFloorMapSilently(activeBuilding, activeFloor, activeShift));
    }

    const targetBuildingCode =
      activeBuilding ?? activeRoom?.room.buildingCode ?? (activeFilters.buildingCode || null);
    if (targetBuildingCode) {
      tasks.push(loadBuildingOverviewRooms(targetBuildingCode, activeShift));
    }

    await Promise.allSettled(tasks);
  }, [
    loadBuildingOverviewRooms,
    refreshBuildings,
    refreshFilteredRooms,
    refreshFloorMapSilently,
    refreshRoomMapSilently,
  ]);

  const activeVisionRoomCode = useMemo<string | null>(() => {
    if (level === 'room') {
      return selectedRoomForStage?.hasCamera === true ? selectedRoomForStage.code : null;
    }
    if (level === 'floor') {
      return (
        floorMap?.rooms.find((r) => r.room.hasCamera === true || r.hasCamera === true)?.room
          .code ?? null
      );
    }
    if (level === 'building') {
      return stageRooms.find((r) => r.hasCamera === true)?.code ?? null;
    }
    return null;
  }, [floorMap, level, selectedRoomForStage, stageRooms]);

  const handleWorkspaceVisionDeskUpdate = useCallback(
    (event: VisionDeskUpdateEvent) => {
      if (
        event.overlays &&
        event.overlays.length > 0 &&
        levelRef.current === 'room' &&
        roomMapRef.current?.room.code === event.roomCode
      ) {
        handleVisionOverlaysUpdate(event.overlays);
      }
      void refreshVisionWorkspaceState();
    },
    [handleVisionOverlaysUpdate, refreshVisionWorkspaceState],
  );

  const handlePanelVisionDeskUpdate = useCallback(() => {
    void refreshVisionWorkspaceState();
  }, [refreshVisionWorkspaceState]);

  const handleWorkspaceCameraStatusChange = useCallback(
    (event?: CameraStatusUpdateEvent) => {
      if (
        event &&
        event.enabled &&
        event.healthStatus !== 'OFFLINE' &&
        event.healthStatus !== 'DISABLED' &&
        event.overlays &&
        event.overlays.length > 0 &&
        levelRef.current === 'room' &&
        roomMapRef.current?.room.code === event.roomCode
      ) {
        handleVisionOverlaysUpdate(event.overlays);
      }
      void refreshVisionWorkspaceState();
    },
    [handleVisionOverlaysUpdate, refreshVisionWorkspaceState],
  );

  const handleVisionPollFallback = useCallback(() => {
    void refreshVisionWorkspaceState();
  }, [refreshVisionWorkspaceState]);

  const pendingCameraHandoffSyncRef = useRef<boolean>(false);

  const handleWorkspaceSseOpen = useCallback(() => {
    if (pendingCameraHandoffSyncRef.current) {
      pendingCameraHandoffSyncRef.current = false;
      void refreshVisionWorkspaceState();
    }
  }, [refreshVisionWorkspaceState]);

  useRoomVisionSse({
    roomCode: activeVisionRoomCode,
    enabled: isMapAuthenticated && activeVisionRoomCode !== null && !isCameraOpen,
    eventSourceFactory,
    onVisionDeskUpdate: handleWorkspaceVisionDeskUpdate,
    onCameraStatusUpdate: handleWorkspaceCameraStatusChange,
    onPollFallback: handleVisionPollFallback,
    onOpen: handleWorkspaceSseOpen,
  });

  const prevIsCameraOpenForSyncRef = useRef<boolean>(isCameraOpen);
  useEffect(() => {
    const wasOpen = prevIsCameraOpenForSyncRef.current;
    prevIsCameraOpenForSyncRef.current = isCameraOpen;
    if (wasOpen && !isCameraOpen && activeVisionRoomCode !== null) {
      pendingCameraHandoffSyncRef.current = true;
      void refreshVisionWorkspaceState();
    } else if (isCameraOpen) {
      pendingCameraHandoffSyncRef.current = false;
    }
  }, [activeVisionRoomCode, isCameraOpen, refreshVisionWorkspaceState]);

  useEffect(() => {
    if (isMapAuthenticated || activeVisionRoomCode === null || typeof window === 'undefined') {
      return undefined;
    }
    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void refreshVisionWorkspaceState();
      }
    }, VISION_POLL_FALLBACK_INTERVAL_MS);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeVisionRoomCode, isMapAuthenticated, refreshVisionWorkspaceState]);

  const handleCloseInspector = useCallback(() => {
    handleSelectDesk(null);
  }, [handleSelectDesk]);

  const handleJumpToLendingFromInspector = useCallback(() => {
    jumpToLending(roomMap?.room.buildingCode ?? (selectedBuildingCode || undefined));
  }, [jumpToLending, roomMap?.room.buildingCode, selectedBuildingCode]);

  const activeDeskPortCount =
    activeDesk?.status === 'ACTIVE' && activeDeskPortInfo?.deskId === activeDesk.deskId
      ? activeDeskPortInfo.count
      : 1;

  const isViewOnlyRoom = Boolean(
    level === 'room' && roomMap && (roomMap.viewOnly || roomMap.room.viewOnly),
  );
  const hasInspectorPanel = Boolean(selectedDesk || isViewOnlyRoom);

  const rawFloorGuidance = floorMap?.contextualGuidance ?? null;
  const canonicalFloorContextualGuidance = useMemo(() => {
    if (!rawFloorGuidance) {
      return null;
    }
    const nearest = findNearestPowerLinkBuilding(
      rawFloorGuidance.buildingCode,
      buildings,
    );
    if (!nearest) {
      return rawFloorGuidance;
    }
    return {
      ...rawFloorGuidance,
      nearestActiveBuildingCode: nearest.building.code,
      distanceMeters: nearest.distanceMeters,
    };
  }, [buildings, rawFloorGuidance]);

  const roomMapBuildingCode = roomMap?.room.buildingCode ?? null;
  const canonicalRoomNearest = useMemo(() => {
    if (!roomMapBuildingCode) {
      return null;
    }
    return findNearestPowerLinkBuilding(roomMapBuildingCode, buildings);
  }, [buildings, roomMapBuildingCode]);

  void legendSlot;

  return (
    <div className="pl-ws-outlet-workspace">
      <div className="pl-ws-top-strip">
        <ShiftStatusBar
          shiftsData={shiftsData}
          selectedShiftCode={selectedShiftCode}
          previewNextShift={previewNextShift}
          resolvedShiftCode={resolvedShiftCode}
          onSelectShift={handleShiftSelect}
          isLoading={isLoadingMap}
        />
        <OutletFilterBar
          filters={filters}
          scopedBuildingCode={effectiveBuildingCode}
          activeBuildings={activeBuildingCodes}
          viewOnlyBuildings={viewOnlyBuildingCodes}
          codeSuggestions={codeSuggestions}
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          onFiltersChange={handleFiltersChange}
          onSearchSubmit={handleSearchSubmitProp}
          onClearFilters={handleClearFilters}
        />
      </div>

      {roomsLoadError && (
        <div className="pl-alert" role="alert">
          <p className="pl-alert-body">{roomsLoadError}</p>
          <button
            type="button"
            className="pl-btn pl-btn-primary pl-ws-compact-btn"
            onClick={() => void refreshFilteredRooms(filters, selectedShiftCode)}
          >
            {t.common.retry}
          </button>
        </div>
      )}

      {hasActiveDeskFilter && excludedViewOnlyCount > 0 && (
        <p
          className="pl-ws-excluded-notice pl-tabular"
          role="status"
          data-testid="viewonly-excluded-notice"
        >
          {t.outletMap.viewOnlyExcludedNotice(excludedViewOnlyCount)}
        </p>
      )}

      {hasLoadedRoomsOnce && !roomsLoadError && rooms.length === 0 && !isLoadingMap && (
        <div className="pl-panel pl-ws-empty-state" role="status">
          <h3 className="pl-ws-empty-title">{t.outletMap.emptyRoomsTitle}</h3>
          <p className="pl-note">{t.outletMap.emptyRoomsBody}</p>
          <div className="pl-ws-empty-actions">
            <button type="button" className="pl-btn" onClick={handleClearFilters}>
              {t.common.clear}
            </button>
            <button
              type="button"
              className="pl-btn pl-btn-primary"
              onClick={() => jumpToLending(filters.buildingCode || undefined)}
            >
              <Icon name="pl-power-bank" size={16} />
              <span>{t.nav.tabLending}</span>
            </button>
          </div>
        </div>
      )}

      {shouldShowMatchingRooms && (
        <section
          className="pl-panel pl-ws-matching-rooms"
          data-testid="filtered-rooms-results"
          aria-label={t.outletMap.matchingRoomsHeading(filteredMatchingRooms.length)}
        >
          <div className="pl-ws-matching-rooms-head">
            <div className="pl-ws-matching-rooms-titles">
              <strong className="pl-ws-matching-rooms-count pl-tabular">
                {t.outletMap.matchingRoomsHeading(filteredMatchingRooms.length)}
              </strong>
              <span className="pl-note pl-ws-compact-note">
                {t.outletMap.matchingRoomsHint}
              </span>
            </div>
            <div className="pl-ws-matching-rooms-actions">
              {!isResultsCollapsed &&
                filteredMatchingRooms.length > 6 &&
                !showAllMatchingRooms && (
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    data-testid="filtered-rooms-show-all"
                    onClick={() => setShowAllMatchingRooms(true)}
                  >
                    {t.outletMap.matchingRoomsShowAll(filteredMatchingRooms.length)}
                  </button>
                )}
              <button
                type="button"
                className="pl-btn pl-ws-compact-btn"
                data-testid="filtered-rooms-toggle"
                aria-expanded={!isResultsCollapsed}
                onClick={() => setIsResultsCollapsed((prev) => !prev)}
              >
                <Icon
                  name="pl-chevron-down"
                  size={16}
                  className={`pl-ws-chevron ${isResultsCollapsed ? '' : 'is-open'}`.trim()}
                />
                <span>
                  {isResultsCollapsed
                    ? t.outletMap.matchingRoomsExpand
                    : t.outletMap.matchingRoomsCollapse}
                </span>
              </button>
            </div>
          </div>

          {!isResultsCollapsed && (
            <>
              <div className="pl-ws-matching-rooms-grid">
                {visibleMatchingRooms.map((room) => {
                  const freePorts = room.freePorts ?? 0;
                  const totalPorts = room.totalPorts ?? 0;
                  return (
                    <button
                      key={room.code}
                      type="button"
                      className="pl-ws-matching-room-card"
                      data-testid={`filtered-room-card-${room.code}`}
                      onClick={() => handleSelectRoomFromStage(room.code)}
                    >
                      <div className="pl-ws-matching-room-top">
                        <strong className="pl-mono pl-tabular">{room.code}</strong>
                        <span className="pl-ws-matching-room-badges">
                          <span className="pl-chip pl-tabular">
                            {t.outletMap.floorShort(room.floorNumber)}
                          </span>
                          <span
                            className={`pl-chip pl-tabular ${
                              freePorts > 0 ? 'pl-chip-up' : ''
                            }`.trim()}
                          >
                            {t.outletMap.roomFreePortsShort(freePorts, totalPorts)}
                          </span>
                        </span>
                      </div>
                      <span className="pl-ws-matching-room-name">
                        {pickLocalizedName(language, room)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      <div
        className={`pl-ws-outlet-grid ${
          hasInspectorPanel ? 'has-desk-selected has-inspector-open' : ''
        }`.trim()}
      >
        <div className="pl-ws-stage-column">
          <SpatialStage
            level={level}
            viewMode={viewMode}
            onViewModeChange={handleViewModeChange}
            buildings={buildings}
            selectedBuildingCode={selectedBuildingCode}
            onSelectBuilding={handleSelectBuilding}
            selectedFloorNumber={selectedFloorNumber}
            onSelectFloor={handleSelectFloorFromStage}
            buildingRooms={stageRooms}
            buildingCounters={buildingCounters}
            floorMapRooms={floorMap?.rooms ?? []}
            floorMapMeta={floorMap?.floorMeta ?? null}
            floorMapViewOnly={Boolean(floorMap?.viewOnly)}
            floorMapContextualGuidance={canonicalFloorContextualGuidance}
            floorMapError={floorMapError}
            onRetryFloorMap={handleRetryFloorMap}
            stageError={stageError}
            selectedRoom={selectedRoomForStage}
            desks={enrichedDesks}
            selectedDeskId={selectedDeskId}
            activeUserDeskId={activeUserDeskId}
            onSelectRoom={handleSelectRoomFromStage}
            onSelectDesk={handleSelectDesk}
            onSelectCounter={handleSelectCounter}
            onBackToCampus={handleBackToCampus}
            onBackToBuilding={handleBackToBuilding}
            onBackToFloor={handleBackToFloor}
            onRetryRoom={handleRetryRoom}
            onJumpToNearestActive={handleJumpToNearestActive}
            contextualLandmark={contextualLandmark}
            hasActiveDeskFilter={hasActiveDeskFilter}
            isInspectorOpen={hasInspectorPanel}
            isLoading={isLoadingMap}
            isCollapsedMobile={isCollapsedMobile}
            onToggleCollapseMobile={handleToggleCollapseMobile}
            isCameraOpen={isCameraOpen}
            onToggleCamera={handleToggleCamera}
          />

          {level === 'room' &&
            selectedRoomForStage?.hasCamera === true &&
            isCameraOpen && (
              <Suspense
                fallback={
                  <div className="pl-panel pl-ws-room-estimated-strip" role="status">
                    <span className="pl-note pl-ws-compact-note">{t.common.loading}</span>
                  </div>
                }
              >
                <LazyRoomCameraPanel
                  roomCode={selectedRoomForStage.code}
                  apiClient={apiClient}
                  isAuthenticated={isMapAuthenticated}
                  nowMs={nowMs}
                  eventSourceFactory={eventSourceFactory}
                  onClose={handleCloseCamera}
                  onOverlaysUpdate={handleVisionOverlaysUpdate}
                  onCameraStatusChange={handleWorkspaceCameraStatusChange}
                  onVisionDeskUpdate={handlePanelVisionDeskUpdate}
                  onPollFallback={handleVisionPollFallback}
                />
              </Suspense>
            )}

          {level === 'room' &&
            viewMode === '3d' &&
            roomMap?.room.isEstimated === true &&
            !roomMap.viewOnly &&
            !roomMap.room.viewOnly && (
            <div className="pl-panel pl-ws-room-estimated-strip" role="note">
              <span
                className="pl-bp-estimated-badge"
                data-testid="room-estimated-badge"
              >
                {t.outletMap.estimatedBadge}
              </span>
              <span className="pl-note pl-ws-compact-note">
                {t.outletMap.estimatedNote}
              </span>
            </div>
          )}

          {(isRoomOutOfOutlets || isDeskFilterEmpty) && roomMap && (
            <section
              className="pl-panel pl-ws-cross-sell-banner"
              role="status"
              aria-label={
                isRoomOutOfOutlets
                  ? t.outletMap.roomFullTitle(roomMap.room.code)
                  : t.outletMap.emptyDesksFilterBody
              }
            >
              <div className="pl-ws-cross-sell-head">
                <h3 className="pl-ws-subheading">
                  <Icon name="pl-alert" size={16} />
                  <span>
                    {isRoomOutOfOutlets
                      ? t.outletMap.roomFullTitle(roomMap.room.code)
                      : t.outletMap.emptyDesksFilterBody}
                  </span>
                </h3>
                <p className="pl-note pl-ws-compact-note">
                  {t.outletMap.roomFullCrossSellBody(roomMap.room.buildingCode)}
                </p>
              </div>

              {suggestedRooms.length > 0 && (
                <div className="pl-ws-nearby-chips">
                  {suggestedRooms.map((nearby) => (
                    <button
                      key={nearby.code}
                      type="button"
                      className="pl-btn pl-ws-compact-btn pl-tabular"
                      onClick={() => void loadRoomDetail(nearby.code, selectedShiftCode, undefined, 'push')}
                    >
                      <span>{nearby.code}</span>
                      <span className="pl-chip pl-chip-up">
                        {nearby.freePorts ?? 0}/{nearby.totalPorts ?? 0}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="pl-ws-empty-actions">
                {hasActiveDeskFilter && (
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    onClick={handleClearFilters}
                  >
                    {t.common.clear}
                  </button>
                )}
                <button
                  type="button"
                  className="pl-btn pl-btn-primary pl-ws-compact-btn"
                  onClick={() => jumpToLending(roomMap.room.buildingCode)}
                >
                  <Icon name="pl-power-bank" size={16} />
                  <span>{t.outletMap.roomFullBorrowPowerBankCta}</span>
                </button>
              </div>
            </section>
          )}

          {level === 'room' &&
            roomMap &&
            !isRoomOutOfOutlets &&
            !isDeskFilterEmpty &&
            roomMap.nearbyAvailableRooms.length > 0 && (
              <section
                className="pl-panel pl-ws-nearby-panel"
                aria-label={t.outletMap.nearbyRoomsTitle}
              >
              <div className="pl-ws-nearby-header">
                <h3 className="pl-ws-subheading">
                  <Icon name="pl-outlet" size={16} />
                  <span>{t.outletMap.nearbyRoomsTitle}</span>
                </h3>
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  onClick={() => jumpToLending(roomMap.room.buildingCode)}
                >
                  <Icon name="pl-power-bank" size={16} />
                  <span>{t.nav.tabLending}</span>
                </button>
              </div>
              <div className="pl-ws-nearby-chips">
                {roomMap.nearbyAvailableRooms.map((nearby) => (
                  <button
                    key={nearby.code}
                    type="button"
                    className="pl-btn pl-ws-compact-btn pl-tabular"
                    onClick={() =>
                      void loadRoomDetail(nearby.code, selectedShiftCode, undefined, 'push')
                    }
                  >
                    <span>{nearby.code}</span>
                    <span className="pl-chip pl-chip-up">
                      {nearby.freePorts ?? 0}/{nearby.totalPorts ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="pl-ws-inspector-column">
          <DeskInspectorDrawer
            desk={selectedDesk}
            roomCode={roomMap?.room.code ?? null}
            activeUserDeskId={activeUserDeskId}
            activeDesk={activeDesk}
            activeDeskPortCount={activeDeskPortCount}
            shiftsData={shiftsData}
            isAuthenticated={isMapAuthenticated}
            onClose={handleCloseInspector}
            onCheckIn={handleCheckIn}
            onSwitchDesk={handleSwitchDesk}
            onLeaveDesk={handleLeaveFromInspector}
            onReport={handleReportDesk}
            onJumpToLending={handleJumpToLendingFromInspector}
            isCheckingIn={isCheckingIn}
            isSwitchingDesk={isSwitchingDesk}
            isLeaving={isLeavingDesk}
            isReporting={isReporting}
            reportSuccess={reportSuccess}
            rateLimitRemainingSeconds={rateLimitRemainingSeconds}
            viewOnlyRoom={
              roomMap && (roomMap.viewOnly || roomMap.room.viewOnly)
                ? roomMap.room
                : null
            }
            nearestActiveBuildingCode={
              canonicalRoomNearest?.building.code ??
              roomMap?.contextualGuidance?.nearestActiveBuildingCode ??
              buildings.find((b) => b.code === roomMap?.room.buildingCode)
                ?.nearestActiveBuildingCode ??
              'D9'
            }
            nearestActiveDistanceMeters={
              canonicalRoomNearest?.distanceMeters ??
              roomMap?.contextualGuidance?.distanceMeters ??
              buildings.find((b) => b.code === roomMap?.room.buildingCode)
                ?.nearestActiveDistanceMeters
            }
            onJumpToNearestPowerLink={handleJumpToNearestActive}
          />
        </div>
      </div>
    </div>
  );
}
