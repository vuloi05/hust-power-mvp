import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Icon } from '../../components/Icon/Icon';
import { StatusMarker, type LegendStatus } from '../../components/Icon/StatusMarker';
import { ErrorBoundary } from '../../components/Layout/ErrorBoundary';
import { pickLocalizedName, useI18n } from '../../i18n';
import type { RoomMapDetail } from '../../api/types';
import { MapLegend4Channel } from '../onboarding/MapLegend4Channel';
import type { CameraControlSignal } from './SpatialCanvas3D';
import { DataSourceNote } from './DataSourceNote';
import { SpatialFallback2D3D } from './SpatialFallback2D3D';
import type {
  RoomLandmarkLabels,
  SpatialLevel,
  SpatialRendererReason,
  SpatialStageProps,
  SpatialViewMode,
} from './contracts';
import { findNearestPowerLinkBuilding } from './hustCampusLayout';
import { getSpatialCopy, resolveBuildingZoneLabel } from './spatialI18n';
import './spatialStage.css';
import { probeWebGLSupport, type WebGLProbeResult } from './webglSupport';

const LazySpatialCanvas3D = lazy(() => import('./SpatialCanvas3D'));

const MIN_ISO_ZOOM = 0.72;
const MAX_ISO_ZOOM = 1.6;
const ISO_ZOOM_STEP = 0.16;

function readMediaReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function resolveSideRoomStatus(detail: RoomMapDetail, floorViewOnly: boolean): LegendStatus {
  if (detail.viewOnly || detail.room.viewOnly || floorViewOnly) {
    return 'no-outlet';
  }
  const totalPorts = detail.desks.reduce((sum, desk) => sum + desk.totalPorts, 0);
  const freePorts = detail.desks.reduce((sum, desk) => sum + desk.freePorts, 0);
  if (totalPorts <= 0) {
    return 'no-outlet';
  }
  if (freePorts > 0) {
    return 'outlet-available';
  }
  const hasOperational = detail.desks.some((desk) => desk.hasOutlet && desk.status !== 'MAINTENANCE');
  return hasOperational ? 'outlet-in-use' : 'maintenance';
}

