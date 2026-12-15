import { ComplexSvg, type ComplexSvgName } from '../../components/Icon/ComplexSvg';
import { Icon } from '../../components/Icon/Icon';
import { StatusMarker } from '../../components/Icon/StatusMarker';
import { pickLocalizedName, useI18n } from '../../i18n';
import type {
  CampusBuildingItem,
  CounterFloorItem,
  RoomFloorItem,
} from './contracts';
import { getSpatialCopy, resolveBuildingZoneLabel } from './spatialI18n';

export interface BuildingBlueprint2DProps {
  readonly mode: 'isometric' | '2d';
  readonly buildings: readonly CampusBuildingItem[];
  readonly selectedBuildingCode: string | null;
  readonly selectedFloorNumber: number | null;
  readonly onSelectFloor: (floorNumber: number) => void;
  readonly buildingRooms: readonly RoomFloorItem[];
  readonly buildingCounters: readonly CounterFloorItem[];
  readonly onSelectRoom?: (roomCode: string) => void;
  readonly onSelectCounter?: (counterId: number) => void;
  readonly ariaLabel: string;
}

function resolveBuildingSvg(code: string): ComplexSvgName {
  switch (code) {
    case 'TQB':
      return 'building-silhouette-tqb';
    case 'C7':
      return 'building-silhouette-c7';
    case 'TC':
      return 'building-silhouette-tc';
    case 'D4':
      return 'building-silhouette-d4';
    default:
      return 'building-silhouette-d9';
  }
}

