import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  createAdminUser,
  getAdminUsers,
  isAbortError,
  isValidStudentCode,
  patchAdminUser,
  type ApiClient,
} from '../../api';
import type {
  AdminUserCreateRequest,
  AdminUserPatchRequest,
  AdminUserView,
  CounterSummary,
  UserRole,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { Select, type SelectOption } from '../../components/Select';
import { formatLocaleTimestamp, translateProblemError, useI18n } from '../../i18n';
import { useAuth } from '../auth';

export interface AdminUsersPageProps {
  readonly apiClient: ApiClient;
  readonly counters: readonly CounterSummary[];
  readonly onUnauthorized?: () => void;
}

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,64}$/;
const MIN_DISPLAY_NAME_LENGTH = 2;
const MAX_DISPLAY_NAME_LENGTH = 120;

interface UserEditDraft {
  readonly id: number;
  readonly username: string;
  readonly role: UserRole;
  readonly displayName: string;
  readonly studentCode: string;
  readonly counterId: string;
  readonly password: string;
  readonly enabled: boolean;
}

export function AdminUsersPage({
  apiClient,
  counters,
  onUnauthorized,
}: AdminUsersPageProps) {
  const { language, t } = useI18n();
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<readonly AdminUserView[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const busyRef = useRef<boolean>(false);
  const createModalRef = useRef<HTMLElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createErrorMsg, setCreateErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  // Create user modal & form state
  const [isCreateOpen, setIsCreateOpen] = useState<boolean>(false);
  const [createUsername, setCreateUsername] = useState<string>('');
  const [createPassword, setCreatePassword] = useState<string>('');
  const [createRole, setCreateRole] = useState<UserRole>('STUDENT');
  const [createDisplayName, setCreateDisplayName] = useState<string>('');
  const [createStudentCode, setCreateStudentCode] = useState<string>('');
  const [createCounterId, setCreateCounterId] = useState<string>('');
  const [createEnabled, setCreateEnabled] = useState<boolean>(true);

  // Edit user state
  const [editDraft, setEditDraft] = useState<UserEditDraft | null>(null);

  const createModalTitleId = useId();
  const createUsernameId = useId();
  const createPasswordId = useId();
  const createRoleId = useId();
  const createDisplayId = useId();
  const createStudentId = useId();
  const createCounterSelectId = useId();
  const createEnabledId = useId();

  const editDisplayId = useId();
  const editRoleId = useId();
  const editPasswordId = useId();
  const editStudentId = useId();
  const editCounterSelectId = useId();
  const editEnabledId = useId();

  const closeCreateModal = useCallback(() => {
    setIsCreateOpen(false);
    setCreateErrorMsg(null);
    setCreateUsername('');
    setCreatePassword('');
    setCreateRole('STUDENT');
    setCreateDisplayName('');
    setCreateStudentCode('');
    setCreateCounterId('');
    setCreateEnabled(true);
  }, []);

  // Use layout timing so focus trap and Escape dismissal attach synchronously when isCreateOpen or isBusy changes.
  useLayoutEffect(() => {
    if (!isCreateOpen || typeof window === 'undefined') {
      return undefined;
    }
    focusModalInitialElement(createModalRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (
          typeof document !== 'undefined' &&
          document.querySelector('[data-pl-select-open="true"]') !== null
        ) {
          return;
        }
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (!isBusy && !busyRef.current) {
          closeCreateModal();
        }
        return;
      }
      trapModalTabKey(event, createModalRef.current);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [closeCreateModal, isBusy, isCreateOpen]);

  const handleRefresh = useCallback(() => {
    setReloadSeq((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadUsers() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await getAdminUsers(apiClient, controller.signal);
        if (!controller.signal.aborted) {
          setUsers(res.users);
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

    void loadUsers();
    return () => controller.abort();
  }, [apiClient, onUnauthorized, reloadSeq, t]);

  const roleOptions = useMemo<readonly SelectOption<UserRole>[]>(
    () => [
      { value: 'STUDENT', label: t.nav.roleLabels.STUDENT },
      { value: 'STAFF', label: t.nav.roleLabels.STAFF },
      { value: 'ADMIN', label: t.nav.roleLabels.ADMIN },
    ],
    [t.nav.roleLabels.ADMIN, t.nav.roleLabels.STAFF, t.nav.roleLabels.STUDENT],
  );

  const counterOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: '', label: '--' },
      ...counters.map((counter) => ({
        value: String(counter.id),
        label: counter.code,
      })),
    ],
    [counters],
  );

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy || busyRef.current) {
      return;
    }
    setCreateErrorMsg(null);
    setSuccessMsg(null);

    const trimmedUsername = createUsername.trim();
    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      setCreateErrorMsg(t.admin.users.validationUsername);
      return;
    }
    if (
      createPassword.trim().length === 0 ||
      createPassword.length < 8 ||
      createPassword.length > 100
    ) {
      setCreateErrorMsg(t.admin.users.validationPassword);
      return;
    }
    const trimmedCreateDisplayName = createDisplayName.trim();
    if (
      trimmedCreateDisplayName.length < MIN_DISPLAY_NAME_LENGTH ||
      trimmedCreateDisplayName.length > MAX_DISPLAY_NAME_LENGTH
    ) {
      setCreateErrorMsg(t.admin.users.validationDisplayName);
      return;
    }
    if (createRole === 'STUDENT' && !isValidStudentCode(createStudentCode)) {
      setCreateErrorMsg(t.admin.users.validationStudentCode);
      return;
    }

    const payload: AdminUserCreateRequest = {
      username: trimmedUsername,
      password: createPassword,
      role: createRole,
      displayName: trimmedCreateDisplayName,
      enabled: createEnabled,
      ...(createRole === 'STUDENT' ? { studentCode: createStudentCode.trim() } : {}),
      ...(createRole === 'STAFF' && createCounterId
        ? { counterId: Number(createCounterId) }
        : {}),
    };

    busyRef.current = true;
    setIsBusy(true);
    try {
      const created = await createAdminUser(payload, apiClient);
      setUsers((prev) => [...prev, created]);
      setSuccessMsg(t.admin.users.createSuccess(created.username));
      closeCreateModal();
    } catch (error) {
      setCreateErrorMsg(translateProblemError(t, error));
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleToggleEnabled = async (target: AdminUserView) => {
    if (isBusy || busyRef.current) {
      return;
    }
    if (currentUser && target.username === currentUser.username) {
      setErrorMsg(t.admin.users.selfProtectHint);
      return;
    }
    busyRef.current = true;
    setIsBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await patchAdminUser(
        target.id,
        { enabled: !target.enabled },
        apiClient,
      );
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSuccessMsg(t.admin.users.updateSuccess(updated.username));
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleStartEdit = (target: AdminUserView) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditDraft({
      id: target.id,
      username: target.username,
      role: target.role,
      displayName: target.displayName,
      studentCode: target.studentCode ?? '',
      counterId: target.counterId ? String(target.counterId) : '',
      password: '',
      enabled: target.enabled,
    });
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy || busyRef.current || !editDraft) {
      return;
    }
    const existing = users.find((u) => u.id === editDraft.id);
    if (!existing) {
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedEditDisplayName = editDraft.displayName.trim();
    if (
      trimmedEditDisplayName.length < MIN_DISPLAY_NAME_LENGTH ||
      trimmedEditDisplayName.length > MAX_DISPLAY_NAME_LENGTH
    ) {
      setErrorMsg(t.admin.users.validationDisplayName);
      return;
    }
    if (
      editDraft.password.length > 0 &&
      (editDraft.password.trim().length === 0 ||
        editDraft.password.length < 8 ||
        editDraft.password.length > 100)
    ) {
      setErrorMsg(t.admin.users.validationPassword);
      return;
    }
    if (editDraft.role === 'STUDENT' && !isValidStudentCode(editDraft.studentCode)) {
      setErrorMsg(t.admin.users.validationStudentCode);
      return;
    }

    const patch: Record<string, string | number | boolean> = {};
    if (editDraft.password.trim().length > 0 && editDraft.password.length >= 8) {
      patch.password = editDraft.password;
    }
    if (editDraft.role !== existing.role) {
      patch.role = editDraft.role;
    }
    if (editDraft.displayName.trim() !== existing.displayName) {
      patch.displayName = editDraft.displayName.trim();
    }
    if (editDraft.enabled !== existing.enabled) {
      patch.enabled = editDraft.enabled;
    }
    if (editDraft.role === 'STUDENT') {
      const nextCode = editDraft.studentCode.trim();
      if (nextCode !== (existing.studentCode ?? '')) {
        patch.studentCode = nextCode;
      }
    }
    if (editDraft.role === 'STAFF' && editDraft.counterId) {
      const parsedId = Number(editDraft.counterId);
      if (parsedId !== existing.counterId) {
        patch.counterId = parsedId;
      }
    }

    if (Object.keys(patch).length === 0) {
      setEditDraft(null);
      return;
    }

    busyRef.current = true;
    setIsBusy(true);
    try {
      const updated = await patchAdminUser(
        editDraft.id,
        patch as AdminUserPatchRequest,
        apiClient,
      );
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setSuccessMsg(t.admin.users.updateSuccess(updated.username));
      setEditDraft(null);
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  };

  const createModalNode = isCreateOpen ? (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={createModalTitleId}
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={() => {
          if (!isBusy && !busyRef.current) {
            closeCreateModal();
          }
        }}
      />

      <section ref={createModalRef} className="pl-panel pl-ws-modal-card">
        <div className="pl-panel-header">
          <h2 id={createModalTitleId} className="pl-panel-title">
            <Icon name="pl-user" size={20} />
            <span>{t.admin.users.createTitle}</span>
          </h2>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            disabled={isBusy}
            onClick={closeCreateModal}
            aria-label={t.common.close}
            title={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        {createErrorMsg && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <span>{createErrorMsg}</span>
          </div>
        )}

        <form className="pl-ws-staff-form" onSubmit={handleCreateSubmit}>
          <div className="pl-admin-form-grid">
            <div className="pl-ws-form-row">
              <label htmlFor={createUsernameId} className="pl-ws-label">
                {t.admin.users.usernameLabel}
              </label>
              <input
                id={createUsernameId}
                type="text"
                className="pl-ws-input pl-tabular"
                value={createUsername}
                onChange={(e) => setCreateUsername(e.target.value)}
                required
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={createPasswordId} className="pl-ws-label">
                {t.admin.users.passwordLabel}
              </label>
              <input
                id={createPasswordId}
                type="password"
                className="pl-ws-input"
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                minLength={8}
                maxLength={100}
                required
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={createDisplayId} className="pl-ws-label">
                {t.admin.users.displayNameLabel}
              </label>
              <input
                id={createDisplayId}
                type="text"
                className="pl-ws-input"
                value={createDisplayName}
                onChange={(e) => setCreateDisplayName(e.target.value)}
                maxLength={120}
                required
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={createRoleId} className="pl-ws-label">
                {t.admin.users.roleLabel}
              </label>
              <Select
                id={createRoleId}
                className="pl-ws-select"
                ariaLabel={t.admin.users.roleLabel}
                options={roleOptions}
                value={createRole}
                onChange={(nextRole) => setCreateRole(nextRole)}
              />
            </div>

            {createRole === 'STUDENT' && (
              <div className="pl-ws-form-row">
                <label htmlFor={createStudentId} className="pl-ws-label">
                  {t.admin.users.studentCodeLabel}
                </label>
                <input
                  id={createStudentId}
                  type="text"
                  className="pl-ws-input pl-tabular"
                  value={createStudentCode}
                  onChange={(e) => setCreateStudentCode(e.target.value)}
                  required
                />
              </div>
            )}

            {createRole === 'STAFF' && (
              <div className="pl-ws-form-row">
                <label htmlFor={createCounterSelectId} className="pl-ws-label">
                  {t.admin.users.counterLabel}
                </label>
                <Select
                  id={createCounterSelectId}
                  className="pl-ws-select"
                  ariaLabel={t.admin.users.counterLabel}
                  options={counterOptions}
                  value={createCounterId}
                  onChange={(nextCounterId) => setCreateCounterId(nextCounterId)}
                />
              </div>
            )}
          </div>

          <div className="pl-admin-form-actions pl-admin-form-actions--split">
            <label htmlFor={createEnabledId} className="pl-ws-checkbox-pill">
              <input
                id={createEnabledId}
                type="checkbox"
                checked={createEnabled}
                onChange={(e) => setCreateEnabled(e.target.checked)}
              />
              <span>{t.admin.users.enabledLabel}</span>
            </label>
            <div className="pl-admin-row-actions">
              <button
                type="button"
                className="pl-btn"
                disabled={isBusy}
                onClick={closeCreateModal}
              >
                {t.common.cancel}
              </button>
              <button type="submit" className="pl-btn pl-btn-primary" disabled={isBusy}>
                <Icon name="pl-check" size={16} />
                <span>{t.admin.users.createButton}</span>
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  ) : null;

  return (
    <div className="pl-admin-shell">
      {errorMsg && !isCreateOpen && (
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

      {createModalNode &&
        (typeof document !== 'undefined'
          ? createPortal(createModalNode, document.body)
          : createModalNode)}

      {editDraft && (
        <section className="pl-panel" aria-labelledby="pl-admin-edit-user-heading">
          <div className="pl-panel-header">
            <h3 id="pl-admin-edit-user-heading" className="pl-panel-title pl-tabular">
              {editDraft.username}
            </h3>
          </div>

          <form className="pl-ws-staff-form" onSubmit={handleSaveEdit}>
            <div className="pl-admin-form-grid">
              <div className="pl-ws-form-row">
                <label htmlFor={editDisplayId} className="pl-ws-label">
                  {t.admin.users.displayNameLabel}
                </label>
                <input
                  id={editDisplayId}
                  type="text"
                  className="pl-ws-input"
                  value={editDraft.displayName}
                  onChange={(e) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, displayName: e.target.value } : null,
                    )
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={editPasswordId} className="pl-ws-label">
                  {t.admin.users.newPasswordLabel}
                </label>
                <input
                  id={editPasswordId}
                  type="password"
                  className="pl-ws-input"
                  value={editDraft.password}
                  onChange={(e) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, password: e.target.value } : null,
                    )
                  }
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={editRoleId} className="pl-ws-label">
                  {t.admin.users.roleLabel}
                </label>
                <Select
                  id={editRoleId}
                  className="pl-ws-select"
                  ariaLabel={t.admin.users.roleLabel}
                  options={roleOptions}
                  value={editDraft.role}
                  disabled={currentUser?.username === editDraft.username}
                  onChange={(nextRole) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, role: nextRole } : null,
                    )
                  }
                />
              </div>

              {editDraft.role === 'STUDENT' && (
                <div className="pl-ws-form-row">
                  <label htmlFor={editStudentId} className="pl-ws-label">
                    {t.admin.users.studentCodeLabel}
                  </label>
                  <input
                    id={editStudentId}
                    type="text"
                    className="pl-ws-input pl-tabular"
                    value={editDraft.studentCode}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, studentCode: e.target.value } : null,
                      )
                    }
                    required
                  />
                </div>
              )}

              {editDraft.role === 'STAFF' && (
                <div className="pl-ws-form-row">
                  <label htmlFor={editCounterSelectId} className="pl-ws-label">
                    {t.admin.users.counterLabel}
                  </label>
                  <Select
                    id={editCounterSelectId}
                    className="pl-ws-select"
                    ariaLabel={t.admin.users.counterLabel}
                    options={counterOptions}
                    value={editDraft.counterId}
                    onChange={(nextCounterId) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, counterId: nextCounterId } : null,
                      )
                    }
                  />
                </div>
              )}
            </div>

            <div className="pl-admin-form-actions pl-admin-form-actions--split">
              <label htmlFor={editEnabledId} className="pl-ws-checkbox-pill">
                <input
                  id={editEnabledId}
                  type="checkbox"
                  checked={editDraft.enabled}
                  disabled={currentUser?.username === editDraft.username}
                  onChange={(e) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, enabled: e.target.checked } : null,
                    )
                  }
                />
                <span>{t.admin.users.enabledLabel}</span>
              </label>
              <div className="pl-admin-row-actions">
                <button
                  type="button"
                  className="pl-btn"
                  disabled={isBusy}
                  onClick={() => setEditDraft(null)}
                >
                  {t.common.cancel}
                </button>
                <button type="submit" className="pl-btn pl-btn-primary" disabled={isBusy}>
                  <Icon name="pl-check" size={16} />
                  <span>{t.admin.users.saveButton}</span>
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="pl-panel" aria-labelledby="pl-admin-users-heading">
        <div className="pl-panel-header">
          <h2 id="pl-admin-users-heading" className="pl-panel-title">
            <Icon name="pl-shield" size={20} />
            <span>{t.admin.users.heading}</span>
          </h2>
          <div className="pl-admin-row-actions">
            <button
              type="button"
              className="pl-btn pl-btn-primary pl-ws-compact-btn"
              onClick={() => {
                setErrorMsg(null);
                setCreateErrorMsg(null);
                setSuccessMsg(null);
                setIsCreateOpen(true);
              }}
            >
              <Icon name="pl-user" size={16} />
              <span>{t.admin.users.openCreateButton}</span>
            </button>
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
        </div>

        <div className="pl-admin-table-wrap">
          <table className="pl-admin-table">
            <thead>
              <tr>
                <th>{t.admin.users.usernameLabel}</th>
                <th>{t.admin.users.displayNameLabel}</th>
                <th>{t.admin.users.roleLabel}</th>
                <th>{t.admin.users.studentCodeLabel} / {t.admin.users.counterLabel}</th>
                <th>{t.admin.buildings.statusCol}</th>
                <th>{t.admin.users.createdAtCol}</th>
                <th>{t.admin.buildings.actionsCol}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && users.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <p className="pl-note pl-ws-compact-note" role="status">
                      {t.common.loading}
                    </p>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <p className="pl-note pl-ws-compact-note" role="status">
                      {t.admin.users.emptyMessage}
                    </p>
                  </td>
                </tr>
              ) : (
                users.map((item) => {
                const isSelf = currentUser?.username === item.username;
                return (
                  <tr key={item.id}>
                    <td className="pl-mono pl-tabular">{item.username}</td>
                    <td>{item.displayName}</td>
                    <td>
                      <span className="pl-ws-role-pill">{t.nav.roleLabels[item.role]}</span>
                    </td>
                    <td className="pl-mono pl-tabular">
                      {item.studentCode ?? item.counterCode ?? '--'}
                    </td>
                    <td>
                      <span
                        className={`pl-chip ${item.enabled ? 'pl-chip-up' : 'pl-chip-down'}`}
                      >
                        {item.enabled ? t.admin.users.enabledBadge : t.admin.users.disabledBadge}
                      </span>
                    </td>
                    <td className="pl-tabular">
                      {formatLocaleTimestamp(item.createdAt, language)}
                    </td>
                    <td>
                      <div className="pl-admin-row-actions">
                        <button
                          type="button"
                          className="pl-btn pl-ws-compact-btn"
                          disabled={isBusy}
                          onClick={() => handleStartEdit(item)}
                        >
                          {t.admin.users.editButton}
                        </button>
                        <button
                          type="button"
                          className="pl-btn pl-ws-compact-btn"
                          disabled={isBusy || isSelf}
                          title={isSelf ? t.admin.users.selfProtectHint : undefined}
                          onClick={() => void handleToggleEnabled(item)}
                        >
                          {item.enabled
                            ? t.admin.users.disableAction
                            : t.admin.users.enableAction}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
