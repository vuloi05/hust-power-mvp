import * as m from 'motion/react-m';
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { AuthUser, UserRole } from '../../api/types';
import { HustPowerLogo, Icon, type IconName } from '../../components/Icon';
import { useI18n, type ThemeMode } from '../../i18n';
import { Link } from '../../router';
import { getRoleHomeRoute } from '../auth';
import {
  getTabStatusDescription,
  getTabStatusTone,
  type CrossModeStatusSummary,
} from './activeIndicators';
import { HealthBadge } from './HealthBadge';
import { LanguageSwitcher } from './LanguageSwitcher';
import { StudentSessionChip } from './StudentSessionChip';
import { TabStatusIndicator } from './TabStatusIndicator';
import { ThemeToggle } from './ThemeToggle';
import type { HealthState, WorkspaceTab } from './types';

export interface HeaderBarProps {
  readonly activeTab: WorkspaceTab;
  readonly onSelectTab: (tab: WorkspaceTab) => void;
  readonly statusSummary?: CrossModeStatusSummary;
  readonly health: HealthState;
  readonly onRetryHealth: () => void;
  readonly theme: ThemeMode;
  readonly onToggleTheme: () => void;
  readonly currentUser?: AuthUser | null;
  readonly onSignOut?: () => void;
  readonly isSigningOut?: boolean;
  readonly studentCode: string;
  readonly studentSessionActive: boolean;
  readonly studentFocusTick: number;
  readonly onConnectStudent: (code: string) => Promise<boolean>;
  readonly onDisconnectStudent: () => void;
  readonly onOpenGuide: () => void;
  readonly onOpenLegend: () => void;
  readonly onOpenAiAssistant?: (opener?: HTMLButtonElement | null) => void;
  readonly aiTriggerRef?: RefObject<HTMLButtonElement | null>;
  readonly isAiAssistantOpen?: boolean;
}

const ALL_TAB_DEFS: readonly { readonly id: WorkspaceTab; readonly icon: IconName }[] = [
  { id: 'admin', icon: 'pl-shield' },
  { id: 'outlet-map', icon: 'pl-outlet' },
  { id: 'lending', icon: 'pl-power-bank' },
  { id: 'staff', icon: 'pl-staff' },
];

export function getTabsForRole(role?: UserRole | null): readonly WorkspaceTab[] {
  switch (role) {
    case 'STAFF':
      return ['staff'];
    case 'ADMIN':
      return ['admin', 'outlet-map', 'lending', 'staff'];
    case 'STUDENT':
    default:
      return ['outlet-map', 'lending'];
  }
}

