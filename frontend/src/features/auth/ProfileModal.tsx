import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { AuthUser } from '../../api/types';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n } from '../../i18n';
import { useAuth } from './AuthContext';
import { resolveAuthUiError, toAuthUiError, type AuthUiError } from './authUiError';
import { AVATAR_ALLOWED_TYPES, AVATAR_MAX_BYTES, AvatarCropper } from './AvatarCropper';

type ProfileSuccessKey =
  | 'profile.saveSuccess'
  | 'profile.avatarUploadSuccess'
  | 'profile.avatarDeleteSuccess';

export function getUserInitials(displayName: string, fallback = 'HP'): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return fallback;
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export interface ProfileModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly avatarUploadEnabledOverride?: boolean;
}

interface ProfileModalBodyProps {
  readonly user: AuthUser;
  readonly onClose: () => void;
  readonly avatarUploadEnabledOverride?: boolean;
}

function ProfileModalBody({
  user,
  onClose,
  avatarUploadEnabledOverride,
}: ProfileModalBodyProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const titleId = useId();
  const displayNameId = useId();
  const emailId = useId();
  const usernameId = useId();
  const studentCodeId = useId();
  const roleId = useId();
  const counterId = useId();
  const authProviderId = useId();
  const fileInputId = useId();

  const modalRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [displayName, setDisplayName] = useState<string>(user.displayName);
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [isDeletingAvatar, setIsDeletingAvatar] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fetchedAvatarUploadEnabled, setFetchedAvatarUploadEnabled] = useState<boolean>(false);
  const [uiError, setUiError] = useState<AuthUiError | null>(null);
  const [successKey, setSuccessKey] = useState<ProfileSuccessKey | null>(null);

  const avatarUploadEnabled = avatarUploadEnabledOverride ?? fetchedAvatarUploadEnabled;

  useEffect(() => {
    if (avatarUploadEnabledOverride !== undefined) {
      return undefined;
    }
    const controller = new AbortController();
    void auth
      .fetchAuthProviders(controller.signal)
      .then((providers) => {
        if (!controller.signal.aborted) {
          setFetchedAvatarUploadEnabled(Boolean(providers.avatarUploadEnabled));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFetchedAvatarUploadEnabled(false);
        }
      });
    return () => controller.abort();
  }, [auth, avatarUploadEnabledOverride]);

  const handleClose = useCallback(() => {
    setSelectedFile(null);
    onClose();
  }, [onClose]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusModalInitialElement(modalRef.current, closeButtonRef.current);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [handleClose]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setUiError(null);
    setSuccessKey(null);
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) {
      return;
    }
    if (!AVATAR_ALLOWED_TYPES.has(file.type)) {
      setUiError({ kind: 'key', key: 'profile.cropInvalidType' });
      return;
    }
    if (file.size > AVATAR_MAX_BYTES) {
      setUiError({ kind: 'key', key: 'profile.cropFileTooLarge' });
      return;
    }
    setSelectedFile(file);
  };

  const handleCropConfirm = async (blob: Blob, filename: string) => {
    setUiError(null);
    setSuccessKey(null);
    setIsUploadingAvatar(true);
    try {
      await auth.uploadAvatar(blob, filename);
      setSelectedFile(null);
      setSuccessKey('profile.avatarUploadSuccess');
    } catch (error) {
      setUiError(toAuthUiError(error));
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleDeleteAvatar = async () => {
    if (isDeletingAvatar || isUploadingAvatar) {
      return;
    }
    setUiError(null);
    setSuccessKey(null);
    setIsDeletingAvatar(true);
    try {
      await auth.deleteAvatar();
      setSelectedFile(null);
      setSuccessKey('profile.avatarDeleteSuccess');
    } catch (error) {
      setUiError(toAuthUiError(error));
    } finally {
      setIsDeletingAvatar(false);
    }
  };

  const handleSubmitProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingProfile) {
      return;
    }
    const trimmed = displayName.trim();
    if (trimmed.length < 2 || trimmed.length > 120) {
      setUiError({ kind: 'key', key: 'profile.displayNameErrorLength' });
      setSuccessKey(null);
      return;
    }

    setUiError(null);
    setSuccessKey(null);
    setIsSavingProfile(true);
    try {
      const updated = await auth.updateProfile(trimmed);
      setDisplayName(updated.displayName);
      setSuccessKey('profile.saveSuccess');
    } catch (error) {
      setUiError(toAuthUiError(error));
    } finally {
      setIsSavingProfile(false);
    }
  };

  const errorMessage = resolveAuthUiError(t, uiError);
  const successMessage =
    successKey === 'profile.saveSuccess'
      ? t.profile.saveSuccess
      : successKey === 'profile.avatarUploadSuccess'
        ? t.profile.avatarUploadSuccess
        : successKey === 'profile.avatarDeleteSuccess'
          ? t.profile.avatarDeleteSuccess
          : null;

  const initials = getUserInitials(user.displayName, user.username.slice(0, 2).toUpperCase());

  return (
    <div
      className="pl-ws-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        role="presentation"
        className="pl-ws-backdrop-dismiss"
        onClick={handleClose}
      />
      <section ref={modalRef} className="pl-panel pl-ws-modal-card pl-profile-modal-card">
        <div className="pl-panel-header">
          <div>
            <h2 id={titleId} className="pl-panel-title">
              <Icon name="pl-user" size={20} />
              <span>{t.profile.title}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note">{t.profile.subtitle}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={handleClose}
            aria-label={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        </div>

        {errorMessage && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>{errorMessage}</span>
            </div>
          </div>
        )}

        {successMessage && (
          <div className="pl-ws-action-banner is-success" role="status">
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-check" size={16} />
              <span>{successMessage}</span>
            </div>
          </div>
        )}

        <div className="pl-profile-avatar-block">
          <div className="pl-profile-avatar-preview" aria-label={t.profile.avatarSectionTitle}>
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={t.profile.avatarAlt(user.displayName)}
                className="pl-profile-avatar-img"
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="pl-profile-avatar-initials" aria-hidden="true">
                {initials}
              </span>
            )}
          </div>

          <div className="pl-profile-avatar-actions">
            {avatarUploadEnabled ? (
              <>
                <input
                  ref={fileInputRef}
                  id={fileInputId}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="pl-visually-hidden"
                  onChange={handleFileChange}
                />
                <div className="pl-profile-avatar-btn-row">
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    disabled={isUploadingAvatar || isDeletingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Icon name="pl-upload" size={16} />
                    <span>
                      {isUploadingAvatar
                        ? t.profile.uploadingAvatarButton
                        : t.profile.uploadAvatarButton}
                    </span>
                  </button>
                  {user.avatarUrl && (
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn"
                      disabled={isDeletingAvatar || isUploadingAvatar}
                      onClick={() => void handleDeleteAvatar()}
                    >
                      <Icon name="pl-trash" size={16} />
                      <span>
                        {isDeletingAvatar
                          ? t.profile.removingAvatarButton
                          : t.profile.removeAvatarButton}
                      </span>
                    </button>
                  )}
                </div>
                <p className="pl-note pl-ws-compact-note">{t.profile.avatarHint}</p>
              </>
            ) : (
              <p className="pl-note pl-ws-compact-note">{t.profile.avatarUnavailableNotice}</p>
            )}
          </div>
        </div>

        {selectedFile && avatarUploadEnabled && (
          <AvatarCropper
            key={`${selectedFile.name}-${selectedFile.size}-${selectedFile.lastModified}`}
            file={selectedFile}
            isUploading={isUploadingAvatar}
            onConfirm={(blob, filename) => void handleCropConfirm(blob, filename)}
            onCancel={() => setSelectedFile(null)}
            onError={(errorKey) => {
              setSelectedFile(null);
              setUiError({ kind: 'key', key: errorKey });
            }}
          />
        )}

        <form className="pl-auth-form" onSubmit={handleSubmitProfile}>
          <div className="pl-ws-form-row">
            <label htmlFor={displayNameId} className="pl-ws-label">
              {t.profile.displayNameLabel}
            </label>
            <input
              id={displayNameId}
              type="text"
              className="pl-ws-input"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder={t.profile.displayNamePlaceholder}
              minLength={2}
              maxLength={120}
              required
            />
          </div>

          <div className="pl-profile-readonly-grid">
            <div className="pl-ws-form-row pl-profile-readonly-wide">
              <label htmlFor={emailId} className="pl-ws-label">
                {t.profile.emailLabel}
              </label>
              <input
                id={emailId}
                type="text"
                className="pl-ws-input pl-ws-readonly-input"
                value={user.email ?? t.profile.notAssignedValue}
                readOnly
                aria-readonly="true"
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={usernameId} className="pl-ws-label">
                {t.profile.usernameLabel}
              </label>
              <input
                id={usernameId}
                type="text"
                className="pl-ws-input pl-ws-readonly-input pl-mono"
                value={user.username}
                readOnly
                aria-readonly="true"
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={studentCodeId} className="pl-ws-label">
                {t.profile.studentCodeLabel}
              </label>
              <input
                id={studentCodeId}
                type="text"
                className="pl-ws-input pl-ws-readonly-input pl-mono"
                value={user.studentCode ?? t.profile.notAssignedValue}
                readOnly
                aria-readonly="true"
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={roleId} className="pl-ws-label">
                {t.profile.roleLabel}
              </label>
              <input
                id={roleId}
                type="text"
                className="pl-ws-input pl-ws-readonly-input"
                value={t.nav.roleLabels[user.role]}
                readOnly
                aria-readonly="true"
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={counterId} className="pl-ws-label">
                {t.profile.counterLabel}
              </label>
              <input
                id={counterId}
                type="text"
                className="pl-ws-input pl-ws-readonly-input pl-mono"
                value={user.counterCode ?? t.profile.notAssignedValue}
                readOnly
                aria-readonly="true"
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={authProviderId} className="pl-ws-label">
                {t.profile.authProviderLabel}
              </label>
              <input
                id={authProviderId}
                type="text"
                className="pl-ws-input pl-ws-readonly-input pl-mono"
                value={user.authProvider ?? 'LOCAL'}
                readOnly
                aria-readonly="true"
              />
            </div>
          </div>

          <div className="pl-profile-actions">
            <button
              type="submit"
              className="pl-btn pl-btn-primary"
              disabled={isSavingProfile}
            >
              <Icon name="pl-check" size={16} />
              <span>{isSavingProfile ? t.profile.savingButton : t.profile.saveButton}</span>
            </button>
            <button type="button" className="pl-btn" onClick={handleClose}>
              {t.common.close}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function ProfileModal({
  isOpen,
  onClose,
  avatarUploadEnabledOverride,
}: ProfileModalProps) {
  const auth = useAuth();
  if (!isOpen || auth.status !== 'authenticated' || !auth.user) {
    return null;
  }
  const node = (
    <ProfileModalBody
      key={auth.user.username}
      user={auth.user}
      onClose={onClose}
      avatarUploadEnabledOverride={avatarUploadEnabledOverride}
    />
  );
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