export function BuildingBlueprint2D({
  mode,
  buildings,
  selectedBuildingCode,
  selectedFloorNumber,
  onSelectFloor,
  buildingRooms,
  buildingCounters,
  onSelectCounter,
  ariaLabel,
}: BuildingBlueprint2DProps) {
  const { language, t } = useI18n();
  const extraCopy = getSpatialCopy(language);
  const activeBuilding =
    buildings.find((item) => item.code === selectedBuildingCode) ?? null;
  const isViewOnly = activeBuilding?.viewOnly ?? !(activeBuilding?.powerLinkEnabled ?? true);
  const totalFloors = Math.max(1, activeBuilding?.floors ?? 5);
  const floorsDesc = Array.from({ length: totalFloors }, (_, idx) => totalFloors - idx);

  return (
    <div
      className="pl-spatial-viewport pl-spatial-viewport-frame"
      role="region"
      aria-label={ariaLabel}
      data-spatial-mode={mode}
      data-spatial-level="building"
    >
      <div className="pl-spatial-level2">
        <div className="pl-spatial-level2-header">
          <div>
            <h3 className="pl-spatial-level2-title">
              {activeBuilding
                ? `${activeBuilding.code} — ${pickLocalizedName(language, activeBuilding)}`
                : extraCopy.level2.floorsHeading}
            </h3>
            {activeBuilding && (
              <p className="pl-spatial-level2-meta">
                {resolveBuildingZoneLabel(language, t, activeBuilding.zone)} ·{' '}
                {isViewOnly ? (
                  <span className="pl-chip">{t.spatial.contextualCard.viewOnlyBadge}</span>
                ) : (
                  <span className="pl-tabular">
                    {t.spatial.buildingSummaryPorts(
                      activeBuilding.availablePortsCount,
                      activeBuilding.totalDesks,
                    )}
                  </span>
                )}
              </p>
            )}
          </div>
          {activeBuilding && (
            <ComplexSvg
              name={resolveBuildingSvg(activeBuilding.code)}
              width={120}
              height={84}
            />
          )}
        </div>

        <div className="pl-bp-cutaway-frame">
          <div className="pl-bp-roof-crown">
            <span>{t.spatial.blueprint.roofCrownLabel}</span>
            <span className="pl-mono pl-tabular">
              {t.spatial.controls.floorChipLabel(activeBuilding?.floors ?? totalFloors)}
            </span>
          </div>

          <div className="pl-bp-cutaway-body">
            <div className="pl-bp-stair-core" aria-hidden="true">
              <span>{t.spatial.blueprint.stairCoreLabel}</span>
            </div>

            <div className="pl-spatial-floor-stack">
              {floorsDesc.map((floorNum) => {
                const isSelected = floorNum === selectedFloorNumber;
                const floorCounters = buildingCounters.filter(
                  (counter) => counter.floorNumber === floorNum,
                );
                const floorRooms = buildingRooms.filter(
                  (room) => room.floorNumber === floorNum,
                );
                const floorFn = activeBuilding?.floorFunctions?.find(
                  (fn) => fn.floorNumber === floorNum,
                );
                const floorFnLabel = floorFn
                  ? pickLocalizedName(language, {
                      nameVi: floorFn.labelVi,
                      nameEn: floorFn.labelEn,
                      nameJa: floorFn.labelJa,
                    })
                  : null;
                const hasCounter = floorCounters.length > 0;
                const hasRooms = floorRooms.length > 0;

                return (
                  <div
                    key={floorNum}
                    data-floor-number={floorNum}
                    className={[
                      'pl-spatial-floor-layer',
                      isSelected ? 'pl-spatial-floor-layer--selected' : '',
                      hasCounter ? 'pl-spatial-floor-layer--counter' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <div className="pl-spatial-floor-row">
                      <div className="pl-bp-floor-controls">
                        <button
                          type="button"
                          className="pl-spatial-floor-btn"
                          aria-pressed={isSelected}
                          onClick={() => onSelectFloor(floorNum)}
                        >
                          <Icon name="pl-layers" size={16} />
                          <span className="pl-tabular">
                            {t.spatial.controls.floorOption(floorNum)}
                          </span>
                          {isSelected && (
                            <span className="pl-chip">{extraCopy.level2.floorBadgeActive}</span>
                          )}
                        </button>
                        {floorFnLabel && (
                          <span className="pl-bp-floor-kind" data-testid={`floor-fn-${floorNum}`}>
                            {floorFnLabel}
                          </span>
                        )}
                        {hasCounter && (
                          <span className="pl-bp-floor-kind is-counter">
                            {t.spatial.blueprint.counterFloorTag}
                          </span>
                        )}
                        {hasRooms && (
                          <span className="pl-bp-floor-kind is-study">
                            {extraCopy.level2.roomCountBadge(floorRooms.length)}
                          </span>
                        )}
                      </div>

                      <div className="pl-spatial-floor-items">
                        {floorCounters.map((counter) => {
                          const counterContent = (
                            <>
                              <StatusMarker status="powerbank-ready" />
                              <span>{counter.code}</span>
                              <span>
                                {extraCopy.level2.batteriesRatio(
                                  counter.availableBatteries,
                                  counter.totalBatteries,
                                )}
                              </span>
                              <span className="pl-bp-counter-cords">
                                {extraCopy.level2.cordsRatio(
                                  counter.availableExtensionCords,
                                  counter.totalExtensionCords,
                                )}
                              </span>
                            </>
                          );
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
                              {counterContent}
                            </button>
                          ) : (
                            <span key={counter.id} className="pl-spatial-counter-pill">
                              {counterContent}
                            </span>
                          );
                        })}

                        {floorRooms.map((room) => {
                          const roomViewOnly = Boolean(room.viewOnly) || isViewOnly;
                          const freePorts = room.freePorts ?? 0;
                          const totalPorts = room.totalPorts ?? 0;
                          const isEstimated = room.isEstimated === true;
                          const profileLabel =
                            (t.roomProfiles[room.roomProfile] ?? t.roomProfiles.CLASSROOM_COMPACT)
                              .label;
                          return (
                            <span
                              key={room.code}
                              className="pl-spatial-room-pill"
                              data-room-code={room.code}
                              title={extraCopy.level2.enterFloorHint}
                            >
                              <Icon name="pl-desk" size={16} />
                              <span>{room.code}</span>
                              {roomViewOnly ? (
                                <span className="pl-bp-room-ports is-view-only">
                                  {t.spatial.contextualCard.viewOnlyBadge}
                                </span>
                              ) : (
                                <span
                                  className={`pl-bp-room-ports ${
                                    freePorts > 0 ? 'has-free' : 'is-full'
                                  }`}
                                >
                                  {freePorts}/{totalPorts} {t.common.portsUnit}
                                </span>
                              )}
                              <span className="pl-bp-room-profile-tag">{profileLabel}</span>
                              {isEstimated && (
                                <span
                                  className="pl-bp-estimated-badge"
                                  data-testid="room-estimated-badge"
                                  title={t.outletMap.estimatedNote}
                                >
                                  {t.outletMap.estimatedBadge}
                                </span>
                              )}
                            </span>
                          );
                        })}

                        {!hasCounter && !hasRooms && !floorFnLabel && (
                          <span className="pl-spatial-level2-meta">
                            {extraCopy.level2.noRoomsOnFloor}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pl-bp-ground-plinth">
            <span>{t.spatial.blueprint.groundPlinthLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
