import type { CSSProperties } from 'react';
import type { BuildingFloorSummaryDto, ContextualRoomGuidance, RoomMapDetail } from '../../api/types';
import { Icon } from '../../components/Icon/Icon';
import { StatusMarker, type LegendStatus } from '../../components/Icon/StatusMarker';
import { pickLocalizedName, useI18n, type LanguageCode } from '../../i18n';
import type { CampusBuildingItem, CounterFloorItem } from './contracts';
import { HUST_DEFAULT_BUILDINGS, findNearestPowerLinkBuilding } from './hustCampusLayout';
import { getSpatialCopy } from './spatialI18n';

export interface FloorBlueprint2DProps {
  readonly mode: 'isometric' | '2d';
  readonly zoomScale?: number;
  readonly buildings?: readonly CampusBuildingItem[];
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly rooms: readonly RoomMapDetail[];
  readonly counters?: readonly CounterFloorItem[];
  readonly activeUserDeskId?: number | null;
  readonly floorMeta?: BuildingFloorSummaryDto | null;
  readonly viewOnly?: boolean;
  readonly contextualGuidance?: ContextualRoomGuidance | null;
  readonly highlightedRoomCode?: string | null;
  readonly onRoomHover?: (roomCode: string | null) => void;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly onJumpToNearestActive?: (targetBuildingCode: string) => void;
  readonly isLoading?: boolean;
  readonly errorMessage?: string | null;
  readonly onRetry?: () => void;
  readonly ariaLabel: string;
}

function resolveRoomStatus(detail: RoomMapDetail, floorViewOnly: boolean): LegendStatus {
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
  const hasAnyNonMaint = detail.desks.some(
    (desk) => desk.hasOutlet && desk.status !== 'MAINTENANCE',
  );
  return hasAnyNonMaint ? 'outlet-in-use' : 'maintenance';
}

function buildFloorRoomAria(
  language: LanguageCode,
  roomCode: string,
  profileLabel: string,
  freePorts: number,
  totalPorts: number,
  noiseLabel: string,
  isViewOnly: boolean,
  viewOnlyBadge: string,
): string {
  if (isViewOnly) {
    return `${roomCode} — ${profileLabel}, ${viewOnlyBadge}`;
  }
  switch (language) {
    case 'en':
      return `${roomCode} — ${profileLabel}, ${freePorts}/${totalPorts} free ports, ${noiseLabel}`;
    case 'ja':
      return `${roomCode} — ${profileLabel}、空き ${freePorts}/${totalPorts} 口、${noiseLabel}`;
    default:
      return `${roomCode} — ${profileLabel}, ${freePorts}/${totalPorts} ổ trống, ${noiseLabel}`;
  }
}

