import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiClient } from '../api';
import { AuthProvider } from '../features/auth';
import { I18nProvider } from '../i18n';
import {
  Link,
  RoleGuard,
  RouterProvider,
  Routes,
  matchRoutePattern,
  sanitizeNextPath,
  useLocation,
  useParams,
} from './index';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('Router & Security Guards', () => {
  it('sanitizes ?next= paths and blocks open redirects / backslashes / control chars / blocked routes', () => {
    expect(sanitizeNextPath('/map')).toBe('/map');
    expect(sanitizeNextPath('/map/D9/floor/3')).toBe('/map/D9/floor/3');
    expect(sanitizeNextPath('/map/D9/D9-306')).toBe('/map/D9/D9-306');
    expect(sanitizeNextPath('/admin/users?tab=1')).toBe('/admin/users?tab=1');
    expect(sanitizeNextPath('/lending')).toBe('/lending');
    expect(sanitizeNextPath('/staff/terminal')).toBe('/staff/terminal');

    expect(sanitizeNextPath(null)).toBeNull();
    expect(sanitizeNextPath('')).toBeNull();
    expect(sanitizeNextPath('https://evil.com')).toBeNull();
    expect(sanitizeNextPath('http://evil.com/map')).toBeNull();
    expect(sanitizeNextPath('//evil.com')).toBeNull();
    expect(sanitizeNextPath('///evil.com')).toBeNull();
    expect(sanitizeNextPath('/\\evil.com')).toBeNull();
    expect(sanitizeNextPath('/%5cevil.com')).toBeNull();
    expect(sanitizeNextPath('/map%00')).toBeNull();
    expect(sanitizeNextPath('/map\u0007')).toBeNull();
    expect(sanitizeNextPath('javascript:alert(1)')).toBeNull();
    expect(sanitizeNextPath('data:text/html,<script>')).toBeNull();
    expect(sanitizeNextPath('/login')).toBeNull();
    expect(sanitizeNextPath('/verify-email?token=abc')).toBeNull();
    expect(sanitizeNextPath('/forgot-password')).toBeNull();
    expect(sanitizeNextPath('/forgot-password?step=1')).toBeNull();
    expect(sanitizeNextPath('/403')).toBeNull();
    expect(sanitizeNextPath('/404')).toBeNull();
    expect(sanitizeNextPath('/unknown')).toBeNull();
  });

  it('matches route patterns including dynamic params and rejects malformed URI params', () => {
    expect(matchRoutePattern('/map', '/map/')).toEqual({});
    expect(matchRoutePattern('/map/:buildingCode', '/map/D9')).toEqual({
      buildingCode: 'D9',
    });
    expect(matchRoutePattern('/map/:buildingCode/floor/:floorNumber', '/map/D9/floor/3')).toEqual({
      buildingCode: 'D9',
      floorNumber: '3',
    });
    expect(matchRoutePattern('/verify-email', '/verify-email')).toEqual({});
    expect(matchRoutePattern('/map/:buildingCode/:roomCode', '/map/D3-5/D3%2C5-201')).toEqual({
      buildingCode: 'D3-5',
      roomCode: 'D3,5-201',
    });
    expect(matchRoutePattern('/map/:buildingCode', '/map/%E0%A4%A')).toBeNull();
    expect(matchRoutePattern('/admin/users', '/admin/reports')).toBeNull();
  });

  it('supports Link navigation and popstate Back/Forward browser sync', async () => {
    window.history.replaceState(null, '', '/map');

    function MapView() {
      const params = useParams<{ buildingCode?: string }>();
      const loc = useLocation();
      return (
        <div>
          <span data-testid="loc">{loc.pathname}</span>
          <span data-testid="building">{params.buildingCode ?? 'none'}</span>
          <Link to="/map/D9">Go D9</Link>
        </div>
      );
    }

    render(
      <RouterProvider>
        <Routes
          routes={[
            { path: '/map', element: <MapView /> },
            { path: '/map/:buildingCode', element: <MapView /> },
          ]}
        />
      </RouterProvider>,
    );

    expect(screen.getByTestId('building').textContent).toBe('none');

    fireEvent.click(screen.getByRole('link', { name: 'Go D9' }));
    expect(screen.getByTestId('loc').textContent).toBe('/map/D9');
    expect(screen.getByTestId('building').textContent).toBe('D9');
    expect(window.location.pathname).toBe('/map/D9');

    await act(async () => {
      window.history.replaceState(null, '', '/map');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByTestId('loc').textContent).toBe('/map');
    expect(screen.getByTestId('building').textContent).toBe('none');
  });

  it('RoleGuard waits on loading without redirecting, redirects unauthenticated to /login?next=, and blocks wrong role to /403', async () => {
    window.history.replaceState(null, '', '/admin/users');

    let resolveMe: ((res: Response) => void) | null = null;
    const delayedClient = createApiClient({
      fetchImpl: () =>
        new Promise<Response>((resolve) => {
          resolveMe = resolve;
        }),
    });

    function Probe() {
      const loc = useLocation();
      return <span data-testid="probe-path">{loc.pathname + loc.search}</span>;
    }

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={delayedClient}>
            <Probe />
            <Routes
              routes={[
                {
                  path: '/admin/users',
                  element: (
                    <RoleGuard allowedRoles={['ADMIN']}>
                      <div>Admin Users Secret</div>
                    </RoleGuard>
                  ),
                },
                { path: '/login', element: <div>Login View</div> },
                { path: '/403', element: <div>Forbidden View</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    // While /auth/me is pending, stay on /admin/users and show loading status
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByTestId('probe-path').textContent).toBe('/admin/users');

    // If /auth/me resolves as STUDENT -> RoleGuard redirects to /403
    await act(async () => {
      resolveMe?.(
        new Response(
          JSON.stringify({
            authenticated: true,
            canRefresh: true,
            user: {
              id: 1,
              username: '20235768',
              role: 'STUDENT',
              displayName: 'Student 1',
              studentCode: '20235768',
              counterCode: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Forbidden View')).toBeTruthy();
    });
    expect(window.location.pathname).toBe('/403');
  });

  it('RoleGuard redirects unauthenticated users to /login?next=...', async () => {
    window.history.replaceState(null, '', '/staff/terminal');

    const unauthClient = createApiClient({
      fetchImpl: async () =>
        new Response(JSON.stringify({ authenticated: false, canRefresh: false, user: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={unauthClient}>
            <Routes
              routes={[
                {
                  path: '/staff/terminal',
                  element: (
                    <RoleGuard allowedRoles={['STAFF', 'ADMIN']}>
                      <div>Staff Terminal</div>
                    </RoleGuard>
                  ),
                },
                { path: '/login', element: <div>Login View</div> },
              ]}
            />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Login View')).toBeTruthy();
    });
    expect(window.location.pathname).toBe('/login');
    expect(window.location.search).toBe('?next=%2Fstaff%2Fterminal');
  });
});
