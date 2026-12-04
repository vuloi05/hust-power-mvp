import { HustPowerLogo, Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import { Link } from '../../router';
import { getRoleHomeRoute, useAuth } from './AuthContext';

export function ForbiddenPage() {
  const { t } = useI18n();
  const { status, user } = useAuth();
  const homeRoute = status === 'authenticated' && user ? getRoleHomeRoute(user.role) : '/login';
  const buttonLabel =
    status === 'authenticated' && user ? t.errors.returnHomeButton : t.errors.returnLoginButton;

  return (
    <div className="pl-auth-shell">
      <main id="main-content" className="pl-status-page">
        <section className="pl-status-card" aria-labelledby="pl-403-heading">
          <HustPowerLogo size={52} />
          <span className="pl-status-code pl-tabular">403</span>
          <h1 id="pl-403-heading" className="pl-panel-title">
            <Icon name="pl-shield" size={20} />
            <span>{t.errors.forbiddenTitle}</span>
          </h1>
          <p className="pl-note pl-ws-compact-note">{t.errors.forbiddenBody}</p>
          <div>
            <Link to={homeRoute} className="pl-btn pl-btn-primary">
              <Icon name="pl-chevron-left" size={16} />
              <span>{buttonLabel}</span>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
