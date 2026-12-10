import { useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../Icon';

export type UserAvatarVariant = 'pill' | 'profile';

export interface UserAvatarProps {
  readonly avatarUrl?: string | null;
  readonly displayName: string;
  readonly username?: string;
  readonly variant: UserAvatarVariant;
  readonly ariaHidden?: boolean;
  readonly className?: string;
}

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

interface UserAvatarImageProps {
  readonly src: string;
  readonly alt: string;
  readonly className: string;
  readonly fallback: ReactNode;
}

// Keyed by normalizedUrl in UserAvatar so any URL transition (including A -> null -> A or A -> B -> A)
// unmounts/remounts cleanly and resets hasError without calling setState inside useEffect.
function UserAvatarImage({ src, alt, className, fallback }: UserAvatarImageProps) {
  const [hasError, setHasError] = useState<boolean>(false);

  if (hasError) {
    return fallback;
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => setHasError(true)}
    />
  );
}

export function UserAvatar({
  avatarUrl,
  displayName,
  username,
  variant,
  ariaHidden = false,
  className,
}: UserAvatarProps) {
  const { t } = useI18n();

  const normalizedUrl = avatarUrl?.trim() ?? '';
  const trimmedDisplayName = displayName.trim();
  const altText =
    trimmedDisplayName.length > 0
      ? t.profile.avatarAlt(trimmedDisplayName)
      : t.profile.avatarFallbackAlt;

  const normalizedUsername = username?.trim() ?? '';
  const fallbackSeed =
    normalizedUsername.length > 0 ? normalizedUsername.slice(0, 2).toUpperCase() : '';
  const initials = getUserInitials(displayName, fallbackSeed);

  const imgClassName = [
    variant === 'profile' ? 'pl-profile-avatar-img' : 'pl-ws-avatar-img',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const initialsClassName = [
    variant === 'profile' ? 'pl-profile-avatar-initials' : 'pl-ws-avatar-initials',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const fallbackNode =
    initials.length > 0 ? (
      ariaHidden ? (
        <span className={initialsClassName} aria-hidden="true">
          {initials}
        </span>
      ) : (
        <span className={initialsClassName} role="img" aria-label={altText}>
          {initials}
        </span>
      )
    ) : (
      <Icon
        name="pl-user"
        size={variant === 'profile' ? 32 : 16}
        label={ariaHidden ? undefined : altText}
        className={className}
      />
    );

  if (normalizedUrl.length > 0) {
    return (
      <UserAvatarImage
        key={normalizedUrl}
        src={normalizedUrl}
        alt={altText}
        className={imgClassName}
        fallback={fallbackNode}
      />
    );
  }

  return fallbackNode;
}
