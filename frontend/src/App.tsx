import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AiChatContext, UserRole } from './api/types';
import { BrandIntroSplash, hasActiveBrandSplash } from './components/BrandSplash';
import { HustPowerLogo } from './components/Icon/HustPowerLogo';
import { Icon } from './components/Icon/Icon';
import { MotionShell } from './components/Layout';
import { ClockProvider, type NowMsProvider } from './config/clock';
import type { AdminSection } from './features/admin/AdminLayout';
import { AiRobotTrigger } from './features/ai-assistant/AiRobotTrigger';
import {
  AuthProvider,
  ChangePasswordModal,
  ForbiddenPage,
  ForgotPasswordPage,
  LoginPage,
  NotFoundPage,
  PasswordSetupModal,
  ProfileModal,
  VerifyEmailPage,
  getRoleHomeRoute,
  useAuth,
} from './features/auth';
import {
  MapLegend4Channel,
  OnboardingGuide,
  readOnboardingDismissed,
  writeOnboardingDismissed,
} from './features/onboarding';
import { SseSupersededNotice } from './features/lending/SseSupersededNotice';
import { PinnedActiveBar } from './features/outlet-map/PinnedActiveBar';
import {
  HeaderBar,
  MobileBottomNav,
  deriveCrossModeStatusSummary,
  useWorkspaceController,
  type WorkspaceController,
} from './features/workspace';
import { I18nProvider, useI18n, type LanguageCode } from './i18n';
import {
  Navigate,
  RoleGuard,
  RouterProvider,
  Routes,
  matchRoutePattern,
  useLocation,
  type RouteDefinition,
} from './router';

const LazyAdminLayout = lazy(() =>
  import('./features/admin/AdminLayout').then((mod) => ({ default: mod.AdminLayout })),
);
const LazyOutletMapWorkspace = lazy(() =>
  import('./features/outlet-map/OutletMapWorkspace').then((mod) => ({
    default: mod.OutletMapWorkspace,
  })),
);
const LazyLendingWorkspace = lazy(() =>
  import('./features/lending/LendingWorkspace').then((mod) => ({
    default: mod.LendingWorkspace,
  })),
);
const LazyStaffTerminalPanel = lazy(() =>
  import('./features/lending/StaffTerminalPanel').then((mod) => ({
    default: mod.StaffTerminalPanel,
  })),
);
const LazyAiAssistantDrawer = lazy(() =>
  import('./features/ai-assistant/AiAssistantDrawer').then((mod) => ({
    default: mod.AiAssistantDrawer,
  })),
);

const ONBOARDING_MODAL_TITLE_ID = 'pl-onboarding-title';

function isExitingOnboardingModal(dialog: Element): boolean {
  if (typeof document === 'undefined' || document.body?.dataset.plGuideModalState !== 'closed') {
    return false;
  }
  return (
    dialog.getAttribute('aria-labelledby') === ONBOARDING_MODAL_TITLE_ID ||
    dialog.querySelector('.pl-onboarding-card') !== null
  );
}

function hasActiveAriaModalDialog(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  for (const dialog of dialogs) {
    if (!isExitingOnboardingModal(dialog)) {
      return true;
    }
  }
  return false;
}

function RouteLoadingFallback() {
  const { t } = useI18n();
  return (
    <div className="pl-panel pl-route-loading" role="status" aria-busy="true" aria-live="polite">
      <p className="pl-note">{t.common.loading}</p>
    </div>
  );
}

export interface AppProps {
  readonly nowMs?: NowMsProvider;
  readonly initialLanguage?: LanguageCode;
  readonly enableAiAssistant?: boolean;
}

function RootRedirect() {
  const auth = useAuth();
  const { t } = useI18n();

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

  if (auth.status === 'authenticated' && auth.user) {
    return <Navigate to={getRoleHomeRoute(auth.user.role)} replace />;
  }

  return <Navigate to="/map" replace />;
}

