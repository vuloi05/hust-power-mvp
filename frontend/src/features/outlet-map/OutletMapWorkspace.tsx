import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  checkInDesk,
  getBuildings,
  getCurrentShifts,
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
  CurrentShiftsResponse,
  OutletType,
  ReportableDeskStatus,
  RoomMapDetail,
  RoomSummary,
  ShiftCode,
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
  normalizeRoomSearchQuery,
  type CampusBuildingItem,
  type CampusLandmarkGuidance,
  type CounterFloorItem,
  type DeskItem,
  type SpatialLevel,
  type SpatialRendererReason,
  type SpatialViewMode,
} from '../spatial';
import type { WorkspaceController } from '../workspace';
import { DeskInspectorDrawer } from './DeskInspectorDrawer';
import { OutletFilterBar, type OutletFilterState } from './OutletFilterBar';
import { ShiftStatusBar } from './ShiftStatusBar';

export interface OutletMapWorkspaceProps {
  readonly workspace: WorkspaceController;
  readonly legendSlot?: React.ReactNode;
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

export function OutletMapWorkspace({
  workspace,
  legendSlot,
}: OutletMapWorkspaceProps) {
  const { language, t } = useI18n();
  const { nowMs } = useClock();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const routeParams = useParams<{ buildingCode?: string; roomCode?: string }>();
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
  const [buildingRooms, setBuildingRooms] = useState<readonly RoomSummary[]>([]);
  const [roomMap, setRoomMap] = useState<RoomMapDetail | null>(null);

  const [filters, setFilters] = useState<OutletFilterState>(INITIAL_FILTERS);
  const [searchInput, setSearchInput] = useState<string>('');
  const [selectedBuildingCode, setSelectedBuildingCode] = useState<string | null>(null);
  const [selectedFloorNumber, setSelectedFloorNumber] = useState<number | null>(null);
  const [selectedDeskId, setSelectedDeskId] = useState<number | null>(null);
  const [contextualLandmark, setContextualLandmark] =
    useState<CampusLandmarkGuidance | null>(null);

  const [isLoadingMap, setIsLoadingMap] = useState<boolean>(false);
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
  const buildingRoomsAbortRef = useRef<AbortController | null>(null);
  const buildingRoomsSeqRef = useRef<number>(0);
  const roomsRef = useRef<readonly RoomSummary[]>([]);
  const filtersRef = useRef(filters);
  const selectedShiftCodeRef = useRef(selectedShiftCode);
  const levelRef = useRef(level);
  const selectedBuildingCodeRef = useRef(selectedBuildingCode);
  const roomMapRef = useRef(roomMap);
  const selectedDeskIdRef = useRef(selectedDeskId);
  const lastSyncedMapPathRef = useRef<string | null>(
    isMapRoute && !routeParams.buildingCode && !routeParams.roomCode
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
    roomMapRef.current = roomMap;
    selectedDeskIdRef.current = selectedDeskId;
  }, [
    filters,
    level,
    roomMap,
    selectedBuildingCode,
    selectedDeskId,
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
        floors: layoutSpec.floors,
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

  const loadRoomDetail = useCallback(
    async (
      roomCode: string,
      shiftOverride?: string,
      targetDeskId?: number,
      syncUrlMode: 'none' | 'push' | 'replace' = 'none',
    ) => {
      roomDetailAbortRef.current?.abort();
      const controller = new AbortController();
      roomDetailAbortRef.current = controller;
      const seq = ++roomDetailSeqRef.current;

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
          return;
        }
        setRoomMap(detail);
        setSelectedBuildingCode(detail.room.buildingCode);
        setSelectedFloorNumber(detail.room.floorNumber);
        setLevel('room');
        setContextualLandmark(null);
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
      } catch (error) {
        if (!isAbortError(error) && !controller.signal.aborted && seq === roomDetailSeqRef.current) {
          handleApiError(error, 'public');
        }
      } finally {
        if (seq === roomDetailSeqRef.current) {
          setIsLoadingMap(false);
        }
      }
    },
    [apiClient, handleApiError, navigateMapUrl, selectedShiftCode],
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
          setResolvedShiftCode(roomsRes.value.resolvedShiftCode);
          setPreviewNextShift(roomsRes.value.previewNextShift);
          setRoomsLoadError(null);
        } else if (!isAbortError(roomsRes.reason)) {
          const banner = handleApiError(roomsRes.reason, 'public');
          setRoomsLoadError(banner?.message ?? tRef.current.problemCodes.NETWORK_ERROR);
        }
        setIsLoadingMap(false);
      }
    }

    void loadInitial();
    return () => controller.abort();
  }, [apiClient, clearShiftRetryTimer, handleApiError, scheduleShiftRefreshRetry]);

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
    ) => {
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

      setIsLoadingMap(true);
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
        setResolvedShiftCode(result.resolvedShiftCode);
        setPreviewNextShift(result.previewNextShift);
        setRoomsLoadError(null);
        return result;
      } catch (error) {
        if (!isAbortError(error) && !controller.signal.aborted && seq === roomsSeqRef.current) {
          const banner = handleApiError(error, 'public');
          setRoomsLoadError(banner?.message ?? tRef.current.problemCodes.NETWORK_ERROR);
        }
        return null;
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
        if (seq === roomsSeqRef.current) {
          setIsLoadingMap(false);
        }
      }
    },
    [apiClient, handleApiError],
  );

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
        const firstFloor = result.rooms[0]?.floorNumber ?? 1;
        setSelectedFloorNumber((prev) => prev ?? firstFloor);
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
  const loadRoomDetailRef = useRef(loadRoomDetail);

  useEffect(() => {
    loadBuildingOverviewRoomsRef.current = loadBuildingOverviewRooms;
    loadRoomDetailRef.current = loadRoomDetail;
  }, [loadBuildingOverviewRooms, loadRoomDetail]);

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
        (activeLevel === 'building' || selectedBuildingCodeRef.current !== null)
      ) {
        syncTasks.push(
          loadBuildingOverviewRoomsRef.current(activeBuildingCode, activeShiftCode),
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
        explicitNearestCode ?? nearest?.building.code ?? 'D9';
      const distanceMeters =
        explicitDistanceMeters ?? nearest?.distanceMeters ?? 120;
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

      if (clearSearch) {
        setSearchInput('');
      }

      const target = buildings.find((b) => b.code === buildingCode);
      setSelectedBuildingCode(buildingCode);
      handleSelectDesk(null);

      if (syncUrl) {
        navigateMapUrl(`/map/${encodeURIComponent(buildingCode)}`);
      }

      if ((target && !target.powerLinkEnabled) || (isContextualBuildingCode(buildingCode) && !target)) {
        buildingRoomsAbortRef.current?.abort();
        buildingRoomsSeqRef.current += 1;
        setLevel('campus');
        setRoomMap(null);
        setContextualLandmark(buildContextualGuidance(buildingCode));
        if (clearSearch && filters.searchQuery) {
          const nextFilters: OutletFilterState = {
            ...filters,
            searchQuery: '',
          };
          setFilters(nextFilters);
          void refreshFilteredRooms(nextFilters, selectedShiftCode);
        }
        return;
      }

      setContextualLandmark(null);
      setLevel('building');
      setSelectedFloorNumber(null);
      setRoomMap(null);
      const nextFilters: OutletFilterState = {
        ...filters,
        buildingCode,
        ...(clearSearch ? { searchQuery: '' } : {}),
      };
      setFilters(nextFilters);
      void refreshFilteredRooms(nextFilters, selectedShiftCode);
      void loadBuildingOverviewRooms(buildingCode, selectedShiftCode);
    },
    [
      buildContextualGuidance,
      buildings,
      filters,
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
      buildingRoomsAbortRef.current?.abort();
      buildingRoomsSeqRef.current += 1;
      setLevel('campus');
      setRoomMap(null);
      setContextualLandmark(null);
      setSelectedBuildingCode(null);
      handleSelectDesk(null);

      if (
        filters.buildingCode !== '' ||
        filters.searchQuery !== '' ||
        searchInput !== ''
      ) {
        setSearchInput('');
        const nextFilters: OutletFilterState = {
          ...filters,
          buildingCode: '',
          searchQuery: '',
        };
        setFilters(nextFilters);
        void refreshFilteredRooms(nextFilters, selectedShiftCode);
      }

      if (syncUrl) {
        navigateMapUrl('/map');
      }
    },
    [
      filters,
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

  // Sync URL (/map, /map/:buildingCode, /map/:buildingCode/:roomCode) on F5 reload or Back/Forward popstate.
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

    const paramBuilding = routeParams.buildingCode;
    const paramRoom = routeParams.roomCode;

    let cancelled = false;
    async function syncFromUrl() {
      await Promise.resolve();
      if (cancelled) {
        return;
      }
      // Record synced path only after surviving StrictMode/microtask cancellation so aborted runs never suppress the active sync.
      lastSyncedMapPathRef.current = pathname;
      if (paramRoom) {
        await loadRoomDetail(paramRoom, selectedShiftCode, undefined, 'none');
        if (!cancelled && paramBuilding) {
          void loadBuildingOverviewRooms(paramBuilding, selectedShiftCode);
        }
        return;
      }
      if (paramBuilding) {
        applyBuildingSelection(paramBuilding, false, true);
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
    isMapRoute,
    loadBuildingOverviewRooms,
    loadRoomDetail,
    pathname,
    resetToCampusLevel,
    roomJumpTarget,
    routeParams.buildingCode,
    routeParams.roomCode,
    selectedShiftCode,
  ]);

  const handleFiltersChange = useCallback(
    (nextFilters: OutletFilterState) => {
      setFilters(nextFilters);
      void refreshFilteredRooms(nextFilters, selectedShiftCode);
      if (nextFilters.buildingCode && level === 'campus') {
        setSelectedBuildingCode(nextFilters.buildingCode);
        setContextualLandmark(null);
      }
    },
    [level, refreshFilteredRooms, selectedShiftCode],
  );

  const handleShiftSelect = useCallback(
    (nextShiftCode: string) => {
      setSelectedShiftCode(nextShiftCode);
      void refreshFilteredRooms(filters, nextShiftCode);
      if (selectedBuildingCode && level === 'building') {
        void loadBuildingOverviewRooms(selectedBuildingCode, nextShiftCode);
      }
      if (roomMap && level === 'room') {
        void loadRoomDetail(roomMap.room.code, nextShiftCode, selectedDeskId ?? undefined);
      }
    },
    [
      filters,
      level,
      loadBuildingOverviewRooms,
      loadRoomDetail,
      refreshFilteredRooms,
      roomMap,
      selectedBuildingCode,
      selectedDeskId,
    ],
  );

  const handleSearchSubmit = useCallback(
    async (rawQuery: string) => {
      const normalized = normalizeRoomSearchQuery(rawQuery);
      const nextFilters: OutletFilterState = {
        ...filters,
        searchQuery: normalized.canonicalRoomCode || rawQuery.trim(),
      };
      setFilters(nextFilters);

      const searchPromise = refreshFilteredRooms(nextFilters, selectedShiftCode);
      const searchSeq = roomsSeqRef.current;
      const result = await searchPromise;
      if (searchSeq !== roomsSeqRef.current) {
        return;
      }
      const guidance = result?.contextualGuidance ?? null;

      if (guidance) {
        roomDetailAbortRef.current?.abort();
        roomDetailSeqRef.current += 1;
        buildingRoomsAbortRef.current?.abort();
        buildingRoomsSeqRef.current += 1;
        setLevel('campus');
        setRoomMap(null);
        setSelectedBuildingCode(guidance.buildingCode);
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

      if (normalized.isContextualBuilding && normalized.buildingCode) {
        roomDetailAbortRef.current?.abort();
        roomDetailSeqRef.current += 1;
        buildingRoomsAbortRef.current?.abort();
        buildingRoomsSeqRef.current += 1;
        setLevel('campus');
        setRoomMap(null);
        setSelectedBuildingCode(normalized.buildingCode);
        setContextualLandmark(
          buildContextualGuidance(
            normalized.buildingCode,
            normalized.canonicalRoomCode,
          ),
        );
        return;
      }

      if (result && result.rooms.length > 0) {
        const exactMatch =
          result.rooms.find(
            (r) =>
              r.code.toUpperCase() === normalized.canonicalRoomCode.toUpperCase(),
          ) ?? (result.rooms.length === 1 ? result.rooms[0] : undefined);

        if (exactMatch) {
          await loadRoomDetail(exactMatch.code, selectedShiftCode, undefined, 'push');
          void loadBuildingOverviewRooms(exactMatch.buildingCode, selectedShiftCode);
          return;
        }
      }

      if (normalized.buildingCode && !normalized.isContextualBuilding) {
        setSelectedBuildingCode(normalized.buildingCode);
        setContextualLandmark(null);
        setLevel('building');
        void loadBuildingOverviewRooms(normalized.buildingCode, selectedShiftCode);
      }
    },
    [
      buildContextualGuidance,
      filters,
      loadBuildingOverviewRooms,
      loadRoomDetail,
      refreshFilteredRooms,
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

  const handleClearFilters = useCallback(() => {
    setSearchInput('');
    setFilters(INITIAL_FILTERS);
    setContextualLandmark(null);
    void refreshFilteredRooms(INITIAL_FILTERS, selectedShiftCode);
  }, [refreshFilteredRooms, selectedShiftCode]);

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
      loadRoomDetail,
      refreshBuildings,
      refreshFilteredRooms,
      roomMap,
      selectedBuildingCode,
      selectedDeskId,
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
        void syncWorkspaceAfterDeskMutation({ skipRoomMap: true });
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

  const roomFreePortsCount = useMemo(() => {
    if (!roomMap) {
      return 0;
    }
    return roomMap.desks.reduce(
      (sum, desk) => sum + (desk.status === 'AVAILABLE' ? desk.freePorts : 0),
      0,
    );
  }, [roomMap]);

  const isRoomOutOfOutlets =
    level === 'room' &&
    roomMap !== null &&
    roomMap.desks.length > 0 &&
    roomFreePortsCount === 0;

  const isDeskFilterEmpty =
    level === 'room' &&
    roomMap !== null &&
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

  const handleSelectRoomFromStage = useCallback(
    (code: string) => {
      void loadRoomDetail(code, selectedShiftCode, undefined, 'push');
    },
    [loadRoomDetail, selectedShiftCode],
  );

  const handleBackToBuilding = useCallback(() => {
    roomDetailAbortRef.current?.abort();
    roomDetailSeqRef.current += 1;
    setLevel('building');
    setRoomMap(null);
    handleSelectDesk(null);
    if (selectedBuildingCode) {
      navigateMapUrl(`/map/${encodeURIComponent(selectedBuildingCode)}`);
      void loadBuildingOverviewRooms(selectedBuildingCode, selectedShiftCode);
    }
  }, [
    handleSelectDesk,
    loadBuildingOverviewRooms,
    navigateMapUrl,
    selectedBuildingCode,
    selectedShiftCode,
  ]);

  const handleToggleCollapseMobile = useCallback(() => {
    setIsCollapsedMobile((prev) => !prev);
  }, []);

  const handleCloseInspector = useCallback(() => {
    handleSelectDesk(null);
  }, [handleSelectDesk]);

  const handleJumpToLendingFromInspector = useCallback(() => {
    jumpToLending(roomMap?.room.buildingCode ?? (selectedBuildingCode || undefined));
  }, [jumpToLending, roomMap?.room.buildingCode, selectedBuildingCode]);

  const activeRoomCode = roomMap?.room.code ?? null;
  const renderedRoomItems = useMemo(
    () =>
      rooms.map((room) => {
        const isSelected = activeRoomCode === room.code;
        const freePorts = room.freePorts ?? 0;
        const totalPorts = room.totalPorts ?? 0;
        return (
          <li key={room.code}>
            <button
              type="button"
              className={`pl-ws-room-card ${isSelected ? 'is-selected' : ''}`}
              onClick={() => {
                void loadRoomDetail(room.code, selectedShiftCode, undefined, 'push');
                void loadBuildingOverviewRooms(room.buildingCode, selectedShiftCode);
              }}
            >
              <div className="pl-ws-room-card-top">
                <strong className="pl-tabular">{room.code}</strong>
                <span
                  className={`pl-chip pl-tabular ${
                    freePorts > 0 ? 'pl-chip-up' : 'pl-chip-down'
                  }`}
                >
                  {freePorts}/{totalPorts} {t.common.portsUnit}
                </span>
              </div>
              <span className="pl-ws-room-name">
                {pickLocalizedName(language, room)}
              </span>
              <div className="pl-ws-room-meta pl-tabular">
                <span>{t.outletMap.roomCapacityMeta(room.capacitySeats, freePorts, totalPorts)}</span>
                <span>{t.outletMap.noiseLevels[room.noiseLevel]}</span>
                {room.hasNearWindow && (
                  <span className="pl-chip">{t.outletMap.nearWindowBadge}</span>
                )}
              </div>
            </button>
          </li>
        );
      }),
    [
      activeRoomCode,
      language,
      loadBuildingOverviewRooms,
      loadRoomDetail,
      rooms,
      selectedShiftCode,
      t.common.portsUnit,
      t.outletMap,
    ],
  );

  const activeDeskPortCount =
    activeDesk?.status === 'ACTIVE' && activeDeskPortInfo?.deskId === activeDesk.deskId
      ? activeDeskPortInfo.count
      : 1;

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
          activeBuildings={activeBuildingCodes}
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          onFiltersChange={handleFiltersChange}
          onSearchSubmit={handleSearchSubmitProp}
          onClearFilters={handleClearFilters}
        />
      </div>

      <div className={`pl-ws-outlet-grid ${selectedDesk ? 'has-desk-selected' : ''}`.trim()}>
        <aside className="pl-panel pl-ws-rooms-rail" aria-label={t.outletMap.roomsHeading(rooms.length)}>
          <div className="pl-panel-header">
            <h2 className="pl-panel-title">
              <Icon name="pl-building" size={20} />
              <span>{t.outletMap.roomsHeading(rooms.length)}</span>
            </h2>
          </div>

          {roomsLoadError ? (
            <div className="pl-alert" role="alert">
              <p className="pl-alert-body">{roomsLoadError}</p>
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                onClick={() => void refreshFilteredRooms(filters, selectedShiftCode)}
              >
                {t.common.retry}
              </button>
            </div>
          ) : rooms.length === 0 ? (
            <div className="pl-ws-empty-state">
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
          ) : (
            <ul className="pl-ws-room-list">
              {renderedRoomItems}
            </ul>
          )}
        </aside>

        <div className="pl-ws-stage-column">
          <SpatialStage
            level={level}
            viewMode={viewMode}
            onViewModeChange={handleViewModeChange}
            buildings={buildings}
            selectedBuildingCode={selectedBuildingCode}
            onSelectBuilding={handleSelectBuilding}
            selectedFloorNumber={selectedFloorNumber}
            onSelectFloor={setSelectedFloorNumber}
            buildingRooms={stageRooms}
            buildingCounters={buildingCounters}
            selectedRoom={selectedRoomForStage}
            desks={enrichedDesks}
            selectedDeskId={selectedDeskId}
            activeUserDeskId={activeUserDeskId}
            onSelectRoom={handleSelectRoomFromStage}
            onSelectDesk={handleSelectDesk}
            onSelectCounter={handleSelectCounter}
            onBackToCampus={handleBackToCampus}
            onBackToBuilding={handleBackToBuilding}
            onJumpToNearestActive={handleJumpToNearestActive}
            contextualLandmark={contextualLandmark}
            hasActiveDeskFilter={hasActiveDeskFilter}
            isInspectorOpen={selectedDesk !== null}
            isLoading={isLoadingMap}
            isCollapsedMobile={isCollapsedMobile}
            onToggleCollapseMobile={handleToggleCollapseMobile}
          />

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
          />
          {legendSlot}
        </div>
      </div>
    </div>
  );
}
