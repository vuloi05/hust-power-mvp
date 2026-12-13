import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  getAdminBuildings,
  getRoomCamera,
  getRooms,
  isAbortError,
  patchAdminBuilding,
  toggleAdminRoomCamera,
  type ApiClient,
} from '../../api';
import type {
  AdminBuildingPatchRequest,
  AdminBuildingView,
  CameraHealthStatus,
  CameraSourceKind,
} from '../../api/types';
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

interface AdminCameraRow {
  readonly roomCode: string;
  readonly cameraCode: string;
  readonly sourceKind: CameraSourceKind;
  readonly isDemo: boolean;
  readonly blurEnforced: boolean;
  readonly enabled: boolean;
  readonly healthStatus: CameraHealthStatus;
}

interface CameraToggleDraft {
  readonly roomCode: string;
  readonly nextEnabled: boolean;
  readonly reason: string;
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
  const [cameras, setCameras] = useState<readonly AdminCameraRow[]>([]);
  const [cameraToggleDraft, setCameraToggleDraft] = useState<CameraToggleDraft | null>(null);
  const [busyCameraRoom, setBusyCameraRoom] = useState<string | null>(null);
  const busyCameraRoomRef = useRef<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  const nameViId = useId();
  const nameEnId = useId();
  const nameJaId = useId();
  const cuesId = useId();
  const cameraReasonId = useId();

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
        const roomsResult = await getRooms({}, apiClient, controller.signal).catch(() => null);
        if (!controller.signal.aborted && roomsResult) {
          const cameraRooms = roomsResult.rooms.filter((room) => room.hasCamera === true);
          if (cameraRooms.length === 0) {
            setCameras([]);
          } else {
            const camResults = await Promise.allSettled(
              cameraRooms.map((room) => getRoomCamera(room.code, apiClient, controller.signal)),
            );
            if (!controller.signal.aborted) {
              const nextRows: AdminCameraRow[] = cameraRooms.map((room, idx) => {
                const resItem = camResults[idx];
                if (resItem && resItem.status === 'fulfilled') {
                  const meta = resItem.value;
                  return {
                    roomCode: meta.roomCode,
                    cameraCode: meta.cameraCode,
                    sourceKind: meta.sourceKind,
                    isDemo: meta.isDemo,
                    blurEnforced: meta.blurEnforced,
                    enabled: meta.enabled,
                    healthStatus: meta.healthStatus,
                  };
                }
                return {
                  roomCode: room.code,
                  cameraCode: room.code,
                  sourceKind: 'DEMO',
                  isDemo: true,
                  blurEnforced: true,
                  enabled: true,
                  healthStatus: 'OFFLINE',
                };
              });
              setCameras(nextRows);
            }
          }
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

  const handleOpenCameraToggle = (camera: AdminCameraRow) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setCameraToggleDraft({
      roomCode: camera.roomCode,
      nextEnabled: !camera.enabled,
      reason: '',
    });
  };

  const handleConfirmCameraToggle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cameraToggleDraft || busyCameraRoomRef.current !== null || busyCameraRoom !== null) {
      return;
    }
    const { roomCode, nextEnabled, reason } = cameraToggleDraft;
    busyCameraRoomRef.current = roomCode;
    setBusyCameraRoom(roomCode);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await toggleAdminRoomCamera(
        roomCode,
        { enabled: nextEnabled, reason },
        apiClient,
      );
      setCameras((prev) =>
        prev.map((row) =>
          row.roomCode === updated.roomCode
            ? {
                ...row,
                cameraCode: updated.cameraCode,
                enabled: updated.enabled,
                healthStatus: updated.healthStatus,
              }
            : row,
        ),
      );
      setCameraToggleDraft(null);
      setSuccessMsg(t.admin.cameras.toggleSuccess(updated.roomCode, updated.enabled));
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      busyCameraRoomRef.current = null;
      setBusyCameraRoom(null);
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

      <section className="pl-panel" data-testid="admin-vision-cameras-section">
        <div className="pl-panel-header">
          <div>
            <h2 className="pl-panel-title">
              <Icon name="pl-room-camera" size={20} />
              <span>{t.admin.cameras.heading}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note">{t.admin.cameras.subtitle}</p>
          </div>
        </div>

        {cameraToggleDraft && (
          <form
            className="pl-admin-camera-reason-box"
            data-testid="admin-camera-toggle-form"
            onSubmit={handleConfirmCameraToggle}
          >
            <div className="pl-ws-form-row">
              <label htmlFor={cameraReasonId} className="pl-ws-label">
                {t.admin.cameras.reasonLabel} ({cameraToggleDraft.roomCode})
              </label>
              <input
                id={cameraReasonId}
                type="text"
                className="pl-ws-input"
                value={cameraToggleDraft.reason}
                onChange={(e) =>
                  setCameraToggleDraft((prev) =>
                    prev ? { ...prev, reason: e.target.value } : null,
                  )
                }
                placeholder={t.admin.cameras.reasonPlaceholder}
                maxLength={255}
              />
            </div>
            <div className="pl-admin-form-actions">
              <button
                type="button"
                className="pl-btn"
                onClick={() => setCameraToggleDraft(null)}
                disabled={busyCameraRoom === cameraToggleDraft.roomCode}
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="pl-btn pl-btn-primary"
                disabled={busyCameraRoom === cameraToggleDraft.roomCode}
              >
                <Icon name="pl-check" size={16} />
                <span>{t.admin.cameras.confirmAction}</span>
              </button>
            </div>
          </form>
        )}

        <div className="pl-admin-table-wrap">
          <table className="pl-admin-table">
            <thead>
              <tr>
                <th>{t.admin.cameras.roomCodeCol}</th>
                <th>{t.admin.cameras.cameraCodeCol}</th>
                <th>{t.admin.cameras.sourceCol}</th>
                <th>{t.admin.cameras.statusCol}</th>
                <th>{t.admin.cameras.actionsCol}</th>
              </tr>
            </thead>
            <tbody>
              {cameras.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <p className="pl-note pl-ws-compact-note" role="status">
                      {t.admin.cameras.emptyMessage}
                    </p>
                  </td>
                </tr>
              ) : (
                cameras.map((cam) => (
                  <tr key={cam.roomCode} data-testid={`admin-camera-row-${cam.roomCode}`}>
                    <td className="pl-mono pl-tabular">{cam.roomCode}</td>
                    <td className="pl-mono pl-tabular">{cam.cameraCode}</td>
                    <td>
                      <span className="pl-chip">
                        {cam.isDemo ? t.admin.cameras.demoTag : t.admin.cameras.authorizedTag}
                      </span>{' '}
                      <span className="pl-note pl-ws-compact-note">
                        {cam.blurEnforced
                          ? t.admin.cameras.blurOnTag
                          : t.admin.cameras.blurOffTag}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`pl-chip ${
                          cam.enabled && cam.healthStatus === 'ONLINE'
                            ? 'pl-chip-up'
                            : cam.healthStatus === 'DEGRADED'
                              ? 'pl-chip-loading'
                              : 'pl-chip-down'
                        }`}
                      >
                        {t.vision.healthBadges[cam.healthStatus]}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="pl-btn pl-ws-compact-btn"
                        data-testid={`admin-camera-toggle-${cam.roomCode}`}
                        disabled={busyCameraRoom === cam.roomCode}
                        onClick={() => handleOpenCameraToggle(cam)}
                      >
                        {cam.enabled
                          ? t.admin.cameras.disableButton
                          : t.admin.cameras.enableButton}
                      </button>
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