interface WorkspaceShellProps {
  readonly workspace: WorkspaceController;
  readonly onOpenAiAssistant?: (opener?: HTMLButtonElement | null) => void;
  readonly onCloseAiAssistant: () => void;
  readonly isAiOpen: boolean;
  readonly children: ReactNode;
}

function WorkspaceShell({
  workspace,
  onOpenAiAssistant,
  onCloseAiAssistant,
  isAiOpen,
  children,
}: WorkspaceShellProps) {
  const { t } = useI18n();
  const auth = useAuth();

  const [guideDismissedSession, setGuideDismissedSession] = useState<boolean>(() =>
    readOnboardingDismissed(),
  );
  const [guideForceOpen, setGuideForceOpen] = useState<boolean>(false);
  const isGuideOpen =
    guideForceOpen ||
    (auth.status === 'authenticated' && auth.user?.role === 'STUDENT' && !guideDismissedSession);
  const [isLegendModalOpen, setIsLegendModalOpen] = useState<boolean>(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState<boolean>(false);
  const isGuideModalOpen = isGuideOpen && !auth.user?.mustSetPassword;

  // Distinguish OnboardingGuide's 180ms AnimatePresence exit snapshot from an active modal
  // because OnboardingGuide portals directly to document.body outside WorkspaceShell.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    document.body.dataset.plGuideModalState = isGuideModalOpen ? 'open' : 'closed';
    return () => {
      delete document.body.dataset.plGuideModalState;
    };
  }, [isGuideModalOpen]);

  const handleCloseGuide = useCallback((markDismissed: boolean) => {
    setGuideForceOpen(false);
    setGuideDismissedSession(true);
    if (markDismissed) {
      writeOnboardingDismissed(true);
    }
  }, []);

  const bannerMessage =
    workspace.actionBanner?.code === 'RATE_LIMIT_EXCEEDED'
      ? workspace.rateLimitRemainingSeconds > 0
        ? `${t.problemCodes.RATE_LIMIT_EXCEEDED} ${t.problemCodes.rateLimitRetryAfter(workspace.rateLimitRemainingSeconds)}`
        : undefined
      : workspace.actionBanner?.message;

  const statusSummary = deriveCrossModeStatusSummary(
    workspace.activeDesk,
    workspace.lendingStatus.activeHold,
    workspace.lendingStatus.activeLoan,
    workspace.tickNowMs,
  );

  const showPinnedBar =
    (auth.user?.role === 'STUDENT' || auth.user?.role === 'ADMIN') &&
    (workspace.activeTab !== 'lending' || workspace.activeDesk !== null);

  return (
    <div className="pl-ws-shell">
      <a href="#main-content" className="pl-skip-link">
        {t.nav.skipToMain}
      </a>

      <HeaderBar
        activeTab={workspace.activeTab}
        onSelectTab={workspace.setActiveTab}
        statusSummary={statusSummary}
        health={workspace.health}
        onRetryHealth={workspace.retryHealth}
        theme={workspace.theme}
        onToggleTheme={workspace.toggleTheme}
        currentUser={auth.user}
        onSignOut={() => {
          onCloseAiAssistant();
          void auth.signOut();
        }}
        isSigningOut={auth.isSigningOut}
        onOpenGuide={() => {
          onCloseAiAssistant();
          setGuideForceOpen(true);
        }}
        onOpenLegend={() => {
          onCloseAiAssistant();
          setIsLegendModalOpen(true);
        }}
        onOpenProfile={
          auth.status === 'authenticated' && auth.user
            ? () => {
                onCloseAiAssistant();
                setIsProfileModalOpen(true);
              }
            : undefined
        }
        onOpenChangePassword={
          auth.status === 'authenticated' && auth.user
            ? () => {
                onCloseAiAssistant();
                setIsChangePasswordModalOpen(true);
              }
            : undefined
        }
        onOpenAiAssistant={onOpenAiAssistant}
        isAiAssistantOpen={isAiOpen}
      />

      <main id="main-content" className="pl-ws-main">
        <SseSupersededNotice
          isSuperseded={workspace.isLendingSseSuperseded}
          onReconnect={workspace.reconnectLendingSse}
        />

        {workspace.actionBanner && bannerMessage && (
          <div
            className={`pl-ws-action-banner ${
              workspace.actionBanner.kind === 'error' ? 'is-error' : 'is-info'
            }`}
            role="alert"
          >
            <div className="pl-ws-action-banner-copy">
              <Icon name="pl-alert" size={16} />
              <span>{bannerMessage}</span>
            </div>
            <button
              type="button"
              className="pl-btn pl-ws-compact-btn"
              onClick={() => workspace.setActionBanner(null)}
              aria-label={t.common.close}
            >
              <Icon name="pl-close" size={16} />
            </button>
          </div>
        )}

        {showPinnedBar && (
          <PinnedActiveBar
            activeDesk={workspace.activeDesk}
            activeHold={workspace.lendingStatus.activeHold}
            activeLoan={workspace.lendingStatus.activeLoan}
            tickNowMs={workspace.tickNowMs}
            isLeaving={workspace.isLeavingDesk}
            onLeaveDesk={() => void workspace.handleLeaveActiveDesk()}
            onJumpToDesk={workspace.jumpToDeskRoom}
            onJumpToLending={workspace.jumpToLending}
          />
        )}

        {children}
      </main>

      <footer className="pl-footer">
        <div className="pl-footer-inner pl-ws-footer-inner">
          <span>{t.footerScope}</span>
          <span className="pl-mono pl-tabular">{t.footerTokens}</span>
        </div>
      </footer>

      <MobileBottomNav
        activeTab={workspace.activeTab}
        onSelectTab={workspace.setActiveTab}
        statusSummary={statusSummary}
        userRole={auth.user?.role}
      />

      <OnboardingGuide
        isOpen={isGuideModalOpen}
        onClose={handleCloseGuide}
      />

      <MapLegend4Channel
        variant="modal"
        isOpen={isLegendModalOpen}
        onClose={() => setIsLegendModalOpen(false)}
      />

      <ProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
      />

      <ChangePasswordModal
        isOpen={isChangePasswordModalOpen}
        onClose={() => setIsChangePasswordModalOpen(false)}
      />
    </div>
  );
}

