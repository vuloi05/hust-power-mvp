import * as m from 'motion/react-m';
import { Fragment, useId } from 'react';
import type { UserRole } from '../../api/types';
import { Icon, type IconName } from '../../components/Icon';
import { useI18n } from '../../i18n';
import {
  getTabStatusDescription,
  getTabStatusTone,
  type CrossModeStatusSummary,
} from './activeIndicators';
import { getTabsForRole } from './HeaderBar';
import { TabStatusIndicator } from './TabStatusIndicator';
import type { WorkspaceTab } from './types';

export interface MobileBottomNavProps {
  readonly activeTab: WorkspaceTab;
  readonly onSelectTab: (tab: WorkspaceTab) => void;
  readonly statusSummary?: CrossModeStatusSummary;
  readonly userRole?: UserRole | null;
}

const MOBILE_TAB_ICONS: Record<WorkspaceTab, IconName> = {
  'outlet-map': 'pl-outlet',
  lending: 'pl-power-bank',
  staff: 'pl-staff',
  admin: 'pl-shield',
};

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  statusSummary,
  userRole = null,
}: MobileBottomNavProps) {
  const { t } = useI18n();
  const statusBaseId = useId();
  const visibleTabs = getTabsForRole(userRole);

  const tabLabel = (tab: WorkspaceTab): string => {
    switch (tab) {
      case 'outlet-map':
        return t.nav.tabOutletMap;
      case 'lending':
        return t.nav.tabLending;
      case 'staff':
        return t.nav.tabStaffTerminal;
      case 'admin':
        return t.nav.tabAdmin;
    }
  };

  return (
    <nav className="pl-ws-mobile-nav" aria-label={t.appName}>
      {visibleTabs.map((tabId) => {
        const isActive = activeTab === tabId;
        const tone = getTabStatusTone(tabId, statusSummary);
        const descText = getTabStatusDescription(tabId, tone, t);
        const descId = `${statusBaseId}-${tabId}-status`;
        return (
          <Fragment key={tabId}>
            <button
              type="button"
              className={`pl-ws-mobile-nav-btn ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              aria-describedby={descText ? descId : undefined}
              data-tab-status={tone}
              onClick={() => onSelectTab(tabId)}
            >
              {isActive && (
                <m.span
                  layoutId="pl-mobile-tab-pill"
                  className="pl-ws-mobile-nav-pill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                />
              )}
              <TabStatusIndicator tone={tone} />
              <span className="pl-ws-tab-content">
                <Icon name={MOBILE_TAB_ICONS[tabId]} size={16} />
                <span>{tabLabel(tabId)}</span>
              </span>
            </button>
            {descText && (
              <span id={descId} className="pl-sr-only">
                {descText}
              </span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
