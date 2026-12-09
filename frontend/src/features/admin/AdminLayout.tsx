import { Suspense, lazy, useMemo } from 'react';
import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import { Link } from '../../router';
import { useAuth } from '../auth';
import type { WorkspaceController } from '../workspace';
import { AdminBuildingsPage } from './AdminBuildingsPage';
import { AdminOverviewPage } from './AdminOverviewPage';
import { AdminReportsPage } from './AdminReportsPage';
import { AdminUsersPage } from './AdminUsersPage';

const LazyAdminAiPage = lazy(() =>
  import('./AdminAiPage').then((mod) => ({ default: mod.AdminAiPage })),
);

export type AdminSection = 'overview' | 'buildings' | 'users' | 'reports' | 'ai';

export interface AdminLayoutProps {
  readonly section: AdminSection;
  readonly workspace: WorkspaceController;
}

export function AdminLayout({ section, workspace }: AdminLayoutProps) {
  const { t } = useI18n();
  const { notifyUnauthorized } = useAuth();

  const navItems = useMemo<
    readonly {
      readonly id: AdminSection;
      readonly to: string;
      readonly label: string;
    }[]
  >(
    () => [
      { id: 'overview', to: '/admin/overview', label: t.admin.tabs.overview },
      { id: 'buildings', to: '/admin/buildings', label: t.admin.tabs.buildings },
      { id: 'users', to: '/admin/users', label: t.admin.tabs.users },
      { id: 'reports', to: '/admin/reports', label: t.admin.tabs.reports },
      { id: 'ai', to: '/admin/ai', label: t.admin.tabs.ai },
    ],
    [
      t.admin.tabs.ai,
      t.admin.tabs.buildings,
      t.admin.tabs.overview,
      t.admin.tabs.reports,
      t.admin.tabs.users,
    ],
  );

  return (
    <div className="pl-admin-shell">
      <header className="pl-admin-header">
        <div>
          <h1 className="pl-panel-title">
            <Icon name="pl-shield" size={20} />
            <span>{t.admin.title}</span>
          </h1>
          <p className="pl-note pl-ws-compact-note">{t.admin.subtitle}</p>
        </div>

        <nav className="pl-admin-subnav" aria-label={t.admin.title}>
          {navItems.map((item) => {
            const isActive = section === item.id;
            return (
              <Link
                key={item.id}
                to={item.to}
                className={`pl-admin-subnav-link ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {section === 'overview' && (
        <AdminOverviewPage
          apiClient={workspace.apiClient}
          onUnauthorized={notifyUnauthorized}
          onPolicyUpdated={workspace.refreshLendingPolicy}
        />
      )}
      {section === 'buildings' && (
        <AdminBuildingsPage
          apiClient={workspace.apiClient}
          onUnauthorized={notifyUnauthorized}
        />
      )}
      {section === 'users' && (
        <AdminUsersPage
          apiClient={workspace.apiClient}
          counters={workspace.counters}
          onUnauthorized={notifyUnauthorized}
        />
      )}
      {section === 'reports' && (
        <AdminReportsPage
          apiClient={workspace.apiClient}
          onUnauthorized={notifyUnauthorized}
        />
      )}
      {section === 'ai' && (
        <Suspense
          fallback={
            <div className="pl-panel pl-route-loading" role="status" aria-busy="true" aria-live="polite">
              <p className="pl-note">{t.common.loading}</p>
            </div>
          }
        >
          <LazyAdminAiPage
            apiClient={workspace.apiClient}
            onUnauthorized={notifyUnauthorized}
          />
        </Suspense>
      )}
    </div>
  );
}
