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
import { ErrorBoundary } from '../../components/Layout/ErrorBoundary';
import { pickLocalizedName, useI18n } from '../../i18n';
import type { CameraControlSignal } from './SpatialCanvas3D';
import { SpatialFallback2D3D } from './SpatialFallback2D3D';
import type {
  RoomLandmarkLabels,
  SpatialLevel,
  SpatialRendererReason,
  SpatialStageProps,
  SpatialViewMode,
} from './contracts';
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
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectRoom,
  onSelectDesk,
  onSelectCounter,
  onBackToCampus,
  onBackToBuilding,
  onJumpToNearestActive,
  contextualLandmark,
  hasActiveDeskFilter = false,
  isInspectorOpen = false,
  isLoading = false,
  isCollapsedMobile = false,
  onToggleCollapseMobile,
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
    prevLevelRef.current = level;
    if (prevLevel === level || isInspectorOpen || typeof document === 'undefined') {
      return;
    }
    const stageEl = stageRef.current;
    if (!stageEl || !stageOwnedFocusRef.current) {
      return;
    }
    const activeEl = document.activeElement;
    if (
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
  }, [isInspectorOpen, level]);

  useEffect(() => {
    if (typeof window === 'undefined' || level === 'campus' || isInspectorOpen) {
      return undefined;
    }
    const handleWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      const stageEl = stageRef.current;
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
        onBackToBuilding();
      } else if (level === 'building') {
        onBackToCampus();
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [isInspectorOpen, level, onBackToBuilding, onBackToCampus]);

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
  const [cameraSignal, setCameraSignal] = useState<CameraControlSignal>({
    seq: 0,
    zoomFactor: 1,
  });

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

  const fallbackMode: 'isometric' | '2d' =
    effectiveViewMode === 'isometric' ? 'isometric' : '2d';
  const stageRegionLabel = `${t.campus.campusTitle} — ${t.spatial.levels[level]}`;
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
      selectedRoom={selectedRoom}
      desks={desks}
      selectedDeskId={selectedDeskId}
      activeUserDeskId={activeUserDeskId}
      onSelectRoom={onSelectRoom}
      onSelectDesk={onSelectDesk}
      onSelectCounter={onSelectCounter}
      ariaLabel={stageRegionLabel}
    />
  );

  return (
    <section
      ref={stageRef}
      tabIndex={-1}
      className={`pl-spatial-stage ${className ?? ''}`.trim()}
      aria-label={t.spatial.levels[level]}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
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
          {level === 'room' && (
            <button
              type="button"
              className="pl-spatial-crumb-btn"
              aria-label={t.spatial.controls.backToBuilding}
              title={t.spatial.controls.backToBuilding}
              onClick={onBackToBuilding}
            >
              <Icon name="pl-building" size={16} />
              <span>{t.spatial.controls.backToBuilding}</span>
            </button>
          )}
          <span className="pl-spatial-level-pill">
            {t.spatial.levels[level]}
          </span>
          {isLoading && (
            <span className="pl-chip pl-chip-loading" role="status">
              {t.common.loading}
            </span>
          )}
        </nav>

        <div className="pl-spatial-toolbar-actions">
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

      {!isCollapsedMobile && (
        <>
          {effectiveViewMode === '3d' ? (
            <ErrorBoundary
              resetKeys={[viewMode, level, selectedBuildingCode, selectedRoom?.code, retrySeq]}
              onError={handleWebGLError}
              fallback={fallbackNode}
            >
              <Suspense fallback={fallbackNode}>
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

          {level === 'campus' && buildings.length > 0 && (
            <div
              className="pl-spatial-campus-strip"
              role="group"
              aria-label={extraCopy.controls.campusQuickSelectLabel}
            >
              {buildings.map((building) => {
                const isSelected = building.code === selectedBuildingCode;
                return (
                  <button
                    key={building.code}
                    type="button"
                    className={`pl-spatial-building-chip ${
                      building.powerLinkEnabled
                        ? 'pl-spatial-building-chip--active'
                        : 'pl-spatial-building-chip--contextual'
                    }`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectBuilding(building.code)}
                  >
                    <span>{building.code}</span>
                    {building.powerLinkEnabled && (
                      <span>({building.availablePortsCount})</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {effectiveViewMode === '3d' && level === 'building' && (
            <div
              className="pl-spatial-campus-strip"
              role="group"
              aria-label={extraCopy.controls.buildingQuickSelectLabel}
            >
              <div className="pl-spatial-strip-group">
                {(() => {
                  const activeBuilding = buildings.find(
                    (item) => item.code === selectedBuildingCode,
                  );
                  const totalFloors = Math.max(1, activeBuilding?.floors ?? 5);
                  const floorsDesc = Array.from(
                    { length: totalFloors },
                    (_, idx) => totalFloors - idx,
                  );
                  return floorsDesc.map((floorNum) => (
                    <button
                      key={`floor-${floorNum}`}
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
              {buildingRooms.length > 0 && (
                <div className="pl-spatial-strip-group">
                  {buildingRooms.map((room) => (
                    <button
                      key={room.code}
                      type="button"
                      className="pl-spatial-room-btn"
                      aria-pressed={selectedRoom?.code === room.code}
                      onClick={() => onSelectRoom(room.code)}
                    >
                      <span>{room.code}</span>
                      <span>
                        {room.freePorts ?? 0}/{room.totalPorts ?? 0} {t.common.portsUnit}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {level === 'room' && selectedRoom && hasActiveDeskFilter && desks.length > 0 && (
            <p className="pl-spatial-filter-summary pl-tabular" role="status">
              {extraCopy.level3.filterMatchSummary(matchedDesksCount, desks.length)}
            </p>
          )}

          {effectiveViewMode === '3d' && level === 'room' && desks.length > 0 && (
            <div
              className="pl-spatial-campus-strip"
              role="group"
              aria-label={extraCopy.controls.roomQuickSelectLabel}
            >
              {desks.map((desk) => {
                const isSelected =
                  desk.id === selectedDeskId || desk.isSelected === true;
                const isFilteredOut = desk.matchesFilter === false;
                const statusLabel = t.outletMap.deskStatuses[desk.status];
                const zoneLabel = t.outletMap.deskZones[desk.zone];
                return (
                  <button
                    key={desk.id}
                    type="button"
                    className={`pl-spatial-building-chip ${
                      desk.status === 'AVAILABLE'
                        ? 'pl-spatial-building-chip--active'
                        : 'pl-spatial-building-chip--contextual'
                    } ${isFilteredOut ? 'pl-spatial-building-chip--dimmed' : ''}`.trim()}
                    aria-pressed={isSelected}
                    aria-label={extraCopy.level3.deskAria(
                      desk.deskCode,
                      statusLabel,
                      zoneLabel,
                      desk.freePorts,
                      desk.totalPorts,
                      isFilteredOut,
                    )}
                    data-desk-status={desk.status}
                    data-filtered-match={isFilteredOut ? 'false' : 'true'}
                    onClick={() => onSelectDesk(desk.id)}
                  >
                    <span>{desk.deskCode}</span>
                    <span>
                      ({desk.freePorts}/{desk.totalPorts})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      <AnimatePresence>
        {contextualLandmark && (
          <m.aside
            key={contextualLandmark.building.code}
            className="pl-spatial-context-card"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.22 }}
            aria-label={pickLocalizedName(language, contextualLandmark.building)}
          >
            {contextualLandmark.matchedRoomCode && (
              <div className="pl-chip pl-chip-loading">
                {extraCopy.controls.matchedRoomBanner(contextualLandmark.matchedRoomCode)}
              </div>
            )}

            <div className="pl-spatial-context-header">
              <div>
                <h3 className="pl-spatial-context-title">
                  {contextualLandmark.building.code} —{' '}
                  {pickLocalizedName(language, contextualLandmark.building)}
                </h3>
                <p className="pl-spatial-level2-meta">
                  {resolveBuildingZoneLabel(
                    language,
                    t,
                    contextualLandmark.building.zone,
                  )}{' '}
                  · {t.spatial.contextualCard.expansionNotice}
                </p>
              </div>
              <span className="pl-chip pl-tabular">
                {t.common.walkMinutes(contextualLandmark.walkMinutes)}
              </span>
            </div>

            {(contextualLandmark.building.architecturalCueKeys?.length ||
              contextualLandmark.building.architecturalCues.length > 0) && (
              <ul className="pl-spatial-context-cues">
                {(contextualLandmark.building.architecturalCueKeys?.length
                  ? contextualLandmark.building.architecturalCueKeys.map(
                      (cueKey) => t.campus.buildingCueLabels[cueKey] ?? cueKey,
                    )
                  : contextualLandmark.building.architecturalCues
                ).map((cue) => (
                  <li key={cue}>{cue}</li>
                ))}
              </ul>
            )}

            <div>
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                onClick={() =>
                  onJumpToNearestActive(contextualLandmark.nearestActiveBuildingCode)
                }
              >
                <Icon name="pl-building" size={16} />
                <span>
                  {t.spatial.contextualCard.jumpNearestButton(
                    contextualLandmark.nearestActiveBuildingCode,
                    contextualLandmark.distanceMeters,
                  )}
                </span>
              </button>
            </div>
          </m.aside>
        )}
      </AnimatePresence>

      <p className="pl-spatial-footer-hint">
        {extraCopy.controls.keyboardHint} · {extraCopy.controls.zoomModifierHint}
      </p>
    </section>
  );
});
