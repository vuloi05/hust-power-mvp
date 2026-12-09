import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  getAdminReports,
  isAbortError,
  triageAdminReport,
  type ApiClient,
} from '../../api';
import type {
  AdminReportView,
  DeskStatusAction,
  ReportTriageStatus,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import { Select, type SelectOption } from '../../components/Select';
import { formatLocaleTimestamp, translateProblemError, useI18n } from '../../i18n';

export interface AdminReportsPageProps {
  readonly apiClient: ApiClient;
  readonly onUnauthorized?: () => void;
}

type StatusFilter = 'ALL' | ReportTriageStatus;

interface ReportTriageDraft {
  readonly status: Exclude<ReportTriageStatus, 'OPEN'>;
  readonly deskStatusAction: DeskStatusAction;
  readonly resolutionNote: string;
}

const DEFAULT_TRIAGE_DRAFT: ReportTriageDraft = {
  status: 'RESOLVED',
  deskStatusAction: 'KEEP',
  resolutionNote: '',
};

export function AdminReportsPage({ apiClient, onUnauthorized }: AdminReportsPageProps) {
  const { language, t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [reports, setReports] = useState<readonly AdminReportView[]>([]);
  const [drafts, setDrafts] = useState<Record<number, ReportTriageDraft>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const busyIdRef = useRef<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  const handleRefresh = useCallback(() => {
    setReloadSeq((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadReports() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await getAdminReports(
          statusFilter === 'ALL' ? undefined : statusFilter,
          apiClient,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setReports(res.reports);
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setErrorMsg(translateProblemError(t, error));
        if (
          typeof error === 'object' &&
          error !== null &&
          'status' in error &&
          (error as { status: number }).status === 401
        ) {
          onUnauthorized?.();
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadReports();
    return () => controller.abort();
  }, [apiClient, onUnauthorized, reloadSeq, statusFilter, t]);

  const getDraft = (id: number): ReportTriageDraft => drafts[id] ?? DEFAULT_TRIAGE_DRAFT;

  const triageStatusOptions = useMemo<
    readonly SelectOption<Exclude<ReportTriageStatus, 'OPEN'>>[]
  >(
    () => [
      { value: 'RESOLVED', label: t.admin.reports.filterStatuses.RESOLVED },
      { value: 'DISMISSED', label: t.admin.reports.filterStatuses.DISMISSED },
    ],
    [t.admin.reports.filterStatuses.DISMISSED, t.admin.reports.filterStatuses.RESOLVED],
  );

  const deskActionOptions = useMemo<readonly SelectOption<DeskStatusAction>[]>(
    () => [
      { value: 'KEEP', label: t.admin.reports.deskActions.KEEP },
      { value: 'SET_AVAILABLE', label: t.admin.reports.deskActions.SET_AVAILABLE },
      { value: 'SET_MAINTENANCE', label: t.admin.reports.deskActions.SET_MAINTENANCE },
    ],
    [
      t.admin.reports.deskActions.KEEP,
      t.admin.reports.deskActions.SET_AVAILABLE,
      t.admin.reports.deskActions.SET_MAINTENANCE,
    ],
  );

  const updateDraft = (id: number, patch: Partial<ReportTriageDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] ?? DEFAULT_TRIAGE_DRAFT),
        ...patch,
      },
    }));
  };

  const handleTriageSubmit = async (event: FormEvent<HTMLFormElement>, reportId: number) => {
    event.preventDefault();
    if (busyIdRef.current !== null || busyId !== null) {
      return;
    }
    const draft = getDraft(reportId);
    busyIdRef.current = reportId;
    setBusyId(reportId);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const updated = await triageAdminReport(
        reportId,
        {
          status: draft.status,
          deskStatusAction: draft.deskStatusAction,
          ...(draft.resolutionNote.trim()
            ? { resolutionNote: draft.resolutionNote.trim() }
            : {}),
        },
        apiClient,
      );
      setReports((prev) =>
        statusFilter === 'ALL'
          ? prev.map((r) => (r.id === updated.id ? updated : r))
          : prev.filter((r) => r.id !== updated.id),
      );
      setSuccessMsg(t.admin.reports.triageSuccess(updated.id));
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      busyIdRef.current = null;
      setBusyId(null);
    }
  };

  return (
    <div className="pl-admin-shell">
      <section className="pl-panel" aria-labelledby="pl-admin-reports-heading">
        <div className="pl-panel-header">
          <h2 id="pl-admin-reports-heading" className="pl-panel-title">
            <Icon name="pl-report" size={20} />
            <span>{t.admin.reports.heading}</span>
          </h2>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
            aria-label={t.common.refresh}
            title={t.common.refresh}
            onClick={handleRefresh}
            disabled={isLoading}
          >
            <Icon name="pl-refresh" size={16} />
            <span className="pl-btn-label-desktop">{t.common.refresh}</span>
          </button>
        </div>

        <div className="pl-admin-toolbar">
          <div className="pl-admin-filter-row" role="group" aria-label={t.admin.reports.heading}>
            {(['ALL', 'OPEN', 'RESOLVED', 'DISMISSED'] as const).map((filterValue) => {
              const isActive = statusFilter === filterValue;
              const label =
                filterValue === 'ALL'
                  ? t.admin.reports.filterAll
                  : t.admin.reports.filterStatuses[filterValue];
              return (
                <button
                  key={filterValue}
                  type="button"
                  className={`pl-btn pl-ws-compact-btn ${isActive ? 'pl-btn-primary' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => setStatusFilter(filterValue)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <p className="pl-chip pl-chip-up" role="status">
            <Icon name="pl-check" size={16} />
            <span>{successMsg}</span>
          </p>
        )}

        {isLoading && reports.length === 0 ? (
          <p className="pl-note" role="status">{t.common.loading}</p>
        ) : reports.length === 0 ? (
          <p className="pl-note" role="status">{t.admin.reports.emptyMessage}</p>
        ) : (
          <div className="pl-admin-card-list">
            {reports.map((report) => {
              const draft = getDraft(report.id);
              const isOpen = report.status === 'OPEN';
              return (
                <article key={report.id} className="pl-admin-report-card">
                  <div className="pl-panel-header">
                    <div>
                      <strong className="pl-tabular">
                        #{report.id} ·{' '}
                        {t.admin.reports.deskLocationLabel(
                          report.roomCode,
                          report.deskCode,
                          report.buildingCode,
                        )}
                      </strong>
                      <p className="pl-ws-meta-line pl-tabular">
                        {t.admin.reports.reporterLabel(report.studentCode)} ·{' '}
                        {formatLocaleTimestamp(report.createdAt, language)}
                      </p>
                    </div>
                    <span
                      className={`pl-chip ${
                        report.status === 'OPEN'
                          ? 'pl-chip-down'
                          : report.status === 'RESOLVED'
                            ? 'pl-chip-up'
                            : ''
                      }`}
                    >
                      {t.admin.reports.filterStatuses[report.status]}
                    </span>
                  </div>

                  <div className="pl-admin-row-actions">
                    <span className="pl-chip">
                      {t.admin.reports.reportedAsLabel}:{' '}
                      {t.outletMap.deskStatuses[report.reportedStatus]}
                    </span>
                    <span className="pl-chip">
                      {t.admin.reports.currentDeskLabel}:{' '}
                      {t.outletMap.deskStatuses[report.currentDeskStatus]}
                    </span>
                  </div>

                  {report.note && <p className="pl-note pl-ws-compact-note">{report.note}</p>}

                  {!report.deskHasOutlet && (
                    <p className="pl-ws-meta-line">{t.admin.reports.noOutletInvariantNote}</p>
                  )}

                  {isOpen ? (
                    <form
                      className="pl-ws-staff-form"
                      onSubmit={(event) => void handleTriageSubmit(event, report.id)}
                    >
                      <div className="pl-admin-form-grid">
                        <div className="pl-ws-form-row">
                          <label
                            htmlFor={`triage-status-${report.id}`}
                            className="pl-ws-label"
                          >
                            {t.admin.reports.triageStatusLabel}
                          </label>
                          <Select
                            id={`triage-status-${report.id}`}
                            className="pl-ws-select"
                            ariaLabel={t.admin.reports.triageStatusLabel}
                            options={triageStatusOptions}
                            value={draft.status}
                            onChange={(nextStatus) =>
                              updateDraft(report.id, {
                                status: nextStatus,
                              })
                            }
                          />
                        </div>

                        <div className="pl-ws-form-row">
                          <label
                            htmlFor={`triage-action-${report.id}`}
                            className="pl-ws-label"
                          >
                            {t.admin.reports.deskActionLabel}
                          </label>
                          <Select
                            id={`triage-action-${report.id}`}
                            className="pl-ws-select"
                            ariaLabel={t.admin.reports.deskActionLabel}
                            options={deskActionOptions}
                            value={draft.deskStatusAction}
                            onChange={(nextAction) =>
                              updateDraft(report.id, {
                                deskStatusAction: nextAction,
                              })
                            }
                          />
                        </div>

                        <div className="pl-ws-form-row">
                          <label
                            htmlFor={`triage-note-${report.id}`}
                            className="pl-ws-label"
                          >
                            {t.admin.reports.resolutionNoteLabel}
                          </label>
                          <input
                            id={`triage-note-${report.id}`}
                            type="text"
                            className="pl-ws-input"
                            value={draft.resolutionNote}
                            placeholder={t.admin.reports.resolutionNotePlaceholder}
                            maxLength={500}
                            onChange={(e) =>
                              updateDraft(report.id, { resolutionNote: e.target.value })
                            }
                          />
                        </div>
                      </div>

                      <div className="pl-admin-form-actions">
                        <button
                          type="submit"
                          className="pl-btn pl-btn-primary"
                          disabled={busyId === report.id}
                        >
                          <Icon name="pl-check" size={16} />
                          <span>{t.admin.reports.resolveButton}</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="pl-ws-meta-line">
                      {report.resolvedBy && report.resolvedAt && (
                        <span>
                          {t.admin.reports.resolvedMeta(
                            report.resolvedBy,
                            formatLocaleTimestamp(report.resolvedAt, language),
                          )}
                        </span>
                      )}
                      {report.resolutionNote && <span> · {report.resolutionNote}</span>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
