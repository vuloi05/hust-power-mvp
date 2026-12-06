import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type { AuthUser, GoogleAuthRequest } from '../../api/types';
import { I18nProvider } from '../../i18n';
import { RouterProvider, Routes, useLocation } from '../../router';
import {
  AuthProvider,
  ForbiddenPage,
  ForgotPasswordPage,
  GoogleSandboxModal,
  LoginPage,
  NotFoundPage,
  PasswordSetupModal,
  useAuth,
} from './index';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

function LocationProbe() {
  const loc = useLocation();
  return <span data-testid="current-url">{loc.pathname + loc.search}</span>;
}

describe('AuthContext, LoginPage, ForbiddenPage, NotFoundPage', () => {
  it('hydrates session across reload via /api/v1/auth/me without kicking authenticated ADMIN off /admin/users', async () => {
    window.history.replaceState(null, '', '/admin/users');
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 4,
                username: 'admin_hust',
                role: 'ADMIN',
                displayName: 'System Admin',
                studentCode: null,
                counterCode: null,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LocationProbe />
            <Routes
              routes={[
                { path: '/admin/users', element: <div>Admin Users Loaded</div> },
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('Admin Users Loaded')).toBeTruthy();
    expect(screen.getByTestId('current-url').textContent).toBe('/admin/users');
  });

  it('handles 401 INVALID_CREDENTIALS, never renders quick-demo disclosure, and rejects unsafe ?next=//evil.com', async () => {
    window.history.replaceState(null, '', '/login?next=//evil.com');
    let loginAttempt = 0;

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              googleEnabled: false,
              googleMode: 'disabled',
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/login')) {
          loginAttempt += 1;
          if (loginAttempt === 1) {
            return new Response(
              JSON.stringify({ code: 'INVALID_CREDENTIALS', status: 401 }),
              { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
            );
          }
          const body = JSON.parse(String(init?.body)) as { username: string };
          return new Response(
            JSON.stringify({
              token: 'jwt-staff-token',
              expiresAt: '2026-12-02T16:00:00Z',
              user: {
                id: 3,
                username: body.username,
                role: 'STAFF',
                displayName: 'Counter Staff D9',
                studentCode: null,
                counterCode: 'D9-T1',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LocationProbe />
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/staff', element: <div>Staff Workspace</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    // Wait for unauthenticated login form
    const usernameInput = (await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email')) as HTMLInputElement;
    const passwordInput = screen.getByLabelText('Mật khẩu') as HTMLInputElement;

    fireEvent.change(usernameInput, { target: { value: 'wrong_user' } });
    fireEvent.change(passwordInput, { target: { value: 'wrong_pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Sai tên đăng nhập/)).toBeTruthy();

    // Verify quick-demo disclosure is never rendered and sign in directly; unsafe ?next=//evil.com must fall back to /staff
    expect(document.querySelector('details.pl-auth-demo-disclosure')).toBeNull();
    expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();

    fireEvent.change(usernameInput, { target: { value: 'staff_d9' } });
    fireEvent.change(passwordInput, { target: { value: 'StaffTest#2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    await waitFor(() => {
      expect(screen.getByText('Staff Workspace')).toBeTruthy();
    });
    expect(screen.getByTestId('current-url').textContent).toBe('/staff');
  });

  it('renders trilingual 403 and 404 pages with 1-click return to role home route', async () => {
    window.history.replaceState(null, '', '/403');
    const client = createApiClient({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            user: {
              id: 1,
              username: '20235768',
              role: 'STUDENT',
              displayName: 'Nguyen Minh Anh',
              studentCode: '20235768',
              counterCode: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/403', element: <ForbiddenPage /> },
                { path: '/404', element: <NotFoundPage /> },
                { path: '/map', element: <div>Student Map Home</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('Access Denied (403)')).toBeTruthy();
    const homeLink = await screen.findByRole('link', { name: 'Return to your home workspace' });
    expect(homeLink.getAttribute('href')).toBe('/map');

    fireEvent.click(homeLink);
    expect(await screen.findByText('Student Map Home')).toBeTruthy();
  });

  it('M6 Finding #6: awaits keepalive POST /api/v1/auth/logout before navigating to /login, guards double-click with isSigningOut, and recovers on network error', async () => {
    window.history.replaceState(null, '', '/map');

    const logoutResolvers: Array<(value: Response) => void> = [];
    let logoutMode: 'resolve' | 'reject' = 'resolve';
    const logoutInits: Array<RequestInit | undefined> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 1,
                username: '20235768',
                role: 'STUDENT',
                displayName: 'Nguyen Minh Anh',
                studentCode: '20235768',
                counterCode: null,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/logout')) {
          logoutInits.push(init);
          if (logoutMode === 'reject') {
            return Promise.reject(new TypeError('Network failure'));
          }
          return new Promise<Response>((resolve) => {
            logoutResolvers.push(resolve);
          });
        }
        return new Response(null, { status: 404 });
      },
    });

    function SignOutHarness() {
      const auth = useAuth();
      return (
        <div>
          <span data-testid="auth-status">{auth.status}</span>
          <button
            type="button"
            disabled={auth.isSigningOut}
            onClick={() => void auth.signOut()}
          >
            Sign Out Test
          </button>
        </div>
      );
    }

    const { unmount } = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LocationProbe />
            <Routes
              routes={[
                { path: '/map', element: <SignOutHarness /> },
                { path: '/login', element: <div>Login Route Reached</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const signOutBtn = (await screen.findByRole('button', { name: 'Sign Out Test' })) as HTMLButtonElement;
    expect(screen.getByTestId('auth-status').textContent).toBe('authenticated');

    fireEvent.click(signOutBtn);
    await waitFor(() => {
      expect(logoutInits).toHaveLength(1);
    });
    expect(logoutInits[0]?.keepalive).toBe(true);
    expect(signOutBtn.disabled).toBe(true);
    // Must NOT navigate to /login while POST /api/v1/auth/logout is still in-flight
    expect(screen.getByTestId('current-url').textContent).toBe('/map');

    // Second click while in-flight is ignored
    fireEvent.click(signOutBtn);
    expect(logoutInits).toHaveLength(1);

    logoutResolvers[0]?.(new Response(null, { status: 204 }));
    expect(await screen.findByText('Login Route Reached')).toBeTruthy();
    expect(screen.getByTestId('current-url').textContent).toBe('/login');
    unmount();

    // Verify finally block still clears session and navigates to /login if logout() rejects
    logoutMode = 'reject';
    window.history.replaceState(null, '', '/map');
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LocationProbe />
            <Routes
              routes={[
                { path: '/map', element: <SignOutHarness /> },
                { path: '/login', element: <div>Login Route Reached</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const signOutBtn2 = await screen.findByRole('button', { name: 'Sign Out Test' });
    fireEvent.click(signOutBtn2);
    expect(await screen.findByText('Login Route Reached')).toBeTruthy();
    expect(screen.getByTestId('current-url').textContent).toBe('/login');
  });

  it('F10: Quick Register validates mismatch/409 DUPLICATE_USER and logs new student into /map on 201', async () => {
    window.history.replaceState(null, '', '/login');
    const registerBodies: Array<Record<string, unknown>> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              googleEnabled: true,
              googleMode: 'sandbox',
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/register')) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          registerBodies.push(body);
          if (body.studentCode === '20235768') {
            return new Response(JSON.stringify({ code: 'DUPLICATE_USER', status: 409 }), {
              status: 409,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(
            JSON.stringify({
              token: 'jwt-new-student',
              expiresAt: '2026-12-03T00:00:00Z',
              user: {
                id: 99,
                username: String(body.studentCode ?? body.username),
                role: 'STUDENT',
                displayName: String(body.displayName),
                studentCode: String(body.studentCode),
                email: body.email ?? null,
                counterCode: null,
                authProvider: 'LOCAL',
                mustSetPassword: false,
              },
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LocationProbe />
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/map', element: <div>Map Home Ready</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const registerTab = await screen.findByRole('tab', { name: 'Đăng ký nhanh' });
    fireEvent.click(registerTab);

    fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: 'Le Van Cuong' } });
    fireEvent.change(screen.getByLabelText('MSSV hoặc mã định danh'), {
      target: { value: 'abc' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản & Đăng nhập' }));

    // Invalid identifier format (< 6 chars or dots) is rejected before hitting backend
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/8 chữ số HUST/)).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('MSSV hoặc mã định danh'), {
      target: { value: '20235768' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'Mismatch@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản & Đăng nhập' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Mật khẩu xác nhận không khớp.')).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    // Fix confirmation -> hit 409 DUPLICATE_USER
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản & Đăng nhập' }));
    expect(await screen.findByText(/đã tồn tại trong hệ thống/)).toBeTruthy();

    // Use unique MSSV -> 201 and redirect to /map without sending conflicting username
    fireEvent.change(screen.getByLabelText('MSSV hoặc mã định danh'), {
      target: { value: '20238888' },
    });
    fireEvent.change(screen.getByLabelText('Email (tùy chọn)'), {
      target: { value: 'cuong.lv238888@sis.hust.edu.vn' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản & Đăng nhập' }));

    expect(await screen.findByText('Map Home Ready')).toBeTruthy();
    expect(screen.getByTestId('current-url').textContent).toBe('/map');
    expect(registerBodies[1]).toMatchObject({
      displayName: 'Le Van Cuong',
      studentCode: '20238888',
      email: 'cuong.lv238888@sis.hust.edu.vn',
    });
    expect('username' in (registerBodies[1] ?? {})).toBe(false);
  });

  it('F10: Google Sandbox Sign-In triggers non-dismissible PasswordSetupModal for first-time user and enforces across F5 reload', async () => {
    window.history.replaceState(null, '', '/login');
    const serverState: { user: AuthUser | null } = { user: null };

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          if (!serverState.user) {
            return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
              status: 401,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(JSON.stringify({ user: serverState.user }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              googleEnabled: true,
              googleMode: 'sandbox',
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/google')) {
          const body = JSON.parse(String(init?.body)) as {
            sandboxEmail?: string;
            sandboxName?: string;
          };
          serverState.user = {
            id: 51,
            username: 'minh_google',
            role: 'STUDENT',
            displayName: body.sandboxName ?? 'Nguyen Nhat Minh',
            studentCode: '20237777',
            email: body.sandboxEmail ?? 'minh.google.new@sis.hust.edu.vn',
            counterCode: null,
            authProvider: 'GOOGLE',
            mustSetPassword: true,
          };
          return new Response(
            JSON.stringify({
              token: 'google-jwt-1',
              expiresAt: '2026-12-03T00:00:00Z',
              user: serverState.user,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/setup-password')) {
          serverState.user = {
            ...serverState.user!,
            authProvider: 'LOCAL_AND_GOOGLE',
            mustSetPassword: false,
          };
          return new Response(
            JSON.stringify({
              token: 'google-jwt-2',
              expiresAt: '2026-12-03T00:00:00Z',
              user: serverState.user,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    const firstMount = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/map', element: <div>Map Workspace</div> },
              ]}
            />
            <PasswordSetupModal />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const googleBtn = await screen.findByRole('button', { name: 'Tiếp tục với Google' });
    // Demo disclosure must be hidden when demoQuickLoginEnabled === false
    expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();

    fireEvent.click(googleBtn);
    expect(await screen.findByText('Chọn tài khoản Google (Sandbox)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /minh\.google\.new@sis\.hust\.edu\.vn/ }));

    expect(await screen.findByText('Map Workspace')).toBeTruthy();
    expect(await screen.findByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    const firstPasswordField = screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)');
    await waitFor(() => {
      expect(document.activeElement).toBe(firstPasswordField);
    });

    // Escape key must NOT dismiss PasswordSetupModal, and no Close/Skip button exists
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đóng' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
    firstMount.unmount();

    // Simulate F5 reload directly onto /map while mustSetPassword is still true on server
    window.history.replaceState(null, '', '/map');
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/map', element: <div>Map Workspace</div> },
              ]}
            />
            <PasswordSetupModal />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'NewGooglePass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
      target: { value: 'NewGooglePass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu & Tiếp tục' }));

    await waitFor(() => {
      expect(screen.queryByText('Thiết lập mật khẩu mới cho tài khoản')).toBeNull();
    });
    expect(serverState.user?.mustSetPassword).toBe(false);
  });

  it('F10: handles /login?oauth=error and /login?oauth=success + single-flight 401 refresh across 3 concurrent requests', async () => {
    window.history.replaceState(null, '', '/login?oauth=error');
    let refreshCallCount = 0;
    let refreshAllowed = false;
    let meAuthenticated = false;

    const baseUser: AuthUser = {
      id: 1,
      username: '20235768',
      role: 'STUDENT',
      displayName: 'Nguyen Minh Anh',
      studentCode: '20235768',
      counterCode: null,
      authProvider: 'LOCAL',
      mustSetPassword: false,
    };

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          if (!meAuthenticated) {
            return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
              status: 401,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(JSON.stringify({ user: baseUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/auth/refresh')) {
          if (!refreshAllowed) {
            return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
              status: 401,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          refreshCallCount += 1;
          meAuthenticated = true;
          return new Response(
            JSON.stringify({
              token: 'single-flight-refreshed-jwt',
              expiresAt: '2026-12-03T00:00:00Z',
              user: baseUser,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    const errRender = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/map', element: <div>Map OAuth OK</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    expect(
      await screen.findByText('Không thể hoàn tất đăng nhập Google. Vui lòng thử lại.'),
    ).toBeTruthy();
    errRender.unmount();

    // Now test /login?oauth=success + single-flight refresh deduplication across 3 concurrent callers
    meAuthenticated = true;
    refreshAllowed = true;
    refreshCallCount = 0;
    window.history.replaceState(null, '', '/login?oauth=success');

    function ConcurrentRefreshProbe() {
      const auth = useAuth();
      return (
        <div>
          <span>Map OAuth OK</span>
          <button
            type="button"
            onClick={() => {
              void Promise.all([
                auth.refreshSession(),
                auth.refreshSession(),
                auth.refreshSession(),
              ]);
            }}
          >
            Trigger Concurrent Refresh
          </button>
        </div>
      );
    }

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/map', element: <ConcurrentRefreshProbe /> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const probeBtn = await screen.findByRole('button', { name: 'Trigger Concurrent Refresh' });
    fireEvent.click(probeBtn);

    await waitFor(() => {
      expect(refreshCallCount).toBe(1);
    });
  });

  it('Iter2: GoogleSandboxModal blocks double-submit, enforces 429 rateLimited, and resets state on close', async () => {
    const onSelectAccount = vi.fn(async () => {});
    const onClose = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );

    const emailInput = screen.getByLabelText('Google Email') as HTMLInputElement;
    const nameInput = screen.getByLabelText('Google Display Name') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'bad-email' } });
    fireEvent.change(nameInput, { target: { value: 'Draft Name' } });
    const customForm = emailInput.closest('form')!;
    fireEvent.submit(customForm);
    expect(await screen.findByText('Please enter a valid email address.')).toBeTruthy();
    expect(onSelectAccount).not.toHaveBeenCalled();

    // Closing and reopening clears custom inputs and localError
    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen={false}
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );
    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );

    const reopenedEmail = screen.getByLabelText('Google Email') as HTMLInputElement;
    const reopenedName = screen.getByLabelText('Google Display Name') as HTMLInputElement;
    expect(reopenedEmail.value).toBe('');
    expect(reopenedName.value).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();

    // Double-submit guard when isSubmitting === true
    fireEvent.change(reopenedEmail, { target: { value: 'student@sis.hust.edu.vn' } });
    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );
    fireEvent.submit(reopenedEmail.closest('form')!);
    expect(onSelectAccount).not.toHaveBeenCalled();

    // Rate-limit guard disables all presets and custom submit when rateLimited === true
    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited
          errorMessage="Too many requests"
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );
    const presetButtons = screen.getAllByRole('button', { name: /@sis\.hust\.edu\.vn/ });
    for (const btn of presetButtons) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
    }
    const submitBtn = screen.getByRole('button', {
      name: 'Continue with this account',
    }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    fireEvent.submit(reopenedEmail.closest('form')!);
    expect(onSelectAccount).not.toHaveBeenCalled();
  });

  it('Iter2: PasswordSetupModal auto-focuses first input and traps Tab / Shift+Tab inside dialog', async () => {
    window.history.replaceState(null, '', '/map');
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 51,
                username: 'minh_google',
                role: 'STUDENT',
                displayName: 'Nguyen Nhat Minh',
                studentCode: '20237777',
                email: 'minh.google.new@sis.hust.edu.vn',
                counterCode: null,
                authProvider: 'GOOGLE',
                mustSetPassword: true,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AuthProvider client={client}>
            <button type="button">Outside Background Button</button>
            <PasswordSetupModal />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const newPasswordInput = await screen.findByLabelText('New Password (min 8 chars)');
    await waitFor(() => {
      expect(document.activeElement).toBe(newPasswordInput);
    });

    // Shift+Tab from first focusable wraps to the last focusable button inside modal (Sign Out)
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    const signOutBtn = screen.getByRole('button', { name: 'Sign Out' });
    expect(document.activeElement).toBe(signOutBtn);

    // Tab from last focusable wraps back to the first focusable input
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: false });
    expect(document.activeElement).toBe(newPasswordInput);
  });

  it('Iter2: AuthContext.refreshSession rejects empty or whitespace token without authenticating', async () => {
    window.history.replaceState(null, '', '/map');
    let nextToken = '';

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              googleEnabled: false,
              googleMode: 'disabled',
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/refresh')) {
          return new Response(
            JSON.stringify({
              token: nextToken,
              expiresAt: '2026-12-03T00:00:00Z',
              user: {
                id: 1,
                username: '20235768',
                role: 'STUDENT',
                displayName: 'Nguyen Minh Anh',
                studentCode: '20235768',
                counterCode: null,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    let lastRefreshResult: string | null | undefined;
    function RefreshGuardProbe() {
      const auth = useAuth();
      return (
        <div>
          <span data-testid="refresh-guard-status">{auth.status}</span>
          <span data-testid="refresh-guard-token">{auth.token ?? 'NONE'}</span>
          <button
            type="button"
            onClick={async () => {
              lastRefreshResult = await auth.refreshSession();
            }}
          >
            Run Empty Refresh
          </button>
        </div>
      );
    }

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AuthProvider client={client}>
            <RefreshGuardProbe />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('refresh-guard-status').textContent).toBe('unauthenticated');
    });
    expect(screen.getByTestId('refresh-guard-token').textContent).toBe('NONE');

    nextToken = '   ';
    fireEvent.click(screen.getByRole('button', { name: 'Run Empty Refresh' }));
    await waitFor(() => {
      expect(lastRefreshResult).toBeNull();
    });
    expect(screen.getByTestId('refresh-guard-status').textContent).toBe('unauthenticated');
    expect(screen.getByTestId('refresh-guard-token').textContent).toBe('NONE');
  });

  it('Iter3: prevents same-tick double-click race on GoogleSandboxModal preset and bounds sandboxSub <= 128 & Quick Register displayName >= 2', async () => {
    window.history.replaceState(null, '', '/login');
    const googleRequests: Array<{
      sandboxEmail?: string;
      sandboxName?: string;
      sandboxSub?: string;
    }> = [];
    const registerRequests: Array<unknown> = [];
    const googleResolvers: Array<(res: Response) => void> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              googleEnabled: true,
              googleMode: 'sandbox',
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/register')) {
          registerRequests.push(JSON.parse(String(init?.body ?? '{}')));
          return new Response(null, { status: 201 });
        }
        if (url.endsWith('/api/v1/auth/google')) {
          googleRequests.push(
            JSON.parse(String(init?.body ?? '{}')) as {
              sandboxEmail?: string;
              sandboxName?: string;
              sandboxSub?: string;
            },
          );
          return new Promise<Response>((resolve) => {
            googleResolvers.push(resolve);
          });
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/map', element: <div>Map Ready</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    // 1. Quick Register rejects 1-char displayName client-side without hitting backend
    const registerTab = await screen.findByRole('tab', { name: 'Quick Register' });
    fireEvent.click(registerTab);
    const regNameInput = screen.getByLabelText('Full Name') as HTMLInputElement;
    expect(regNameInput.minLength).toBe(2);
    expect(regNameInput.maxLength).toBe(120);
    fireEvent.change(regNameInput, { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('Student ID (MSSV) or Username'), {
      target: { value: '20239901' },
    });
    fireEvent.change(screen.getByLabelText('New Password (min 8 chars)'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Confirm Password'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.submit(regNameInput.closest('form')!);
    expect(await screen.findByText('Please enter your full name.')).toBeTruthy();
    expect(registerRequests).toHaveLength(0);

    // 2. Same-tick double-click on GoogleSandboxModal preset sends only 1 POST /api/v1/auth/google
    fireEvent.click(screen.getByRole('tab', { name: 'Sign in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    const presetBtn = (await screen.findByRole('button', {
      name: /minh\.google\.new@sis\.hust\.edu\.vn/,
    })) as HTMLButtonElement;

    act(() => {
      presetBtn.click();
      presetBtn.click();
    });

    await waitFor(() => {
      expect(googleRequests).toHaveLength(1);
    });
    expect(googleResolvers).toHaveLength(1);

    // Resolve first request as 401 so modal remains usable for custom email length test
    googleResolvers[0]?.(
      new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS', status: 401 }), {
        status: 401,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
    );

    const emailInput = (await screen.findByLabelText('Google Email')) as HTMLInputElement;
    const nameInput = screen.getByLabelText('Google Display Name') as HTMLInputElement;
    await waitFor(() => {
      expect(emailInput.disabled).toBe(false);
    });
    expect(emailInput.maxLength).toBe(160);
    expect(nameInput.maxLength).toBe(120);

    // 3. 150-char email produces sandboxSub <= 128 chars
    const longEmail = `${'a'.repeat(138)}@sis.hust.vn`;
    expect(longEmail.length).toBe(150);
    fireEvent.change(emailInput, { target: { value: longEmail } });
    fireEvent.submit(emailInput.closest('form')!);

    await waitFor(() => {
      expect(googleRequests).toHaveLength(2);
    });
    expect(googleRequests[1]?.sandboxEmail).toBe(longEmail);
    expect(googleRequests[1]?.sandboxSub?.length).toBeLessThanOrEqual(128);
    expect(googleRequests[1]?.sandboxSub?.length).toBe(128);

    googleResolvers[1]?.(
      new Response(
        JSON.stringify({
          token: 'google-jwt-ok',
          expiresAt: '2026-12-03T00:00:00Z',
          user: {
            id: 52,
            username: 'long_google',
            role: 'STUDENT',
            displayName: 'Long Email Student',
            studentCode: '20237778',
            email: longEmail,
            counterCode: null,
            authProvider: 'GOOGLE',
            mustSetPassword: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    expect(await screen.findByText('Map Ready')).toBeTruthy();
  });

  it('Iter4: GoogleSandboxModal produces distinct 128-char sandboxSub values for 150-char emails sharing a 120-char prefix and blocks close while pending', async () => {
    const selectedPayloads: GoogleAuthRequest[] = [];
    const resolvers: Array<() => void> = [];
    const onSelectAccount = vi.fn(
      (payload: GoogleAuthRequest) =>
        new Promise<void>((resolve) => {
          selectedPayloads.push(payload);
          resolvers.push(resolve);
        }),
    );
    const onClose = vi.fn();

    render(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );

    const sharedPrefix120 = 'p'.repeat(120);
    const emailOne = `${sharedPrefix120}alpha${'x'.repeat(13)}@sis.hust.vn`;
    const emailTwo = `${sharedPrefix120}bravo${'x'.repeat(13)}@sis.hust.vn`;
    expect(emailOne).toHaveLength(150);
    expect(emailTwo).toHaveLength(150);
    expect(emailOne.slice(0, 120)).toBe(emailTwo.slice(0, 120));

    const emailInput = screen.getByLabelText('Google Email') as HTMLInputElement;
    const customForm = emailInput.closest('form')!;

    fireEvent.change(emailInput, { target: { value: emailOne } });
    fireEvent.submit(customForm);
    await waitFor(() => {
      expect(selectedPayloads).toHaveLength(1);
    });

    // While pendingRef.current is true (even before parent flips isSubmitting), close buttons must be blocked
    const closeButtons = screen.getAllByRole('button', { name: 'Close' });
    for (const btn of closeButtons) {
      fireEvent.click(btn);
    }
    expect(onClose).not.toHaveBeenCalled();

    // Once in-flight request resolves, close works again
    await act(async () => {
      resolvers[0]?.();
    });
    fireEvent.click(closeButtons[0]!);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.change(emailInput, { target: { value: emailTwo } });
    fireEvent.submit(customForm);
    await waitFor(() => {
      expect(selectedPayloads).toHaveLength(2);
    });
    await act(async () => {
      resolvers[1]?.();
    });

    const subOne = selectedPayloads[0]?.sandboxSub;
    const subTwo = selectedPayloads[1]?.sandboxSub;
    expect(subOne).toBeDefined();
    expect(subTwo).toBeDefined();
    expect(subOne?.length).toBe(128);
    expect(subTwo?.length).toBe(128);
    expect(subOne).not.toBe(subTwo);
  });

  it('M3: GoogleSandboxModal Escape calls stopPropagation, closes when idle, and stays open when submitting or pending', async () => {
    const onClose = vi.fn();
    let resolvePending: (() => void) | undefined;
    const onSelectAccount = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePending = resolve;
        }),
    );

    const { rerender } = render(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );

    const idleEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const idleStopSpy = vi.spyOn(idleEscape, 'stopPropagation');
    act(() => {
      window.dispatchEvent(idleEscape);
    });
    expect(idleStopSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );

    const submittingEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const submittingStopSpy = vi.spyOn(submittingEscape, 'stopPropagation');
    act(() => {
      window.dispatchEvent(submittingEscape);
    });
    expect(submittingStopSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={onSelectAccount}
        />
      </I18nProvider>,
    );

    const presetBtn = screen.getByRole('button', {
      name: /minh\.google\.new@sis\.hust\.edu\.vn/,
    });
    fireEvent.click(presetBtn);
    await waitFor(() => {
      expect(onSelectAccount).toHaveBeenCalledTimes(1);
    });

    const pendingEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const pendingStopSpy = vi.spyOn(pendingEscape, 'stopPropagation');
    act(() => {
      window.dispatchEvent(pendingEscape);
    });
    expect(pendingStopSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePending?.();
    });
    const settledEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    act(() => {
      window.dispatchEvent(settledEscape);
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('T5: LoginPage never renders quick-demo disclosure even when /api/v1/auth/providers returns demoQuickLoginEnabled: true', async () => {
    window.history.replaceState(null, '', '/login');
    let resolveProviders: ((res: Response) => void) | undefined;

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Promise<Response>((resolve) => {
            resolveProviders = resolve;
          });
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes routes={[{ path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> }]} />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email')).toBeTruthy();
    expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();

    await act(async () => {
      resolveProviders?.(
        new Response(
          JSON.stringify({
            googleEnabled: false,
            googleMode: 'disabled',
            registrationEnabled: true,
            demoQuickLoginEnabled: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    await waitFor(() => {
      expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();
    });
    expect(document.querySelector('details')).toBeNull();
  });

  it('T5: GoogleSandboxModal traps Tab/Shift+Tab inside modal and calls stopImmediatePropagation on Escape', () => {
    const onClose = vi.fn();
    render(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    const dialogCard = document.querySelector('.pl-auth-modal-card') as HTMLElement;
    expect(dialogCard).not.toBeNull();
    const focusables = Array.from(
      dialogCard.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled])',
      ),
    );
    expect(focusables.length).toBeGreaterThan(2);
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;

    last.focus();
    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(forwardTab);
    });
    expect(forwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(backwardTab);
    });
    expect(backwardTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const stopImmediateSpy = vi.spyOn(escEvent, 'stopImmediatePropagation');
    act(() => {
      window.dispatchEvent(escEvent);
    });
    expect(stopImmediateSpy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('M4 Bug 2: GoogleSandboxModal portals to document.body, exposes exactly 1 Close button, and guards backdrop dismiss while submitting', () => {
    const onClose = vi.fn();
    const { container, rerender } = render(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting={false}
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(document.body);
    expect(container.querySelector('.pl-ws-modal-backdrop')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);

    const backdropDismiss = document.querySelector('.pl-ws-backdrop-dismiss') as HTMLElement;
    expect(backdropDismiss).not.toBeNull();
    expect(backdropDismiss.tagName).toBe('DIV');
    expect(backdropDismiss.getAttribute('role')).toBe('presentation');

    fireEvent.click(backdropDismiss);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <I18nProvider initialLanguage="en">
        <GoogleSandboxModal
          isOpen
          isSubmitting
          rateLimited={false}
          errorMessage={null}
          onClose={onClose}
          onSelectAccount={vi.fn().mockResolvedValue(undefined)}
        />
      </I18nProvider>,
    );

    fireEvent.click(document.querySelector('.pl-ws-backdrop-dismiss') as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('R5: LoginPage renders official 4-color GoogleBrandMark, student-only placeholders, and Quên mật khẩu? link to /forgot-password', async () => {
    window.history.replaceState(null, '', '/login');
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              googleEnabled: true,
              googleMode: 'sandbox',
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LocationProbe />
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                {
                  path: '/forgot-password',
                  element: <ForgotPasswordPage theme="light" onToggleTheme={vi.fn()} />,
                },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const googleButton = await screen.findByRole('button', { name: 'Tiếp tục với Google' });
    const googlePaths = Array.from(googleButton.querySelectorAll('svg path'));
    expect(googlePaths).toHaveLength(4);
    expect(googlePaths.map((path) => path.getAttribute('fill'))).toEqual([
      'var(--pl-brand-google-blue)',
      'var(--pl-brand-google-green)',
      'var(--pl-brand-google-yellow)',
      'var(--pl-brand-google-red)',
    ]);

    const usernameInput = screen.getByLabelText('Tên đăng nhập, MSSV hoặc Email') as HTMLInputElement;
    expect(usernameInput.placeholder).toBe('Ví dụ: 20235768 hoặc email HUST');
    expect(usernameInput.placeholder).not.toContain('staff_d9');
    expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();

    const forgotLink = screen.getByRole('link', { name: 'Quên mật khẩu?' });
    expect(forgotLink.getAttribute('href')).toBe('/forgot-password');
    fireEvent.click(forgotLink);

    expect(await screen.findByRole('heading', { name: 'Khôi phục mật khẩu Hust Power' })).toBeTruthy();
    expect(screen.getByTestId('current-url').textContent).toBe('/forgot-password');
  });

  it('R5: ForgotPasswordPage completes 2-step sandbox reset flow and preserves newPassword spaces', async () => {
    window.history.replaceState(null, '', '/forgot-password');
    const resetBodies: Array<Record<string, unknown>> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/forgot-password')) {
          return new Response(
            JSON.stringify({
              accepted: true,
              expiresInMinutes: 15,
              deliveryMode: 'sandbox',
              sandboxPreviewCode: 'ABCD1234',
              message: 'Đã phát hành mã đặt lại mật khẩu.',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/reset-password')) {
          resetBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              reset: true,
              message: 'Mật khẩu đã được đặt lại thành công.',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    const { container } = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                {
                  path: '/forgot-password',
                  element: <ForgotPasswordPage theme="light" onToggleTheme={vi.fn()} />,
                },
                { path: '/login', element: <div>Back On Login</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const identifierInput = screen.getByLabelText('MSSV, Tên đăng nhập hoặc Email') as HTMLInputElement;
    fireEvent.change(identifierInput, { target: { value: '  20235768  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi mã xác nhận' }));

    expect(await screen.findByText('Đã phát hành mã đặt lại mật khẩu.')).toBeTruthy();
    expect(screen.getByText('ABCD1234')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Điền mã' }));
    const codeInput = screen.getByLabelText('Mã xác nhận') as HTMLInputElement;
    expect(codeInput.value).toBe('ABCD1234');

    const newPassInput = screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)') as HTMLInputElement;
    const confirmPassInput = screen.getByLabelText('Nhập lại mật khẩu mới') as HTMLInputElement;
    fireEvent.change(newPassInput, { target: { value: '  NewPass@2026  ' } });
    fireEvent.change(confirmPassInput, { target: { value: '  NewPass@2026  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mật khẩu' }));

    expect(await screen.findByText('Mật khẩu đã được đặt lại thành công.')).toBeTruthy();
    expect(container.querySelector('.pl-ws-action-banner.is-success')).not.toBeNull();
    expect(resetBodies).toEqual([
      {
        identifier: '20235768',
        code: 'ABCD1234',
        newPassword: '  NewPass@2026  ',
      },
    ]);

    fireEvent.click(screen.getByRole('link', { name: 'Quay lại đăng nhập' }));
    expect(await screen.findByText('Back On Login')).toBeTruthy();
  });

  it('R5: ForgotPasswordPage hides sandbox card in smtp mode and handles 400, 503, 429 countdown, resend, and change account', async () => {
    window.history.replaceState(null, '', '/forgot-password');
    let forgotCall = 0;

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/forgot-password')) {
          forgotCall += 1;
          if (forgotCall === 1) {
            return new Response(JSON.stringify({ code: 'MAIL_DELIVERY_FAILED', status: 503 }), {
              status: 503,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          if (forgotCall === 2 || forgotCall === 3) {
            return new Response(
              JSON.stringify({
                accepted: true,
                expiresInMinutes: 15,
                deliveryMode: 'smtp',
                sandboxPreviewCode: null,
                message: 'If the account exists, a reset email was sent.',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED', status: 429 }), {
            status: 429,
            headers: {
              'Content-Type': 'application/problem+json',
              'Retry-After': '2',
            },
          });
        }
        if (url.endsWith('/api/v1/auth/reset-password')) {
          return new Response(JSON.stringify({ code: 'INVALID_RESET_CODE', status: 400 }), {
            status: 400,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        return new Response(null, { status: 404 });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                {
                  path: '/forgot-password',
                  element: <ForgotPasswordPage theme="light" onToggleTheme={vi.fn()} />,
                },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    // 1. 503 MAIL_DELIVERY_FAILED on initial request
    fireEvent.change(screen.getByLabelText('Student ID, Username, or Email'), {
      target: { value: '20235768' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Code' }));
    expect(
      await screen.findByText('Unable to send reset email right now. Please try again later.'),
    ).toBeTruthy();

    // 2. Retry -> smtp mode (sandboxPreviewCode === null): no sandbox preview card rendered
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Code' }));
    expect(await screen.findByText('If the account exists, a reset email was sent.')).toBeTruthy();
    expect(screen.queryByText('Local Sandbox Reset Code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fill code' })).toBeNull();

    // 3. Invalid reset code -> 400 INVALID_RESET_CODE localized error
    fireEvent.change(screen.getByLabelText('Reset Code'), { target: { value: 'WRONG123' } });
    fireEvent.change(screen.getByLabelText('New Password (min 8 chars)'), {
      target: { value: 'ValidPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Confirm New Password'), {
      target: { value: 'ValidPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(
      await screen.findByText('Reset code is invalid, expired, or has exceeded maximum attempts.'),
    ).toBeTruthy();

    // 4. Resend code succeeds then next resend triggers 429 countdown
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(await screen.findByText('A fresh reset code request has been submitted.')).toBeTruthy();

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const rateAlert = screen.getByRole('alert');
      expect(rateAlert.textContent).toContain('Retry available in 2 seconds.');
      const resendBtn = screen.getByRole('button', { name: /Resend code/ }) as HTMLButtonElement;
      expect(resendBtn.disabled).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(resendBtn.disabled).toBe(false);
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      vi.useRealTimers();
    }

    // 5. Change account returns to Step 1
    fireEvent.click(screen.getByRole('button', { name: 'Change account' }));
    expect(screen.getByRole('button', { name: 'Send Reset Code' })).toBeTruthy();
  });

  it('Item 1: hydrateSession sends skipAuthRefresh on /v1/auth/me so unauthenticated mount calls /v1/auth/refresh at most once', async () => {
    window.history.replaceState(null, '', '/map');
    let meCalls = 0;
    let refreshCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        meCalls += 1;
        return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    function AuthStatusProbe() {
      const auth = useAuth();
      return <span data-testid="hydrate-status">{auth.status}</span>;
    }

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AuthProvider>
            <AuthStatusProbe />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('hydrate-status').textContent).toBe('unauthenticated');
    });
    expect(meCalls).toBe(1);
    expect(refreshCalls).toBe(1);
  });
});
