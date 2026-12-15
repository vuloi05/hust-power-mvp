import type { CSSProperties } from 'react';
import type { DeskStatus } from '../../api/types';
import { Icon } from '../../components/Icon/Icon';
import { StatusMarker, type LegendStatus } from '../../components/Icon/StatusMarker';
import { pickLocalizedName, useI18n } from '../../i18n';
import type { DeskItem, RoomDetailItem } from './contracts';
import { DataSourceNote } from './DataSourceNote';
import { buildRoomDeskGeometry } from './hustCampusLayout';
import { getSpatialCopy } from './spatialI18n';

export interface RoomBlueprint2DProps {
  readonly mode: 'isometric' | '2d';
  readonly selectedRoom: RoomDetailItem;
  readonly desks: readonly DeskItem[];
  readonly selectedDeskId: number | null;
  readonly activeUserDeskId: number | null;
  readonly onSelectDesk: (deskId: number) => void;
  readonly isCameraOpen?: boolean;
  readonly onToggleCamera?: () => void;
  readonly ariaLabel: string;
}

type PlugSquareState = 'mine' | 'occupied' | 'free' | 'fault';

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

function buildPlugSquares(
  desk: DeskItem,
  isUserActive: boolean,
): readonly PlugSquareState[] {
  if (!desk.hasOutlet || desk.status === 'NO_OUTLET' || desk.totalPorts <= 0) {
    return [];
  }

  if (desk.ports.length > 0) {
    let assignedMine = false;
    return desk.ports.map((port) => {
      if (port.status === 'MAINTENANCE') {
        return 'fault';
      }
      if (port.status === 'IN_USE') {
        if (isUserActive && !assignedMine) {
          assignedMine = true;
          return 'mine';
        }
        return 'occupied';
      }
      return 'free';
    });
  }

  const total = Math.max(0, desk.totalPorts);
  if (desk.status === 'MAINTENANCE') {
    return Array.from({ length: total }, () => 'fault');
  }
  const mineCount = isUserActive ? 1 : 0;
  const free = Math.max(0, Math.min(total - mineCount, desk.freePorts));
  const occupiedCount = Math.max(0, total - free - mineCount);
  const items: PlugSquareState[] = [];
  for (let i = 0; i < mineCount; i += 1) {
    items.push('mine');
  }
  for (let i = 0; i < occupiedCount; i += 1) {
    items.push('occupied');
  }
  for (let i = 0; i < free; i += 1) {
    items.push('free');
  }
  return items;
}