export function FloorBlueprint2D({
  mode,
  zoomScale = 1,
  buildings = HUST_DEFAULT_BUILDINGS,
  buildingCode,
  floorNumber,
  rooms,
  counters = [],
  floorMeta = null,
  viewOnly = false,
  contextualGuidance = null,
  highlightedRoomCode = null,
  onRoomHover,
  onSelectRoom,
  onSelectCounter,
  onJumpToNearestActive,
  isLoading = false,
  errorMessage = null,
  onRetry,
  ariaLabel,
}: FloorBlueprint2DProps) {
  const { language, t } = useI18n();
  const extraCopy = getSpatialCopy(language);
  const floorFunctionLabel = floorMeta
    ? pickLocalizedName(language, {
        nameVi: floorMeta.labelVi,
        nameEn: floorMeta.labelEn,
        nameJa: floorMeta.labelJa,
      })
    : null;
  const canonicalNearest = viewOnly ? findNearestPowerLinkBuilding(buildingCode, buildings) : null;
  const nearestActiveBuildingCode =
    canonicalNearest?.building.code ?? contextualGuidance?.nearestActiveBuildingCode ?? null;
  const nearestActiveDistanceMeters =
    canonicalNearest?.distanceMeters ?? contextualGuidance?.distanceMeters;
  const isUnverifiedContextualFloor =
    !isLoading &&
    !errorMessage &&
    rooms.length === 0 &&
    counters.length === 0 &&
    (viewOnly || floorMeta?.hasVerifiedRooms === false);

  const totals = rooms.reduce(
    (acc, detail) => {
      for (const desk of detail.desks) {
        acc.freePorts += desk.freePorts;
        acc.totalPorts += desk.totalPorts;
      }
      return acc;
    },
    { freePorts: 0, totalPorts: 0 },
  );

  const singleRow = rooms.length <= 3;
  const cols = singleRow ? Math.max(1, rooms.length) : Math.ceil(rooms.length / 2);
  const northRooms = singleRow ? rooms : rooms.slice(0, cols);
  const southRooms = singleRow ? [] : rooms.slice(cols);

  const surfaceStyle = {
    '--pl-iso-scale': String(zoomScale),
    '--pl-floor-cols': String(Math.max(1, Math.min(4, cols))),
  } as CSSProperties;

  const renderRoomBay = (detail: RoomMapDetail) => {
    const isRoomViewOnly = Boolean(detail.viewOnly || detail.room.viewOnly || viewOnly);
    const freePorts = detail.desks.reduce((sum, desk) => sum + desk.freePorts, 0);
    const totalPorts = detail.desks.reduce((sum, desk) => sum + desk.totalPorts, 0);
    const roomStatus = resolveRoomStatus(detail, viewOnly);
    const profileLabel =
      (t.roomProfiles[detail.room.roomProfile] ?? t.roomProfiles.CLASSROOM_COMPACT).label;
    const noiseLabel = t.outletMap.noiseLevels[detail.room.noiseLevel];
    const portRatio = isRoomViewOnly
      ? t.spatial.contextualCard.viewOnlyBadge
      : freePorts > 0
        ? t.spatial.blueprint.portsRatioFree(freePorts, totalPorts)
        : t.spatial.blueprint.portsRatioFull(totalPorts);
    const roomAria = buildFloorRoomAria(
      language,
      detail.room.code,
      profileLabel,
      freePorts,
      totalPorts,
      noiseLabel,
      isRoomViewOnly,
      t.spatial.contextualCard.viewOnlyBadge,
    );
    const isHighlighted = highlightedRoomCode === detail.room.code;

    return (
      <button
        key={detail.room.code}
        type="button"
        className={[
          'pl-bp-floor-room-btn',
          isRoomViewOnly ? 'is-view-only' : `is-${roomStatus}`,
          isHighlighted ? 'is-highlighted' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label={roomAria}
        data-testid={`floor-room-${detail.room.code}`}
        data-room-code={detail.room.code}
        data-highlighted={isHighlighted ? 'true' : 'false'}
        onMouseEnter={() => onRoomHover?.(detail.room.code)}
        onMouseLeave={() => {
          if (highlightedRoomCode === detail.room.code) {
            onRoomHover?.(null);
          }
        }}
        onFocus={() => onRoomHover?.(detail.room.code)}
        onBlur={() => {
          if (highlightedRoomCode === detail.room.code) {
            onRoomHover?.(null);
          }
        }}
        onClick={() => onSelectRoom(detail.room.code)}
      >
        <div className="pl-bp-floor-room-head">
          <span className="pl-bp-floor-room-code">
            <StatusMarker status={roomStatus} />
            <strong className="pl-mono pl-tabular">{detail.room.code}</strong>
          </span>
          <span
            className={`pl-chip pl-tabular ${
              isRoomViewOnly ? '' : freePorts > 0 ? 'pl-chip-up' : 'pl-chip-down'
            }`.trim()}
          >
            {portRatio}
          </span>
        </div>

        <span className="pl-bp-floor-room-name">
          {pickLocalizedName(language, detail.room)}
        </span>

        <div className="pl-bp-floor-room-meta">
          <span>{profileLabel}</span>
          {detail.room.capacitySeats !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="pl-tabular">
                {detail.room.capacitySeats} {t.common.seatsUnit}
              </span>
            </>
          )}
          {!isRoomViewOnly && (
            <>
              <span aria-hidden="true">·</span>
              <span>{noiseLabel}</span>
            </>
          )}
          {detail.room.hasNearWindow && (
            <span className="pl-bp-floor-window-tag">{t.outletMap.nearWindowBadge}</span>
          )}
          {detail.room.isEstimated === true && !isRoomViewOnly && (
            <span
              className="pl-bp-estimated-badge"
              data-testid="room-estimated-badge"
              title={t.outletMap.estimatedNote}
            >
              {t.outletMap.estimatedBadge}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div
      className="pl-spatial-viewport pl-spatial-viewport-frame pl-spatial-fallback-shell pl-bp-floor-viewport"
      role="region"
      aria-label={ariaLabel}
      data-spatial-mode={mode}
      data-spatial-level="floor"
      data-building={buildingCode}
      data-floor={floorNumber}
    >
      <div className="pl-bp-floor-header">
        <div>
          <h3 className="pl-spatial-level2-title">
            {t.spatial.blueprint.floorPlanHeading(buildingCode, floorNumber)}
            {floorFunctionLabel ? ` — ${floorFunctionLabel}` : ''}
          </h3>
          <p className="pl-spatial-level2-meta">
            {viewOnly
              ? t.spatial.blueprint.floorPlanViewOnlyHint
              : t.spatial.blueprint.floorPlanOpenRoomHint}
          </p>
        </div>
        <span className="pl-chip pl-tabular">
          {viewOnly
            ? `${extraCopy.level2.roomCountBadge(rooms.length)} · ${t.spatial.contextualCard.viewOnlyBadge}`
            : t.spatial.blueprint.floorRoomsSummary(
                rooms.length,
                totals.freePorts,
                totals.totalPorts,
              )}
        </span>
      </div>

      {isLoading ? (
        <div className="pl-bp-floor-state" role="status">
          <p className="pl-note pl-ws-compact-note">{t.spatial.blueprint.floorPlanLoading}</p>
        </div>
      ) : errorMessage ? (
        <div className="pl-alert" role="alert">
          <p className="pl-alert-body">{errorMessage}</p>
          {onRetry && (
            <div>
              <button
                type="button"
                className="pl-btn pl-btn-primary pl-ws-compact-btn"
                onClick={onRetry}
              >
                {t.common.retry}
              </button>
            </div>
          )}
        </div>
      ) : isUnverifiedContextualFloor ? (
        <div
          className="pl-bp-floor-unverified"
          data-testid="floor-unverified-state"
          role="status"
        >
          <div className="pl-bp-floor-corridor">
            <div className="pl-bp-floor-corridor-meta">
              <Icon name="pl-layers" size={16} />
              <span className="pl-mono pl-tabular">
                {buildingCode} · {t.spatial.controls.floorOption(floorNumber)}
              </span>
              <span className="pl-bp-floor-corridor-tag">
                {t.spatial.blueprint.stairCoreLabel}
              </span>
            </div>
            <div className="pl-bp-floor-trunk" aria-hidden="true" />
          </div>
          <p className="pl-bp-floor-unverified-title">
            {t.spatial.blueprint.floorPlanUnverifiedTitle}
          </p>
          <p className="pl-note pl-ws-compact-note">
            {t.spatial.blueprint.floorPlanUnverifiedBody(buildingCode, floorNumber)}
          </p>
          {nearestActiveBuildingCode && onJumpToNearestActive && (
            <button
              type="button"
              className="pl-btn pl-btn-primary pl-ws-compact-btn"
              onClick={() => onJumpToNearestActive(nearestActiveBuildingCode)}
            >
              {t.spatial.contextualCard.jumpNearestButton(
                nearestActiveBuildingCode,
                nearestActiveDistanceMeters,
              )}
            </button>
          )}
        </div>
      ) : rooms.length === 0 && counters.length === 0 ? (
        <div className="pl-bp-floor-state" role="status">
          <p className="pl-note pl-ws-compact-note">{t.spatial.blueprint.floorPlanEmpty}</p>
        </div>
      ) : (
        <div className="pl-bp-floor-scroll" data-testid="floorplan-2d-view">
          <div className="pl-bp-floor-blueprint" style={surfaceStyle}>
            {northRooms.length > 0 && (
              <div
                className="pl-bp-floor-bay is-north"
                role="group"
                aria-label={t.spatial.blueprint.floorPlanRoomsListAria}
              >
                {northRooms.map(renderRoomBay)}
              </div>
            )}

            <div className="pl-bp-floor-corridor">
              <div className="pl-bp-floor-corridor-meta">
                <Icon name="pl-layers" size={16} />
                <span className="pl-mono pl-tabular">
                  {buildingCode} · {t.spatial.controls.floorOption(floorNumber)}
                </span>
                <span className="pl-bp-floor-corridor-tag">
                  {t.spatial.blueprint.stairCoreLabel}
                </span>
              </div>

              <div className="pl-bp-floor-trunk" aria-hidden="true" />

              {counters.length > 0 && (
                <div className="pl-bp-floor-corridor-counters">
                  {counters.map((counter) => {
                    const label = `${counter.code} · ${extraCopy.level2.batteriesRatio(
                      counter.availableBatteries,
                      counter.totalBatteries,
                    )}`;
                    return onSelectCounter ? (
                      <button
                        key={counter.id}
                        type="button"
                        className="pl-spatial-counter-pill pl-spatial-counter-btn"
                        aria-label={t.spatial.blueprint.counterJumpAria(
                          counter.code,
                          counter.availableBatteries,
                          counter.totalBatteries,
                        )}
                        data-counter-id={counter.id}
                        onClick={() => onSelectCounter(counter.id)}
                      >
                        <StatusMarker status="powerbank-ready" />
                        <span>{label}</span>
                      </button>
                    ) : (
                      <span key={counter.id} className="pl-spatial-counter-pill">
                        <StatusMarker status="powerbank-ready" />
                        <span>{label}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {southRooms.length > 0 && (
              <div
                className="pl-bp-floor-bay is-south"
                role="group"
                aria-label={t.spatial.blueprint.floorPlanRoomsListAria}
              >
                {southRooms.map(renderRoomBay)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