export function HeaderBar({
  activeTab,
  onSelectTab,
  statusSummary,
  health,
  onRetryHealth,
  theme,
  onToggleTheme,
  currentUser = null,
  onSignOut,
  isSigningOut = false,
  studentCode,
  studentSessionActive,
  studentFocusTick,
  onConnectStudent,
  onDisconnectStudent,
  onOpenGuide,
  onOpenLegend,
  onOpenAiAssistant,
  aiTriggerRef,
  isAiAssistantOpen = false,
}: HeaderBarProps) {
  const { t } = useI18n();
  const headerRef = useRef<HTMLElement | null>(null);
  const accountContainerRef = useRef<HTMLDivElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const localAiTriggerRef = useRef<HTMLButtonElement | null>(null);
  const effectiveAiTriggerRef = aiTriggerRef ?? localAiTriggerRef;
  const statusBaseId = useId();
  const accountMenuId = useId();
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl || typeof document === 'undefined') {
      return undefined;
    }

    const syncHeaderHeight = (): void => {
      const measured = Math.ceil(headerEl.getBoundingClientRect().height);
      if (measured > 0) {
        document.documentElement.style.setProperty('--pl-header-height', `${measured}px`);
      }
    };

    syncHeaderHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(syncHeaderHeight);
      observer.observe(headerEl);
    }
    window.addEventListener('resize', syncHeaderHeight);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncHeaderHeight);
      document.documentElement.style.removeProperty('--pl-header-height');
    };
  }, []);

  useEffect(() => {
    if (!isAccountMenuOpen || typeof document === 'undefined') {
      return undefined;
    }

    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        accountContainerRef.current &&
        !accountContainerRef.current.contains(target)
      ) {
        setIsAccountMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsAccountMenuOpen(false);
        accountTriggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAccountMenuOpen]);

  const visibleTabIds = getTabsForRole(currentUser?.role);
  const visibleTabs = ALL_TAB_DEFS.filter((def) => visibleTabIds.includes(def.id));
  const homeRoute = currentUser ? getRoleHomeRoute(currentUser.role) : '/map';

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

  const userIdentityMeta = currentUser
    ? currentUser.studentCode ?? currentUser.counterCode ?? currentUser.email ?? currentUser.username
    : null;

  return (
    <header ref={headerRef} className="pl-header pl-ws-header">
      <div className="pl-ws-header-inner">
        <div className="pl-ws-brand">
          <Link to={homeRoute} className="pl-ws-brand-link" aria-label={t.appName}>
            <span className="pl-ws-brand-emblem">
              <HustPowerLogo size={30} />
            </span>
            <div className="pl-ws-brand-copy">
              <h1 className="pl-ws-title">{t.appName}</h1>
              <p className="pl-ws-subtitle">{t.nav.workspaceSubtitle}</p>
            </div>
          </Link>
        </div>

        <nav className="pl-ws-desktop-tabs" aria-label={t.appName}>
          {visibleTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const tone = getTabStatusTone(tab.id, statusSummary);
            const descText = getTabStatusDescription(tab.id, tone, t);
            const descId = `${statusBaseId}-${tab.id}-status`;
            return (
              <Fragment key={tab.id}>
                <button
                  type="button"
                  className={`pl-ws-tab-btn ${isActive ? 'is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  aria-describedby={descText ? descId : undefined}
                  data-tab-status={tone}
                  onClick={() => onSelectTab(tab.id)}
                >
                  {isActive && (
                    <m.span
                      layoutId="pl-desktop-tab-pill"
                      className="pl-ws-tab-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    />
                  )}
                  <span className="pl-ws-tab-content">
                    <Icon name={tab.icon} size={16} className="pl-ws-tab-icon" />
                    <span>{tabLabel(tab.id)}</span>
                    <TabStatusIndicator tone={tone} />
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

        <div className="pl-ws-header-utilities">
          {health.kind === 'down' && <HealthBadge health={health} onRetry={onRetryHealth} />}

          {onOpenAiAssistant && (
            <button
              ref={effectiveAiTriggerRef}
              type="button"
              data-pl-ai-trigger="true"
              className="pl-btn pl-ws-ai-trigger"
              aria-label={t.ai.launcherLabel}
              title={t.ai.launcherLabel}
              aria-expanded={isAiAssistantOpen}
              aria-haspopup="dialog"
              onClick={() => onOpenAiAssistant(effectiveAiTriggerRef.current)}
            >
              <Icon name="pl-spark" size={16} />
              <span className="pl-ws-hide-laptop">{t.ai.launcherShort}</span>
            </button>
          )}

          <LanguageSwitcher />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />

          <div ref={accountContainerRef} className="pl-ws-dropdown pl-ws-account-dropdown">
            <button
              ref={accountTriggerRef}
              type="button"
              className="pl-btn pl-ws-account-trigger"
              aria-haspopup="menu"
              aria-expanded={isAccountMenuOpen}
              aria-controls={accountMenuId}
              aria-label={
                currentUser
                  ? `${t.nav.accountMenuLabel}: ${currentUser.displayName}`
                  : t.nav.accountMenuLabel
              }
              title={t.nav.accountMenuLabel}
              onClick={() => setIsAccountMenuOpen((prev) => !prev)}
            >
              <span className="pl-ws-avatar-pill" aria-hidden="true">
                <Icon name={currentUser ? 'pl-user' : 'pl-menu'} size={16} />
              </span>
              <span className="pl-ws-account-name">
                {currentUser ? currentUser.displayName : t.nav.openMenu}
              </span>
              <Icon
                name="pl-chevron-down"
                size={16}
                className={`pl-ws-chevron ${isAccountMenuOpen ? 'is-open' : ''}`.trim()}
              />
            </button>

            {isAccountMenuOpen && (
              <div className="pl-ws-dropdown-menu pl-ws-account-menu">
                <div className="pl-ws-account-profile">
                  {currentUser ? (
                    <>
                      <div className="pl-ws-account-profile-head">
                        <span className="pl-ws-label">{t.nav.accountMenuProfileHeading}</span>
                        <span className="pl-ws-role-pill">{t.nav.roleLabels[currentUser.role]}</span>
                      </div>
                      <strong className="pl-ws-account-profile-name">
                        {currentUser.displayName}
                      </strong>
                      {userIdentityMeta && (
                        <span className="pl-ws-meta-line pl-mono pl-tabular">
                          {userIdentityMeta}
                        </span>
                      )}
                    </>
                  ) : (
                    <StudentSessionChip
                      studentCode={studentCode}
                      sessionTokenActive={studentSessionActive}
                      focusTriggerTick={studentFocusTick}
                      onConnect={onConnectStudent}
                      onDisconnect={onDisconnectStudent}
                    />
                  )}
                </div>

                <div className="pl-ws-account-health-row">
                  <span className="pl-ws-label">{t.nav.systemStatusLabel}</span>
                  <HealthBadge health={health} onRetry={onRetryHealth} />
                </div>

                <div
                  id={accountMenuId}
                  role="menu"
                  aria-label={t.nav.accountMenuLabel}
                  className="pl-ws-account-menu-list"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="pl-ws-dropdown-item"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      onOpenGuide();
                    }}
                  >
                    <Icon name="pl-compass" size={16} />
                    <span className="pl-ws-dropdown-item-label">{t.nav.openGuide}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    className="pl-ws-dropdown-item pl-ws-legend-trigger"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      onOpenLegend();
                    }}
                  >
                    <Icon name="pl-layers" size={16} />
                    <span className="pl-ws-dropdown-item-label">{t.nav.openLegend}</span>
                  </button>

                  {currentUser && onSignOut && (
                    <button
                      type="button"
                      role="menuitem"
                      className="pl-ws-dropdown-item is-danger"
                      disabled={isSigningOut}
                      aria-busy={isSigningOut || undefined}
                      onClick={() => {
                        setIsAccountMenuOpen(false);
                        onSignOut();
                      }}
                    >
                      <Icon name="pl-leave" size={16} />
                      <span className="pl-ws-dropdown-item-label">{t.nav.signOut}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
