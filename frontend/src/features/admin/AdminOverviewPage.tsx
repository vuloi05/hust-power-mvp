import { useCallback, useEffect, useState } from 'react';
import {
  getAdminLendingSettings,
  getAdminOverview,
  isAbortError,
  patchAdminLendingSettings,
  type ApiClient,
} from '../../api';
import type { AdminLendingSettingsView, AdminOverviewResponse } from '../../api/types';
import { Icon } from '../../components/Icon';
import {
  pickLocalizedLocationNote,
  translateProblemError,
  translateShiftCode,
  useI18n,
} from '../../i18n';
import { Link } from '../../router';

export interface AdminOverviewPageProps {
  readonly apiClient: ApiClient;
  readonly onUnauthorized?: () => void;
  readonly onPolicyUpdated?: () => void | Promise<void>;
}

export function AdminOverviewPage({
  apiClient,
  onUnauthorized,
  onPolicyUpdated,
}: AdminOverviewPageProps) {
  const { language, t } = useI18n();
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [lendingSettings, setLendingSettings] = useState<AdminLendingSettingsView | null>(null);
  const [savingPolicy, setSavingPolicy] = useState<boolean>(false);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  const handleRefresh = useCallback(() => {
    setReloadSeq((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOverview() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const [data, settingsData] = await Promise.all([
          getAdminOverview(apiClient, controller.signal),
          getAdminLendingSettings(apiClient, controller.signal).catch(() => null),
        ]);
        if (!controller.signal.aborted) {
          setOverview(data);
          setLendingSettings(settingsData);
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

    void loadOverview();
    return () => controller.abort();
  }, [apiClient, onUnauthorized, reloadSeq, t]);

  return (
    <div className="pl-admin-shell">
      <div className="pl-panel">
        <div className="pl-panel-header">
          <h2 className="pl-panel-title">
            <Icon name="pl-shield" size={20} />
            <span>{t.admin.tabs.overview}</span>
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

        {errorMsg && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {isLoading && !overview && <p className="pl-note">{t.common.loading}</p>}

        {overview && (
          <>
            <div className="pl-admin-kpi-grid">
              <article className="pl-admin-kpi-card">
                <span className="pl-admin-kpi-label">{t.admin.overview.activeBuildingsKpi}</span>
                <strong className="pl-admin-kpi-value">
                  {overview.enabledBuildings} / {overview.totalBuildings}
                </strong>
                <span className="pl-admin-kpi-meta pl-tabular">
                  {t.admin.overview.currentShiftLabel}:{' '}
                  {translateShiftCode(t, overview.currentShiftCode)}
                </span>
              </article>

              <article className="pl-admin-kpi-card">
                <span className="pl-admin-kpi-label">{t.admin.overview.freePortsKpi}</span>
                <strong className="pl-admin-kpi-value">
                  {overview.freeOutletPorts} / {overview.totalOutletPorts}
                </strong>
                <span className="pl-admin-kpi-meta pl-tabular">
                  {t.admin.overview.desksWithOutletsMeta(
                    overview.desksWithOutlets,
                    overview.totalDesks,
                  )}
                </span>
              </article>

              <article className="pl-admin-kpi-card">
                <span className="pl-admin-kpi-label">{t.admin.overview.activeSessionsKpi}</span>
                <strong className="pl-admin-kpi-value">{overview.activeDeskSessions}</strong>
                <span className="pl-admin-kpi-meta pl-tabular">
                  {t.admin.overview.maintenanceDesksKpi}: {overview.maintenanceDesksCount}
                </span>
              </article>

              <article className="pl-admin-kpi-card">
                <span className="pl-admin-kpi-label">{t.admin.overview.batteriesKpi}</span>
                <strong className="pl-admin-kpi-value">
                  {overview.availableBatteries} / {overview.totalBatteries}
                </strong>
                <span className="pl-admin-kpi-meta pl-tabular">
                  {t.admin.overview.cordsKpi}: {overview.availableExtensionCords} /{' '}
                  {overview.totalExtensionCords}
                </span>
              </article>

              <article className="pl-admin-kpi-card">
                <span className="pl-admin-kpi-label">{t.admin.overview.holdsLoansKpi}</span>
                <strong className="pl-admin-kpi-value">
                  {overview.activeHolds} / {overview.activeLoans}
                </strong>
                <span className="pl-admin-kpi-meta pl-tabular">
                  {t.lending.loanStatuses.OVERDUE}: {overview.overdueLoans}
                </span>
              </article>

              <article className="pl-admin-kpi-card">
                <span className="pl-admin-kpi-label">{t.admin.overview.openReportsKpi}</span>
                <strong className="pl-admin-kpi-value">{overview.openReportsCount}</strong>
                <Link to="/admin/reports" className="pl-btn pl-ws-compact-btn pl-admin-kpi-cta">
                  {t.admin.overview.reviewReportsCta}
                </Link>
              </article>
            </div>

            <div className="pl-ws-history-block">
              <h3 className="pl-ws-subheading">
                <Icon name="pl-power-bank" size={16} />
                <span>{t.admin.overview.countersHeading}</span>
              </h3>
              <div className="pl-admin-table-wrap">
                <table className="pl-admin-table">
                  <thead>
                    <tr>
                      <th>{t.admin.overview.counterCodeCol}</th>
                      <th>{t.admin.overview.counterLocationCol}</th>
                      <th>{t.admin.overview.batteriesCol}</th>
                      <th>{t.admin.overview.cordsCol}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.counters.map((counter) => (
                      <tr key={counter.id}>
                        <td className="pl-mono pl-tabular">{counter.code}</td>
                        <td>
                          {counter.buildingCode} · {pickLocalizedLocationNote(language, counter)}
                        </td>
                        <td className="pl-mono pl-tabular">
                          {counter.availableBatteries} / {counter.totalBatteries}
                        </td>
                        <td className="pl-mono pl-tabular">
                          {counter.availableExtensionCords} / {counter.totalExtensionCords}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {lendingSettings && (
              <div className="pl-ws-history-block" data-testid="admin-lending-policy-card">
                <h3 className="pl-ws-subheading">{t.admin.overview.lendingPolicyHeading}</h3>
                {policyNotice && (
                  <p className="pl-ws-inline-success" role="status">
                    {policyNotice}
                  </p>
                )}
                <label className="pl-ws-checkbox-pill">
                  <input
                    type="checkbox"
                    data-testid="admin-walkin-toggle"
                    checked={lendingSettings.allowWalkInUnregisteredCheckout}
                    disabled={savingPolicy}
                    onChange={(e) => {
                      const nextVal = e.target.checked;
                      setSavingPolicy(true);
                      setPolicyNotice(null);
                      setErrorMsg(null);
                      void patchAdminLendingSettings(
                        { allowWalkInUnregisteredCheckout: nextVal },
                        apiClient,
                      )
                        .then((updated) => {
                          setLendingSettings(updated);
                          setPolicyNotice(t.admin.overview.walkInSaveSuccess);
                          void onPolicyUpdated?.();
                        })
                        .catch((err) => {
                          setErrorMsg(translateProblemError(t, err));
                        })
                        .finally(() => {
                          setSavingPolicy(false);
                        });
                    }}
                  />
                  <span>{t.admin.overview.walkInToggleLabel}</span>
                </label>
                <p className="pl-note pl-ws-compact-note">
                  {t.admin.overview.maxRestockCapNote(lendingSettings.maxRestockDelta)}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
