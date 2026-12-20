import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { memo, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import type {
  CurrentShiftsResponse,
  DeskSessionResponse,
  DeskStatus,
  OutletPort,
  OutletType,
  ReportableDeskStatus,
  RoomDetail,
} from '../../api/types';
import { hasActiveBrandSplash } from '../../components/BrandSplash';
import { Icon, StatusMarker, type IconName, type LegendStatus } from '../../components/Icon';
import { Select, type SelectOption } from '../../components/Select';
import { formatLocaleTimestamp, pickLocalizedName, useI18n } from '../../i18n';
import { Link, useLocation } from '../../router';
import { DataSourceNote, type DeskItem } from '../spatial';

export interface DeskInspectorDrawerProps {
  readonly desk: DeskItem | null;
  readonly roomCode: string | null;
  readonly activeUserDeskId: number | null;
  readonly activeDesk?: DeskSessionResponse | null;
  readonly activeDeskPortCount?: number;
  readonly shiftsData?: CurrentShiftsResponse | null;
  readonly isAuthenticated?: boolean;
  readonly onClose: () => void;
  readonly onCheckIn: (deskId: number, portCount: number) => Promise<void>;
  readonly onSwitchDesk?: (newDeskId: number, portCount: number) => Promise<void>;
  readonly onLeaveDesk: () => Promise<void>;
  readonly onReport: (
    deskId: number,
    reportedStatus: ReportableDeskStatus,
    note?: string,
  ) => Promise<void>;
  readonly onJumpToLending: () => void;
  readonly isCheckingIn: boolean;
  readonly isSwitchingDesk?: boolean;
  readonly isLeaving: boolean;
  readonly isReporting: boolean;
  readonly reportSuccess: boolean;
  readonly rateLimitRemainingSeconds: number;
  readonly viewOnlyRoom?: RoomDetail | null;
  readonly nearestActiveBuildingCode?: string;
  readonly nearestActiveDistanceMeters?: number;
  readonly onJumpToNearestPowerLink?: (targetBuildingCode: string) => void;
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

function mapStatusChipClass(status: DeskStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'pl-chip-up';
    case 'MAINTENANCE':
      return 'pl-chip-down';
    case 'IN_USE':
      return 'pl-chip-loading';
    default:
      return '';
  }
}

function mapOutletIcon(type: OutletType): IconName {
  switch (type) {
    case 'TWO_PIN':
      return 'pl-plug-2pin';
    case 'THREE_PIN':
      return 'pl-plug-3pin';
    case 'USB_C':
      return 'pl-usb-c';
  }
}

function summarizeDeskHardware(
  ports: readonly OutletPort[],
  outletTypes: readonly OutletType[],
  typeLabels: Record<OutletType, string>,
): string {
  if (ports.length > 0) {
    const counts = new Map<OutletType, number>();
    for (const port of ports) {
      counts.set(port.outletType, (counts.get(port.outletType) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([type, count]) => `${count}x ${typeLabels[type]}`)
      .join(' · ');
  }
  if (outletTypes.length > 0) {
    return outletTypes.map((type) => typeLabels[type]).join(' · ');
  }
  return '';
}

interface DeskInspectorBodyProps {
  readonly desk: DeskItem;
  readonly roomCode: string | null;
  readonly activeUserDeskId: number | null;
  readonly activeDesk: DeskSessionResponse | null;
  readonly activeDeskPortCount: number;
  readonly shiftsData: CurrentShiftsResponse | null;
  readonly isAuthenticated: boolean;
  readonly onClose: () => void;
  readonly onCheckIn: (deskId: number, portCount: number) => Promise<void>;
  readonly onSwitchDesk?: (newDeskId: number, portCount: number) => Promise<void>;
  readonly onLeaveDesk: () => Promise<void>;
  readonly onReport: (
    deskId: number,
    reportedStatus: ReportableDeskStatus,
    note?: string,
  ) => Promise<void>;
  readonly onJumpToLending: () => void;
  readonly isCheckingIn: boolean;
  readonly isSwitchingDesk: boolean;
  readonly isLeaving: boolean;
  readonly isReporting: boolean;
  readonly reportSuccess: boolean;
  readonly rateLimitRemainingSeconds: number;
  readonly viewOnlyRoom?: RoomDetail | null;
  readonly nearestActiveBuildingCode?: string;
  readonly nearestActiveDistanceMeters?: number;
  readonly onJumpToNearestPowerLink?: (targetBuildingCode: string) => void;
}

function DeskInspectorBody({
  desk,
  roomCode,
  activeUserDeskId,
  activeDesk,
  activeDeskPortCount,
  shiftsData,
  isAuthenticated,
  onClose,
  onCheckIn,
  onSwitchDesk,
  onLeaveDesk,
  onReport,
  onJumpToLending,
  isCheckingIn,
  isSwitchingDesk,
  isLeaving,
  isReporting,
  reportSuccess,
  rateLimitRemainingSeconds,
}: DeskInspectorBodyProps) {
  const { language, t } = useI18n();
  const { pathname, search } = useLocation();
  const loginReturnTarget = `/login?next=${encodeURIComponent(`${pathname}${search}`)}`;
  const portCountId = useId();
  const reportStatusId = useId();
  const reportNoteId = useId();

  const [portCount, setPortCount] = useState<number>(1);
  const [reportedStatus, setReportedStatus] = useState<ReportableDeskStatus>('AVAILABLE');
  const [reportNote, setReportNote] = useState<string>('');
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (
          hasActiveBrandSplash() ||
          (typeof document !== 'undefined' &&
            (document.querySelector('[data-pl-select-open="true"]') !== null ||
              document.querySelector('.pl-ai-drawer') !== null))
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [onClose]);

  const maxSelectablePorts = Math.max(1, Math.min(4, desk.freePorts));
  const effectivePortCount = Math.min(Math.max(1, portCount), maxSelectablePorts);
  const portCountOptions = useMemo<readonly SelectOption<string>[]>(
    () =>
      Array.from({ length: maxSelectablePorts }, (_, i) => {
        const count = String(i + 1);
        return { value: count, label: count };
      }),
    [maxSelectablePorts],
  );
  const reportStatusOptions = useMemo<readonly SelectOption<ReportableDeskStatus>[]>(
    () => [
      { value: 'AVAILABLE', label: t.outletMap.deskStatuses.AVAILABLE },
      { value: 'IN_USE', label: t.outletMap.deskStatuses.IN_USE },
      { value: 'MAINTENANCE', label: t.outletMap.deskStatuses.MAINTENANCE },
    ],
    [
      t.outletMap.deskStatuses.AVAILABLE,
      t.outletMap.deskStatuses.IN_USE,
      t.outletMap.deskStatuses.MAINTENANCE,
    ],
  );
  const effectiveActiveDeskId =
    activeDesk?.status === 'ACTIVE' ? activeDesk.deskId : activeUserDeskId;
  const isUserHoldingThisDesk = effectiveActiveDeskId === desk.id;
  const isHoldingAnotherDesk =
    effectiveActiveDeskId !== null && effectiveActiveDeskId !== desk.id;
  const canAcquireDesk =
    desk.hasOutlet &&
    desk.status === 'AVAILABLE' &&
    desk.freePorts > 0 &&
    !isUserHoldingThisDesk;
  const isCheckInWindowOpen = shiftsData
    ? (shiftsData.checkInOpen ??
      (shiftsData.currentShift !== null && shiftsData.currentShift.code !== 'BETWEEN_SHIFTS'))
    : true;
  const rateLimited = rateLimitRemainingSeconds > 0;

  const hardwareSummary = useMemo(
    () =>
      summarizeDeskHardware(
        desk.ports,
        desk.outletTypes,
        t.outletMap.outletTypes,
      ),
    [desk.outletTypes, desk.ports, t.outletMap.outletTypes],
  );
  const pluggedInPortIds = useMemo(() => {
    const ids = new Set<number>();
    if (isUserHoldingThisDesk && desk.ports.length > 0) {
      const claimedPorts = [...desk.ports]
        .sort((a, b) => a.portIndex - b.portIndex)
        .filter((port) => port.status === 'IN_USE')
        .slice(0, Math.max(1, activeDeskPortCount));
      for (const claimed of claimedPorts) {
        ids.add(claimed.id);
      }
    }
    return ids;
  }, [activeDeskPortCount, desk.ports, isUserHoldingThisDesk]);

  const handleReportSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void onReport(desk.id, reportedStatus, reportNote);
  };

  return (
    <m.aside
      key={`desk-${desk.id}`}
      className="pl-panel pl-ws-inspector-card"
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 18 }}
      transition={{ duration: 0.2 }}
      aria-labelledby="pl-desk-inspector-heading"
    >
          <div className="pl-panel-header">
            <div>
              <h2 id="pl-desk-inspector-heading" className="pl-panel-title pl-tabular">
                <Icon name="pl-desk" size={20} />
                <span>
                  {roomCode ? `${roomCode} · ` : ''}
                  {desk.deskCode}
                </span>
              </h2>
              <p className="pl-ws-inspector-subtitle">
                {t.outletMap.deskZones[desk.zone]}
              </p>
            </div>
            <button
              type="button"
              className="pl-btn pl-ws-compact-btn"
              onClick={onClose}
              aria-label={t.common.close}
              title={t.common.close}
            >
              <Icon name="pl-close" size={16} />
            </button>
          </div>

          <div className="pl-ws-inspector-status-row">
            <span className={`pl-chip ${mapStatusChipClass(desk.status)}`}>
              <StatusMarker status={mapDeskStatusToLegend(desk.status)} />
              <span>{t.outletMap.deskStatuses[desk.status]}</span>
            </span>
            <span className="pl-chip pl-tabular">
              {t.outletMap.deskPortsFree(desk.freePorts, desk.totalPorts)}
            </span>
            {desk.provenance && (
              <span
                className={`pl-chip ${desk.provenance === 'CAMERA' ? 'pl-desk-camera-badge' : ''}`.trim()}
                data-testid="inspector-desk-provenance"
              >
                {desk.provenance === 'CAMERA' && <StatusMarker status="camera-detected" />}
                <span>{t.outletMap.provenances[desk.provenance]}</span>
              </span>
            )}
          </div>

          {desk.advisoryFlag === 'CHECKED_IN_EMPTY_LONG' && (
            <div
              className="pl-desk-advisory-badge"
              data-testid="inspector-advisory-empty-long"
              role="status"
            >
              <Icon name="pl-alert" size={16} />
              <span>{t.outletMap.advisoryCheckedInEmptyLong}</span>
            </div>
          )}

          {desk.extensionCordRecommended && (
            <div className="pl-ws-extension-hint">
              <span className="pl-chip pl-chip-loading">
                <Icon name="pl-extension-cord" size={16} />
                <span>{t.outletMap.extensionRecommendedBadge}</span>
              </span>
              {desk.ports.length > 0 && (
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  onClick={onJumpToLending}
                >
                  <Icon name="pl-power-bank" size={16} />
                  <span>{t.nav.tabLending}</span>
                </button>
              )}
            </div>
          )}

          {desk.activeHolderMasked && (
            <p className="pl-ws-meta-line pl-tabular">
              <span>{t.outletMap.activeHolderLabel}: </span>
              <strong>{desk.activeHolderMasked}</strong>
            </p>
          )}

          {desk.lastVerifiedAt && (
            <p className="pl-ws-meta-line pl-tabular">
              {t.common.lastUpdated(formatLocaleTimestamp(desk.lastVerifiedAt, language))}
            </p>
          )}

          {desk.visionObservedAt && (
            <p className="pl-ws-meta-line pl-tabular" data-testid="inspector-vision-observed">
              {t.outletMap.visionObservedLabel}:{' '}
              {formatLocaleTimestamp(desk.visionObservedAt, language)}
            </p>
          )}

          <section className="pl-ws-ports-section" aria-label={t.outletMap.portsBreakdownTitle}>
            <h3 className="pl-ws-subheading">
              <Icon name="pl-outlet" size={16} />
              <span>{t.outletMap.portsBreakdownTitle}</span>
            </h3>

            {hardwareSummary && (
              <p className="pl-ws-meta-line pl-tabular">
                {t.outletMap.hardwareSpecSummary(hardwareSummary)}
              </p>
            )}

            {desk.ports.length > 0 ? (
              <ul className="pl-ws-ports-list">
                {desk.ports.map((port) => {
                  const isPluggedByUser = pluggedInPortIds.has(port.id);
                  return (
                    <li
                      key={port.id}
                      className={`pl-ws-port-item ${isPluggedByUser ? 'is-user-plugged' : ''}`.trim()}
                    >
                      <span className="pl-ws-port-type">
                        <Icon name={mapOutletIcon(port.outletType)} size={16} />
                        <span className="pl-tabular">
                          {t.outletMap.portSlotLabel(port.portIndex)} ·{' '}
                          {t.outletMap.outletTypes[port.outletType]}
                        </span>
                      </span>
                      <span className="pl-ws-port-status-group">
                        <StatusMarker status={mapDeskStatusToLegend(port.status)} />
                        <span
                          className={`pl-chip ${
                            isPluggedByUser
                              ? 'pl-ws-port-chip--self'
                              : mapStatusChipClass(port.status)
                          }`}
                        >
                          {isPluggedByUser
                            ? t.outletMap.portStatusYouPluggedIn
                            : t.outletMap.deskStatuses[port.status]}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="pl-ws-no-ports-note" role="status">
                <p className="pl-note pl-ws-compact-note">{t.outletMap.noPortsHardwareNote}</p>
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  onClick={onJumpToLending}
                >
                  <Icon name="pl-power-bank" size={16} />
                  <span>{t.outletMap.roomFullBorrowPowerBankCta}</span>
                </button>
              </div>
            )}
          </section>

          {isUserHoldingThisDesk && (
            <div className="pl-ws-action-box">
              <button
                type="button"
                className="pl-btn pl-btn-primary pl-ws-full-btn"
                onClick={() => void onLeaveDesk()}
                disabled={isLeaving || isSwitchingDesk || rateLimited}
              >
                <Icon name="pl-leave" size={16} />
                <span>
                  {isLeaving
                    ? t.outletMap.leavingDeskButton
                    : t.outletMap.leaveDeskButton}
                </span>
              </button>
            </div>
          )}

          {canAcquireDesk && (
            <div className="pl-ws-action-box">
              {!isAuthenticated ? (
                <div className="pl-ws-guest-gate" data-testid="inspector-guest-checkin-gate">
                  <p className="pl-note">{t.outletMap.guestCheckInPrompt}</p>
                  <Link to={loginReturnTarget} className="pl-btn pl-btn-primary pl-ws-full-btn">
                    <Icon name="pl-user" size={16} />
                    <span>{t.nav.menuSignIn}</span>
                  </Link>
                </div>
              ) : (
                <>
                  {isHoldingAnotherDesk && activeDesk && (
                    <p className="pl-ws-switch-notice" role="status">
                      {t.outletMap.switchDeskNotice(activeDesk.deskCode, activeDesk.roomCode)}
                    </p>
                  )}
                  <div className="pl-ws-form-row">
                    <label htmlFor={portCountId} className="pl-ws-label">
                      {t.outletMap.checkInPortCountLabel}
                    </label>
                    <Select
                      id={portCountId}
                      className="pl-ws-select"
                      tabular
                      ariaLabel={t.outletMap.checkInPortCountLabel}
                      options={portCountOptions}
                      value={String(effectivePortCount)}
                      onChange={(nextValue) => setPortCount(Number(nextValue))}
                    />
                  </div>
                  {isHoldingAnotherDesk && onSwitchDesk ? (
                    <button
                      type="button"
                      className="pl-btn pl-btn-primary pl-ws-full-btn"
                      onClick={() => void onSwitchDesk(desk.id, effectivePortCount)}
                      disabled={
                        isCheckingIn ||
                        isLeaving ||
                        isSwitchingDesk ||
                        rateLimited ||
                        !isCheckInWindowOpen
                      }
                    >
                      <Icon name="pl-swap" size={16} />
                      <span>
                        {isSwitchingDesk
                          ? t.outletMap.switchingDeskButton
                          : t.outletMap.switchDeskButton}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pl-btn pl-btn-primary pl-ws-full-btn"
                      onClick={() => void onCheckIn(desk.id, effectivePortCount)}
                      disabled={
                        isCheckingIn ||
                        isLeaving ||
                        isSwitchingDesk ||
                        rateLimited ||
                        !isCheckInWindowOpen
                      }
                    >
                      <Icon name="pl-checkin" size={16} />
                      <span>
                        {isCheckingIn
                          ? t.outletMap.checkingInButton
                          : t.outletMap.checkInButton}
                      </span>
                    </button>
                  )}
                  {!isCheckInWindowOpen && (
                    <p className="pl-ws-inline-error" role="status">
                      {t.outletMap.checkInClosedOutsideWindows}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {desk.ports.length > 0 && (
            <section className="pl-ws-report-section" aria-label={t.outletMap.crowdReportTitle}>
            <button
              type="button"
              className="pl-btn pl-ws-full-btn pl-ws-report-toggle"
              aria-expanded={isReportOpen}
              onClick={() => setIsReportOpen((prev) => !prev)}
            >
              <Icon name="pl-report" size={16} />
              <span>{t.outletMap.crowdReportToggle}</span>
              <Icon
                name="pl-chevron-down"
                size={16}
                className={`pl-ws-chevron ${isReportOpen ? 'is-open' : ''}`.trim()}
              />
            </button>

            {reportSuccess && (
              <p className="pl-chip pl-chip-up" role="status">
                {t.outletMap.crowdReportSuccess}
              </p>
            )}

            {isReportOpen && !isAuthenticated && (
              <div className="pl-ws-guest-gate" data-testid="inspector-guest-report-gate">
                <p className="pl-note">{t.outletMap.guestReportPrompt}</p>
                <Link to={loginReturnTarget} className="pl-btn pl-btn-primary pl-ws-full-btn">
                  <Icon name="pl-user" size={16} />
                  <span>{t.nav.menuSignIn}</span>
                </Link>
              </div>
            )}

            {isReportOpen && isAuthenticated && (
              <form className="pl-ws-report-form" onSubmit={handleReportSubmit}>
                <h3 className="pl-ws-subheading">
                  <Icon name="pl-report" size={16} />
                  <span>{t.outletMap.crowdReportTitle}</span>
                </h3>

                <div className="pl-ws-form-row">
                  <label htmlFor={reportStatusId} className="pl-ws-label">
                    {t.outletMap.crowdReportStatusLabel}
                  </label>
                  <Select
                    id={reportStatusId}
                    className="pl-ws-select"
                    ariaLabel={t.outletMap.crowdReportStatusLabel}
                    options={reportStatusOptions}
                    value={reportedStatus}
                    onChange={(nextValue) => setReportedStatus(nextValue)}
                  />
                </div>

                <div className="pl-ws-form-row">
                  <label htmlFor={reportNoteId} className="pl-ws-label">
                    {t.outletMap.crowdReportNoteLabel}
                  </label>
                  <input
                    id={reportNoteId}
                    type="text"
                    className="pl-ws-input"
                    value={reportNote}
                    onChange={(event) => setReportNote(event.target.value)}
                    placeholder={t.outletMap.crowdReportNotePlaceholder}
                    maxLength={500}
                  />
                </div>

                <button
                  type="submit"
                  className="pl-btn pl-ws-full-btn"
                  disabled={isReporting || rateLimited}
                >
                  <Icon name="pl-report" size={16} />
                  <span>{t.outletMap.crowdReportSubmit}</span>
                </button>
              </form>
            )}
            </section>
          )}
        </m.aside>
  );
}

export const DeskInspectorDrawer = memo(function DeskInspectorDrawer({
  desk,
  roomCode,
  activeUserDeskId,
  activeDesk = null,
  activeDeskPortCount = 1,
  shiftsData = null,
  isAuthenticated = true,
  onClose,
  onCheckIn,
  onSwitchDesk,
  onLeaveDesk,
  onReport,
  onJumpToLending,
  isCheckingIn,
  isSwitchingDesk = false,
  isLeaving,
  isReporting,
  reportSuccess,
  rateLimitRemainingSeconds,
  viewOnlyRoom = null,
  nearestActiveBuildingCode,
  nearestActiveDistanceMeters,
  onJumpToNearestPowerLink,
}: DeskInspectorDrawerProps) {
  const { language, t } = useI18n();

  return (
    <>
      {desk && (
        <button
          type="button"
          className="pl-ws-inspector-backdrop"
          aria-label={t.outletMap.closeInspectorBackdrop}
          onClick={onClose}
        />
      )}
      {desk ? (
        <AnimatePresence mode="wait">
          <DeskInspectorBody
            key={desk.id}
            desk={desk}
            roomCode={roomCode}
            activeUserDeskId={activeUserDeskId}
            activeDesk={activeDesk}
            activeDeskPortCount={activeDeskPortCount}
            shiftsData={shiftsData}
            isAuthenticated={isAuthenticated}
            onClose={onClose}
            onCheckIn={onCheckIn}
            onSwitchDesk={onSwitchDesk}
            onLeaveDesk={onLeaveDesk}
            onReport={onReport}
            onJumpToLending={onJumpToLending}
            isCheckingIn={isCheckingIn}
            isSwitchingDesk={isSwitchingDesk}
            isLeaving={isLeaving}
            isReporting={isReporting}
            reportSuccess={reportSuccess}
            rateLimitRemainingSeconds={rateLimitRemainingSeconds}
          />
        </AnimatePresence>
      ) : viewOnlyRoom ? (
        <section
          key={`viewonly-${viewOnlyRoom.code}`}
          className="pl-panel pl-ws-inspector-empty"
          data-testid="viewonly-room-inspector"
          aria-label={t.spatial.blueprint.viewOnlyRoomHeaderTag}
        >
          <div className="pl-spatial-viewonly-room-tag">
            {t.spatial.blueprint.viewOnlyRoomHeaderTag}
          </div>
          <h2 className="pl-panel-title">
            <Icon name="pl-building" size={20} />
            <span>
              {viewOnlyRoom.code} — {pickLocalizedName(language, viewOnlyRoom)}
            </span>
          </h2>
          <p className="pl-note">
            {(t.roomProfiles[viewOnlyRoom.roomProfile] ?? t.roomProfiles.CLASSROOM_COMPACT).label}
            {viewOnlyRoom.capacitySeats !== null
              ? ` · ${viewOnlyRoom.capacitySeats} ${t.common.seatsUnit}`
              : ''}
          </p>
          <DataSourceNote
            sourceRef={viewOnlyRoom.sourceRef}
            fallbackBuildingCode={viewOnlyRoom.buildingCode}
            hasEstimatedCapacity={viewOnlyRoom.capacitySeats !== null}
            testIdPrefix="viewonly-room-source"
          />
          <p className="pl-note">{t.spatial.blueprint.viewOnlyRoomBody}</p>
          {nearestActiveBuildingCode && onJumpToNearestPowerLink && (
            <button
              type="button"
              className="pl-btn pl-btn-primary pl-ws-full-btn"
              onClick={() => onJumpToNearestPowerLink(nearestActiveBuildingCode)}
            >
              <Icon name="pl-building" size={16} />
              <span>
                {t.spatial.contextualCard.jumpNearestButton(
                  nearestActiveBuildingCode,
                  nearestActiveDistanceMeters,
                )}
              </span>
            </button>
          )}
        </section>
      ) : (
        <section
          key="desk-empty"
          className="pl-panel pl-ws-inspector-empty"
          aria-label={t.outletMap.deskInspectorTitle}
        >
          <h2 className="pl-panel-title">
            <Icon name="pl-desk" size={20} />
            <span>{t.outletMap.deskInspectorTitle}</span>
          </h2>
          <p className="pl-note">{t.outletMap.selectDeskPrompt}</p>
        </section>
      )}
    </>
  );
});
