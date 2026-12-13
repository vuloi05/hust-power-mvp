import type { CSSProperties } from 'react';
import type { BuildingFloorSummaryDto, ContextualRoomGuidance, RoomMapDetail } from '../../api/types';
import { pickLocalizedName, useI18n } from '../../i18n';
import { BuildingBlueprint2D } from './BuildingBlueprint2D';
import { CampusBlueprint2D } from './CampusBlueprint2D';
import { FloorBlueprint2D } from './FloorBlueprint2D';
import { RoomBlueprint2D } from './RoomBlueprint2D';
import type {
  CampusBuildingItem,
  CounterFloorItem,
  DeskItem,
  RoomDetailItem,
  RoomFloorItem,
  SpatialLevel,
} from './contracts';
import {
  HUST_CAMPUS_BOUNDS,
  HUST_GATES,
  HUST_LANDMARKS,
  HUST_STREETS,
} from './hustCampusLayout';

export interface SpatialFallback2D3DProps {
  readonly mode: 'isometric' | '2d';
  readonly level: SpatialLevel;
  readonly zoomScale: number;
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
  readonly highlightedRoomCode?: string | null;
  readonly onRoomHover?: (roomCode: string | null) => void;
  readonly onJumpToNearestActive?: (targetBuildingCode: string) => void;
  readonly isFloorMapLoading?: boolean;
  readonly floorMapError?: string | null;
  readonly onRetryFloorMap?: () => void;
  readonly selectedRoom: RoomDetailItem | null;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectDesk: (deskId: number) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly isCameraOpen?: boolean;
  readonly onToggleCamera?: () => void;
  readonly ariaLabel: string;
}

const MIN_X = HUST_CAMPUS_BOUNDS.minX;
const SPAN_X = HUST_CAMPUS_BOUNDS.maxX - HUST_CAMPUS_BOUNDS.minX;
const MIN_Z = HUST_CAMPUS_BOUNDS.minZ;
const SPAN_Z = HUST_CAMPUS_BOUNDS.maxZ - HUST_CAMPUS_BOUNDS.minZ;

function toPercentX(coord: number): string {
  return `${(((coord - MIN_X) / SPAN_X) * 100).toFixed(2)}%`;
}

function toPercentZ(coord: number): string {
  return `${(((coord - MIN_Z) / SPAN_Z) * 100).toFixed(2)}%`;
}

function toSizePercentX(size: number): string {
  return `${((size / SPAN_X) * 100).toFixed(2)}%`;
}

function toSizePercentZ(size: number): string {
  return `${((size / SPAN_Z) * 100).toFixed(2)}%`;
}

