import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type { AuthUser } from '../../api/types';
import { AuthProvider, ProfileModal } from '../../features/auth';
import { HeaderBar } from '../../features/workspace/HeaderBar';
import { I18nProvider, type LanguageCode } from '../../i18n';
import { RouterProvider } from '../../router';
import { UserAvatar } from './UserAvatar';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const SAMPLE_USER: AuthUser = {
  id: 101,
  username: '20225678',
  role: 'STUDENT',
  displayName: 'Tran Quang Huy',
  studentCode: '20225678',
  email: 'huy.tq@sis.hust.edu.vn',
  counterCode: null,
  avatarUrl: 'https://res.cloudinary.com/demo/image/upload/v1/broken.jpg',
  authProvider: 'LOCAL',
  mustSetPassword: false,
};

function renderAvatar(
  props: React.ComponentProps<typeof UserAvatar>,
  language: LanguageCode = 'vi',
) {
  return render(
    <I18nProvider initialLanguage={language}>
      <UserAvatar {...props} />
    </I18nProvider>,
  );
}

describe('UserAvatar', () => {
  it('renders trimmed lazy img, keeps it on load, switches to initials on error, and resets error when avatarUrl updates', () => {
    const { rerender } = renderAvatar({
      avatarUrl: '  https://res.cloudinary.com/demo/image/upload/v1/huy.jpg  ',
      displayName: 'Tran Quang Huy',
      username: '20225678',
      variant: 'profile',
    });

    const img = screen.getByRole('img', {
      name: 'Ảnh đại diện của Tran Quang Huy',
    }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(
      'https://res.cloudinary.com/demo/image/upload/v1/huy.jpg',
    );
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('decoding')).toBe('async');
    expect(img.className).toContain('pl-profile-avatar-img');

    fireEvent.load(img);
    expect(screen.getByRole('img', { name: 'Ảnh đại diện của Tran Quang Huy' })).toBeTruthy();

    fireEvent.error(img);
    expect(screen.queryByRole('img', { name: 'Ảnh đại diện của Tran Quang Huy' })?.tagName).toBe(
      'SPAN',
    );
    expect(document.body.querySelector('img')).toBeNull();
    const fallback = screen.getByText('TH');
    expect(fallback.className).toContain('pl-profile-avatar-initials');

    // Updating avatarUrl to a new valid URL clears the previous error state cleanly
    rerender(
      <I18nProvider initialLanguage="vi">
        <UserAvatar
          avatarUrl="https://res.cloudinary.com/demo/image/upload/v2/huy-new.jpg"
          displayName="Tran Quang Huy"
          username="20225678"
          variant="profile"
        />
      </I18nProvider>,
    );

    const newImg = document.body.querySelector('img');
    expect(newImg).not.toBeNull();
    expect(newImg?.getAttribute('src')).toBe(
      'https://res.cloudinary.com/demo/image/upload/v2/huy-new.jpg',
    );
    expect(screen.queryByText('TH')).toBeNull();
  });

  it('retries <img> when avatarUrl transitions A (error) -> null -> A while mounted', () => {
    const urlA = 'https://res.cloudinary.com/demo/image/upload/v1/retry.jpg';
    const { rerender } = renderAvatar({
      avatarUrl: urlA,
      displayName: 'Tran Quang Huy',
      username: '20225678',
      variant: 'pill',
    });

    const firstImg = document.body.querySelector('img');
    expect(firstImg?.getAttribute('src')).toBe(urlA);
    fireEvent.error(firstImg!);
    expect(document.body.querySelector('img')).toBeNull();
    expect(screen.getByText('TH')).toBeTruthy();

    // Clear avatarUrl -> null unmounts keyed image state
    rerender(
      <I18nProvider initialLanguage="vi">
        <UserAvatar
          avatarUrl={null}
          displayName="Tran Quang Huy"
          username="20225678"
          variant="pill"
        />
      </I18nProvider>,
    );
    expect(document.body.querySelector('img')).toBeNull();
    expect(screen.getByText('TH')).toBeTruthy();

    // Returning to urlA remounts fresh image state and retries <img src={urlA}>
    rerender(
      <I18nProvider initialLanguage="vi">
        <UserAvatar
          avatarUrl={urlA}
          displayName="Tran Quang Huy"
          username="20225678"
          variant="pill"
        />
      </I18nProvider>,
    );
    const retriedImg = document.body.querySelector('img');
    expect(retriedImg).not.toBeNull();
    expect(retriedImg?.getAttribute('src')).toBe(urlA);
    expect(screen.queryByText('TH')).toBeNull();
  });

  it('renders initials or Tier-1 SVG icon fallback when avatarUrl or displayName/username is blank', () => {
    const { rerender, container } = renderAvatar({
      avatarUrl: '   ',
      displayName: '   ',
      username: '20225678',
      variant: 'pill',
    });

    expect(container.querySelector('img')).toBeNull();
    const usernameInitials = screen.getByRole('img', { name: 'Ảnh đại diện người dùng' });
    expect(usernameInitials.textContent).toBe('20');
    expect(usernameInitials.className).toContain('pl-ws-avatar-initials');

    rerender(
      <I18nProvider initialLanguage="vi">
        <UserAvatar avatarUrl={null} displayName="   " username="   " variant="profile" />
      </I18nProvider>,
    );

    expect(container.querySelector('img')).toBeNull();
    const fallbackSvg = screen.getByRole('img', { name: 'Ảnh đại diện người dùng' });
    expect(fallbackSvg.tagName.toLowerCase()).toBe('svg');
  });

  it.each([
    {
      lang: 'vi' as const,
      namedAlt: 'Ảnh đại diện của Tran Quang Huy',
      fallbackAlt: 'Ảnh đại diện người dùng',
    },
    {
      lang: 'en' as const,
      namedAlt: 'Profile avatar of Tran Quang Huy',
      fallbackAlt: 'User profile avatar',
    },
    {
      lang: 'ja' as const,
      namedAlt: 'Tran Quang Huyのアバター画像',
      fallbackAlt: 'ユーザーのアバター画像',
    },
  ])(
    'localizes named and blank-displayName alt text in $lang',
    ({ lang, namedAlt, fallbackAlt }) => {
      const { rerender } = renderAvatar(
        {
          avatarUrl: '/favicon.svg',
          displayName: 'Tran Quang Huy',
          username: '20225678',
          variant: 'pill',
        },
        lang,
      );

      expect(screen.getByAltText(namedAlt)).toBeTruthy();

      rerender(
        <I18nProvider initialLanguage={lang}>
          <UserAvatar
            avatarUrl="/favicon.svg"
            displayName="   "
            username="20225678"
            variant="pill"
          />
        </I18nProvider>,
      );

      expect(screen.getByAltText(fallbackAlt)).toBeTruthy();
    },
  );

  it('replaces broken avatar <img> with initials fallback in both HeaderBar and ProfileModal', async () => {
    render(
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
            onToggleTheme={vi.fn()}
            currentUser={SAMPLE_USER}
            onSignOut={vi.fn()}
            onOpenGuide={vi.fn()}
            onOpenLegend={vi.fn()}
          />
        </RouterProvider>
      </I18nProvider>,
    );

    const headerImg = screen.getByAltText('Ảnh đại diện của Tran Quang Huy');
    fireEvent.error(headerImg);
    expect(screen.queryByAltText('Ảnh đại diện của Tran Quang Huy')).toBeNull();
    expect(screen.getByText('TH')).toBeTruthy();

    cleanup();

    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: SAMPLE_USER }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: SAMPLE_USER }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    };

    const client = createApiClient({ fetchImpl: fetchMock });
    render(
      <I18nProvider initialLanguage="vi">
        <RouterProvider>
          <AuthProvider client={client}>
            <ProfileModal isOpen onClose={vi.fn()} avatarUploadEnabledOverride={false} />
          </AuthProvider>
        </RouterProvider>
      </I18nProvider>,
    );

    const profileImg = await screen.findByAltText('Ảnh đại diện của Tran Quang Huy');
    fireEvent.error(profileImg);
    expect(screen.queryByAltText('Ảnh đại diện của Tran Quang Huy')).toBeNull();
    expect(screen.getByText('TH')).toBeTruthy();
  });
});
