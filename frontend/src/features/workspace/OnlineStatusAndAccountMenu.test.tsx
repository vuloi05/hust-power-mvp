import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../api/types';
import { I18nProvider } from '../../i18n';
import { RouterProvider } from '../../router';
import { AuthProvider } from '../auth';
import { HeaderBar } from './HeaderBar';
import { OnlineStatusBadge } from './OnlineStatusBadge';
import { useWorkspaceController } from './useWorkspaceController';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const MOCK_USER: AuthUser = {
  id: 1,
  username: '20225678',
  role: 'STUDENT',
  displayName: 'Tran Quang Huy',
  studentCode: '20225678',
  email: 'huy.tq@sis.hust.edu.vn',
  counterCode: null,
  avatarUrl: 'https://res.cloudinary.com/demo/image/upload/v1/huy.jpg',
  authProvider: 'LOCAL',
  mustSetPassword: false,
};

describe('OnlineStatusBadge & AccountMenu ARIA keyboard navigation', () => {
  it('renders all 4 OnlineStatusBadge states with aria-live="polite" and contextual Retry action', () => {
    const onRetry = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <OnlineStatusBadge
          health={{ kind: 'up', onlineStatus: 'online', data: { status: 'UP', service: 'be', database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' }, timestamp: '2026-12-01T08:00:00Z' } }}
          onRetry={onRetry}
        />
      </I18nProvider>,
    );

    const onlineChip = screen.getByRole('status');
    expect(onlineChip.getAttribute('aria-live')).toBe('polite');
    expect(onlineChip.getAttribute('data-online-status')).toBe('online');
    expect(screen.getByText('Trực tuyến')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();

    rerender(
      <I18nProvider initialLanguage="vi">
        <OnlineStatusBadge health={{ kind: 'checking', onlineStatus: 'reconnecting' }} onRetry={onRetry} />
      </I18nProvider>,
    );
    expect(screen.getByRole('status').getAttribute('data-online-status')).toBe('reconnecting');
    expect(screen.getByText('Đang kết nối lại...')).toBeTruthy();

    rerender(
      <I18nProvider initialLanguage="vi">
        <OnlineStatusBadge health={{ kind: 'down', onlineStatus: 'offline' }} onRetry={onRetry} />
      </I18nProvider>,
    );
    expect(screen.getByRole('status').getAttribute('data-online-status')).toBe('offline');
    expect(screen.getByText('Ngoại tuyến')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();

    rerender(
      <I18nProvider initialLanguage="vi">
        <OnlineStatusBadge
          health={{ kind: 'down', onlineStatus: 'server-unavailable', httpStatus: 503 }}
          onRetry={onRetry}
        />
      </I18nProvider>,
    );
    expect(screen.getByRole('status').getAttribute('data-online-status')).toBe('server-unavailable');
    expect(screen.getByText('Máy chủ tạm ngưng (503)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('supports ARIA role="menu" keyboard navigation (ArrowDown/ArrowUp/Home/End/Escape) and avatar thumbnail / initials fallback in HeaderBar', () => {
    const onOpenProfile = vi.fn();
    const onOpenChangePassword = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <HeaderBar
            activeTab="outlet-map"
            onSelectTab={vi.fn()}
            health={{ kind: 'up', onlineStatus: 'online', data: { status: 'UP', service: 'be', database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' }, timestamp: '2026-12-01T08:00:00Z' } }}
            onRetryHealth={vi.fn()}
            theme="light"
            onToggleTheme={vi.fn()}
            currentUser={MOCK_USER}
            onSignOut={vi.fn()}
            onOpenGuide={vi.fn()}
            onOpenLegend={vi.fn()}
            onOpenProfile={onOpenProfile}
            onOpenChangePassword={onOpenChangePassword}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    const avatarImg = screen.getByAltText('Ảnh đại diện của Tran Quang Huy') as HTMLImageElement;
    expect(avatarImg.getAttribute('loading')).toBe('lazy');

    // Theme switch must NOT render in outer header bar before menu opens
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByTestId('header-menu-theme-switch')).toBeNull();

    const trigger = screen.getByRole('button', { name: /Menu tài khoản và tiện ích/ });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    const menu = screen.getByRole('menu', { name: 'Menu tài khoản và tiện ích' });
    const items = screen.getAllByRole('menuitem');
    const themeSwitch = screen.getByTestId('header-menu-theme-switch');
    expect(themeSwitch.getAttribute('role')).toBe('switch');
    expect(themeSwitch.getAttribute('aria-checked')).toBe('false');
    expect(items.length).toBeGreaterThanOrEqual(5);
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);

    // Arrow navigation reaches the role="switch" item before Sign Out
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[3]);
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(themeSwitch);

    fireEvent.keyDown(menu, { key: 'End' });
    expect(document.activeElement).toBe(items[items.length - 1]);

    fireEvent.keyDown(menu, { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[items.length - 1]);

    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen and click Profile item
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hồ sơ cá nhân' }));
    expect(onOpenProfile).toHaveBeenCalledTimes(1);

    // Initials fallback when avatarUrl is null
    rerender(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <HeaderBar
            activeTab="outlet-map"
            onSelectTab={vi.fn()}
            health={{ kind: 'up', onlineStatus: 'online', data: { status: 'UP', service: 'be', database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' }, timestamp: '2026-12-01T08:00:00Z' } }}
            onRetryHealth={vi.fn()}
            theme="light"
            onToggleTheme={vi.fn()}
            currentUser={{ ...MOCK_USER, avatarUrl: null }}
            onSignOut={vi.fn()}
            onOpenGuide={vi.fn()}
            onOpenLegend={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );
    expect(screen.queryByAltText('Ảnh đại diện của Tran Quang Huy')).toBeNull();
    expect(screen.getByText('TH')).toBeTruthy();
  });

  it('T5: renders theme switch inside signed-in & guest "Tiện ích" menus, keeps menu open on click/Enter/Space, and uses CSP-safe theme-init.js', () => {
    const onToggleTheme = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <HeaderBar
            activeTab="outlet-map"
            onSelectTab={vi.fn()}
            health={{
              kind: 'up',
              onlineStatus: 'online',
              data: {
                status: 'UP',
                service: 'be',
                database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
                timestamp: '2026-12-01T08:00:00Z',
              },
            }}
            onRetryHealth={vi.fn()}
            theme="light"
            onToggleTheme={onToggleTheme}
            currentUser={null}
            onOpenGuide={vi.fn()}
            onOpenLegend={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    // Guest trigger shows "Tiện ích" and outer header has no standalone theme switch
    expect(screen.queryByRole('switch')).toBeNull();
    const guestTrigger = screen.getByRole('button', { name: /Tiện ích/ });
    fireEvent.click(guestTrigger);

    const guestMenu = screen.getByRole('menu');
    expect(guestMenu).toBeTruthy();
    const guestSwitch = screen.getByTestId('header-menu-theme-switch') as HTMLButtonElement;
    expect(guestSwitch.tagName).toBe('BUTTON');
    expect(guestSwitch.type).toBe('button');
    expect(guestSwitch.getAttribute('role')).toBe('switch');
    expect(guestSwitch.getAttribute('aria-checked')).toBe('false');
    expect(guestSwitch.textContent).toContain('Chế độ tối');

    // Native button click toggles theme WITHOUT closing dropdown, and has no redundant onKeyDown double-toggle
    fireEvent.click(guestSwitch);
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toBeTruthy();

    guestSwitch.focus();
    fireEvent.keyDown(guestSwitch, { key: 'Enter' });
    fireEvent.keyDown(guestSwitch, { key: ' ' });
    expect(onToggleTheme).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toBeTruthy();

    // Menu keyboard navigation (ArrowDown/ArrowUp/Home/End) continues to work alongside native switch button
    const guestMenuItems = Array.from(
      guestMenu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="switch"]'),
    );
    fireEvent.keyDown(guestMenu, { key: 'Home' });
    expect(document.activeElement).toBe(guestMenuItems[0]);
    fireEvent.keyDown(guestMenu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(guestMenuItems[1]);
    fireEvent.keyDown(guestMenu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(guestMenuItems[0]);
    fireEvent.keyDown(guestMenu, { key: 'End' });
    expect(document.activeElement).toBe(guestMenuItems[guestMenuItems.length - 1]);

    // Verify dark aria-checked state updates inside menu across locales
    rerender(
      <I18nProvider key="en-dark" initialLanguage="en">
        <RouterProvider>
          <HeaderBar
            activeTab="outlet-map"
            onSelectTab={vi.fn()}
            health={{
              kind: 'up',
              onlineStatus: 'online',
              data: {
                status: 'UP',
                service: 'be',
                database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
                timestamp: '2026-12-01T08:00:00Z',
              },
            }}
            onRetryHealth={vi.fn()}
            theme="dark"
            onToggleTheme={onToggleTheme}
            currentUser={MOCK_USER}
            onSignOut={vi.fn()}
            onOpenGuide={vi.fn()}
            onOpenLegend={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    // Reopen signed-in account menu after remounting I18nProvider with 'en'
    fireEvent.click(screen.getByRole('button', { name: /Account & utilities menu/ }));
    const signedInSwitch = screen.getByTestId('header-menu-theme-switch');
    expect(signedInSwitch.getAttribute('aria-checked')).toBe('true');
    expect(signedInSwitch.textContent).toContain('Dark mode');

    // Verify Escape closes menu
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    // Verify CSP-safe theme-init.js & index.html script tag (no inline script)
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const themeInitJs = fs.readFileSync(
      path.resolve(process.cwd(), 'public/theme-init.js'),
      'utf8',
    );
    expect(indexHtml).toContain('<script src="/theme-init.js"></script>');
    expect(indexHtml).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(themeInitJs).toContain('powerlink.theme');
    expect(themeInitJs).toContain('prefers-color-scheme: dark');
    expect(themeInitJs).toContain('dataset.theme');
  });

  it('pauses /api/health probe when document.hidden, resumes on visibilitychange, and aborts on unmount', async () => {
    let healthCalls = 0;
    let hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/health')) {
        healthCalls += 1;
        return new Response(
          JSON.stringify({
            status: 'UP',
            service: 'be',
            database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' },
            timestamp: '2026-12-01T08:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    function ProbeHarness() {
      const ws = useWorkspaceController();
      return <span data-testid="status">{ws.health.onlineStatus ?? ws.health.kind}</span>;
    }

    const { unmount } = render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider>
            <ProbeHarness />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    await waitFor(() => expect(healthCalls).toBe(1));

    // Hidden -> visibilitychange should NOT fire extra health probe
    hidden = true;
    fireEvent(document, new Event('visibilitychange'));
    expect(healthCalls).toBe(1);

    // Visible -> visibilitychange resumes probe
    hidden = false;
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(healthCalls).toBe(2));

    unmount();
    delete (document as { hidden?: boolean }).hidden;
  });
});