export function SpatialFallback2D3D({
  mode,
  level,
  zoomScale,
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
  highlightedRoomCode = null,
  onRoomHover,
  onJumpToNearestActive,
  isFloorMapLoading = false,
  floorMapError = null,
  onRetryFloorMap,
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectRoom,
  onSelectDesk,
  onSelectCounter,
  isCameraOpen,
  onToggleCamera,
  ariaLabel,
}: SpatialFallback2D3DProps) {
  const { language, t } = useI18n();

  if (level === 'building') {
    return (
      <BuildingBlueprint2D
        mode={mode}
        buildings={buildings}
        selectedBuildingCode={selectedBuildingCode}
        selectedFloorNumber={selectedFloorNumber}
        onSelectFloor={onSelectFloor}
        buildingRooms={buildingRooms}
        buildingCounters={buildingCounters}
        onSelectRoom={onSelectRoom}
        onSelectCounter={onSelectCounter}
        ariaLabel={ariaLabel}
      />
    );
  }

  if (level === 'floor') {
    const floorNum = selectedFloorNumber ?? 1;
    const floorCounters = buildingCounters.filter(
      (counter) => counter.floorNumber === floorNum,
    );
    return (
      <FloorBlueprint2D
        mode={mode}
        zoomScale={zoomScale}
        buildings={buildings}
        buildingCode={selectedBuildingCode ?? 'D9'}
        floorNumber={floorNum}
        rooms={floorMapRooms}
        counters={floorCounters}
        activeUserDeskId={activeUserDeskId}
        floorMeta={floorMapMeta}
        viewOnly={floorMapViewOnly}
        contextualGuidance={floorMapContextualGuidance}
        highlightedRoomCode={highlightedRoomCode}
        onRoomHover={onRoomHover}
        onSelectRoom={onSelectRoom}
        onSelectCounter={onSelectCounter}
        onJumpToNearestActive={onJumpToNearestActive}
        isLoading={isFloorMapLoading}
        errorMessage={floorMapError}
        onRetry={onRetryFloorMap}
        ariaLabel={ariaLabel}
      />
    );
  }

  if (level === 'room' && selectedRoom) {
    return (
      <RoomBlueprint2D
        mode={mode}
        selectedRoom={selectedRoom}
        desks={desks}
        selectedDeskId={selectedDeskId}
        activeUserDeskId={activeUserDeskId}
        onSelectDesk={onSelectDesk}
        isCameraOpen={isCameraOpen}
        onToggleCamera={onToggleCamera}
        ariaLabel={ariaLabel}
      />
    );
  }

  if (mode === '2d') {
    return (
      <CampusBlueprint2D
        zoomScale={zoomScale}
        buildings={buildings}
        selectedBuildingCode={selectedBuildingCode}
        onSelectBuilding={onSelectBuilding}
        ariaLabel={ariaLabel}
      />
    );
  }

  // Legacy CSS 3D Isometric preserve-3d view retained when mode === 'isometric'
  const worldStyle = {
    '--pl-iso-scale': String(zoomScale),
  } as CSSProperties;
  const c1Plaza = HUST_LANDMARKS.find((item) => item.id === 'c1-plaza');
  const otherLandmarks = HUST_LANDMARKS.filter((item) => item.id !== 'c1-plaza');

  return (
    <div
      className="pl-spatial-viewport pl-spatial-viewport-frame pl-spatial-fallback-shell"
      role="region"
      aria-label={ariaLabel}
      data-spatial-mode={mode}
      data-spatial-level={level}
    >
      <div className="pl-spatial-perspective pl-spatial-perspective--stage">
        <div
          className="pl-spatial-world pl-spatial-world--interactive"
          style={worldStyle}
        >
          <div className="pl-spatial-ground pl-spatial-ground--campus">
            {/* 5 HUST Street Axes (1 wrapper .pl-iso-street per named street) */}
            {HUST_STREETS.map((street) => {
              let longestStart = street.points[0];
              let longestEnd = street.points[1] ?? street.points[0];
              let bestLen = -1;
              const segments: Array<{
                midX: number;
                midZ: number;
                length: number;
                angleDeg: number;
              }> = [];

              for (let i = 0; i < street.points.length - 1; i += 1) {
                const a = street.points[i];
                const b = street.points[i + 1];
                const dx = b[0] - a[0];
                const dz = b[1] - a[1];
                const len = Math.hypot(dx, dz);
                if (len < 0.05) {
                  continue;
                }
                const angleDeg = (Math.atan2(dz, dx) * 180) / Math.PI;
                segments.push({
                  midX: (a[0] + b[0]) * 0.5,
                  midZ: (a[1] + b[1]) * 0.5,
                  length: len,
                  angleDeg,
                });
                if (len > bestLen) {
                  bestLen = len;
                  longestStart = a;
                  longestEnd = b;
                }
              }

              const labelX = (longestStart[0] + longestEnd[0]) * 0.5;
              const labelZ = (longestStart[1] + longestEnd[1]) * 0.5;
              let labelAngle =
                (Math.atan2(
                  longestEnd[1] - longestStart[1],
                  longestEnd[0] - longestStart[0],
                ) *
                  180) /
                Math.PI;
              if (labelAngle > 90) {
                labelAngle -= 180;
              } else if (labelAngle < -90) {
                labelAngle += 180;
              }

              return (
                <div
                  key={street.id}
                  className="pl-iso-street"
                  data-street-id={street.id}
                >
                  {segments.map((seg, index) => (
                    <div
                      key={`${street.id}-seg-${index}`}
                      className="pl-iso-street-seg"
                      style={{
                        left: toPercentX(seg.midX),
                        top: toPercentZ(seg.midZ),
                        width: toSizePercentX(seg.length),
                        height: toSizePercentZ(street.width),
                        transform: `translate(-50%, -50%) rotate(${seg.angleDeg.toFixed(1)}deg)`,
                      }}
                    />
                  ))}
                  <span
                    className="pl-iso-street-label"
                    style={{
                      left: toPercentX(labelX),
                      top: toPercentZ(labelZ),
                      transform:
                        Math.abs(labelAngle) > 1.5
                          ? `translate(-50%, -50%) rotate(${labelAngle.toFixed(1)}deg)`
                          : 'translate(-50%, -50%)',
                    }}
                  >
                    {t.campus.streets[street.nameKey]}
                  </span>
                </div>
              );
            })}

            {/* C1 Plaza strictly below C1 building plinth (translateZ(1px) vs translateZ(3px)) */}
            {c1Plaza && (
              <div
                className="pl-spatial-plaza pl-iso-landmark"
                data-landmark-id="c1-plaza"
                style={{
                  left: toPercentX(c1Plaza.position[0] - c1Plaza.footprint[0] * 0.5),
                  top: toPercentZ(c1Plaza.position[1] - c1Plaza.footprint[1] * 0.5),
                  width: toSizePercentX(c1Plaza.footprint[0]),
                  height: toSizePercentZ(c1Plaza.footprint[1]),
                }}
              >
                <span>{t.campus.landmarks.c1Plaza}</span>
              </div>
            )}

            {/* Ho Tien & HUST Stadium */}
            {otherLandmarks.map((landmark) => {
              const rotDeg = landmark.rotationY
                ? -((landmark.rotationY * 180) / Math.PI)
                : 0;
              return (
                <div
                  key={landmark.id}
                  data-landmark-id={landmark.id}
                  className={`pl-iso-landmark ${landmark.type === 'WATER' ? 'pl-iso-landmark--water' : 'pl-iso-landmark--stadium'}`}
                  style={{
                    left: toPercentX(landmark.position[0] - landmark.footprint[0] * 0.5),
                    top: toPercentZ(landmark.position[1] - landmark.footprint[1] * 0.5),
                    width: toSizePercentX(landmark.footprint[0]),
                    height: toSizePercentZ(landmark.footprint[1]),
                    transform:
                      Math.abs(rotDeg) > 0.5
                        ? `translateZ(1px) rotateZ(${rotDeg.toFixed(1)}deg)`
                        : undefined,
                  }}
                >
                  <span>{t.campus.landmarks[landmark.nameKey]}</span>
                </div>
              );
            })}

            {/* 3 Campus Gates */}
            {HUST_GATES.map((gate) => (
              <div
                key={gate.id}
                className="pl-iso-gate"
                data-gate-id={gate.id}
                style={{
                  left: toPercentX(gate.position[0]),
                  top: toPercentZ(gate.position[1]),
                }}
              >
                {t.campus.gates[gate.nameKey]}
              </div>
            ))}

            {/* 14 HUST Buildings (preserve-3d safe: <button> lives inside .pl-iso-face--top) */}
            {buildings.map((building) => {
              const isSelected = building.code === selectedBuildingCode;
              const isElevatedAbovePlaza = building.code === 'C1';
              const isoHeightPx = `${Math.round(Math.max(3, building.height) * 2.8)}px`;
              const rotDeg = building.rotationY
                ? -((building.rotationY * 180) / Math.PI)
                : 0;
              const prismTransform =
                Math.abs(rotDeg) > 0.5
                  ? isElevatedAbovePlaza
                    ? `translateZ(3px) rotateZ(${rotDeg.toFixed(1)}deg)`
                    : `rotateZ(${rotDeg.toFixed(1)}deg)`
                  : undefined;
              const faceStateClass = building.powerLinkEnabled
                ? 'pl-iso-face--active'
                : 'pl-iso-face--contextual';
              const buildingLabel = `${building.code} — ${pickLocalizedName(language, building)}, ${
                building.powerLinkEnabled
                  ? t.spatial.buildingSummaryPorts(
                      building.availablePortsCount,
                      building.totalDesks,
                    )
                  : t.campus.contextualBuildingBadge
              }`;

              return (
                <div
                  key={building.code}
                  data-building-code={building.code}
                  className={`pl-iso-prism ${isElevatedAbovePlaza ? 'pl-iso-prism--elevated' : ''}`}
                  style={
                    {
                      left: toPercentX(building.mapX - building.footprintW * 0.5),
                      top: toPercentZ(building.mapZ - building.footprintD * 0.5),
                      width: toSizePercentX(building.footprintW),
                      height: toSizePercentZ(building.footprintD),
                      transform: prismTransform,
                      '--pl-iso-height': isoHeightPx,
                    } as CSSProperties
                  }
                >
                  <div className={`pl-iso-face pl-iso-face--south ${faceStateClass}`} />
                  <div className={`pl-iso-face pl-iso-face--east ${faceStateClass}`} />
                  <div className={`pl-iso-face pl-iso-face--top ${faceStateClass}`}>
                    <button
                      type="button"
                      className={`pl-iso-hit-target ${isSelected ? 'pl-iso-hit-target--selected' : ''}`}
                      aria-pressed={isSelected}
                      aria-label={buildingLabel}
                      onClick={() => onSelectBuilding(building.code)}
                    >
                      <span>{building.code}</span>
                      {building.powerLinkEnabled && (
                        <span className="pl-iso-building-ports">
                          {building.availablePortsCount}p
                        </span>
                      )}
                    </button>
                  </div>
                  {building.powerLinkEnabled && (
                    <span className="pl-iso-beacon pl-iso-beacon--corner" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