export function RoomBlueprint2D({
  mode,
  selectedRoom,
  desks,
  selectedDeskId,
  activeUserDeskId,
  onSelectDesk,
  isCameraOpen = false,
  onToggleCamera,
  ariaLabel,
}: RoomBlueprint2DProps) {
  const { language, t } = useI18n();
  const extraCopy = getSpatialCopy(language);
  const geometry = buildRoomDeskGeometry(selectedRoom, desks);
  const profileCopy =
    t.roomProfiles[selectedRoom.roomProfile] ?? t.roomProfiles.CLASSROOM_COMPACT;
  const gridColumns = Math.max(2, Math.min(6, Math.round(selectedRoom.layoutWidth || 4)));
  const isViewOnlyRoom =
    selectedRoom.viewOnly === true || (desks.length === 0 && Boolean(selectedRoom.sourceRef));

  const sortedDesks = [...geometry.desks].sort((a, b) => {
    const dy = (a.desk.gridY ?? 0) - (b.desk.gridY ?? 0);
    if (dy !== 0) {
      return dy;
    }
    return (a.desk.gridX ?? 0) - (b.desk.gridX ?? 0);
  });

  const gridStyle = {
    '--pl-room-cols': String(gridColumns),
  } as CSSProperties;

  return (
    <div
      className="pl-spatial-viewport pl-spatial-viewport-frame"
      role="region"
      aria-label={ariaLabel}
      data-spatial-mode={mode}
      data-spatial-level="room"
    >
      <div className="pl-spatial-level3">
        <div className="pl-spatial-room-header">
          <div>
            <h3 className="pl-spatial-room-title">
              {selectedRoom.code} — {pickLocalizedName(language, selectedRoom)}
            </h3>
            <p className="pl-spatial-room-hint">
              {profileCopy.label} · {profileCopy.hint}
            </p>
          </div>
          <div className="pl-spatial-room-header-chips">
            {selectedRoom.isEstimated === true && !isViewOnlyRoom && (
              <span
                className="pl-bp-estimated-badge"
                data-testid="room-estimated-badge"
                title={t.outletMap.estimatedNote}
              >
                {t.outletMap.estimatedBadge}
              </span>
            )}
            {isViewOnlyRoom && (
              <span className="pl-chip" data-testid="room-view-only-badge">
                {t.spatial.contextualCard.viewOnlyBadge}
              </span>
            )}
            {selectedRoom.capacitySeats !== null ? (
              <span className="pl-chip pl-tabular" data-testid="room-capacity-chip">
                {selectedRoom.capacitySeats} {t.common.seatsUnit}
              </span>
            ) : (
              <span
                className="pl-chip pl-tabular"
                data-testid="room-capacity-unknown"
                aria-label={t.spatial.blueprint.viewOnlyRoomCapacityUnknown}
              >
                —
              </span>
            )}
            {selectedRoom.hasCamera === true && onToggleCamera && (
              <button
                type="button"
                className="pl-btn pl-ws-compact-btn"
                data-testid="room-camera-2d-toggle-btn"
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
          </div>
        </div>

        {isViewOnlyRoom ? (
          <div className="pl-spatial-viewonly-room-card" data-testid="room-viewonly-blueprint">
            <div className="pl-spatial-viewonly-room-tag">
              {t.spatial.blueprint.viewOnlyRoomHeaderTag}
            </div>
            <p className="pl-spatial-viewonly-room-title">
              {t.spatial.contextualCard.viewOnlyBannerTitle}
            </p>
            <p className="pl-spatial-viewonly-room-body">
              {t.spatial.blueprint.viewOnlyRoomBody}
            </p>
            <DataSourceNote
              sourceRef={selectedRoom.sourceRef}
              fallbackBuildingCode={selectedRoom.buildingCode}
              hasEstimatedCapacity={selectedRoom.capacitySeats !== null}
              testIdPrefix="room-blueprint-source"
            />
          </div>
        ) : (
        <>
        <div
          className={`pl-spatial-room-shell pl-bp-shell ${
            geometry.hasWindowWall ? 'has-window-wall' : ''
          }`.trim()}
          data-room-profile={selectedRoom.roomProfile}
        >
          <div className="pl-spatial-room-front pl-bp-wall-top">
            <div className="pl-spatial-room-door pl-bp-door-tag" data-testid="room-door">
              <Icon name="pl-leave" size={16} />
              <span>{extraCopy.level3.entranceDoorLabel}</span>
            </div>

            {geometry.hasPodium && (
              <div className="pl-spatial-room-podium pl-bp-podium" data-testid="room-podium">
                <span>{extraCopy.level3.podiumBoardLabel}</span>
              </div>
            )}

            {geometry.hasBookshelves && (
              <div
                className="pl-spatial-room-bookshelves pl-bp-podium"
                data-testid="room-bookshelves"
              >
                <span>{extraCopy.level3.librarianZoneLabel}</span>
                <span>
                  {geometry.isGroupPodLayout
                    ? extraCopy.level3.groupPodLabel
                    : profileCopy.label}
                </span>
              </div>
            )}
          </div>

          <div className="pl-spatial-room-blueprint-grid">
            <div
              className="pl-spatial-room-side-wall is-corridor pl-bp-wall-left"
              data-testid="room-wall-corridor"
            >
              <span className="pl-bp-vertical-label">
                {extraCopy.level3.corridorPowerWallLabel}
              </span>
            </div>

            <div className="pl-spatial-room-center-col">
              <div className="pl-spatial-desk-grid" style={gridStyle}>
                {sortedDesks.map((item) => {
                  const { desk } = item;
                  const isSelected =
                    desk.id === selectedDeskId || desk.isSelected === true;
                  const isUserActive =
                    desk.id === activeUserDeskId || desk.isUserActive === true;
                  const isFilteredOut = desk.matchesFilter === false;
                  const statusLabel = t.outletMap.deskStatuses[desk.status];
                  const zoneLabel = t.outletMap.deskZones[desk.zone];
                  const plugs = buildPlugSquares(desk, isUserActive);

                  const statusClass =
                    desk.status === 'AVAILABLE'
                      ? 'pl-desk-tile--available'
                      : desk.status === 'IN_USE'
                        ? 'pl-desk-tile--in-use'
                        : desk.status === 'MAINTENANCE'
                          ? 'pl-desk-tile--maintenance'
                          : 'pl-desk-tile--no-outlet';

                  const ratioText = !desk.hasOutlet || desk.status === 'NO_OUTLET'
                    ? t.spatial.blueprint.noOutletTag
                    : desk.status === 'MAINTENANCE'
                      ? t.spatial.blueprint.maintenanceTag
                      : desk.freePorts > 0
                        ? t.spatial.blueprint.portsRatioFree(desk.freePorts, desk.totalPorts)
                        : t.spatial.blueprint.portsRatioFull(desk.totalPorts);

                  const isCameraDetected = desk.provenance === 'CAMERA';
                  const hasEmptyAdvisory = desk.advisoryFlag === 'CHECKED_IN_EMPTY_LONG';
                  const baseAria = extraCopy.level3.deskAria(
                    desk.deskCode,
                    statusLabel,
                    zoneLabel,
                    desk.freePorts,
                    desk.totalPorts,
                    isFilteredOut,
                  );
                  const ariaParts = [baseAria];
                  if (isCameraDetected) {
                    ariaParts.push(t.outletMap.cameraDetectedBadge);
                  }
                  if (hasEmptyAdvisory) {
                    ariaParts.push(t.outletMap.advisoryCheckedInEmptyLong);
                  }

                  return (
                    <button
                      key={desk.id}
                      type="button"
                      className={[
                        'pl-desk-tile',
                        statusClass,
                        isCameraDetected ? 'pl-desk-tile--camera-detected' : '',
                        isSelected ? 'pl-desk-tile--selected' : '',
                        isUserActive ? 'pl-desk-tile--user-active' : '',
                        isFilteredOut ? 'pl-desk-tile--dimmed' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-pressed={isSelected}
                      aria-label={ariaParts.join(', ')}
                      data-desk-status={desk.status}
                      data-desk-provenance={desk.provenance ?? 'DEFAULT'}
                      data-filtered-match={isFilteredOut ? 'false' : 'true'}
                      data-elevation-step={item.elevationStep.toFixed(2)}
                      onClick={() => onSelectDesk(desk.id)}
                    >
                      <div className="pl-desk-tile-top">
                        <span className="pl-desk-code">{desk.deskCode}</span>
                        <StatusMarker status={mapDeskStatusToLegend(desk.status)} />
                      </div>

                      <div className="pl-desk-meta-row">
                        <span className="pl-bp-desk-ratio pl-tabular">{ratioText}</span>
                      </div>

                      <span className="pl-bp-desk-zone">{zoneLabel}</span>

                      {plugs.length > 0 && (
                        <div
                          className="pl-plug-strip"
                          aria-label={t.spatial.blueprint.plugStripAria}
                        >
                          {plugs.map((plugState, plugIdx) => {
                            const tooltip =
                              plugState === 'mine'
                                ? t.spatial.blueprint.plugMineTooltip
                                : plugState === 'occupied'
                                  ? t.spatial.blueprint.plugOccupiedTooltip
                                  : plugState === 'fault'
                                    ? t.spatial.blueprint.plugFaultTooltip
                                    : t.spatial.blueprint.plugFreeTooltip;
                            return (
                              <span
                                key={`${desk.id}-plug-${plugIdx}`}
                                className={`pl-plug-sq is-${plugState}`}
                                title={tooltip}
                                aria-hidden="true"
                              />
                            );
                          })}
                        </div>
                      )}

                      {selectedRoom.roomProfile === 'LECTURE_TIERED' &&
                        item.elevationStep > 0 && (
                          <span className="pl-desk-tier-tag">
                            +{item.elevationStep.toFixed(2)}m
                          </span>
                        )}

                      {isFilteredOut && (
                        <span className="pl-desk-filtered-tag">
                          {extraCopy.level3.filteredOutBadge}
                        </span>
                      )}

                      {isUserActive && (
                        <span className="pl-chip">{extraCopy.level3.userActiveBadge}</span>
                      )}

                      {isCameraDetected && (
                        <span
                          className="pl-desk-camera-badge"
                          data-testid={`desk-camera-badge-${desk.deskCode}`}
                        >
                          <StatusMarker status="camera-detected" />
                          <span>{t.outletMap.cameraDetectedBadge}</span>
                        </span>
                      )}

                      {hasEmptyAdvisory && (
                        <span
                          className="pl-desk-advisory-badge"
                          data-testid={`desk-advisory-badge-${desk.deskCode}`}
                        >
                          <Icon name="pl-alert" size={16} />
                          <span>{t.outletMap.advisoryCheckedInEmptyLong}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pl-spatial-room-center-note">
                <span>{extraCopy.level3.centerZoneLabel}</span>
                {selectedRoom.roomProfile === 'LECTURE_TIERED' && (
                  <span> · {extraCopy.level3.tieredHint}</span>
                )}
              </div>
            </div>

            {geometry.hasWindowWall && (
              <div
                className="pl-spatial-room-side-wall is-window pl-bp-wall-right"
                data-testid="room-wall-window"
              >
                <span className="pl-bp-vertical-label">
                  {extraCopy.level3.windowWallLandmarkLabel}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Inline 4-Channel Color-Blind-Safe Floorplan Legend (FB No.7) */}
        <div className="pl-bp-legend" aria-label={t.legendSectionTitle}>
          {t.legendItems
            .filter((item) => item.status !== 'powerbank-ready')
            .map((item) => (
              <span key={item.status} className="pl-bp-legend-item">
                <StatusMarker status={item.status} />
                <span>{item.label}</span>
              </span>
            ))}
          <span className="pl-bp-legend-item">
            <span className="pl-plug-sq is-mine" aria-hidden="true" />
            <span>{t.spatial.blueprint.legendActiveDesk}</span>
          </span>
        </div>
        </>
        )}
      </div>
    </div>
  );
}