interface WorkspaceRouteRule {
  readonly pattern: string;
  readonly allowedRoles: readonly UserRole[];
}

const WORKSPACE_ROUTE_RULES: readonly WorkspaceRouteRule[] = [
  { pattern: '/map', allowedRoles: ['STUDENT', 'ADMIN'] },
  { pattern: '/map/:buildingCode', allowedRoles: ['STUDENT', 'ADMIN'] },
  { pattern: '/map/:buildingCode/floor/:floorNumber', allowedRoles: ['STUDENT', 'ADMIN'] },
  { pattern: '/map/:buildingCode/:roomCode', allowedRoles: ['STUDENT', 'ADMIN'] },
  { pattern: '/lending', allowedRoles: ['STUDENT', 'ADMIN'] },
  { pattern: '/staff', allowedRoles: ['STAFF', 'ADMIN'] },
  { pattern: '/staff/terminal', allowedRoles: ['STAFF', 'ADMIN'] },
  { pattern: '/admin', allowedRoles: ['ADMIN'] },
  { pattern: '/admin/overview', allowedRoles: ['ADMIN'] },
  { pattern: '/admin/buildings', allowedRoles: ['ADMIN'] },
  { pattern: '/admin/users', allowedRoles: ['ADMIN'] },
  { pattern: '/admin/reports', allowedRoles: ['ADMIN'] },
  { pattern: '/admin/ai', allowedRoles: ['ADMIN'] },
];

function isWorkspacePath(pathname: string, userRole?: UserRole | null): boolean {
  for (const rule of WORKSPACE_ROUTE_RULES) {
    if (matchRoutePattern(rule.pattern, pathname) !== null) {
      if (userRole === undefined) {
        return true;
      }
      return userRole !== null && rule.allowedRoles.includes(userRole);
    }
  }
  return false;
}

