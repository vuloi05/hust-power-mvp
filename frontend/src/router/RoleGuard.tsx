import type { ReactNode } from 'react';
import type { UserRole } from '../api/types';
import { HustPowerLogo } from '../components/Icon';
import { useAuth } from '../features/auth/AuthContext';
import { useI18n } from '../i18n';
import { useLocation } from './RouterContext';
import { Navigate } from './Routes';
import { sanitizeNextPath } from './sanitizeNext';

export interface RoleGuardProps {
  readonly allowedRoles: readonly UserRole[];
  readonly children: ReactNode;
}

export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const auth = useAuth();
  const { t } = useI18n();
  const { pathname, search } = useLocation();

  if (auth.status === 'loading') {
    return (
      <div className="pl-status-page">
        <div className="pl-status-card" role="status" aria-live="polite">
          <HustPowerLogo size={48} animated />
          <p className="pl-note">{t.auth.loadingSession}</p>
        </div>
      </div>
    );
  }

  if (auth.status === 'unauthenticated' || !auth.user) {
    const candidateNext = sanitizeNextPath(`${pathname}${search}`);
    const target = candidateNext
      ? `/login?next=${encodeURIComponent(candidateNext)}`
      : '/login';
    return <Navigate to={target} replace />;
  }

  if (!allowedRoles.includes(auth.user.role)) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
}
