import type { CSSProperties } from 'react';
import { pickLocalizedName, useI18n } from '../../i18n';
import { BuildingBlueprint2D } from './BuildingBlueprint2D';
import { CampusBlueprint2D } from './CampusBlueprint2D';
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
  readonly selectedRoom: RoomDetailItem | null;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectDesk: (deskId: number) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly ariaLabel: string;
}

const WORLD_SPAN = 128;
const WORLD_OFFSET = 64;

function toPercent(coord: number): string {
  return `${(((coord + WORLD_OFFSET) / WORLD_SPAN) * 100).toFixed(2)}%`;
}

function toSizePercent(size: number): string {
  return `${((size / WORLD_SPAN) * 100).toFixed(2)}%`;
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
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectRoom,
  onSelectDesk,
  onSelectCounter,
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

  if (level === 'room' && selectedRoom) {
    return (
      <RoomBlueprint2D
        mode={mode}
        selectedRoom={selectedRoom}
        desks={desks}
        selectedDeskId={selectedDeskId}
        activeUserDeskId={activeUserDeskId}
        onSelectDesk={onSelectDesk}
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
      className="pl-spatial-viewport pl-spatial-viewport-frame"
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
            {/* 5 HUST Street Axes */}
            {HUST_STREETS.map((street) => {
              const [[x1, z1], [x2, z2]] = street.points;
              const isHorizontal = Math.abs(z2 - z1) < Math.abs(x2 - x1);
              const leftCoord = Math.min(x1, x2);
              const topCoord = Math.min(z1, z2);
              const spanW = isHorizontal ? Math.abs(x2 - x1) : street.width;
              const spanD = isHorizontal ? street.width : Math.abs(z2 - z1);
              return (
                <div
                  key={street.id}
                  className="pl-iso-street"
                  style={{
                    left: toPercent(isHorizontal ? leftCoord : leftCoord - street.width * 0.5),
                    top: toPercent(isHorizontal ? topCoord - street.width * 0.5 : topCoord),
                    width: toSizePercent(spanW),
                    height: toSizePercent(spanD),
                  }}
                >
                  <span className="pl-iso-street-label">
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
                  left: toPercent(c1Plaza.position[0] - c1Plaza.footprint[0] * 0.5),
                  top: toPercent(c1Plaza.position[1] - c1Plaza.footprint[1] * 0.5),
                  width: toSizePercent(c1Plaza.footprint[0]),
                  height: toSizePercent(c1Plaza.footprint[1]),
                }}
              >
                <span>{t.campus.landmarks.c1Plaza}</span>
              </div>
            )}

            {/* Ho Tien & HUST Stadium */}
            {otherLandmarks.map((landmark) => (
              <div
                key={landmark.id}
                data-landmark-id={landmark.id}
                className={`pl-iso-landmark ${landmark.type === 'WATER' ? 'pl-iso-landmark--water' : 'pl-iso-landmark--stadium'}`}
                style={{
                  left: toPercent(landmark.position[0] - landmark.footprint[0] * 0.5),
                  top: toPercent(landmark.position[1] - landmark.footprint[1] * 0.5),
                  width: toSizePercent(landmark.footprint[0]),
                  height: toSizePercent(landmark.footprint[1]),
                }}
              >
                <span>{t.campus.landmarks[landmark.nameKey]}</span>
              </div>
            ))}

            {/* 3 Campus Gates */}
            {HUST_GATES.map((gate) => (
              <div
                key={gate.id}
                className="pl-iso-gate"
                data-gate-id={gate.id}
                style={{
                  left: toPercent(gate.position[0]),
                  top: toPercent(gate.position[1]),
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
                      left: toPercent(building.mapX - building.footprintW * 0.5),
                      top: toPercent(building.mapZ - building.footprintD * 0.5),
                      width: toSizePercent(building.footprintW),
                      height: toSizePercent(building.footprintD),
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
