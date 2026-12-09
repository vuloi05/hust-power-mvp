import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type { AuthUser } from '../../api/types';
import { I18nProvider, useI18n } from '../../i18n';
import { RouterProvider } from '../../router';
import { AuthProvider, ChangePasswordModal, PasswordSetupModal, ProfileModal } from './index';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const STUDENT_USER: AuthUser = {
  id: 101,
  username: '20225678',
  role: 'STUDENT',
  displayName: 'Tran Quang Huy',
  studentCode: '20225678',
  email: 'huy.tq@sis.hust.edu.vn',
  counterCode: null,
  avatarUrl: null,
  authProvider: 'LOCAL',
  mustSetPassword: false,
};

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

function renderWithAuth(
  ui: React.ReactNode,
  fetchImpl: typeof fetch,
) {
  const client = createApiClient({ fetchImpl });
  return render(
    <I18nProvider initialLanguage="vi">
      <RouterProvider>
        <AuthProvider client={client}>
          <LanguageTestControls />
          {ui}
        </AuthProvider>
      </RouterProvider>
    </I18nProvider>,
  );
}

describe('ProfileModal, AvatarCropper & ChangePasswordModal', () => {
  it('validates displayName length, keeps academic fields strictly read-only, and hides upload when avatarUploadEnabled=false', async () => {
    let patchCalls = 0;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: STUDENT_USER }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ user: STUDENT_USER }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/providers')) {
        return new Response(
          JSON.stringify({
            registrationEnabled: true,
            demoQuickLoginEnabled: false,
            avatarUploadEnabled: false,
            allowedEmailDomains: ['sis.hust.edu.vn'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me') && init?.method === 'PATCH') {
        patchCalls += 1;
        const body = JSON.parse(String(init.body)) as { displayName: string };
        return new Response(
          JSON.stringify({
            user: { ...STUDENT_USER, displayName: body.displayName },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<ProfileModal isOpen onClose={vi.fn()} />, fetchMock);

    const displayInput = (await screen.findByLabelText('Tên hiển thị')) as HTMLInputElement;
    expect(displayInput.value).toBe('Tran Quang Huy');

    // Read-only metadata fields
    for (const label of [
      'Email liên kết (chỉ đọc)',
      'Tên đăng nhập (chỉ đọc)',
      'Mã số sinh viên (chỉ đọc)',
      'Vai trò (chỉ đọc)',
    ]) {
      const field = screen.getByLabelText(label) as HTMLInputElement;
      expect(field.readOnly).toBe(true);
      expect(field.getAttribute('aria-readonly')).toBe('true');
    }

    // Upload disabled gracefully when avatarUploadEnabled=false
    expect(
      await screen.findByText('Tính năng tải ảnh đại diện tạm thời chưa được bật trên máy chủ.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tải ảnh đại diện' })).toBeNull();

    // Invalid short displayName (< 2 chars) blocks PATCH
    fireEvent.change(displayInput, { target: { value: ' A ' } });
    fireEvent.submit(displayInput.closest('form')!);
    expect(await screen.findByText('Tên hiển thị phải từ 2 đến 120 ký tự.')).toBeTruthy();
    expect(patchCalls).toBe(0);

    // Valid trimmed displayName updates AuthContext cleanly
    fireEvent.change(displayInput, { target: { value: '  Nguyen Minh Anh  ' } });
    fireEvent.submit(displayInput.closest('form')!);
    expect(await screen.findByText('Đã cập nhật hồ sơ cá nhân.')).toBeTruthy();
    expect(patchCalls).toBe(1);
    expect(displayInput.value).toBe('Nguyen Minh Anh');
  });

  it('crops 1:1 avatar on canvas, uploads multipart FormData, renders lazy img with alt, and supports removal', async () => {
    let currentUser: AuthUser = { ...STUDENT_USER };
    let uploadedFormData = false;
    let deletedAvatar = false;

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-avatar');
    URL.revokeObjectURL = vi.fn();

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['cropped-jpeg'], { type: 'image/jpeg' }));
    });

    class MockImage {
      naturalWidth = 800;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    }
    vi.stubGlobal('Image', MockImage);

    try {
      const fetchMock: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: true, canRefresh: true, user: currentUser }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me') && (!init?.method || init.method === 'GET')) {
          return new Response(JSON.stringify({ user: currentUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/auth/me/avatar') && init?.method === 'POST') {
          uploadedFormData = init.body instanceof FormData;
          currentUser = {
            ...currentUser,
            avatarUrl: 'https://res.cloudinary.com/demo/image/upload/v1/avatar.jpg',
          };
          return new Response(
            JSON.stringify({ avatarUrl: currentUser.avatarUrl, user: currentUser }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me/avatar') && init?.method === 'DELETE') {
          deletedAvatar = true;
          currentUser = { ...currentUser, avatarUrl: null };
          return new Response(JSON.stringify({ user: currentUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      };

      renderWithAuth(
        <ProfileModal isOpen onClose={vi.fn()} avatarUploadEnabledOverride />,
        fetchMock,
      );

      expect(await screen.findByRole('button', { name: 'Tải ảnh đại diện' })).toBeTruthy();

      // Reject unsupported file MIME type
      const fileInput = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      const badFile = new File(['bad'], 'note.txt', { type: 'text/plain' });
      fireEvent.change(fileInput, { target: { files: [badFile] } });
      expect(await screen.findByText('Chỉ hỗ trợ tệp ảnh PNG, JPEG hoặc WebP.')).toBeTruthy();

      // Select valid PNG -> opens AvatarCropper -> confirm uploads 512x512 blob
      const validFile = new File(['png-bytes'], 'portrait.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [validFile] } });
      expect(await screen.findByText('Cắt ảnh đại diện vuông 1:1')).toBeTruthy();

      const confirmBtn = (await screen.findByRole('button', {
        name: 'Lưu ảnh đại diện',
      })) as HTMLButtonElement;
      await waitFor(() => expect(confirmBtn.disabled).toBe(false));
      fireEvent.click(confirmBtn);

      expect(await screen.findByText('Đã cập nhật ảnh đại diện mới.')).toBeTruthy();
      expect(uploadedFormData).toBe(true);

      const avatarImg = screen.getByAltText('Ảnh đại diện của Tran Quang Huy') as HTMLImageElement;
      expect(avatarImg.getAttribute('loading')).toBe('lazy');
      expect(avatarImg.getAttribute('src')).toContain('res.cloudinary.com');

      // Delete avatar -> initials fallback returns
      fireEvent.click(screen.getByRole('button', { name: 'Xóa ảnh' }));
      expect(await screen.findByText('Đã xóa ảnh đại diện.')).toBeTruthy();
      expect(deletedAvatar).toBe(true);
      expect(screen.queryByAltText('Ảnh đại diện của Tran Quang Huy')).toBeNull();
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      vi.unstubAllGlobals();
    }
  });

  it('handles ChangePasswordModal toggles, live NIST strength, 401 CURRENT_PASSWORD_INVALID without logout, and clears inputs on success', async () => {
    let changeCalled = 0;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: STUDENT_USER }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: STUDENT_USER }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/change-password') && init?.method === 'POST') {
        changeCalled += 1;
        const body = JSON.parse(String(init.body)) as { currentPassword: string; newPassword: string };
        if (body.currentPassword === 'wrong-pass') {
          return new Response(
            JSON.stringify({ code: 'CURRENT_PASSWORD_INVALID', status: 401 }),
            { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        return new Response(
          JSON.stringify({
            token: 'refreshed-jwt',
            expiresAt: '2026-12-03T00:00:00Z',
            user: STUDENT_USER,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<ChangePasswordModal isOpen onClose={vi.fn()} />, fetchMock);

    const currentInput = (await screen.findByLabelText('Mật khẩu hiện tại')) as HTMLInputElement;
    const newInput = screen.getByLabelText('Mật khẩu mới') as HTMLInputElement;
    const confirmInput = screen.getByLabelText('Xác nhận mật khẩu mới') as HTMLInputElement;

    expect(currentInput.getAttribute('autocomplete')).toBe('current-password');
    expect(newInput.getAttribute('autocomplete')).toBe('new-password');
    expect(currentInput.type).toBe('password');

    // Toggle password visibility
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
    expect(currentInput.type).toBe('text');
    expect(newInput.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }));
    expect(currentInput.type).toBe('password');

    // Live strength indicator: weak -> strong
    fireEvent.change(newInput, { target: { value: 'password' } });
    expect(screen.getByText(/Yếu — cần thêm độ dài/)).toBeTruthy();

    fireEvent.change(newInput, { target: { value: 'HustPower#2026Strong' } });
    expect(screen.getByText(/Mạnh — đạt khuyến nghị bảo mật/)).toBeTruthy();

    // 401 CURRENT_PASSWORD_INVALID keeps user authenticated and renders inline error
    fireEvent.change(currentInput, { target: { value: 'wrong-pass' } });
    fireEvent.change(confirmInput, { target: { value: 'HustPower#2026Strong' } });
    fireEvent.submit(currentInput.closest('form')!);

    expect(await screen.findByText('Mật khẩu hiện tại không chính xác.')).toBeTruthy();
    expect(changeCalled).toBe(1);

    // Valid current password succeeds and clears sensitive inputs
    fireEvent.change(currentInput, { target: { value: 'CurrentPass#123' } });
    fireEvent.submit(currentInput.closest('form')!);
    expect(
      await screen.findByText('Đã đổi mật khẩu thành công. Phiên đăng nhập hiện tại đã được làm mới.'),
    ).toBeTruthy();
    expect(changeCalled).toBe(2);
    expect(currentInput.value).toBe('');
    expect(newInput.value).toBe('');
    expect(confirmInput.value).toBe('');
  });

  it('routes user with mustSetPassword=true directly to setup-password flow inside ChangePasswordModal', async () => {
    let setupCalled = 0;
    const pendingSetupUser: AuthUser = {
      ...STUDENT_USER,
      authProvider: 'LOCAL',
      mustSetPassword: true,
    };

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: pendingSetupUser }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: pendingSetupUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/setup-password') && init?.method === 'POST') {
        setupCalled += 1;
        return new Response(
          JSON.stringify({
            token: 'setup-jwt',
            expiresAt: '2026-12-03T00:00:00Z',
            user: { ...pendingSetupUser, authProvider: 'LOCAL', mustSetPassword: false },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<ChangePasswordModal isOpen onClose={vi.fn()} />, fetchMock);

    expect(await screen.findByText('Thiết lập mật khẩu mới cho tài khoản')).toBeTruthy();
    expect(screen.queryByLabelText('Mật khẩu hiện tại')).toBeNull();

    const newInput = screen.getByLabelText('Mật khẩu mới') as HTMLInputElement;
    const confirmInput = screen.getByLabelText('Xác nhận mật khẩu mới') as HTMLInputElement;
    fireEvent.change(newInput, { target: { value: 'LocalSetup#2026' } });
    fireEvent.change(confirmInput, { target: { value: 'LocalSetup#2026' } });
    fireEvent.submit(newInput.closest('form')!);

    expect(
      await screen.findByText('Đã đổi mật khẩu thành công. Phiên đăng nhập hiện tại đã được làm mới.'),
    ).toBeTruthy();
    expect(setupCalled).toBe(1);
  });

  it('Gate 2 regression: enforces 8..72 character password max length in ChangePasswordModal and PasswordSetupModal', async () => {
    let changeCalls = 0;
    let setupCalls = 0;
    const pendingSetupUser: AuthUser = {
      ...STUDENT_USER,
      authProvider: 'LOCAL',
      mustSetPassword: true,
    };

    const fetchLocal: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: STUDENT_USER }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: STUDENT_USER }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/change-password') && init?.method === 'POST') {
        changeCalls += 1;
        return new Response(
          JSON.stringify({
            token: 'refreshed-72-jwt',
            expiresAt: '2026-12-03T00:00:00Z',
            user: STUDENT_USER,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<ChangePasswordModal isOpen onClose={vi.fn()} />, fetchLocal);
    const currentInput = (await screen.findByLabelText('Mật khẩu hiện tại')) as HTMLInputElement;
    const newInput = screen.getByLabelText('Mật khẩu mới') as HTMLInputElement;
    const confirmInput = screen.getByLabelText('Xác nhận mật khẩu mới') as HTMLInputElement;
    expect(newInput.maxLength).toBe(72);
    expect(confirmInput.maxLength).toBe(72);

    const pass73 = 'A'.repeat(73);
    fireEvent.change(currentInput, { target: { value: 'OldPass#123' } });
    fireEvent.change(newInput, { target: { value: pass73 } });
    fireEvent.change(confirmInput, { target: { value: pass73 } });
    fireEvent.submit(newInput.closest('form')!);
    expect(await screen.findByText('Mật khẩu mới phải từ 8 đến 72 ký tự.')).toBeTruthy();
    expect(changeCalls).toBe(0);

    const pass72 = 'HustPower#72'.padEnd(72, 'x');
    fireEvent.change(newInput, { target: { value: pass72 } });
    fireEvent.change(confirmInput, { target: { value: pass72 } });
    fireEvent.submit(newInput.closest('form')!);
    expect(
      await screen.findByText('Đã đổi mật khẩu thành công. Phiên đăng nhập hiện tại đã được làm mới.'),
    ).toBeTruthy();
    expect(changeCalls).toBe(1);

    cleanup();

    const fetchPendingSetup: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: pendingSetupUser }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: pendingSetupUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/setup-password') && init?.method === 'POST') {
        setupCalls += 1;
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<PasswordSetupModal />, fetchPendingSetup);
    const setupNew = (await screen.findByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)')) as HTMLInputElement;
    const setupConfirm = screen.getByLabelText('Nhập lại mật khẩu mới') as HTMLInputElement;
    expect(setupNew.maxLength).toBe(72);
    expect(setupConfirm.maxLength).toBe(72);

    fireEvent.change(setupNew, { target: { value: pass73 } });
    fireEvent.change(setupConfirm, { target: { value: pass73 } });
    fireEvent.submit(setupNew.closest('form')!);
    expect(await screen.findByText('Mật khẩu phải dài từ 8 đến 72 ký tự.')).toBeTruthy();
    expect(setupCalls).toBe(0);
  });

  it('P2: ChangePasswordModal, PasswordSetupModal, and ProfileModal re-translate validation, ProblemDetail, and success banners live across vi -> en -> ja without reloading AvatarCropper', async () => {
    const switchToLang = (lang: 'vi' | 'en' | 'ja') => {
      fireEvent.click(screen.getByRole('button', { name: `lang-${lang}` }));
    };

    // 1. ChangePasswordModal: validation error, ProblemDetail error, and success message
    let changeMode: 'invalid-current' | 'success' = 'invalid-current';
    const fetchChange: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: STUDENT_USER }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: STUDENT_USER }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/change-password') && init?.method === 'POST') {
        if (changeMode === 'invalid-current') {
          return new Response(JSON.stringify({ code: 'CURRENT_PASSWORD_INVALID', status: 401 }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        return new Response(
          JSON.stringify({
            token: 'refreshed-jwt',
            expiresAt: '2026-12-03T00:00:00Z',
            user: STUDENT_USER,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<ChangePasswordModal isOpen onClose={vi.fn()} />, fetchChange);
    const currentInput = (await screen.findByLabelText('Mật khẩu hiện tại')) as HTMLInputElement;
    const newInput = screen.getByLabelText('Mật khẩu mới') as HTMLInputElement;
    const confirmInput = screen.getByLabelText('Xác nhận mật khẩu mới') as HTMLInputElement;

    // Validation error: missing current password
    fireEvent.submit(currentInput.closest('form')!);
    expect(await screen.findByText('Vui lòng nhập mật khẩu hiện tại.')).toBeTruthy();

    switchToLang('en');
    expect(await screen.findByText('Please enter your current password.')).toBeTruthy();

    switchToLang('ja');
    expect(await screen.findByText('現在のパスワードを入力してください。')).toBeTruthy();

    // ProblemDetail error: CURRENT_PASSWORD_INVALID
    switchToLang('vi');
    fireEvent.change(currentInput, { target: { value: 'WrongPass#1' } });
    fireEvent.change(newInput, { target: { value: 'HustPower#2026Strong' } });
    fireEvent.change(confirmInput, { target: { value: 'HustPower#2026Strong' } });
    fireEvent.submit(currentInput.closest('form')!);
    expect(await screen.findByText('Mật khẩu hiện tại không chính xác.')).toBeTruthy();

    switchToLang('en');
    expect(await screen.findByText('Current password is incorrect.')).toBeTruthy();

    switchToLang('ja');
    expect(await screen.findByText('現在のパスワードが正しくありません。')).toBeTruthy();

    // Success banner
    changeMode = 'success';
    switchToLang('vi');
    fireEvent.submit(currentInput.closest('form')!);
    expect(
      await screen.findByText('Đã đổi mật khẩu thành công. Phiên đăng nhập hiện tại đã được làm mới.'),
    ).toBeTruthy();

    switchToLang('en');
    expect(
      await screen.findByText('Password updated successfully. Your session has been refreshed.'),
    ).toBeTruthy();

    switchToLang('ja');
    expect(
      await screen.findByText('パスワードを更新し、現在のログインセッションを更新しました。'),
    ).toBeTruthy();

    cleanup();

    // 2. PasswordSetupModal: validation error + ProblemDetail error
    const setupUser: AuthUser = {
      ...STUDENT_USER,
      authProvider: 'LOCAL',
      mustSetPassword: true,
    };
    const fetchSetup: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, canRefresh: true, user: setupUser }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(JSON.stringify({ user: setupUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/auth/setup-password') && init?.method === 'POST') {
        return new Response(JSON.stringify({ code: 'PASSWORD_TOO_WEAK', status: 400 }), {
          status: 400,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      }
      return new Response(null, { status: 404 });
    };

    renderWithAuth(<PasswordSetupModal />, fetchSetup);
    const setupNew = (await screen.findByLabelText('Mật khẩu mới (tối thiểu 8 ký tự)')) as HTMLInputElement;
    const setupConfirm = screen.getByLabelText('Nhập lại mật khẩu mới') as HTMLInputElement;

    fireEvent.change(setupNew, { target: { value: 'StrongPass@2026' } });
    fireEvent.change(setupConfirm, { target: { value: 'Mismatch@2026' } });
    fireEvent.submit(setupNew.closest('form')!);
    expect(await screen.findByText('Mật khẩu xác nhận không khớp.')).toBeTruthy();

    switchToLang('en');
    expect(await screen.findByText('Password confirmation does not match.')).toBeTruthy();

    switchToLang('ja');
    expect(await screen.findByText('確認用パスワードが一致しません。')).toBeTruthy();

    switchToLang('vi');
    fireEvent.change(setupConfirm, { target: { value: 'StrongPass@2026' } });
    fireEvent.submit(setupNew.closest('form')!);
    expect(
      await screen.findByText('Mật khẩu mới quá yếu hoặc thuộc danh sách mật khẩu phổ biến.'),
    ).toBeTruthy();

    switchToLang('en');
    expect(await screen.findByText('New password is too weak or too common.')).toBeTruthy();

    switchToLang('ja');
    expect(await screen.findByText('新しいパスワードが脆弱または一般的すぎます。')).toBeTruthy();

    cleanup();

    // 3. ProfileModal + AvatarCropper: displayName length, invalid avatar file, ProblemDetail error, and cropper stability
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-p2-avatar');
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = vi.fn();

    const mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    class MockImage {
      naturalWidth = 400;
      naturalHeight = 400;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    }
    vi.stubGlobal('Image', MockImage);

    try {
      const fetchProfile: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: true, canRefresh: true, user: STUDENT_USER }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/auth/me') && (!init?.method || init.method === 'GET')) {
          return new Response(JSON.stringify({ user: STUDENT_USER }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/auth/me') && init?.method === 'PATCH') {
          return new Response(JSON.stringify({ code: 'VALIDATION_ERROR', status: 400 }), {
            status: 400,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        return new Response(null, { status: 404 });
      };

      renderWithAuth(
        <ProfileModal isOpen onClose={vi.fn()} avatarUploadEnabledOverride />,
        fetchProfile,
      );

      const displayInput = (await screen.findByLabelText('Tên hiển thị')) as HTMLInputElement;
      fireEvent.change(displayInput, { target: { value: 'A' } });
      fireEvent.submit(displayInput.closest('form')!);
      expect(await screen.findByText('Tên hiển thị phải từ 2 đến 120 ký tự.')).toBeTruthy();

      switchToLang('en');
      expect(await screen.findByText('Display name must be between 2 and 120 characters.')).toBeTruthy();

      switchToLang('ja');
      expect(await screen.findByText('表示名は 2〜120 文字で入力してください。')).toBeTruthy();

      // ProblemDetail error on PATCH /api/v1/auth/me
      switchToLang('vi');
      fireEvent.change(displayInput, { target: { value: 'Nguyen Minh Anh' } });
      fireEvent.submit(displayInput.closest('form')!);
      expect(
        await screen.findByText('Dữ liệu nhập hoặc mã sinh viên chưa hợp lệ.'),
      ).toBeTruthy();

      switchToLang('en');
      expect(
        await screen.findByText('One or more fields or Student ID formats are invalid.'),
      ).toBeTruthy();

      switchToLang('ja');
      expect(await screen.findByText('入力内容または学籍番号の形式に誤りがあります。')).toBeTruthy();

      // Invalid avatar file MIME type
      switchToLang('vi');
      const fileInput = document.body.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(fileInput, {
        target: { files: [new File(['bad'], 'note.txt', { type: 'text/plain' })] },
      });
      expect(await screen.findByText('Chỉ hỗ trợ tệp ảnh PNG, JPEG hoặc WebP.')).toBeTruthy();

      switchToLang('en');
      expect(await screen.findByText('Only PNG, JPEG, or WebP images are supported.')).toBeTruthy();

      switchToLang('ja');
      expect(
        await screen.findByText('PNG、JPEG、または WebP 形式の画像のみ対応しています。'),
      ).toBeTruthy();

      // Open AvatarCropper, adjust zoom, switch language -> image is NOT reloaded (createObjectURL called once) and zoom persists
      switchToLang('vi');
      fireEvent.change(fileInput, {
        target: { files: [new File(['png'], 'avatar.png', { type: 'image/png' })] },
      });
      const zoomSlider = (await screen.findByLabelText('Thu phóng khung cắt')) as HTMLInputElement;
      fireEvent.change(zoomSlider, { target: { value: '1.75' } });
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);

      switchToLang('en');
      const enZoomSlider = (await screen.findByLabelText('Zoom crop frame')) as HTMLInputElement;
      expect(enZoomSlider.value).toBe('1.75');
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      vi.unstubAllGlobals();
    }
  });
});