function resolveAiUiContext(pathname: string): AiChatContext {
  const floorMatch = matchRoutePattern('/map/:buildingCode/floor/:floorNumber', pathname);
  if (floorMatch) {
    return {
      currentRoute: pathname,
      buildingCode: floorMatch.buildingCode,
    };
  }
  const roomMatch = matchRoutePattern('/map/:buildingCode/:roomCode', pathname);
  if (roomMatch) {
    return {
      currentRoute: pathname,
      buildingCode: roomMatch.buildingCode,
      roomCode: roomMatch.roomCode,
    };
  }
  const buildingMatch = matchRoutePattern('/map/:buildingCode', pathname);
  if (buildingMatch) {
    return {
      currentRoute: pathname,
      buildingCode: buildingMatch.buildingCode,
    };
  }
  return { currentRoute: pathname };
}

function HustPowerRouterApp({ enableAiAssistant = false }: { readonly enableAiAssistant?: boolean }) {
  const workspace = useWorkspaceController();
  const auth = useAuth();
  const { pathname } = useLocation();
  const [isAiOpenState, setIsAiOpenState] = useState<boolean>(false);
  const [hasOpenedAi, setHasOpenedAi] = useState<boolean>(false);
  const [isAiStreaming, setIsAiStreaming] = useState<boolean>(false);
  const robotTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lastOpenerRef = useRef<HTMLButtonElement | null>(null);

  const isPasswordSetupActive =
    auth.status === 'authenticated' && auth.user?.mustSetPassword === true;

  useEffect(() => {
    const isPublicRoute =
      pathname === '/map' || pathname.startsWith('/map/') || pathname === '/lending';
    if (auth.status === 'unauthenticated' && !isPublicRoute) {
      return;
    }
    if (pathname === '/map' || pathname.startsWith('/map/')) {
      void import('./features/outlet-map/OutletMapWorkspace');
    } else if (pathname === '/lending') {
      void import('./features/lending/LendingWorkspace');
    } else if (pathname === '/staff' || pathname.startsWith('/staff/')) {
      void import('./features/lending/StaffTerminalPanel');
    } else if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      void import('./features/admin/AdminLayout');
    }
  }, [auth.status, pathname]);
  const inAuthorizedWorkspace =
    auth.status === 'authenticated' &&
    auth.user !== null &&
    isWorkspacePath(pathname, auth.user.role);
  const routeZone = inAuthorizedWorkspace ? 'workspace' : 'public';
  const aiScopeKey = `${auth.status}:${auth.user?.username ?? 'anon'}:${
    isPasswordSetupActive ? 'pw' : 'ok'
  }:${routeZone}`;
  const [prevScopeKey, setPrevScopeKey] = useState<string>(aiScopeKey);
  if (prevScopeKey !== aiScopeKey) {
    setPrevScopeKey(aiScopeKey);
    if (isAiOpenState) {
      setIsAiOpenState(false);
    }
  }
  const isAiOpen = !isPasswordSetupActive && isAiOpenState;
  if (isAiOpen && !hasOpenedAi) {
    setHasOpenedAi(true);
  }

  const isAiOpenRef = useRef<boolean>(isAiOpen);
  const isPasswordSetupActiveRef = useRef<boolean>(isPasswordSetupActive);

  useLayoutEffect(() => {
    isAiOpenRef.current = isAiOpen;
    isPasswordSetupActiveRef.current = isPasswordSetupActive;
  }, [isAiOpen, isPasswordSetupActive]);

  // Register a single top-level Escape listener on initial mount so the AI popup
  // always dismisses before lower-layer drawers such as DeskInspectorDrawer.
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    const handleAppEscapeCapture = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      if (!isAiOpenRef.current || isPasswordSetupActiveRef.current) {
        return;
      }
      if (hasActiveAriaModalDialog() || hasActiveBrandSplash()) {
        return;
      }
      // Yield to AiAssistantDrawer when its internal history popover is open so first Escape closes the popover only.
      if (document.querySelector('.pl-ai-history-popover') !== null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setIsAiOpenState(false);
    };
    window.addEventListener('keydown', handleAppEscapeCapture, true);
    return () => {
      window.removeEventListener('keydown', handleAppEscapeCapture, true);
    };
  }, []);

  const handleToggleAiFromRobot = useCallback(() => {
    if (isPasswordSetupActive || hasActiveAriaModalDialog() || hasActiveBrandSplash()) {
      return;
    }
    lastOpenerRef.current = robotTriggerRef.current;
    setIsAiOpenState((prev) => !prev);
  }, [isPasswordSetupActive]);

  const handleOpenAiFromHeader = useCallback(
    (opener?: HTMLButtonElement | null) => {
      if (isPasswordSetupActive || hasActiveAriaModalDialog() || hasActiveBrandSplash()) {
        return;
      }
      lastOpenerRef.current = opener ?? robotTriggerRef.current;
      setIsAiOpenState((prev) => !prev);
    },
    [isPasswordSetupActive],
  );

  const handleCloseAi = useCallback(() => {
    setIsAiOpenState(false);
  }, []);

  // Hide off-scope AI Assistant UI triggers for the pre-defense Lean MVP build
  // (keep lazy drawer/route modules intact to avoid risky backend/code deletions).
  const aiUiContext = useMemo(() => resolveAiUiContext(pathname), [pathname]);
  const canUseAiAssistant = enableAiAssistant && inAuthorizedWorkspace && !isPasswordSetupActive;
  const isPublicBrowsePath =
    pathname === '/map' || pathname.startsWith('/map/') || pathname === '/lending';
  const hasMobileNav = inAuthorizedWorkspace || isPublicBrowsePath;
  const statusSummary = deriveCrossModeStatusSummary(
    workspace.activeDesk,
    workspace.lendingStatus.activeHold,
    workspace.lendingStatus.activeLoan,
    workspace.tickNowMs,
  );
  const hasPinnedBar =
    hasMobileNav &&
    (auth.user?.role === 'STUDENT' || auth.user?.role === 'ADMIN') &&
    (statusSummary.deskActive || statusSummary.lendingKind !== 'none');

  const renderMapRoute = () => (
    <WorkspaceShell
      workspace={workspace}
      onOpenAiAssistant={canUseAiAssistant ? handleOpenAiFromHeader : undefined}
      onCloseAiAssistant={handleCloseAi}
      isAiOpen={isAiOpen}
    >
      <Suspense fallback={<RouteLoadingFallback />}>
        <LazyOutletMapWorkspace workspace={workspace} />
      </Suspense>
    </WorkspaceShell>
  );

  const renderAdminRoute = (section: AdminSection) => (
    <RoleGuard allowedRoles={['ADMIN']}>
      <WorkspaceShell
        workspace={workspace}
        onOpenAiAssistant={canUseAiAssistant ? handleOpenAiFromHeader : undefined}
        onCloseAiAssistant={handleCloseAi}
        isAiOpen={isAiOpen}
      >
        <Suspense fallback={<RouteLoadingFallback />}>
          <LazyAdminLayout section={section} workspace={workspace} />
        </Suspense>
      </WorkspaceShell>
    </RoleGuard>
  );

  const routes: readonly RouteDefinition[] = [
    { path: '/', element: <RootRedirect /> },
    {
      path: '/login',
      element: (
        <LoginPage theme={workspace.theme} onToggleTheme={workspace.toggleTheme} />
      ),
    },
    {
      path: '/forgot-password',
      element: (
        <ForgotPasswordPage theme={workspace.theme} onToggleTheme={workspace.toggleTheme} />
      ),
    },
    {
      path: '/verify-email',
      element: (
        <VerifyEmailPage theme={workspace.theme} onToggleTheme={workspace.toggleTheme} />
      ),
    },
    { path: '/map', element: renderMapRoute() },
    { path: '/map/:buildingCode', element: renderMapRoute() },
    { path: '/map/:buildingCode/floor/:floorNumber', element: renderMapRoute() },
    { path: '/map/:buildingCode/:roomCode', element: renderMapRoute() },
    {
      path: '/lending',
      element: (
        <WorkspaceShell
          workspace={workspace}
          onOpenAiAssistant={canUseAiAssistant ? handleOpenAiFromHeader : undefined}
          onCloseAiAssistant={handleCloseAi}
          isAiOpen={isAiOpen}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            <LazyLendingWorkspace workspace={workspace} />
          </Suspense>
        </WorkspaceShell>
      ),
    },
    {
      path: '/staff',
      element: (
        <RoleGuard allowedRoles={['STAFF', 'ADMIN']}>
          <WorkspaceShell
            workspace={workspace}
            onOpenAiAssistant={canUseAiAssistant ? handleOpenAiFromHeader : undefined}
            onCloseAiAssistant={handleCloseAi}
            isAiOpen={isAiOpen}
          >
            <Suspense fallback={<RouteLoadingFallback />}>
              <LazyStaffTerminalPanel workspace={workspace} />
            </Suspense>
          </WorkspaceShell>
        </RoleGuard>
      ),
    },
    {
      path: '/staff/terminal',
      element: (
        <RoleGuard allowedRoles={['STAFF', 'ADMIN']}>
          <WorkspaceShell
            workspace={workspace}
            onOpenAiAssistant={canUseAiAssistant ? handleOpenAiFromHeader : undefined}
            onCloseAiAssistant={handleCloseAi}
            isAiOpen={isAiOpen}
          >
            <Suspense fallback={<RouteLoadingFallback />}>
              <LazyStaffTerminalPanel workspace={workspace} />
            </Suspense>
          </WorkspaceShell>
        </RoleGuard>
      ),
    },
    { path: '/admin', element: renderAdminRoute('overview') },
    { path: '/admin/overview', element: renderAdminRoute('overview') },
    { path: '/admin/buildings', element: renderAdminRoute('buildings') },
    { path: '/admin/users', element: renderAdminRoute('users') },
    { path: '/admin/reports', element: renderAdminRoute('reports') },
    { path: '/admin/ai', element: renderAdminRoute('ai') },
    { path: '/403', element: <ForbiddenPage /> },
    { path: '/404', element: <NotFoundPage /> },
    { path: '*', element: <NotFoundPage /> },
  ];

  return (
    <>
      <div
        className="pl-app-route-frame"
        inert={isPasswordSetupActive}
        aria-hidden={isPasswordSetupActive || undefined}
      >
        <Routes routes={routes} />
        {canUseAiAssistant && (
          <>
            <AiRobotTrigger
              isOpen={isAiOpen}
              isStreaming={isAiStreaming}
              hasPinnedBar={hasPinnedBar}
              hasMobileNav={hasMobileNav}
              onToggle={handleToggleAiFromRobot}
              triggerRef={robotTriggerRef}
            />
            {hasOpenedAi && (
              <Suspense fallback={null}>
                <LazyAiAssistantDrawer
                  isOpen={isAiOpen}
                  onClose={handleCloseAi}
                  triggerRef={lastOpenerRef}
                  fallbackTriggerRef={robotTriggerRef}
                  workspace={workspace}
                  uiContext={aiUiContext}
                  hasMobileNav={hasMobileNav}
                  onStreamingChange={setIsAiStreaming}
                />
              </Suspense>
            )}
          </>
        )}
      </div>
      <PasswordSetupModal />
      <BrandIntroSplash disabled={isPasswordSetupActive} />
    </>
  );
}

export function App({ nowMs, initialLanguage, enableAiAssistant = false }: AppProps = {}) {
  return (
    <ClockProvider nowMs={nowMs}>
      <I18nProvider initialLanguage={initialLanguage}>
        <RouterProvider>
          <AuthProvider>
            <MotionShell>
              <HustPowerRouterApp enableAiAssistant={enableAiAssistant} />
            </MotionShell>
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>
    </ClockProvider>
  );
}

export default App;