export const SpatialStage = memo(function SpatialStage({
  level,
  viewMode,
  onViewModeChange,
  buildings,
  selectedBuildingCode,
  onSelectBuilding,
  selectedFloorNumber,
  onSelectFloor,
  buildingRooms,
  buildingCounters,
  floorMapRooms = [],
  floorMapMeta = null,
  floorMapViewOnly = false,
  floorMapContextualGuidance = null,
  floorMapError = null,
  onRetryFloorMap,
  stageError = null,
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectRoom,
  onSelectDesk,
  onSelectCounter,
  onBackToCampus,
  onBackToBuilding,
  onBackToFloor,
  onRetryRoom,
  onJumpToNearestActive,
  contextualLandmark,
  hasActiveDeskFilter = false,
  isInspectorOpen = false,
  isLoading = false,
  isCollapsedMobile = false,
  onToggleCollapseMobile,
  isCameraOpen = false,
  onToggleCamera,
  focusStageSeq = 0,
  className,
}: SpatialStageProps) {
  const { language, t } = useI18n();
  const extraCopy = useMemo(() => getSpatialCopy(language), [language]);
  const roomLandmarkLabels = useMemo<RoomLandmarkLabels>(
    () => ({
      podiumBoard: extraCopy.level3.podiumBoardLabel,
      librarianZone: extraCopy.level3.librarianZoneLabel,
      entranceDoor: extraCopy.level3.entranceDoorLabel,
      corridorPowerWall: extraCopy.level3.corridorPowerWallLabel,
      windowWall: extraCopy.level3.windowWallLandmarkLabel,
    }),
    [
      extraCopy.level3.corridorPowerWallLabel,
      extraCopy.level3.entranceDoorLabel,
      extraCopy.level3.librarianZoneLabel,
      extraCopy.level3.podiumBoardLabel,
      extraCopy.level3.windowWallLandmarkLabel,
    ],
  );
  const matchedDesksCount = useMemo(
    () => desks.filter((desk) => desk.matchesFilter !== false).length,
    [desks],
  );
  const motionReduced = useReducedMotion() ?? false;
  const [mediaReduced, setMediaReduced] = useState<boolean>(() => readMediaReducedMotion());
  const stageRef = useRef<HTMLElement | null>(null);
  const stageOwnedFocusRef = useRef(false);
  const prevLevelRef = useRef<SpatialLevel>(level);
  const prevFocusStageSeqRef = useRef<number>(focusStageSeq);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent): void => {
      setMediaReduced(event.matches);
    };
    mql.addEventListener?.('change', handleChange);
    return () => {
      mql.removeEventListener?.('change', handleChange);
    };
  }, []);

  const reducedMotion = motionReduced || mediaReduced;

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const stageEl = stageRef.current;
    const activeEl = document.activeElement;
    if (stageEl && activeEl instanceof Node && stageEl.contains(activeEl)) {
      stageOwnedFocusRef.current = true;
    }
    const handleFocusIn = (event: FocusEvent): void => {
      const currentStage = stageRef.current;
      const target = event.target;
      if (!currentStage || !(target instanceof Node)) {
        return;
      }
      if (currentStage.contains(target)) {
        stageOwnedFocusRef.current = true;
      } else if (
        target !== document &&
        target !== document.body &&
        target !== document.documentElement
      ) {
        stageOwnedFocusRef.current = false;
      }
    };
    document.addEventListener('focusin', handleFocusIn, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
    };
  }, []);

  useEffect(() => {
    const prevLevel = prevLevelRef.current;
    const focusRequested = focusStageSeq !== prevFocusStageSeqRef.current;
    prevLevelRef.current = level;
    prevFocusStageSeqRef.current = focusStageSeq;
    if (
      (!focusRequested && prevLevel === level) ||
      isInspectorOpen ||
      typeof document === 'undefined'
    ) {
      return;
    }
    const stageEl = stageRef.current;
    if (!stageEl) {
      return;
    }
    if (focusRequested) {
      stageOwnedFocusRef.current = true;
    } else if (!stageOwnedFocusRef.current) {
      return;
    }
    const activeEl = document.activeElement;
    if (
      !focusRequested &&
      activeEl instanceof Node &&
      activeEl !== document.body &&
      activeEl !== document.documentElement &&
      stageEl.contains(activeEl)
    ) {
      return;
    }
    const crumbButtons = stageEl.querySelectorAll<HTMLButtonElement>('.pl-spatial-crumb-btn');
    const preferredCrumb =
      crumbButtons.length > 0 ? crumbButtons[crumbButtons.length - 1] : null;
    if (preferredCrumb) {
      preferredCrumb.focus({ preventScroll: true });
    } else {
      stageEl.focus({ preventScroll: true });
    }
  }, [focusStageSeq, isInspectorOpen, level]);

  useEffect(() => {
    if (typeof window === 'undefined' || level === 'campus' || isInspectorOpen) {
      return undefined;
    }
    const handleWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      const stageEl = stageRef.current;
      if (stageEl && stageEl.querySelector('[data-pl-disclosure-open="true"]') !== null) {
        return;
      }
      const targetNode = event.target instanceof Node ? event.target : null;
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const isInsideStage = Boolean(
        stageEl &&
          ((targetNode && stageEl.contains(targetNode)) ||
            (activeEl && stageEl.contains(activeEl))),
      );
      if (!isInsideStage) {
        return;
      }
      if (level === 'room') {
        if (onBackToFloor) {
          onBackToFloor();
        } else {
          onBackToBuilding();
        }
      } else if (level === 'floor') {
        onBackToBuilding();
      } else if (level === 'building') {
        onBackToCampus();
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [isInspectorOpen, level, onBackToBuilding, onBackToCampus, onBackToFloor]);

  const [webglProbe] = useState<WebGLProbeResult>(() => probeWebGLSupport());
  const [webglContextLost, setWebglContextLost] = useState(false);

  const preloadCanvas3D = useCallback(() => {
    if (webglProbe.supported) {
      void import('./SpatialCanvas3D');
    }
  }, [webglProbe.supported]);

  useEffect(() => {
    preloadCanvas3D();
  }, [preloadCanvas3D]);
  const [webglError, setWebglError] = useState(false);
  const [activeFallbackReason, setActiveFallbackReason] =
    useState<SpatialRendererReason | null>(() =>
      viewMode === '3d' && !webglProbe.supported ? 'webgl-unavailable' : null,
    );
  const [retrySeq, setRetrySeq] = useState(0);
  const [zoomScale, setZoomScale] = useState(1);
  const [highlightedRoomCode, setHighlightedRoomCode] = useState<string | null>(null);
  const [isFloorTransitioning, setIsFloorTransitioning] = useState(false);
  const [cameraSignal, setCameraSignal] = useState<CameraControlSignal>({
    seq: 0,
    zoomFactor: 1,
  });

  const stageResetKey = `${level}|${selectedBuildingCode ?? ''}|${selectedFloorNumber ?? ''}|${selectedRoom?.code ?? ''}`;
  const [prevStageResetKey, setPrevStageResetKey] = useState(stageResetKey);
  if (prevStageResetKey !== stageResetKey) {
    setPrevStageResetKey(stageResetKey);
    if (zoomScale !== 1) {
      setZoomScale(1);
    }
    if (highlightedRoomCode !== null) {
      setHighlightedRoomCode(null);
    }
  }

  const prevFloorLevelRef = useRef<{ level: SpatialLevel; floor: number | null }>({
    level,
    floor: selectedFloorNumber,
  });
  useEffect(() => {
    const prev = prevFloorLevelRef.current;
    prevFloorLevelRef.current = { level, floor: selectedFloorNumber };
    if (
      reducedMotion ||
      level !== 'floor' ||
      (prev.level === 'floor' && prev.floor === selectedFloorNumber)
    ) {
      setIsFloorTransitioning(false);
      return undefined;
    }
    setIsFloorTransitioning(true);
    const timer = window.setTimeout(() => {
      setIsFloorTransitioning(false);
    }, 380);
    return () => {
      window.clearTimeout(timer);
    };
  }, [level, reducedMotion, selectedFloorNumber]);

  // Derive effective view mode synchronously so WebGL failure never renders a blank frame.
  let forcedFallbackReason: SpatialRendererReason | null = null;
  if (viewMode === '3d') {
    if (!webglProbe.supported) {
      forcedFallbackReason = 'webgl-unavailable';
    } else if (webglContextLost) {
      forcedFallbackReason = 'webgl-context-lost';
    } else if (webglError) {
      forcedFallbackReason = 'webgl-error';
    }
  }

  const effectiveViewMode: SpatialViewMode = forcedFallbackReason ? '2d' : viewMode;
  const lastNotifiedRef = useRef<string | null>(null);

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl || typeof ResizeObserver !== 'function' || effectiveViewMode === '3d') {
      return undefined;
    }
    let lastWidth = stageEl.clientWidth;
    const observer = new ResizeObserver(() => {
      const nextWidth = stageEl.clientWidth;
      if (nextWidth > 0 && nextWidth !== lastWidth) {
        lastWidth = nextWidth;
        setZoomScale(1);
      }
    });
    observer.observe(stageEl);
    return () => {
      observer.disconnect();
    };
  }, [effectiveViewMode]);

  useEffect(() => {
    if (!forcedFallbackReason) {
      lastNotifiedRef.current = null;
      return;
    }
    const key = `${viewMode}:${forcedFallbackReason}`;
    if (lastNotifiedRef.current !== key) {
      lastNotifiedRef.current = key;
      onViewModeChange('2d', forcedFallbackReason);
    }
  }, [forcedFallbackReason, onViewModeChange, viewMode]);

  const handleWebGLError = useCallback(() => {
    setWebglError(true);
    setActiveFallbackReason('webgl-error');
    onViewModeChange('2d', 'webgl-error');
  }, [onViewModeChange]);

  const handleWebGLContextLost = useCallback(() => {
    setWebglContextLost(true);
    setActiveFallbackReason('webgl-context-lost');
    onViewModeChange('2d', 'webgl-context-lost');
  }, [onViewModeChange]);

  const handleWebGLContextRestored = useCallback(() => {
    setWebglContextLost(false);
    setWebglError(false);
    setActiveFallbackReason(null);
  }, []);

  const handleSelectViewMode = (nextMode: SpatialViewMode): void => {
    if (nextMode === '3d') {
      if (!webglProbe.supported) {
        setActiveFallbackReason('webgl-unavailable');
        onViewModeChange('2d', 'webgl-unavailable');
        return;
      }
      setWebglError(false);
      setWebglContextLost(false);
      setActiveFallbackReason(null);
      setRetrySeq((prev) => prev + 1);
    } else {
      // Clear transient WebGL failure flags when user explicitly chooses 2D Blueprint.
      setWebglError(false);
      setWebglContextLost(false);
      setActiveFallbackReason(null);
    }
    onViewModeChange(nextMode, 'user-selected');
  };

  const handleZoomIn = (): void => {
    setZoomScale((prev) => Math.min(MAX_ISO_ZOOM, Math.round((prev + ISO_ZOOM_STEP) * 100) / 100));
    setCameraSignal((prev) => ({ seq: prev.seq + 1, zoomFactor: 0.82 }));
  };

  const handleZoomOut = (): void => {
    setZoomScale((prev) => Math.max(MIN_ISO_ZOOM, Math.round((prev - ISO_ZOOM_STEP) * 100) / 100));
    setCameraSignal((prev) => ({ seq: prev.seq + 1, zoomFactor: 1.22 }));
  };

  const handleResetView = (): void => {
    setZoomScale(1);
    setCameraSignal((prev) => ({ seq: prev.seq + 1, zoomFactor: 1 }));
  };

  const effectiveNoticeReason = forcedFallbackReason ?? activeFallbackReason;
  const statusNoticeText =
    effectiveNoticeReason === 'webgl-unavailable' || (!webglProbe.supported && viewMode === '3d')
      ? t.spatial.fallback.webglUnavailableNotice
      : webglContextLost || effectiveNoticeReason === 'webgl-context-lost'
        ? t.spatial.fallback.webglContextLostNotice
        : webglError || effectiveNoticeReason === 'webgl-error'
          ? t.spatial.fallback.webglErrorNotice
          : reducedMotion
            ? t.spatial.fallback.reducedMotionNotice
            : null;

  const selectedBuilding = useMemo(
    () => buildings.find((item) => item.code === selectedBuildingCode) ?? null,
    [buildings, selectedBuildingCode],
  );
  const activeBuildingViewOnly = Boolean(
    selectedBuilding && (selectedBuilding.viewOnly ?? !selectedBuilding.powerLinkEnabled),
  );
  const resolvedFloorMeta = useMemo(() => {
    if (floorMapMeta) {
      return floorMapMeta;
    }
    if (selectedFloorNumber === null || !selectedBuilding?.floorFunctions) {
      return null;
    }
    return (
      selectedBuilding.floorFunctions.find((fn) => fn.floorNumber === selectedFloorNumber) ?? null
    );
  }, [floorMapMeta, selectedBuilding, selectedFloorNumber]);
  const floorFunctionLabel = resolvedFloorMeta
    ? pickLocalizedName(language, {
        nameVi: resolvedFloorMeta.labelVi,
        nameEn: resolvedFloorMeta.labelEn,
        nameJa: resolvedFloorMeta.labelJa,
      })
    : null;
  const effectiveFloorViewOnly = Boolean(floorMapViewOnly || activeBuildingViewOnly);

  const fallbackMode: 'isometric' | '2d' =
    effectiveViewMode === 'isometric' ? 'isometric' : '2d';
  const rawLevelLabel = (t.spatial.levels as Record<SpatialLevel, string | undefined>)[level];
  const levelLabel =
    rawLevelLabel ??
    (level === 'floor'
      ? t.spatial.blueprint.floorPlanHeading(
          selectedBuildingCode ?? 'D9',
          selectedFloorNumber ?? 1,
        )
      : t.spatial.levels.building);
  const stageRegionLabel = `${t.campus.campusTitle} — ${levelLabel}`;
  const collapseLabel =
    effectiveViewMode === '2d'
      ? isCollapsedMobile
        ? t.spatial.controls.expandStage2d
        : t.spatial.controls.collapseStage2d
      : isCollapsedMobile
        ? t.spatial.controls.expandStage
        : t.spatial.controls.collapseStage;

  const fallbackNode = (
    <SpatialFallback2D3D
      mode={fallbackMode}
      level={level}
      zoomScale={zoomScale}
      buildings={buildings}
      selectedBuildingCode={selectedBuildingCode}
      onSelectBuilding={onSelectBuilding}
      selectedFloorNumber={selectedFloorNumber}
      onSelectFloor={onSelectFloor}
      buildingRooms={buildingRooms}
      buildingCounters={buildingCounters}
      floorMapRooms={floorMapRooms}
      floorMapMeta={resolvedFloorMeta}
      floorMapViewOnly={effectiveFloorViewOnly}
      floorMapContextualGuidance={floorMapContextualGuidance}
      highlightedRoomCode={highlightedRoomCode}
      onRoomHover={setHighlightedRoomCode}
      onJumpToNearestActive={onJumpToNearestActive}
      isFloorMapLoading={isLoading}
      floorMapError={floorMapError}
      onRetryFloorMap={onRetryFloorMap}
      selectedRoom={selectedRoom}
      desks={desks}
      selectedDeskId={selectedDeskId}
      activeUserDeskId={activeUserDeskId}
      onSelectRoom={onSelectRoom}
      onSelectDesk={onSelectDesk}
      onSelectCounter={onSelectCounter}
      isCameraOpen={isCameraOpen}
      onToggleCamera={onToggleCamera}
      ariaLabel={stageRegionLabel}
    />
  );

  const liveAnnouncement = useMemo(() => {
    if (stageError) {
      if (stageError.kind === 'building-not-found') {
        return t.spatial.blueprint.stageNotFoundBuildingTitle(stageError.buildingCode ?? '');
      }
      if (stageError.kind === 'floor-out-of-range') {
        return t.spatial.blueprint.stageNotFoundFloorTitle(
          stageError.buildingCode ?? selectedBuildingCode ?? '',
          stageError.rawFloorInput ?? String(stageError.floorNumber ?? ''),
        );
      }
      return t.spatial.blueprint.stageNotFoundRoomTitle(stageError.roomCode ?? '');
    }
    if (level === 'campus') {
      return t.spatial.blueprint.stageLiveCampus;
    }
    if (level === 'building' && selectedBuilding) {
      return t.spatial.blueprint.stageLiveBuilding(
        selectedBuilding.code,
        pickLocalizedName(language, selectedBuilding),
        activeBuildingViewOnly,
      );
    }
    if (level === 'floor') {
      if (highlightedRoomCode) {
        const highlightedDetail = floorMapRooms.find(
          (detail) => detail.room.code === highlightedRoomCode,
        );
        if (highlightedDetail) {
          const isRowViewOnly = Boolean(
            highlightedDetail.viewOnly ||
              highlightedDetail.room.viewOnly ||
              effectiveFloorViewOnly,
          );
          const freePorts = highlightedDetail.desks.reduce((sum, d) => sum + d.freePorts, 0);
          const totalPorts = highlightedDetail.desks.reduce((sum, d) => sum + d.totalPorts, 0);
          const roomStatusText = isRowViewOnly
            ? t.spatial.blueprint.floorPlanRoomViewOnlyTag
            : freePorts > 0
              ? t.spatial.blueprint.portsRatioFree(freePorts, totalPorts)
              : t.spatial.blueprint.portsRatioFull(totalPorts);
          return t.spatial.blueprint.stageLiveFloorRoom(
            selectedBuildingCode ?? highlightedDetail.room.buildingCode,
            selectedFloorNumber ?? highlightedDetail.room.floorNumber,
            highlightedDetail.room.code,
            roomStatusText,
          );
        }
      }
      const fnPart = floorFunctionLabel ?? t.spatial.controls.floorOption(selectedFloorNumber ?? 1);
      return t.spatial.blueprint.stageLiveFloor(
        selectedBuildingCode ?? 'D9',
        selectedFloorNumber ?? 1,
        fnPart,
        floorMapRooms.length,
      );
    }
    if (level === 'room' && selectedRoom) {
      return t.spatial.blueprint.stageLiveRoom(
        selectedRoom.code,
        selectedRoom.buildingCode,
        Boolean(selectedRoom.viewOnly || activeBuildingViewOnly),
      );
    }
    return stageRegionLabel;
  }, [
    activeBuildingViewOnly,
    effectiveFloorViewOnly,
    floorFunctionLabel,
    floorMapRooms,
    highlightedRoomCode,
    language,
    level,
    selectedBuilding,
    selectedBuildingCode,
    selectedFloorNumber,
    selectedRoom,
    stageError,
    stageRegionLabel,
    t,
  ]);

  const effectiveViewOnlyCard = useMemo(() => {
    const targetBuilding = contextualLandmark?.building ?? selectedBuilding;
    const canonicalNearest = targetBuilding
      ? findNearestPowerLinkBuilding(targetBuilding.code, buildings)
      : null;

    if (contextualLandmark) {
      return {
        ...contextualLandmark,
        nearestActiveBuildingCode:
          canonicalNearest?.building.code ?? contextualLandmark.nearestActiveBuildingCode,
        distanceMeters: canonicalNearest?.distanceMeters ?? contextualLandmark.distanceMeters,
        walkMinutes: canonicalNearest?.walkMinutes ?? contextualLandmark.walkMinutes,
      };
    }
    if (!selectedBuilding || !activeBuildingViewOnly || level === 'campus') {
      return null;
    }
    const guidance =
      floorMapContextualGuidance ?? selectedRoom?.contextualGuidance ?? null;
    const nearestCode =
      canonicalNearest?.building.code ??
      guidance?.nearestActiveBuildingCode ??
      selectedBuilding.nearestActiveBuildingCode ??
      'D9';
    const distMeters =
      canonicalNearest?.distanceMeters ??
      guidance?.distanceMeters ??
      selectedBuilding.nearestActiveDistanceMeters ??
      120;
    const walkMins =
      canonicalNearest?.walkMinutes ??
      guidance?.walkMinutes ??
      Math.max(1, Math.round(distMeters / 65));
    return {
      building: selectedBuilding,
      nearestActiveBuildingCode: nearestCode,
      distanceMeters: distMeters,
      walkMinutes: walkMins,
      matchedRoomCode: undefined,
    };
  }, [
    activeBuildingViewOnly,
    buildings,
    contextualLandmark,
    floorMapContextualGuidance,
    level,
    selectedBuilding,
    selectedRoom?.contextualGuidance,
  ]);

  const canvasLoadingFallback = (
    <div className="pl-spatial-canvas-host" role="status" aria-label={extraCopy.loadingStage}>
      <div className="pl-spatial-canvas-loading">{extraCopy.loadingStage}</div>
    </div>
  );

  return (
    <section
      ref={stageRef}
      tabIndex={-1}
      className={`pl-spatial-stage ${isFloorTransitioning ? 'is-floor-entering' : ''} ${className ?? ''}`.trim()}
      aria-label={levelLabel}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      data-floor-transition={isFloorTransitioning ? 'entering' : 'idle'}
    >
      <div
        className="pl-sr-only"
        aria-live="polite"
        aria-atomic="true"
        data-testid="spatial-live-region"
      >
        {liveAnnouncement}
      </div>
      <div className="pl-spatial-toolbar">
        <nav
          className="pl-spatial-breadcrumbs"
          aria-label={extraCopy.controls.breadcrumbAria}
        >
          {level !== 'campus' && (
            <button
              type="button"
              className="pl-spatial-crumb-btn"
              aria-label={t.spatial.controls.backToCampus}
              title={t.spatial.controls.backToCampus}
              onClick={onBackToCampus}
            >
              <Icon name="pl-compass" size={16} />
              <span>{t.spatial.controls.backToCampus}</span>
            </button>
          )}
          {(level === 'floor' || level === 'room') && (
            <>
              <span className="pl-spatial-crumb-sep" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                className="pl-spatial-crumb-btn"
                aria-label={t.spatial.controls.backToBuilding}
                title={t.spatial.controls.backToBuilding}
                onClick={onBackToBuilding}
              >
                <Icon name="pl-building" size={16} />
                <span>{selectedBuildingCode ?? t.spatial.controls.backToBuilding}</span>
              </button>
            </>
          )}
          {level === 'room' && selectedFloorNumber !== null && (
            <>
              <span className="pl-spatial-crumb-sep" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                className="pl-spatial-crumb-btn"
                aria-label={t.spatial.controls.floorOption(selectedFloorNumber)}
                title={t.spatial.controls.floorOption(selectedFloorNumber)}
                onClick={onBackToFloor ?? onBackToBuilding}
              >
                <Icon name="pl-layers" size={16} />
                <span className="pl-tabular">
                  {t.spatial.controls.floorOption(selectedFloorNumber)}
                </span>
              </button>
            </>
          )}
          <span className="pl-spatial-level-pill">
            {levelLabel}
            {level === 'floor' && selectedFloorNumber !== null
              ? ` · ${t.spatial.controls.floorOption(selectedFloorNumber)}`
              : level === 'room' && selectedRoom
                ? ` · ${selectedRoom.code}`
                : ''}
          </span>
          {isLoading && (
            <span className="pl-chip pl-chip-loading" role="status">
              {t.common.loading}
            </span>
          )}
        </nav>

        <div className="pl-spatial-toolbar-actions">
          {(level === 'building' || level === 'floor') && (
            <div
              className="pl-spatial-floor-toolbar"
              role="group"
              aria-label={t.spatial.controls.floorSelectLabel}
            >
              {(() => {
                const activeBuilding = buildings.find(
                  (item) => item.code === selectedBuildingCode,
                );
                const totalFloors = Math.max(1, activeBuilding?.floors ?? 5);
                return Array.from({ length: totalFloors }, (_, idx) => idx + 1).map((floorNum) => (
                  <button
                    key={`toolbar-floor-${floorNum}`}
                    type="button"
                    className="pl-spatial-floor-btn"
                    aria-pressed={floorNum === selectedFloorNumber}
                    onClick={() => onSelectFloor(floorNum)}
                  >
                    <span className="pl-tabular">
                      {t.spatial.controls.floorOption(floorNum)}
                    </span>
                  </button>
                ));
              })()}
            </div>
          )}

          <div
            className="pl-spatial-segmented"
            role="group"
            aria-label={extraCopy.controls.viewModeGroupAria}
          >
            <button
              type="button"
              className="pl-spatial-seg-btn"
              aria-pressed={effectiveViewMode === '2d'}
              onClick={() => handleSelectViewMode('2d')}
            >
              {t.spatial.viewModes['2d']}
            </button>
            <button
              type="button"
              className="pl-spatial-seg-btn"
              aria-pressed={effectiveViewMode === '3d'}
              disabled={!webglProbe.supported || webglContextLost}
              title={!webglProbe.supported ? extraCopy.controls.webglDisabledReason : undefined}
              onMouseEnter={preloadCanvas3D}
              onFocus={preloadCanvas3D}
              onClick={() => handleSelectViewMode('3d')}
            >
              {t.spatial.viewModes['3d']}
            </button>
          </div>

          <div
            className="pl-spatial-cam-group"
            role="group"
            aria-label={extraCopy.controls.cameraGroupAria}
          >
            <button
              type="button"
              className="pl-spatial-icon-btn"
              aria-label={t.spatial.controls.zoomIn}
              title={t.spatial.controls.zoomIn}
              onClick={handleZoomIn}
            >
              <Icon name="pl-zoom-in" size={16} />
            </button>
            <button
              type="button"
              className="pl-spatial-icon-btn"
              aria-label={t.spatial.controls.zoomOut}
              title={t.spatial.controls.zoomOut}
              onClick={handleZoomOut}
            >
              <Icon name="pl-zoom-out" size={16} />
            </button>
            <button
              type="button"
              className="pl-spatial-icon-btn"
              aria-label={t.spatial.controls.resetView}
              title={t.spatial.controls.resetView}
              onClick={handleResetView}
            >
              <Icon name="pl-camera-reset" size={16} />
            </button>
          </div>

          {level === 'room' &&
            selectedRoom?.hasCamera === true &&
            onToggleCamera &&
            effectiveViewMode === '3d' && (
              <button
                type="button"
                className="pl-btn pl-ws-compact-btn"
                data-testid="room-camera-3d-toggle-btn"
                aria-pressed={isCameraOpen}
                aria-label={t.vision.cameraButtonAria(selectedRoom.code)}
                onClick={onToggleCamera}
              >
                <Icon name="pl-room-camera" size={16} />
                <span>
                  {isCameraOpen ? t.vision.closeCameraButton : t.vision.openCameraButton}
                </span>
              </button>
            )}

          {onToggleCollapseMobile && (
            <button
              type="button"
              className="pl-spatial-collapse-btn"
              aria-expanded={!isCollapsedMobile}
              aria-label={collapseLabel}
              title={collapseLabel}
              onClick={onToggleCollapseMobile}
            >
              <Icon name="pl-layers" size={16} />
              <span>{collapseLabel}</span>
            </button>
          )}
        </div>
      </div>

      {statusNoticeText && (
        <div className="pl-spatial-notice" role="status">
          <span>{statusNoticeText}</span>
          {(webglError || webglContextLost) && webglProbe.supported && (
            <button
              type="button"
              className="pl-spatial-notice-retry"
              onClick={() => handleSelectViewMode('3d')}
            >
              {extraCopy.controls.retry3d}
            </button>
          )}
        </div>
      )}

      <AnimatePresence>
        {effectiveViewOnlyCard && (
          <m.aside
            key={effectiveViewOnlyCard.building.code}
            className="pl-spatial-context-card pl-spatial-context-strip"
            data-testid="spatial-viewonly-banner"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: reducedMotion ? 0 : 0.22 }}
            aria-label={pickLocalizedName(language, effectiveViewOnlyCard.building)}
          >
            <div className="pl-spatial-context-main">
              <div className="pl-spatial-context-header">
                <div className="pl-spatial-context-heading">
                  <h3 className="pl-spatial-context-title">
                    {effectiveViewOnlyCard.building.code} —{' '}
                    {pickLocalizedName(language, effectiveViewOnlyCard.building)}
                  </h3>
                  <span className="pl-chip pl-tabular">
                    {t.common.walkMinutes(effectiveViewOnlyCard.walkMinutes)}
                  </span>
                  {effectiveViewOnlyCard.matchedRoomCode && (
                    <span className="pl-chip pl-chip-loading">
                      {extraCopy.controls.matchedRoomBanner(effectiveViewOnlyCard.matchedRoomCode)}
                    </span>
                  )}
                </div>
                <p className="pl-spatial-level2-meta">
                  {resolveBuildingZoneLabel(
                    language,
                    t,
                    effectiveViewOnlyCard.building.zone,
                  )}{' '}
                  · {t.spatial.contextualCard.viewOnlyBannerTitle} ·{' '}
                  {t.spatial.contextualCard.viewOnlyBannerBody}
                </p>
              </div>

              {(effectiveViewOnlyCard.building.architecturalCueKeys?.length ||
                effectiveViewOnlyCard.building.architecturalCues.length > 0) && (
                <ul className="pl-spatial-context-cues">
                  {(effectiveViewOnlyCard.building.architecturalCueKeys?.length
                    ? effectiveViewOnlyCard.building.architecturalCueKeys.map(
                        (cueKey) => t.campus.buildingCueLabels[cueKey] ?? cueKey,
                      )
                    : effectiveViewOnlyCard.building.architecturalCues
                  ).map((cue) => (
                    <li key={cue}>{cue}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pl-spatial-context-action">
              <button
                type="button"
                className="pl-btn pl-btn-primary pl-spatial-context-jump"
                onClick={() =>
                  onJumpToNearestActive(effectiveViewOnlyCard.nearestActiveBuildingCode)
                }
              >
                <Icon name="pl-building" size={16} />
                <span>
                  {t.spatial.contextualCard.jumpNearestButton(
                    effectiveViewOnlyCard.nearestActiveBuildingCode,
                    effectiveViewOnlyCard.distanceMeters,
                  )}
                </span>
              </button>
            </div>
          </m.aside>
        )}
      </AnimatePresence>

      {!isCollapsedMobile && (
        <>
          {stageError ? (
            <div
              className="pl-spatial-recovery-panel"
              role="alert"
              data-testid={`stage-error-${stageError.kind}`}
            >
              <h3 className="pl-spatial-recovery-title">
                {stageError.kind === 'building-not-found'
                  ? t.spatial.blueprint.stageNotFoundBuildingTitle(stageError.buildingCode ?? '')
                  : stageError.kind === 'floor-out-of-range'
                    ? t.spatial.blueprint.stageNotFoundFloorTitle(
                        stageError.buildingCode ?? selectedBuildingCode ?? '',
                        stageError.rawFloorInput ?? String(stageError.floorNumber ?? ''),
                      )
                    : t.spatial.blueprint.stageNotFoundRoomTitle(stageError.roomCode ?? '')}
              </h3>
              <p className="pl-note pl-ws-compact-note">
                {stageError.kind === 'building-not-found'
                  ? t.spatial.blueprint.stageNotFoundBuildingBody
                  : stageError.kind === 'floor-out-of-range'
                    ? t.spatial.blueprint.stageNotFoundFloorBody(
                        stageError.maxFloors ?? selectedBuilding?.floors ?? 5,
                      )
                    : t.spatial.blueprint.stageNotFoundRoomBody(
                        stageError.buildingCode ?? selectedBuildingCode ?? '',
                      )}
              </p>
              <div className="pl-spatial-recovery-actions">
                {stageError.kind === 'floor-out-of-range' && (
                  <div className="pl-spatial-recovery-floors">
                    {Array.from(
                      { length: Math.max(1, stageError.maxFloors ?? selectedBuilding?.floors ?? 5) },
                      (_, idx) => idx + 1,
                    ).map((validFloor) => (
                      <button
                        key={`recover-floor-${validFloor}`}
                        type="button"
                        className="pl-btn pl-btn-primary pl-ws-compact-btn"
                        onClick={() => onSelectFloor(validFloor)}
                      >
                        {t.spatial.controls.floorOption(validFloor)}
                      </button>
                    ))}
                  </div>
                )}
                {stageError.kind === 'room-not-found' && onRetryRoom && (
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    onClick={onRetryRoom}
                  >
                    {t.common.retry}
                  </button>
                )}
                {stageError.kind !== 'building-not-found' && (
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    onClick={onBackToBuilding}
                  >
                    {t.spatial.controls.backToBuilding}
                  </button>
                )}
                <button
                  type="button"
                  className="pl-btn pl-btn-primary pl-ws-compact-btn"
                  onClick={onBackToCampus}
                >
                  {t.spatial.controls.backToCampus}
                </button>
              </div>
            </div>
          ) : (
            <div
              className={
                level === 'floor'
                  ? 'pl-spatial-floor-layout'
                  : 'pl-spatial-stage-body'
              }
            >
              <div className="pl-spatial-stage-viewport">
                {level === 'floor' && effectiveViewMode === '3d' && floorMapError ? (
                  <div className="pl-alert" role="alert">
                    <p className="pl-alert-body">{floorMapError}</p>
                    {onRetryFloorMap && (
                      <div>
                        <button
                          type="button"
                          className="pl-btn pl-btn-primary pl-ws-compact-btn"
                          onClick={onRetryFloorMap}
                        >
                          {t.common.retry}
                        </button>
                      </div>
                    )}
                  </div>
                ) : effectiveViewMode === '3d' ? (
                  <ErrorBoundary
                    resetKeys={[
                      viewMode,
                      level,
                      selectedBuildingCode,
                      selectedFloorNumber,
                      selectedRoom?.code,
                      retrySeq,
                    ]}
                    onError={handleWebGLError}
                    fallback={fallbackNode}
                  >
                    <Suspense fallback={canvasLoadingFallback}>
                      <LazySpatialCanvas3D
                        key={`3d-${retrySeq}`}
                        level={level}
                        buildings={buildings}
                        selectedBuildingCode={selectedBuildingCode}
                        onSelectBuilding={onSelectBuilding}
                        selectedFloorNumber={selectedFloorNumber}
                        onSelectFloor={onSelectFloor}
                        buildingRooms={buildingRooms}
                        buildingCounters={buildingCounters}
                        floorMapRooms={floorMapRooms}
                        highlightedRoomCode={highlightedRoomCode}
                        onRoomHover={setHighlightedRoomCode}
                        floorFunctionLabel={floorFunctionLabel}
                        floorViewOnly={effectiveFloorViewOnly}
                        selectedRoom={selectedRoom}
                        desks={desks}
                        selectedDeskId={selectedDeskId}
                        activeUserDeskId={activeUserDeskId}
                        onSelectRoom={onSelectRoom}
                        onSelectDesk={onSelectDesk}
                        onSelectCounter={onSelectCounter}
                        reducedMotion={reducedMotion}
                        hasActiveDeskFilter={hasActiveDeskFilter}
                        roomLandmarkLabels={roomLandmarkLabels}
                        cameraSignal={cameraSignal}
                        onWebGLContextLost={handleWebGLContextLost}
                        onWebGLContextRestored={handleWebGLContextRestored}
                        onRenderStall={handleWebGLError}
                        loadingLabel={extraCopy.loadingStage}
                        ariaLabel={stageRegionLabel}
                      />
                    </Suspense>
                  </ErrorBoundary>
                ) : (
                  fallbackNode
                )}
              </div>

              {level === 'floor' && !floorMapError && (
                <aside
                  className="pl-spatial-floor-room-list"
                  data-testid="floor-side-room-list"
                  aria-label={t.spatial.blueprint.floorPlanRoomsListAria}
                >
                  <div className="pl-spatial-floor-room-list-head">
                    <h4 className="pl-spatial-floor-room-list-title">
                      {t.spatial.blueprint.floorPlanRoomListHeading(
                        selectedFloorNumber ?? 1,
                        floorMapRooms.length,
                      )}
                    </h4>
                    {floorFunctionLabel && (
                      <p className="pl-spatial-floor-room-list-fn">{floorFunctionLabel}</p>
                    )}
                  </div>
                  {(effectiveFloorViewOnly ||
                    floorMapRooms.some((detail) => detail.viewOnly || detail.room.viewOnly)) && (
                    <DataSourceNote
                      sourceRefs={floorMapRooms.map((detail) => detail.room.sourceRef)}
                      fallbackBuildingCode={selectedBuildingCode}
                      hasEstimatedCapacity={floorMapRooms.some(
                        (detail) =>
                          Boolean(
                            detail.viewOnly || detail.room.viewOnly || effectiveFloorViewOnly,
                          ) && detail.room.capacitySeats !== null,
                      )}
                      isEmptyFloorFallback={floorMapRooms.length === 0}
                      compact
                      testIdPrefix="floor-side-source"
                    />
                  )}
                  {floorMapRooms.length === 0 ? (
                    <div
                      className="pl-spatial-floor-empty"
                      data-testid="floor-empty-unverified-notice"
                    >
                      <p className="pl-spatial-floor-empty-text">
                        {t.spatial.blueprint.floorPlanUnverifiedSideNotice}
                      </p>
                      <p className="pl-spatial-floor-empty-meta">
                        {t.spatial.blueprint.floorPlanViewOnlyHint}
                      </p>
                      {effectiveViewOnlyCard && (
                        <button
                          type="button"
                          className="pl-btn pl-btn-primary pl-spatial-context-jump"
                          onClick={() =>
                            onJumpToNearestActive(effectiveViewOnlyCard.nearestActiveBuildingCode)
                          }
                        >
                          <Icon name="pl-building" size={16} />
                          <span>
                            {t.spatial.contextualCard.jumpNearestButton(
                              effectiveViewOnlyCard.nearestActiveBuildingCode,
                              effectiveViewOnlyCard.distanceMeters,
                            )}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <ul className="pl-spatial-floor-room-list-items">
                      {floorMapRooms.map((detail) => {
                        const room = detail.room;
                        const isRowViewOnly = Boolean(
                          detail.viewOnly || room.viewOnly || effectiveFloorViewOnly,
                        );
                        const freePorts = detail.desks.reduce((sum, d) => sum + d.freePorts, 0);
                        const totalPorts = detail.desks.reduce((sum, d) => sum + d.totalPorts, 0);
                        const rowStatus = resolveSideRoomStatus(detail, effectiveFloorViewOnly);
                        const profileLabel =
                          (t.roomProfiles[room.roomProfile] ?? t.roomProfiles.CLASSROOM_COMPACT)
                            .label;
                        const isRowHighlighted = highlightedRoomCode === room.code;
                        return (
                          <li key={room.code}>
                            <button
                              type="button"
                              className={[
                                'pl-spatial-floor-room-row',
                                isRowHighlighted ? 'is-highlighted' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              data-testid={`floor-list-room-${room.code}`}
                              data-highlighted={isRowHighlighted ? 'true' : 'false'}
                              onMouseEnter={() => setHighlightedRoomCode(room.code)}
                              onMouseLeave={() =>
                                setHighlightedRoomCode((prev) => (prev === room.code ? null : prev))
                              }
                              onFocus={() => setHighlightedRoomCode(room.code)}
                              onBlur={() =>
                                setHighlightedRoomCode((prev) => (prev === room.code ? null : prev))
                              }
                              onClick={() => onSelectRoom(room.code)}
                            >
                              <div className="pl-spatial-floor-room-row-top">
                                <span className="pl-spatial-floor-room-row-code">
                                  <StatusMarker status={rowStatus} />
                                  <strong className="pl-mono pl-tabular">{room.code}</strong>
                                </span>
                                <span
                                  className={`pl-chip pl-tabular ${
                                    isRowViewOnly ? '' : freePorts > 0 ? 'pl-chip-up' : 'pl-chip-down'
                                  }`.trim()}
                                >
                                  {isRowViewOnly
                                    ? t.spatial.blueprint.floorPlanRoomViewOnlyTag
                                    : `${freePorts}/${totalPorts}`}
                                </span>
                              </div>
                              <span className="pl-spatial-floor-room-row-name">
                                {pickLocalizedName(language, room)}
                              </span>
                              <span className="pl-spatial-floor-room-row-meta">
                                {profileLabel}
                                {room.capacitySeats !== null
                                  ? ` · ${room.capacitySeats} ${t.common.seatsUnit}`
                                  : ''}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </aside>
              )}
            </div>
          )}

          {level === 'room' &&
            effectiveViewMode === '3d' &&
            selectedRoom &&
            Boolean(selectedRoom.viewOnly || activeBuildingViewOnly) && (
              <div
                className="pl-spatial-viewonly-room-strip"
                data-testid="room-viewonly-3d-summary"
                role="note"
              >
                <span className="pl-spatial-viewonly-room-tag">
                  {t.spatial.blueprint.viewOnlyRoomHeaderTag}
                </span>
                <strong className="pl-mono pl-tabular">{selectedRoom.code}</strong>
                <span>{pickLocalizedName(language, selectedRoom)}</span>
                <span className="pl-spatial-viewonly-room-meta">
                  {(t.roomProfiles[selectedRoom.roomProfile] ?? t.roomProfiles.CLASSROOM_COMPACT).label}
                  {selectedRoom.capacitySeats !== null
                    ? ` · ${selectedRoom.capacitySeats} ${t.common.seatsUnit}`
                    : ''}
                </span>
                <DataSourceNote
                  sourceRef={selectedRoom.sourceRef}
                  fallbackBuildingCode={selectedRoom.buildingCode}
                  hasEstimatedCapacity={selectedRoom.capacitySeats !== null}
                  compact
                  testIdPrefix="room-viewonly-3d-source"
                />
              </div>
            )}

          {level === 'room' && selectedRoom && hasActiveDeskFilter && desks.length > 0 && (
            <p className="pl-spatial-filter-summary pl-tabular" role="status">
              {extraCopy.level3.filterMatchSummary(matchedDesksCount, desks.length)}
            </p>
          )}
        </>
      )}

      <MapLegend4Channel variant="inline" />
    </section>
  );
});
