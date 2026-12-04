import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  getAdminBuildings,
  isAbortError,
  patchAdminBuilding,
  type ApiClient,
} from '../../api';
import type { AdminBuildingPatchRequest, AdminBuildingView } from '../../api/types';
import { Icon } from '../../components/Icon';
import {
  pickLocalizedName,
  translateBuildingZone,
  translateProblemError,
  useI18n,
} from '../../i18n';

export interface AdminBuildingsPageProps {
  readonly apiClient: ApiClient;
  readonly onUnauthorized?: () => void;
}

interface BuildingEditDraft {
  readonly code: string;
  readonly nameVi: string;
  readonly nameEn: string;
  readonly nameJa: string;
  readonly architecturalCues: string;
}

export function AdminBuildingsPage({ apiClient, onUnauthorized }: AdminBuildingsPageProps) {
  const { language, t } = useI18n();
  const [buildings, setBuildings] = useState<readonly AdminBuildingView[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const busyCodeRef = useRef<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<BuildingEditDraft | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  const nameViId = useId();
  const nameEnId = useId();
  const nameJaId = useId();
  const cuesId = useId();

  const handleRefresh = useCallback(() => {
    setReloadSeq((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadBuildings() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await getAdminBuildings(apiClient, controller.signal);
        if (!controller.signal.aborted) {
          setBuildings(res.buildings);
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

    void loadBuildings();
    return () => controller.abort();
  }, [apiClient, onUnauthorized, reloadSeq, t]);

  const handleTogglePowerLink = async (building: AdminBuildingView) => {
    if (busyCodeRef.current !== null || busyCode !== null) {
      return;
    }
    busyCodeRef.current = building.code;
    setBusyCode(building.code);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await patchAdminBuilding(
        building.code,
        { powerLinkEnabled: !building.powerLinkEnabled },
        apiClient,
      );
      setBuildings((prev) =>
        prev.map((item) => (item.code === updated.code ? updated : item)),
      );
      setSuccessMsg(t.admin.buildings.updateSuccess(updated.code));
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      busyCodeRef.current = null;
      setBusyCode(null);
    }
  };

  const openEditForm = (building: AdminBuildingView) => {
    setSuccessMsg(null);
    setErrorMsg(null);
    setEditDraft({
      code: building.code,
      nameVi: building.nameVi,
      nameEn: building.nameEn,
      nameJa: building.nameJa,
      architecturalCues: building.architecturalCues ?? '',
    });
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editDraft) {
      return;
    }
    const current = buildings.find((b) => b.code === editDraft.code);
    if (!current) {
      return;
    }

    if (
      !editDraft.nameVi.trim() ||
      !editDraft.nameEn.trim() ||
      !editDraft.nameJa.trim()
    ) {
      setSuccessMsg(null);
      setErrorMsg(t.admin.buildings.validationNamesRequired);
      return;
    }

    const payload: Record<string, string> = {};
    if (editDraft.nameVi.trim() !== current.nameVi) {
      payload.nameVi = editDraft.nameVi.trim();
    }
    if (editDraft.nameEn.trim() !== current.nameEn) {
      payload.nameEn = editDraft.nameEn.trim();
    }
    if (editDraft.nameJa.trim() !== current.nameJa) {
      payload.nameJa = editDraft.nameJa.trim();
    }
    if (
      editDraft.architecturalCues.trim() &&
      editDraft.architecturalCues.trim() !== (current.architecturalCues ?? '')
    ) {
      payload.architecturalCues = editDraft.architecturalCues.trim();
    }

    if (Object.keys(payload).length === 0) {
      setEditDraft(null);
      return;
    }

    if (busyCodeRef.current !== null || busyCode !== null) {
      return;
    }
    busyCodeRef.current = editDraft.code;
    setBusyCode(editDraft.code);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await patchAdminBuilding(
        editDraft.code,
        payload as AdminBuildingPatchRequest,
        apiClient,
      );
      setBuildings((prev) =>
        prev.map((item) => (item.code === updated.code ? updated : item)),
      );
      setSuccessMsg(t.admin.buildings.updateSuccess(updated.code));
      setEditDraft(null);
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      busyCodeRef.current = null;
      setBusyCode(null);
    }
  };

  return (
    <div className="pl-admin-shell">
      <section className="pl-panel">
        <div className="pl-panel-header">
          <h2 className="pl-panel-title">
            <Icon name="pl-building" size={20} />
            <span>{t.admin.buildings.heading}</span>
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

        {successMsg && (
          <p className="pl-chip pl-chip-up" role="status">
            <Icon name="pl-check" size={16} />
            <span>{successMsg}</span>
          </p>
        )}

        {editDraft && (
          <form className="pl-panel pl-ws-staff-form" onSubmit={handleSaveEdit}>
            <div className="pl-panel-header">
              <h3 className="pl-panel-title pl-tabular">{editDraft.code}</h3>
            </div>
            <div className="pl-admin-form-grid">
              <div className="pl-ws-form-row">
                <label htmlFor={nameViId} className="pl-ws-label">
                  {t.admin.buildings.nameViLabel}
                </label>
                <input
                  id={nameViId}
                  type="text"
                  className="pl-ws-input"
                  value={editDraft.nameVi}
                  onChange={(e) =>
                    setEditDraft((prev) => (prev ? { ...prev, nameVi: e.target.value } : null))
                  }
                  maxLength={160}
                  required
                />
              </div>
              <div className="pl-ws-form-row">
                <label htmlFor={nameEnId} className="pl-ws-label">
                  {t.admin.buildings.nameEnLabel}
                </label>
                <input
                  id={nameEnId}
                  type="text"
                  className="pl-ws-input"
                  value={editDraft.nameEn}
                  onChange={(e) =>
                    setEditDraft((prev) => (prev ? { ...prev, nameEn: e.target.value } : null))
                  }
                  maxLength={160}
                  required
                />
              </div>
              <div className="pl-ws-form-row">
                <label htmlFor={nameJaId} className="pl-ws-label">
                  {t.admin.buildings.nameJaLabel}
                </label>
                <input
                  id={nameJaId}
                  type="text"
                  className="pl-ws-input"
                  value={editDraft.nameJa}
                  onChange={(e) =>
                    setEditDraft((prev) => (prev ? { ...prev, nameJa: e.target.value } : null))
                  }
                  maxLength={160}
                  required
                />
              </div>
              <div className="pl-ws-form-row">
                <label htmlFor={cuesId} className="pl-ws-label">
                  {t.admin.buildings.cuesLabel}
                </label>
                <input
                  id={cuesId}
                  type="text"
                  className="pl-ws-input"
                  value={editDraft.architecturalCues}
                  onChange={(e) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, architecturalCues: e.target.value } : null,
                    )
                  }
                  maxLength={500}
                />
              </div>
            </div>
            <div className="pl-admin-form-actions">
              <button
                type="button"
                className="pl-btn"
                onClick={() => setEditDraft(null)}
                disabled={busyCode === editDraft.code}
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="pl-btn pl-btn-primary"
                disabled={busyCode === editDraft.code}
              >
                <Icon name="pl-check" size={16} />
                <span>{t.admin.buildings.saveButton}</span>
              </button>
            </div>
          </form>
        )}

        <div className="pl-admin-table-wrap">
          <table className="pl-admin-table">
            <thead>
              <tr>
                <th>{t.admin.buildings.codeCol}</th>
                <th>{t.admin.buildings.nameCol}</th>
                <th>{t.admin.buildings.zoneCol}</th>
                <th>{t.admin.buildings.portsCol}</th>
                <th>{t.admin.buildings.statusCol}</th>
                <th>{t.admin.buildings.actionsCol}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && buildings.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <p className="pl-note pl-ws-compact-note" role="status">
                      {t.common.loading}
                    </p>
                  </td>
                </tr>
              ) : buildings.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <p className="pl-note pl-ws-compact-note" role="status">
                      {t.admin.buildings.emptyMessage}
                    </p>
                  </td>
                </tr>
              ) : (
                buildings.map((building) => (
                <tr key={building.code}>
                  <td className="pl-mono pl-tabular">{building.code}</td>
                  <td>{pickLocalizedName(language, building)}</td>
                  <td>{translateBuildingZone(t, building.zone)}</td>
                  <td className="pl-mono pl-tabular">
                    {building.freePorts} / {building.totalPorts} ({building.totalDesks})
                  </td>
                  <td>
                    <span
                      className={`pl-chip ${
                        building.powerLinkEnabled ? 'pl-chip-up' : 'pl-chip-loading'
                      }`}
                    >
                      {building.powerLinkEnabled
                        ? t.common.activeBadge
                        : t.common.inactiveBadge}
                    </span>
                  </td>
                  <td>
                    <div className="pl-admin-row-actions">
                      <button
                        type="button"
                        className="pl-btn pl-ws-compact-btn"
                        disabled={busyCode === building.code}
                        onClick={() => void handleTogglePowerLink(building)}
                      >
                        {building.powerLinkEnabled
                          ? t.admin.buildings.disableToggle
                          : t.admin.buildings.enableToggle}
                      </button>
                      <button
                        type="button"
                        className="pl-btn pl-ws-compact-btn"
                        disabled={busyCode === building.code}
                        onClick={() => openEditForm(building)}
                      >
                        {t.admin.buildings.editButton}
                      </button>
                    </div>
                  </td>
                </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
