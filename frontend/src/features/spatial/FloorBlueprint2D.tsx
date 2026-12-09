import type { CSSProperties } from 'react';
import type { DeskStatus, RoomMapDetail } from '../../api/types';
import { Icon } from '../../components/Icon/Icon';
import { StatusMarker, type LegendStatus } from '../../components/Icon/StatusMarker';
import { pickLocalizedName, useI18n, type LanguageCode } from '../../i18n';
import type { CounterFloorItem } from './contracts';
import { getSpatialCopy } from './spatialI18n';

export interface FloorBlueprint2DProps {
  readonly mode: 'isometric' | '2d';
  readonly zoomScale?: number;
  readonly buildingCode: string;
  readonly floorNumber: number;
  readonly rooms: readonly RoomMapDetail[];
  readonly counters?: readonly CounterFloorItem[];
  readonly activeUserDeskId: number | null;
  readonly onSelectRoom: (roomCode: string) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly isLoading?: boolean;
  readonly errorMessage?: string | null;
  readonly onRetry?: () => void;
  readonly ariaLabel: string;
}

function mapDeskStatusToLegend(status: DeskStatus): LegendStatus {
  switch (status) {
    case 'AVAILABLE':
      return 'outlet-available';
    case 'IN_USE':
      return 'outlet-in-use';
    case 'MAINTENANCE':
      return 'maintenance';
    default:
      return 'no-outlet';
  }
}

function resolveRoomStatus(detail: RoomMapDetail): LegendStatus {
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
): string {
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
  buildingCode,
  floorNumber,
  rooms,
  counters = [],
  activeUserDeskId,
  onSelectRoom,
  onSelectCounter,
  isLoading = false,
  errorMessage = null,
  onRetry,
  ariaLabel,
}: FloorBlueprint2DProps) {
  const { language, t } = useI18n();
  const extraCopy = getSpatialCopy(language);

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
    const freePorts = detail.desks.reduce((sum, desk) => sum + desk.freePorts, 0);
    const totalPorts = detail.desks.reduce((sum, desk) => sum + desk.totalPorts, 0);
    const roomStatus = resolveRoomStatus(detail);
    const profileLabel = t.roomProfiles[detail.room.roomProfile].label;
    const noiseLabel = t.outletMap.noiseLevels[detail.room.noiseLevel];
    const portRatio =
      freePorts > 0
        ? t.spatial.blueprint.portsRatioFree(freePorts, totalPorts)
        : t.spatial.blueprint.portsRatioFull(totalPorts);
    const roomAria = buildFloorRoomAria(
      language,
      detail.room.code,
      profileLabel,
      freePorts,
      totalPorts,
      noiseLabel,
    );

    return (
      <button
        key={detail.room.code}
        type="button"
        className={`pl-bp-floor-room-btn is-${roomStatus}`}
        aria-label={roomAria}
        data-testid={`floor-room-${detail.room.code}`}
        data-room-code={detail.room.code}
        onClick={() => onSelectRoom(detail.room.code)}
      >
        <div className="pl-bp-floor-room-head">
          <span className="pl-bp-floor-room-code">
            <StatusMarker status={roomStatus} />
            <strong className="pl-mono pl-tabular">{detail.room.code}</strong>
          </span>
          <span
            className={`pl-chip pl-tabular ${freePorts > 0 ? 'pl-chip-up' : 'pl-chip-down'}`}
          >
            {portRatio}
          </span>
        </div>

        <span className="pl-bp-floor-room-name">
          {pickLocalizedName(language, detail.room)}
        </span>

        <div className="pl-bp-floor-room-meta">
          <span>{profileLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{noiseLabel}</span>
          {detail.room.hasNearWindow && (
            <span className="pl-bp-floor-window-tag">{t.outletMap.nearWindowBadge}</span>
          )}
          {detail.room.isEstimated === true && (
            <span
              className="pl-bp-estimated-badge"
              data-testid="room-estimated-badge"
              title={t.outletMap.estimatedNote}
            >
              {t.outletMap.estimatedBadge}
            </span>
          )}
        </div>

        {detail.desks.length > 0 && (
          <div className="pl-bp-floor-desk-strip" aria-hidden="true">
            {detail.desks.slice(0, 12).map((desk) => {
              const isMine = desk.id === activeUserDeskId;
              const statusClass =
                desk.status === 'AVAILABLE'
                  ? 'is-available'
                  : desk.status === 'IN_USE'
                    ? 'is-in-use'
                    : desk.status === 'MAINTENANCE'
                      ? 'is-maintenance'
                      : 'is-no-outlet';
              return (
                <span
                  key={desk.id}
                  className={`pl-bp-floor-desk-cell ${statusClass} ${isMine ? 'is-mine' : ''}`.trim()}
                >
                  <StatusMarker status={mapDeskStatusToLegend(desk.status)} />
                </span>
              );
            })}
          </div>
        )}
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
          </h3>
          <p className="pl-spatial-level2-meta">{t.spatial.blueprint.floorPlanOpenRoomHint}</p>
        </div>
        <span className="pl-chip pl-tabular">
          {t.spatial.blueprint.floorRoomsSummary(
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
