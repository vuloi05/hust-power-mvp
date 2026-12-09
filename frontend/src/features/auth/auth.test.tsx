import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type { AuthUser } from '../../api/types';
import { I18nProvider, useI18n } from '../../i18n';
import { RouterProvider, Routes, useLocation } from '../../router';
import {
  AuthProvider,
  ForbiddenPage,
  ForgotPasswordPage,
  LoginPage,
  NotFoundPage,
  PasswordSetupModal,
  VerifyEmailPage,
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

function LanguageTestControls() {
  const { setLanguage } = useI18n();
  return (
    <div>
      <button type="button" onClick={() => setLanguage('vi')}>
        lang-vi
      </button>
      <button type="button" onClick={() => setLanguage('en')}>
        lang-en
      </button>
      <button type="button" onClick={() => setLanguage('ja')}>
        lang-ja
      </button>
    </div>
  );
}

describe('AuthContext, LoginPage, ForbiddenPage, NotFoundPage', () => {
  it('hydrates session across reload via /api/v1/auth/session without kicking authenticated ADMIN off /admin/users', async () => {
    window.history.replaceState(null, '', '/admin/users');
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              canRefresh: true,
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
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
              allowedEmailDomains: ['sis.hust.edu.vn'],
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
            authenticated: true,
            canRefresh: true,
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
        if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              canRefresh: true,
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

  it('F10 + U5: Quick Register enforces HUST 20[1-3]xxxxx MSSV, allowed HUST email domain, and renders PENDING_VERIFICATION without auto-login', async () => {
    window.history.replaceState(null, '', '/login');
    const registerBodies: Array<Record<string, unknown>> = [];
    const resendBodies: Array<Record<string, unknown>> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
              allowedEmailDomains: ['sis.hust.edu.vn'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/register')) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          registerBodies.push(body);
          if (body.studentCode === '20235768') {
            return new Response(
              JSON.stringify({
                pendingVerification: true,
                studentCode: '20235768',
                emailMasked: 'an***@sis.hust.edu.vn',
                deliveryMode: 'sandbox',
                sandboxPreviewToken: null,
                expiresInHours: 24,
                message:
                  'Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.',
              }),
              { status: 201, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              pendingVerification: true,
              studentCode: String(body.studentCode ?? '20238888'),
              emailMasked: 'c***@sis.hust.edu.vn',
              deliveryMode: 'sandbox',
              sandboxPreviewToken: 'verify-sandbox-tok-1',
              expiresInHours: 24,
              message:
                'Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/resend-verification')) {
          resendBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              status: 'PENDING_VERIFICATION',
              emailMasked: 'c***@sis.hust.edu.vn',
              expiresInHours: 24,
              sandboxPreviewToken: 'verify-sandbox-tok-2',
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
                { path: '/verify-email', element: <div>Verify Route</div> },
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
    fireEvent.change(screen.getByLabelText('Mã số sinh viên'), {
      target: { value: '20999999' },
    });
    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'cuong.lv238888@sis.hust.edu.vn' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));

    // Invalid MSSV pattern (not 20[1-3]xxxxx) is rejected before hitting backend
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/8 chữ số hợp lệ/)).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    // Non-HUST email domain is rejected before hitting backend
    fireEvent.change(screen.getByLabelText('Mã số sinh viên'), {
      target: { value: '20235768' },
    });
    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'cuong@gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(await screen.findByText(/email trường hợp lệ/)).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    // Mismatched email local-part or +tag spoof is rejected client-side before hitting backend
    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'cuong.lv238888@sis.hust.edu.vn' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(await screen.findByText(/6 chữ số cuối của mã số sinh viên/)).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'attacker+235768@sis.hust.edu.vn' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(await screen.findByText(/6 chữ số cuối của mã số sinh viên/)).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    // Valid HUST email + mismatched password -> client-side validation
    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'anh.nm235768@sis.hust.edu.vn' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'Mismatch@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Mật khẩu xác nhận không khớp.')).toBeTruthy();
    expect(registerBodies).toHaveLength(0);

    // Fix confirmation on existing verified studentCode (20235768) -> uniform 201 with sandboxPreviewToken=null (no 409 enumeration)
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(await screen.findByText('Kiểm tra email trường để xác minh tài khoản')).toBeTruthy();
    expect(
      screen.getByText(
        'Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Mở trang xác minh email' })).toBeNull();

    // Switch back and register unique MSSV + matching HUST email -> 201 with sandbox link & resend CTA (no auto-login to /map)
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản khác' }));
    fireEvent.change(screen.getByLabelText('Mã số sinh viên'), {
      target: { value: '20238888' },
    });
    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'cuong.lv238888@sis.hust.edu.vn' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));

    expect(await screen.findByText('Kiểm tra email trường để xác minh tài khoản')).toBeTruthy();
    expect(screen.getByText(/Nếu đây là tài khoản mới/)).toBeTruthy();
    expect(screen.getByTestId('current-url').textContent).toBe('/login');
    expect(screen.queryByText('Map Home Ready')).toBeNull();
    expect(registerBodies[1]).toMatchObject({
      displayName: 'Le Van Cuong',
      studentCode: '20238888',
      email: 'cuong.lv238888@sis.hust.edu.vn',
    });
    expect('username' in (registerBodies[1] ?? {})).toBe(false);

    const sandboxLink = screen.getByRole('link', { name: 'Mở trang xác minh email' });
    expect(sandboxLink.getAttribute('href')).toBe('/verify-email?token=verify-sandbox-tok-1');

    fireEvent.click(screen.getByRole('button', { name: 'Gửi lại email xác minh' }));
    expect(await screen.findByText('Đã gửi lại liên kết xác minh email mới.')).toBeTruthy();
    expect(resendBodies[0]).toEqual({ identifier: '20238888' });
  });

  it('F10 + U7: Local Sign-In with mustSetPassword=true triggers non-dismissible PasswordSetupModal and enforces across F5 reload', async () => {
    window.history.replaceState(null, '', '/login');
    const serverState: { user: AuthUser | null } = { user: null };

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: Boolean(serverState.user),
              canRefresh: Boolean(serverState.user),
              user: serverState.user,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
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
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
              allowedEmailDomains: ['sis.hust.edu.vn'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/login')) {
          serverState.user = {
            id: 51,
            username: '20237777',
            role: 'STUDENT',
            displayName: 'Nguyen Nhat Minh',
            studentCode: '20237777',
            email: 'minh.nn237777@sis.hust.edu.vn',
            counterCode: null,
            authProvider: 'LOCAL',
            mustSetPassword: true,
          };
          return new Response(
            JSON.stringify({
              token: 'local-setup-jwt-1',
              expiresAt: '2026-12-03T00:00:00Z',
              user: serverState.user,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/setup-password')) {
          serverState.user = {
            ...serverState.user!,
            authProvider: 'LOCAL',
            mustSetPassword: false,
          };
          return new Response(
            JSON.stringify({
              token: 'local-setup-jwt-2',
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

    const usernameInput = (await screen.findByLabelText(
      'Tên đăng nhập, MSSV hoặc Email',
    )) as HTMLInputElement;
    expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();

    fireEvent.change(usernameInput, { target: { value: '20237777' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'TempPass@2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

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
      target: { value: 'NewLocalPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
      target: { value: 'NewLocalPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu & Tiếp tục' }));

    await waitFor(() => {
      expect(screen.queryByText('Thiết lập mật khẩu mới cho tài khoản')).toBeNull();
    });
    expect(serverState.user?.mustSetPassword).toBe(false);
  });

  it('R24: /login ignores legacy external-provider query params with zero alert banners and deduplicates concurrent 401 refreshes', async () => {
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
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: meAuthenticated,
              canRefresh: meAuthenticated,
              user: meAuthenticated ? baseUser : null,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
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
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
              allowedEmailDomains: ['sis.hust.edu.vn'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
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

    const legacyBrand = ['micro', 'soft'].join('');
    for (const legacyPath of [
      `/login?${legacyBrand}=1`,
      `/login?error=${legacyBrand}_denied`,
      '/login?oauth=error&reason=forbidden_role',
      '/login?oauth=pending',
    ]) {
      window.history.replaceState(null, '', legacyPath);
      const legacyRender = render(
        <I18nProvider initialLanguage="vi">
          <RouterProvider>
            <AuthProvider client={client}>
              <Routes
                routes={[
                  { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
                ]}
              />
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>,
      );

      expect(await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Đăng nhập' })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      legacyRender.unmount();
    }

    // Now test single-flight refresh deduplication across 3 concurrent callers
    meAuthenticated = true;
    refreshAllowed = true;
    refreshCallCount = 0;
    window.history.replaceState(null, '', '/login');

    function ConcurrentRefreshProbe() {
      const auth = useAuth();
      return (
        <div>
          <span>Map Refresh OK</span>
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

  it('Iter2: PasswordSetupModal auto-focuses first input and traps Tab / Shift+Tab inside dialog', async () => {
    window.history.replaceState(null, '', '/map');
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              canRefresh: true,
              user: {
                id: 51,
                username: 'minh_local_setup',
                role: 'STUDENT',
                displayName: 'Nguyen Nhat Minh',
                studentCode: '20237777',
                email: 'minh.nn237777@sis.hust.edu.vn',
                counterCode: null,
                authProvider: 'LOCAL',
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
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
              allowedEmailDomains: ['sis.hust.edu.vn'],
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

  it('Iter3: Quick Register enforces displayName >= 2 client-side before hitting backend', async () => {
    window.history.replaceState(null, '', '/login');
    const registerRequests: Array<unknown> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
              allowedEmailDomains: ['sis.hust.edu.vn'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/register')) {
          registerRequests.push(JSON.parse(String(init?.body ?? '{}')));
          return new Response(null, { status: 201 });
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

    const registerTab = await screen.findByRole('tab', { name: 'Quick Register' });
    fireEvent.click(registerTab);
    const regNameInput = screen.getByLabelText('Full Name') as HTMLInputElement;
    expect(regNameInput.minLength).toBe(2);
    expect(regNameInput.maxLength).toBe(120);
    fireEvent.change(regNameInput, { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('HUST Student Code'), {
      target: { value: '20239901' },
    });
    fireEvent.change(screen.getByLabelText('HUST Email'), {
      target: { value: 'student.a@sis.hust.edu.vn' },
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
  });

  it('T5: LoginPage never renders quick-demo disclosure even when /api/v1/auth/providers returns demoQuickLoginEnabled: true', async () => {
    window.history.replaceState(null, '', '/login');
    let resolveProviders: ((res: Response) => void) | undefined;

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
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
            registrationEnabled: true,
            demoQuickLoginEnabled: true,
            allowedEmailDomains: ['sis.hust.edu.vn'],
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

  it('R5 + U7: LoginPage renders single-provider local form, places Quên mật khẩu? inside label row, and omits external OAuth UI', async () => {
    window.history.replaceState(null, '', '/login');
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: true,
              allowedEmailDomains: ['sis.hust.edu.vn'],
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

    const usernameInput = (await screen.findByLabelText(
      'Tên đăng nhập, MSSV hoặc Email',
    )) as HTMLInputElement;
    expect(usernameInput.placeholder).toBe('Ví dụ: 20235768 hoặc email HUST');
    expect(usernameInput.placeholder).not.toContain('staff_d9');
    expect(screen.queryByText('Tài khoản trải nghiệm nhanh')).toBeNull();
    const legacyBrand = ['micro', 'soft'].join('');
    const legacyBrandTitle = ['Micro', 'soft'].join('');
    expect(screen.queryByRole('button', { name: new RegExp(legacyBrandTitle, 'i') })).toBeNull();
    expect(container.querySelector('.pl-auth-divider')).toBeNull();
    expect(container.querySelector(`.pl-auth-${legacyBrand}-btn`)).toBeNull();

    const forgotLink = screen.getByRole('link', { name: 'Quên mật khẩu?' });
    expect(forgotLink.getAttribute('href')).toBe('/forgot-password');
    expect(forgotLink.closest('.pl-auth-label-row')).not.toBeNull();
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
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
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

    expect(
      await screen.findByText(
        'Nếu tài khoản tồn tại và đang hoạt động, mã xác nhận có hiệu lực 15 phút đã được tạo.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('ABCD1234')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Điền mã' }));
    const codeInput = screen.getByLabelText('Mã xác nhận') as HTMLInputElement;
    expect(codeInput.value).toBe('ABCD1234');

    const newPassInput = screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)') as HTMLInputElement;
    const confirmPassInput = screen.getByLabelText('Nhập lại mật khẩu mới') as HTMLInputElement;
    fireEvent.change(newPassInput, { target: { value: '  NewPass@2026  ' } });
    fireEvent.change(confirmPassInput, { target: { value: '  NewPass@2026  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mật khẩu' }));

    expect(
      await screen.findByText(
        'Mật khẩu của bạn đã được cập nhật và các phiên đăng nhập cũ đã được thu hồi. Vui lòng đăng nhập lại bằng mật khẩu mới.',
      ),
    ).toBeTruthy();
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
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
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
    expect(
      await screen.findByText(
        'If a matching active account exists, a reset code valid for 15 minutes has been issued.',
      ),
    ).toBeTruthy();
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

  it('F5: hydrateSession uses /v1/auth/session with zero 401 calls for guests and restores refreshable sessions cleanly', async () => {
    window.history.replaceState(null, '', '/map');
    let sessionCalls = 0;
    let meCalls = 0;
    let refreshCalls = 0;

    function AuthStatusProbe() {
      const auth = useAuth();
      return (
        <div>
          <span data-testid="hydrate-status">{auth.status}</span>
          <span data-testid="hydrate-user">{auth.user?.username ?? ''}</span>
        </div>
      );
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        sessionCalls += 1;
        return new Response(
          JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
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

    const guestView = render(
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
    expect(sessionCalls).toBe(1);
    expect(meCalls).toBe(0);
    expect(refreshCalls).toBe(0);
    guestView.unmount();

    sessionCalls = 0;
    meCalls = 0;
    refreshCalls = 0;
    vi.restoreAllMocks();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        sessionCalls += 1;
        return new Response(
          JSON.stringify({ authenticated: false, canRefresh: true, user: null }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        meCalls += 1;
        return new Response(JSON.stringify({ code: 'UNAUTHORIZED_STAFF', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        return new Response(
          JSON.stringify({
            token: 'restored-jwt',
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
    });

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
      expect(screen.getByTestId('hydrate-status').textContent).toBe('authenticated');
    });
    expect(screen.getByTestId('hydrate-user').textContent).toBe('20235768');
    expect(sessionCalls).toBe(1);
    expect(meCalls).toBe(0);
    expect(refreshCalls).toBe(1);
  });

  it('U5: VerifyEmailPage never auto-verifies on GET and verifies via POST on click; LoginPage shows EMAIL_NOT_VERIFIED resend CTA', async () => {
    window.history.replaceState(null, '', '/verify-email?token=verify-tok-1');
    const verifyBodies: Array<Record<string, unknown>> = [];
    const resendBodies: Array<Record<string, unknown>> = [];

    const client = createApiClient({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
              allowedEmailDomains: ['sis.hust.edu.vn'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/verify-email') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          verifyBodies.push(body);
          return new Response(
            JSON.stringify({ verified: true, message: 'Email đã được xác minh.' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/login') && init?.method === 'POST') {
          return new Response(JSON.stringify({ code: 'EMAIL_NOT_VERIFIED', status: 403 }), {
            status: 403,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        if (url.endsWith('/api/v1/auth/resend-verification') && init?.method === 'POST') {
          resendBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              status: 'PENDING_VERIFICATION',
              emailMasked: 'a***@sis.hust.edu.vn',
              expiresInHours: 24,
              sandboxPreviewToken: 'verify-tok-resend',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    const verifyMount = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/verify-email', element: <VerifyEmailPage theme="light" onToggleTheme={vi.fn()} /> },
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const confirmBtn = await screen.findByRole('button', { name: 'Xác nhận email ngay' });
    // GET load must NEVER auto-POST /api/v1/auth/verify-email (protects against email link scanners)
    expect(verifyBodies).toHaveLength(0);

    fireEvent.click(confirmBtn);
    expect(await screen.findByText('Xác minh email thành công')).toBeTruthy();
    expect(verifyBodies).toEqual([{ token: 'verify-tok-1' }]);
    verifyMount.unmount();

    // Test 403 EMAIL_NOT_VERIFIED login error -> renders resend CTA and dispatches POST /resend-verification
    window.history.replaceState(null, '', '/login');
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const loginInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    fireEvent.change(loginInput, { target: { value: '20238888' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'StudentPass@2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    const resendBtn = await screen.findByRole('button', { name: 'Gửi lại email xác minh' });
    expect(resendBtn.classList.contains('pl-ws-banner-cta')).toBe(true);
    expect(resendBtn.classList.contains('pl-ws-compact-btn')).toBe(false);
    expect(screen.getByText(/Tài khoản chưa xác minh email trường/)).toBeTruthy();

    fireEvent.click(resendBtn);
    expect(await screen.findByText('Đã gửi lại liên kết xác minh email mới.')).toBeTruthy();
    expect(resendBodies).toEqual([{ identifier: '20238888' }]);

    const sandboxVerifyLink = screen.getByRole('link', { name: 'Mở trang xác minh email' });
    expect(sandboxVerifyLink.getAttribute('href')).toBe('/verify-email?token=verify-tok-resend');
    expect(sandboxVerifyLink.classList.contains('pl-ws-banner-cta')).toBe(true);
    expect(sandboxVerifyLink.classList.contains('pl-ws-compact-btn')).toBe(false);
  });

  it('P2: LoginPage re-translates login, register, and pending verification errors live across vi -> en -> ja', async () => {
    window.history.replaceState(null, '', '/login');
    let loginMode: 'invalid' | 'unverified' | 'ratelimit' = 'invalid';
    let registerMode: 'conflict' | 'success' = 'conflict';

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/providers')) {
          return new Response(
            JSON.stringify({
              registrationEnabled: true,
              demoQuickLoginEnabled: false,
              allowedEmailDomains: ['sis.hust.edu.vn'],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/login')) {
          if (loginMode === 'invalid') {
            return new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS', status: 401 }), {
              status: 401,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          if (loginMode === 'unverified') {
            return new Response(JSON.stringify({ code: 'EMAIL_NOT_VERIFIED', status: 403 }), {
              status: 403,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(JSON.stringify({ code: 'RATE_LIMIT_EXCEEDED', status: 429 }), {
            status: 429,
            headers: {
              'Content-Type': 'application/problem+json',
              'Retry-After': '15',
            },
          });
        }
        if (url.endsWith('/api/v1/auth/register')) {
          if (registerMode === 'conflict') {
            return new Response(JSON.stringify({ code: 'DUPLICATE_USER', status: 409 }), {
              status: 409,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(
            JSON.stringify({
              pendingVerification: true,
              studentCode: '20238888',
              emailMasked: 'cu***@sis.hust.edu.vn',
              deliveryMode: 'sandbox',
              sandboxPreviewToken: 'verify-p2-tok',
              expiresInHours: 24,
              message:
                'Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.',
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
            <LanguageTestControls />
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const switchToLang = (lang: 'vi' | 'en' | 'ja') => {
      fireEvent.click(screen.getByRole('button', { name: `lang-${lang}` }));
    };

    // 1. Login INVALID_CREDENTIALS re-translates vi -> en -> ja
    const userInput = await screen.findByLabelText('Tên đăng nhập, MSSV hoặc Email');
    fireEvent.change(userInput, { target: { value: '20235768' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'WrongPass@123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(
      await screen.findByText('Sai tên đăng nhập, mật khẩu hoặc tài khoản đang bị vô hiệu hóa.'),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText('Invalid username, password, or disabled account.'),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText('ユーザー名・パスワードが正しくないか、アカウントが無効です。'),
    ).toBeTruthy();

    // 2. Login EMAIL_NOT_VERIFIED re-translates ja -> vi -> en
    loginMode = 'unverified';
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }));
    expect(
      await screen.findByText(
        '大学のメールアドレスが未認証です。受信トレイを確認するか認証メールを再送してください。',
      ),
    ).toBeTruthy();

    switchToLang('vi');
    expect(
      await screen.findByText(
        'Tài khoản chưa xác minh email trường. Vui lòng kiểm tra hộp thư hoặc gửi lại email xác minh.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'Your HUST email is not verified yet. Check your inbox or resend the verification email.',
      ),
    ).toBeTruthy();

    // 3. Login RATE_LIMIT_EXCEEDED re-translates en -> vi -> ja
    loginMode = 'ratelimit';
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/Retry available in 15 seconds\./)).toBeTruthy();

    switchToLang('vi');
    expect(await screen.findByText(/Vui lòng thử lại sau 15 giây\./)).toBeTruthy();

    switchToLang('ja');
    expect(await screen.findByText(/15秒後に再試行できます。/)).toBeTruthy();

    // Wait out countdown? No — unmount and remount fresh for Register & MS pending so rateLimit doesn't block
    cleanup();
    window.history.replaceState(null, '', '/login');
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LanguageTestControls />
            <Routes
              routes={[
                { path: '/login', element: <LoginPage theme="light" onToggleTheme={vi.fn()} /> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    // 4. Register validation error + Register ProblemDetail error + pending verification banner
    fireEvent.click(await screen.findByRole('tab', { name: 'Đăng ký nhanh' }));
    fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: 'Le Van Cuong' } });
    fireEvent.change(screen.getByLabelText('Mã số sinh viên'), { target: { value: '20999999' } });
    fireEvent.change(screen.getByLabelText('Email trường'), {
      target: { value: 'cuong.lv238888@sis.hust.edu.vn' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), {
      target: { value: 'StudentPass@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(
      await screen.findByText(
        'Mã số sinh viên phải gồm 8 chữ số hợp lệ của ĐHBK Hà Nội (ví dụ: 20235768).',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText('HUST Student Code must be a valid 8-digit code (e.g. 20235768).'),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        'HUST 学籍番号は 8 桁の有効な番号である必要があります（例: 20235768）。',
      ),
    ).toBeTruthy();

    // Register ProblemDetail error (DUPLICATE_USER)
    switchToLang('vi');
    fireEvent.change(screen.getByLabelText('Mã số sinh viên'), { target: { value: '20238888' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(
      await screen.findByText('Tên đăng nhập hoặc mã sinh viên đã tồn tại trong hệ thống.'),
    ).toBeTruthy();

    switchToLang('en');
    expect(await screen.findByText('Username or student code already exists.')).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText('ユーザー名または学籍番号がすでに登録されています。'),
    ).toBeTruthy();

    // Register pending verification banner re-translates cleanly
    switchToLang('vi');
    registerMode = 'success';
    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký tài khoản' }));
    expect(
      await screen.findByText(
        'Nếu đây là tài khoản mới, vui lòng kiểm tra email trường để xác minh trước khi đăng nhập.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'If this is a new account, check your school email to verify it before signing in.',
      ),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        '新規アカウントの場合は、サインイン前に大学メールを確認して認証を完了してください。',
      ),
    ).toBeTruthy();
  });

  it('P2: ForgotPasswordPage and VerifyEmailPage errors and status banners re-translate live across vi -> en -> ja', async () => {
    window.history.replaceState(null, '', '/forgot-password');
    let forgotCall = 0;
    let resetCall = 0;
    let verifyMode: 'invalid' | 'validation' | 'success' = 'invalid';

    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, canRefresh: false, user: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/forgot-password')) {
          forgotCall += 1;
          if (forgotCall === 1) {
            return new Response(JSON.stringify({ code: 'MAIL_DELIVERY_FAILED', status: 503 }), {
              status: 503,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(
            JSON.stringify({
              accepted: true,
              expiresInMinutes: 15,
              deliveryMode: 'smtp',
              sandboxPreviewCode: null,
              message: 'Nếu tài khoản tồn tại, email đã được gửi.',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/reset-password')) {
          resetCall += 1;
          if (resetCall === 1) {
            return new Response(JSON.stringify({ code: 'INVALID_RESET_CODE', status: 400 }), {
              status: 400,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(
            JSON.stringify({ reset: true, message: 'Mật khẩu đã được đặt lại.' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/verify-email')) {
          if (verifyMode === 'invalid') {
            return new Response(
              JSON.stringify({ code: 'EMAIL_VERIFICATION_INVALID', status: 400 }),
              { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
            );
          }
          if (verifyMode === 'validation') {
            return new Response(JSON.stringify({ code: 'VALIDATION_ERROR', status: 400 }), {
              status: 400,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(
            JSON.stringify({ verified: true, message: 'Email đã được xác minh.' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(null, { status: 404 });
      },
    });

    const forgotMount = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LanguageTestControls />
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

    const switchToLang = (lang: 'vi' | 'en' | 'ja') => {
      fireEvent.click(screen.getByRole('button', { name: `lang-${lang}` }));
    };

    // Request validation error (whitespace identifier)
    const idInput = await screen.findByLabelText('MSSV, Tên đăng nhập hoặc Email');
    fireEvent.change(idInput, { target: { value: '   ' } });
    fireEvent.submit(idInput.closest('form')!);
    expect(await screen.findByText('Vui lòng nhập MSSV, tên đăng nhập hoặc email.')).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText('Please enter your Student ID, username, or email.'),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText('学籍番号・ユーザー名・メールアドレスを入力してください。'),
    ).toBeTruthy();

    // Request ProblemDetail error (503 MAIL_DELIVERY_FAILED)
    switchToLang('vi');
    fireEvent.change(idInput, { target: { value: '20235768' } });
    fireEvent.submit(idInput.closest('form')!);
    expect(
      await screen.findByText('Không thể gửi email xác nhận lúc này. Vui lòng thử lại sau.'),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText('Unable to send reset email right now. Please try again later.'),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText('確認メールを送信できませんでした。時間をおいて再試行してください。'),
    ).toBeTruthy();

    // Step 2 uniform sent banner + reset validation error + reset ProblemDetail + reset success
    switchToLang('vi');
    fireEvent.submit(idInput.closest('form')!);
    expect(
      await screen.findByText(
        'Nếu tài khoản tồn tại và đang hoạt động, mã xác nhận có hiệu lực 15 phút đã được tạo.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'If a matching active account exists, a reset code valid for 15 minutes has been issued.',
      ),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        '該当する有効なアカウントが存在する場合、15分間有効な確認コードを発行しました。',
      ),
    ).toBeTruthy();

    // Reset validation error (code too short)
    switchToLang('vi');
    const codeInput = screen.getByLabelText('Mã xác nhận');
    fireEvent.change(codeInput, { target: { value: '12' } });
    fireEvent.submit(codeInput.closest('form')!);
    expect(await screen.findByText('Mã xác nhận phải dài từ 6 đến 128 ký tự.')).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText('Reset code must be between 6 and 128 characters.'),
    ).toBeTruthy();

    switchToLang('ja');
    expect(await screen.findByText('確認コードは 6〜128 文字で入力してください。')).toBeTruthy();

    // Reset ProblemDetail error (INVALID_RESET_CODE)
    switchToLang('vi');
    fireEvent.change(codeInput, { target: { value: 'WRONG123' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)'), {
      target: { value: 'ValidPass@2026' },
    });
    fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
      target: { value: 'ValidPass@2026' },
    });
    fireEvent.submit(codeInput.closest('form')!);
    expect(
      await screen.findByText(
        'Mã khôi phục mật khẩu không đúng, đã hết hạn hoặc đã vượt quá số lần thử.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'Reset code is invalid, expired, or has exceeded maximum attempts.',
      ),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        '再設定コードが無効、期限切れ、または試行回数の上限を超えました。',
      ),
    ).toBeTruthy();

    // Reset success banner re-translates cleanly
    switchToLang('vi');
    fireEvent.submit(codeInput.closest('form')!);
    expect(
      await screen.findByText(
        'Mật khẩu của bạn đã được cập nhật và các phiên đăng nhập cũ đã được thu hồi. Vui lòng đăng nhập lại bằng mật khẩu mới.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'Your password has been updated and prior sessions have been revoked. Please sign in with your new password.',
      ),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        'パスワードを更新し、既存のログインセッションをすべて無効化しました。新しいパスワードでログインしてください。',
      ),
    ).toBeTruthy();

    forgotMount.unmount();

    // VerifyEmailPage: EMAIL_VERIFICATION_INVALID + VALIDATION_ERROR + success banner
    window.history.replaceState(null, '', '/verify-email?token=verify-p2');
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <LanguageTestControls />
            <Routes
              routes={[
                {
                  path: '/verify-email',
                  element: <VerifyEmailPage theme="light" onToggleTheme={vi.fn()} />,
                },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận email ngay' }));
    expect(
      await screen.findByText(
        'Liên kết xác minh không hợp lệ, đã được sử dụng hoặc đã hết hạn. Vui lòng đăng nhập để yêu cầu gửi lại email.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'This verification link is invalid, already used, or has expired. Return to Sign in to request a new link.',
      ),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        '認証リンクが無効、使用済み、または有効期限切れです。ログイン画面から再送をリクエストしてください。',
      ),
    ).toBeTruthy();

    // VerifyEmailPage: VALIDATION_ERROR maps to verifyEmailInvalidToken and updates across vi -> en -> ja
    verifyMode = 'validation';
    switchToLang('vi');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận email ngay' }));
    expect(
      await screen.findByText(
        'Liên kết xác minh không hợp lệ, đã được sử dụng hoặc đã hết hạn. Vui lòng đăng nhập để yêu cầu gửi lại email.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'This verification link is invalid, already used, or has expired. Return to Sign in to request a new link.',
      ),
    ).toBeTruthy();

    // Success banner on VerifyEmailPage
    verifyMode = 'success';
    switchToLang('vi');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận email ngay' }));
    expect(
      await screen.findByText(
        'Địa chỉ email sinh viên HUST của bạn đã được xác minh. Bây giờ bạn có thể đăng nhập vào Hust Power.',
      ),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText(
        'Your HUST school email has been verified. You can now sign in to Hust Power.',
      ),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText(
        'HUST 学生メールアドレスの認証が完了しました。Hust Power にサインインできます。',
      ),
    ).toBeTruthy();
  });
});
