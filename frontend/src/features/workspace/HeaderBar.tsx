import * as m from 'motion/react-m';
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import type { AuthUser, UserRole } from '../../api/types';
import { HustPowerLogo, Icon, type IconName } from '../../components/Icon';
import { useI18n, type ThemeMode } from '../../i18n';
import { Link, useLocation } from '../../router';
import { getRoleHomeRoute, getUserInitials } from '../auth';
import {
  getTabStatusDescription,
  getTabStatusTone,
  type CrossModeStatusSummary,
} from './activeIndicators';
import { LanguageSwitcher } from './LanguageSwitcher';
import { OnlineStatusBadge, resolveOnlineStatus } from './OnlineStatusBadge';
import { TabStatusIndicator } from './TabStatusIndicator';
import type { HealthState, WorkspaceTab } from './types';

const ACCOUNT_MENU_FOCUS_SELECTOR =
  '[role="menuitem"]:not([disabled]), [role="switch"]:not([disabled])';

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
  readonly onOpenGuide: () => void;
  readonly onOpenLegend: () => void;
  readonly onOpenProfile?: () => void;
  readonly onOpenChangePassword?: () => void;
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
  onOpenGuide,
  onOpenLegend,
  onOpenProfile,
  onOpenChangePassword,
  onOpenAiAssistant,
  aiTriggerRef,
  isAiAssistantOpen = false,
}: HeaderBarProps) {
  const { t } = useI18n();
  const { pathname, search } = useLocation();
  const headerRef = useRef<HTMLElement | null>(null);
  const accountContainerRef = useRef<HTMLDivElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const localAiTriggerRef = useRef<HTMLButtonElement | null>(null);
  const effectiveAiTriggerRef = aiTriggerRef ?? localAiTriggerRef;
  const statusBaseId = useId();
  const accountMenuId = useId();
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState<boolean>(false);
  const focusMenuOnOpenRef = useRef<'first' | 'last' | null>(null);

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

    if (focusMenuOnOpenRef.current) {
      const items = accountMenuRef.current?.querySelectorAll<HTMLElement>(ACCOUNT_MENU_FOCUS_SELECTOR);
      if (items && items.length > 0) {
        const target =
          focusMenuOnOpenRef.current === 'last' ? items[items.length - 1] : items[0];
        target?.focus();
      }
      focusMenuOnOpenRef.current = null;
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

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      accountMenuRef.current?.querySelectorAll<HTMLElement>(ACCOUNT_MENU_FOCUS_SELECTOR) ?? [],
    );
    if (items.length === 0) {
      return;
    }
    const activeIndex = items.findIndex((item) => item === document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIndex = activeIndex >= 0 ? (activeIndex + 1) % items.length : 0;
      items[nextIndex]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prevIndex = activeIndex >= 0 ? (activeIndex - 1 + items.length) % items.length : items.length - 1;
      items[prevIndex]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      setIsAccountMenuOpen(false);
    }
  };

  const onlineStatus = resolveOnlineStatus(health);
  const showHeaderConnectionAlert =
    onlineStatus === 'offline' ||
    onlineStatus === 'server-unavailable' ||
    (onlineStatus === 'reconnecting' && health.kind !== 'checking');
  const loginReturnTarget = `/login?next=${encodeURIComponent(`${pathname}${search}`)}`;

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
          {showHeaderConnectionAlert && (
            <OnlineStatusBadge health={health} onRetry={onRetryHealth} compactInHeader />
          )}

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
                  : `${t.nav.guestUtilities} — ${t.nav.accountMenuLabel}`
              }
              title={currentUser ? t.nav.accountMenuLabel : t.nav.guestUtilities}
              onClick={() => {
                focusMenuOnOpenRef.current = isAccountMenuOpen ? null : 'first';
                setIsAccountMenuOpen((prev) => !prev);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  focusMenuOnOpenRef.current = 'first';
                  setIsAccountMenuOpen(true);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  focusMenuOnOpenRef.current = 'last';
                  setIsAccountMenuOpen(true);
                }
              }}
            >
              <span className="pl-ws-avatar-pill" aria-hidden="true">
                {currentUser?.avatarUrl ? (
                  <img
                    src={currentUser.avatarUrl}
                    alt={t.profile.avatarAlt(currentUser.displayName)}
                    className="pl-ws-avatar-img"
                    loading="lazy"
                    decoding="async"
                  />
                ) : currentUser ? (
                  <span className="pl-ws-avatar-initials">
                    {getUserInitials(currentUser.displayName, currentUser.username)}
                  </span>
                ) : (
                  <Icon name="pl-menu" size={16} />
                )}
              </span>
              <span className="pl-ws-account-name">
                {currentUser ? currentUser.displayName : t.nav.guestUtilities}
              </span>
              <Icon
                name="pl-chevron-down"
                size={16}
                className={`pl-ws-chevron ${isAccountMenuOpen ? 'is-open' : ''}`.trim()}
              />
            </button>

            {isAccountMenuOpen && (
              <div
                ref={accountMenuRef}
                id={accountMenuId}
                role="menu"
                tabIndex={-1}
                aria-label={t.nav.accountMenuLabel}
                onKeyDown={handleMenuKeyDown}
                className="pl-ws-dropdown-menu pl-ws-account-menu"
              >
                <div className="pl-ws-account-section pl-ws-account-profile">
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
                    <>
                      <div className="pl-ws-account-profile-head">
                        <span className="pl-ws-label">{t.nav.guestAccountLabel}</span>
                      </div>
                      <p className="pl-ws-meta-line">{t.nav.guestAccountHint}</p>
                    </>
                  )}
                  <div className="pl-ws-account-health-row">
                    <span className="pl-ws-label">{t.nav.onlineStatusLabel}</span>
                    <OnlineStatusBadge health={health} onRetry={onRetryHealth} />
                  </div>
                </div>

                {currentUser && (onOpenProfile || onOpenChangePassword) && (
                  <div className="pl-ws-account-section pl-ws-account-menu-list" role="none">
                    {onOpenProfile && (
                      <button
                        type="button"
                        role="menuitem"
                        className="pl-ws-dropdown-item"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          onOpenProfile();
                        }}
                      >
                        <Icon name="pl-user" size={16} />
                        <span className="pl-ws-dropdown-item-label">{t.nav.menuProfile}</span>
                      </button>
                    )}

                    {onOpenChangePassword && (
                      <button
                        type="button"
                        role="menuitem"
                        className="pl-ws-dropdown-item"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          onOpenChangePassword();
                        }}
                      >
                        <Icon name="pl-key" size={16} />
                        <span className="pl-ws-dropdown-item-label">
                          {currentUser.mustSetPassword
                            ? t.nav.menuSetupPassword
                            : t.nav.menuChangePassword}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="pl-ws-account-section pl-ws-account-menu-list" role="none">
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
                </div>

                <div className="pl-ws-account-section pl-ws-account-menu-list" role="none">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={theme === 'dark'}
                    className={`pl-ws-dropdown-item pl-ws-menu-theme-switch ${
                      theme === 'dark' ? 'is-dark' : 'is-light'
                    }`}
                    data-testid="header-menu-theme-switch"
                    title={t.themeToggleAria(theme)}
                    onClick={onToggleTheme}
                  >
                    <Icon name={theme === 'dark' ? 'pl-moon' : 'pl-sun'} size={16} />
                    <span className="pl-ws-dropdown-item-label">{t.nav.themeSwitchLabel}</span>
                    <span className="pl-ws-menu-switch-pill" aria-hidden="true">
                      <span className="pl-ws-menu-switch-thumb" />
                    </span>
                  </button>
                </div>

                <div className="pl-ws-account-section pl-ws-account-menu-list" role="none">
                  {currentUser && onSignOut ? (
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
                  ) : (
                    <Link
                      to={loginReturnTarget}
                      role="menuitem"
                      className="pl-ws-dropdown-item is-primary"
                      onClick={() => setIsAccountMenuOpen(false)}
                    >
                      <Icon name="pl-user" size={16} />
                      <span className="pl-ws-dropdown-item-label">{t.nav.menuSignIn}</span>
                    </Link>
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
