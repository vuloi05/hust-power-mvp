import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import { BrandIntroSplash, SPLASH_STORAGE_KEY } from '../../components/BrandSplash';
import { MotionShell } from '../../components/Layout';
import { ClockProvider } from '../../config/clock';
import { I18nProvider } from '../../i18n';
import { RouterProvider } from '../../router';
import { AuthProvider } from '../auth';
import type { WorkspaceController } from '../workspace';
import { AiAssistantDrawer, isSafeAiLink } from './index';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

function makeWorkspaceStub(overrides: Partial<WorkspaceController> = {}): WorkspaceController {
  return {
    theme: 'light',
    toggleTheme: vi.fn(),
    activeTab: 'outlet-map',
    setActiveTab: vi.fn(),
    health: { kind: 'up', data: { status: 'UP', service: 'powerlink-backend', database: { status: 'UP', engine: 'PostgreSQL', version: '18.7' }, timestamp: '2026-12-03T08:00:00Z' } },
    retryHealth: vi.fn(),
    apiClient: createApiClient(),
    tickNowMs: Date.parse('2026-12-03T08:00:00Z'),
    studentCode: '20235768',
    requireStudentCode: vi.fn().mockReturnValue('20235768'),
    requireStudentIdentity: vi.fn().mockReturnValue({ authorized: true, studentCode: '20235768' }),
    staffSession: null,
    loginStaff: vi.fn().mockResolvedValue(true),
    logoutStaff: vi.fn(),
    counters: [],
    countersLoading: false,
    lendingPolicy: {
      allowedDurationsMinutes: [30, 60, 90, 120],
      defaultDurationMinutes: 120,
      maxLoanDurationMinutes: 120,
      extensionWindowMinutes: 5,
      loanReminderMinutes: 5,
    },
    refreshCounters: vi.fn().mockResolvedValue(undefined),
    refreshLendingPolicy: vi.fn().mockResolvedValue(undefined),
    activeDesk: null,
    setActiveDesk: vi.fn(),
    lendingStatus: { activeHold: null, activeLoan: null, history: [] },
    setLendingStatus: vi.fn(),
    refreshStudentState: vi.fn().mockResolvedValue(undefined),
    handleLeaveActiveDesk: vi.fn().mockResolvedValue(undefined),
    isLeavingDesk: false,
    deskMutationSeq: 0,
    lendingMutationSeq: 0,
    applyAiStateChanges: vi.fn(),
    getAiAuthToken: vi.fn().mockReturnValue('jwt-student'),
    refreshAiAuthToken: vi.fn().mockResolvedValue(null),
    preferredCounterId: null,
    setPreferredCounterId: vi.fn(),
    jumpToLending: vi.fn(),
    roomJumpTarget: null,
    jumpToDeskRoom: vi.fn(),
    acknowledgeRoomJump: vi.fn(),
    actionBanner: null,
    setActionBanner: vi.fn(),
    handleApiError: vi.fn().mockReturnValue(null),
    rateLimitRemainingSeconds: 0,
    isLendingSseSuperseded: false,
    reconnectLendingSse: vi.fn(),
    ...overrides,
  };
}

function authenticatedStudentMeResponse(): Response {
  return new Response(
    JSON.stringify({
      authenticated: true,
      canRefresh: true,
      user: {
        id: 10,
        username: '20235768',
        role: 'STUDENT',
        displayName: 'Nguyen Minh Anh',
        studentCode: '20235768',
        counterCode: null,
        mustSetPassword: false,
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function emptyHistoryResponse(): Response {
  return new Response(
    JSON.stringify({
      conversationId: '',
      conversations: [],
      messages: [],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function sseStream(events: readonly string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(enc.encode(ev));
      }
      controller.close();
    },
  });
}

describe('AiAssistantDrawer & safe AiLink routing', () => {
  it('validates safe internal AI links and blocks external/protocol-relative/javascript/dot-traversal URLs', () => {
    expect(isSafeAiLink('/map/D9/D9-306')).toBe(true);
    expect(isSafeAiLink('/map/D9/D9-306?highlight=1')).toBe(true);
    expect(isSafeAiLink('/lending')).toBe(true);
    expect(isSafeAiLink('/staff')).toBe(true);
    expect(isSafeAiLink('/admin/ai')).toBe(true);

    expect(isSafeAiLink('//evil.com/map')).toBe(false);
    expect(isSafeAiLink('///evil.com')).toBe(false);
    expect(isSafeAiLink('https://evil.com/map')).toBe(false);
    expect(isSafeAiLink('javascript:alert(1)')).toBe(false);
    expect(isSafeAiLink('JAVASCRIPT:alert(1)')).toBe(false);
    expect(isSafeAiLink('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeAiLink('/map\\evil')).toBe(false);
    expect(isSafeAiLink('/map/../evil')).toBe(false);
    expect(isSafeAiLink('/map/../../etc/passwd')).toBe(false);
    expect(isSafeAiLink('/map/%2e%2e/evil')).toBe(false);
    expect(isSafeAiLink('/map/%2E%2E/evil')).toBe(false);
    expect(isSafeAiLink('/map/./...')).toBe(false);
    expect(isSafeAiLink('/map/%252e%252e/evil')).toBe(false);
    expect(isSafeAiLink('/map/%2f..%2fevil')).toBe(false);
    expect(isSafeAiLink('/map/%ZZ')).toBe(false);
    expect(isSafeAiLink('/map/\u0000evil')).toBe(false);
    expect(isSafeAiLink('/unknown')).toBe(false);
  });

  it('does not fetch AI endpoints while closed, loads history on open for student, executes Confirm with double-submit guard, and triggers applyAiStateChanges', async () => {
    const fetchCalls: string[] = [];
    let confirmCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      fetchCalls.push(url);

      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            canRefresh: true,
            user: {
              id: 10,
              username: '20235768',
              role: 'STUDENT',
              displayName: 'Nguyen Minh Anh',
              studentCode: '20235768',
              counterCode: null,
              mustSetPassword: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/ai/history')) {
        return new Response(
          JSON.stringify({
            conversationId: '',
            conversations: [],
            messages: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
          context?: { currentRoute?: string; buildingCode?: string; roomCode?: string };
        };
        expect(parsedBody.context).toEqual({
          currentRoute: '/map/D9/D9-306',
          buildingCode: 'D9',
          roomCode: 'D9-306',
        });

        return new Response(
          sseStream([
            'event: meta\ndata: {"conversationId":"conv-s1","role":"ROLE_STUDENT"}\n\n',
            'event: status\ndata: {"step":1,"tool":"prepare_quick_hold","label":"Preparing 100W hold"}\n\n',
            'event: delta\ndata: {"text":"Prepared **D9-T1** hold."}\n\n',
            'event: action\ndata: {"actionId":"act-hold-1","conversationId":"conv-s1","tool":"create_quick_hold","summary":"Hold 100W battery at D9-T1","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"}\n\n',
            'event: done\ndata: {"conversationId":"conv-s1","role":"ROLE_STUDENT","reply":"Prepared **D9-T1** hold.","toolsUsed":["prepare_quick_hold"],"pendingAction":{"actionId":"act-hold-1","conversationId":"conv-s1","tool":"create_quick_hold","summary":"Hold 100W battery at D9-T1","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"},"stateChanged":[],"links":[{"label":"Open D9-306","to":"/map/D9/D9-306"},{"label":"Unsafe","to":"//evil.com"}],"usage":{"provider":"groq","model":"openai/gpt-oss-120b","promptTokens":90,"completionTokens":30,"totalTokens":120,"latencyMs":180}}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      if (url.endsWith('/api/v1/ai/actions/confirm')) {
        confirmCalls += 1;
        return new Response(
          JSON.stringify({
            executed: true,
            tool: 'create_quick_hold',
            result: { holdId: 99, pickupCode: 'PL-0099' },
            message: 'Hold PL-0099 created at D9-T1.',
            stateChanged: ['lending'],
            links: [{ label: 'View Lending', to: '/lending' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const applyAiStateChanges = vi.fn();
    const workspace = makeWorkspaceStub({ applyAiStateChanges });

    const { rerender } = render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen={false}
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{
                    currentRoute: '/map/D9/D9-306',
                    buildingCode: 'D9',
                    roomCode: 'D9-306',
                  }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await waitFor(() => {
      expect(fetchCalls.some((u) => u.endsWith('/api/v1/auth/session'))).toBe(true);
    });
    expect(fetchCalls.some((u) => u.includes('/api/v1/ai/'))).toBe(false);

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{
                    currentRoute: '/map/D9/D9-306',
                    buildingCode: 'D9',
                    roomCode: 'D9-306',
                  }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(await screen.findByText('Student')).toBeTruthy();
    await waitFor(() => {
      expect(fetchCalls.some((u) => u.includes('/api/v1/ai/history'))).toBe(true);
    });

    const input = screen.getByLabelText('Ask HustPower AI Assistant');
    fireEvent.change(input, { target: { value: 'Hold a 100W battery at D9-T1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Hold 100W battery at D9-T1')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open D9-306' }).getAttribute('href')).toBe(
      '/map/D9/D9-306',
    );
    expect(screen.queryByRole('link', { name: 'Unsafe' })).toBeNull();

    const drawerEl = screen.getByRole('dialog');
    expect(drawerEl.querySelector('.pl-ws-meta-line')).toBeNull();
    expect(drawerEl.textContent).not.toMatch(/groq|openai\/gpt-oss-120b|120\s*token|180\s*ms/i);

    const confirmBtn = screen.getByRole('button', { name: 'Confirm & Execute' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(await screen.findByText('Hold PL-0099 created at D9-T1.')).toBeTruthy();
    expect(confirmCalls).toBe(1);
    expect(applyAiStateChanges).toHaveBeenCalledWith(['lending']);
    expect(screen.getByRole('link', { name: 'View Lending' }).getAttribute('href')).toBe(
      '/lending',
    );
    expect(drawerEl.querySelector('.pl-ws-meta-line')).toBeNull();
    expect(drawerEl.textContent).not.toMatch(/groq|openai\/gpt-oss-120b|120\s*token|180\s*ms/i);
  });

  it('shows localized FORBIDDEN_GUEST_CHAT banner and sign-in CTA without raw HTML injection', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        return new Response(
          JSON.stringify({
            status: 403,
            code: 'FORBIDDEN_GUEST_CHAT',
            detail: 'Guest chat disabled',
          }),
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(await screen.findByText('Student')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ask HustPower AI Assistant'), {
      target: { value: '<img src=x onerror=alert(1)>' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText('Guest AI chat is currently disabled. Please sign in to continue.'),
    ).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Sign in now' })[0]?.getAttribute('href')).toBe(
      '/login',
    );
  });

  it('removes empty orphan assistant bubble and shows UNEXPECTED_RESPONSE when 200 SSE stream ends empty without done', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        return new Response(sseStream([]), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(await screen.findByText('Student')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ask HustPower AI Assistant'), {
      target: { value: 'Check empty stream' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText('Server returned an unexpected response format.'),
    ).toBeTruthy();
    expect(document.querySelectorAll('article.pl-ai-msg.is-assistant')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('preserves partial delta text and shows UNEXPECTED_RESPONSE if SSE stream terminates without done', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        return new Response(
          sseStream(['event: delta\ndata: {"text":"Partial D9 status"}\n\n']),
          {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(await screen.findByText('Student')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ask HustPower AI Assistant'), {
      target: { value: 'Partial check' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Partial D9 status')).toBeTruthy();
    expect(
      await screen.findByText('Server returned an unexpected response format.'),
    ).toBeTruthy();
    expect(document.querySelectorAll('article.pl-ai-msg.is-assistant')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('aborts in-flight loadHistory when user starts a new conversation', async () => {
    let historySignalAborted = false;
    let initialHistoryLoaded = false;
    let resolveDelayedHistory: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('conversationId=conv-old')) {
        init?.signal?.addEventListener('abort', () => {
          historySignalAborted = true;
        });
        return new Promise<Response>((resolve) => {
          resolveDelayedHistory = resolve;
        });
      }
      if (url.includes('/api/v1/ai/history')) {
        initialHistoryLoaded = true;
        return new Response(
          JSON.stringify({
            conversationId: '',
            conversations: [{ conversationId: 'conv-old', title: 'Old D9 chat' }],
            messages: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(await screen.findByText('Student')).toBeTruthy();
    await waitFor(() => {
      expect(initialHistoryLoaded).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByText('Loading conversation history...')).toBeNull();
    });

    const historyToggleBtn = await screen.findByRole('button', {
      name: 'Conversation history',
    });
    fireEvent.click(historyToggleBtn);
    const oldChatMenuItem = await screen.findByRole('menuitem', { name: 'Old D9 chat' });
    fireEvent.click(oldChatMenuItem);

    await waitFor(() => {
      expect(resolveDelayedHistory).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(historySignalAborted).toBe(true);

    resolveDelayedHistory!(
      new Response(
        JSON.stringify({
          conversationId: 'conv-old',
          conversations: [{ conversationId: 'conv-old', title: 'Old D9 chat' }],
          messages: [{ id: 1, role: 'assistant', content: 'Stale history message' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.queryByText('Loading conversation history...')).toBeNull();
    });
    expect(screen.queryByText('Stale history message')).toBeNull();
  });

  it('renders as non-modal bottom-right floating popup without dark backdrop, handles Escape + focus restore, outside pointerdown, and streaming state callback', async () => {
    const onClose = vi.fn();
    const onStreamingChange = vi.fn();
    const triggerRef = createRef<HTMLButtonElement>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        return new Response(
          sseStream([
            'event: meta\ndata: {"conversationId":"conv-p1","role":"ROLE_STUDENT"}\n\n',
            'event: done\ndata: {"conversationId":"conv-p1","role":"ROLE_STUDENT","reply":"D9-306 has 4 free ports.","toolsUsed":[],"pendingAction":null,"stateChanged":[],"links":[],"usage":null}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    const { rerender } = render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                    Robot Trigger
                  </button>
                  <button type="button">Outside Map Control</button>
                  <AiAssistantDrawer
                    isOpen
                    onClose={onClose}
                    triggerRef={triggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                    hasMobileNav
                    onStreamingChange={onStreamingChange}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    const dialog = await screen.findByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('false');
    expect(dialog.classList.contains('pl-ai-drawer')).toBe(true);
    expect(dialog.classList.contains('has-mobile-nav')).toBe(true);
    expect(document.querySelector('.pl-ai-backdrop')).toBeNull();
    expect(document.querySelector('.pl-ai-backdrop-dismiss')).toBeNull();

    const sendBtn = screen.getByRole('button', { name: 'Send' });
    expect(sendBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(sendBtn.querySelector('.pl-btn-label-desktop')?.textContent).toBe('Send');

    // Trigger streaming and verify onStreamingChange(true) -> (false)
    fireEvent.change(screen.getByLabelText('Ask HustPower AI Assistant'), {
      target: { value: 'D9 outlets' },
    });
    fireEvent.click(sendBtn);
    expect(await screen.findByText('D9-306 has 4 free ports.')).toBeTruthy();
    expect(onStreamingChange).toHaveBeenCalledWith(true);
    await waitFor(() => {
      expect(onStreamingChange).toHaveBeenLastCalledWith(false);
    });

    // Pointerdown inside dialog or on [data-pl-ai-trigger] must NOT trigger onClose
    fireEvent.pointerDown(dialog);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Robot Trigger' }));
    expect(onClose).not.toHaveBeenCalled();

    // Pointerdown outside dialog must trigger onClose without forcing focus back to triggerRef
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside Map Control' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                    Robot Trigger
                  </button>
                  <button type="button">Outside Map Control</button>
                  <AiAssistantDrawer
                    isOpen={false}
                    onClose={onClose}
                    triggerRef={triggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                    hasMobileNav
                    onStreamingChange={onStreamingChange}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(document.activeElement).not.toBe(triggerRef.current);

    // Reopen and close via Escape: focus must restore to triggerRef
    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                    Robot Trigger
                  </button>
                  <button type="button">Outside Map Control</button>
                  <AiAssistantDrawer
                    isOpen
                    onClose={onClose}
                    triggerRef={triggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                    hasMobileNav
                    onStreamingChange={onStreamingChange}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                    Robot Trigger
                  </button>
                  <button type="button">Outside Map Control</button>
                  <AiAssistantDrawer
                    isOpen={false}
                    onClose={onClose}
                    triggerRef={triggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                    hasMobileNav
                    onStreamingChange={onStreamingChange}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('yields Escape and avoids stealing focus when an aria-modal="true" dialog is open', async () => {
    const onClose = vi.fn();
    const triggerRef = createRef<HTMLButtonElement>();
    const modalBtnRef = createRef<HTMLButtonElement>();
    const outerEscapeSpy = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    window.addEventListener('keydown', outerEscapeSpy);

    try {
      const { rerender } = render(
        <ClockProvider>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <AuthProvider>
                <MotionShell>
                  <div>
                    <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                      Robot Trigger
                    </button>
                    <div role="dialog" aria-modal="true">
                      <button ref={modalBtnRef} type="button">
                        Modal Action
                      </button>
                    </div>
                    <AiAssistantDrawer
                      isOpen
                      onClose={onClose}
                      triggerRef={triggerRef}
                      workspace={workspace}
                      uiContext={{ currentRoute: '/map' }}
                    />
                  </div>
                </MotionShell>
              </AuthProvider>
            </RouterProvider>
          </I18nProvider>
        </ClockProvider>,
      );

      await screen.findByText('Student');
      modalBtnRef.current?.focus();
      expect(document.activeElement).toBe(modalBtnRef.current);

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
      expect(outerEscapeSpy).toHaveBeenCalledTimes(1);

      rerender(
        <ClockProvider>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <AuthProvider>
                <MotionShell>
                  <div>
                    <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                      Robot Trigger
                    </button>
                    <div role="dialog" aria-modal="true">
                      <button ref={modalBtnRef} type="button">
                        Modal Action
                      </button>
                    </div>
                    <AiAssistantDrawer
                      isOpen={false}
                      onClose={onClose}
                      triggerRef={triggerRef}
                      workspace={workspace}
                      uiContext={{ currentRoute: '/map' }}
                    />
                  </div>
                </MotionShell>
              </AuthProvider>
            </RouterProvider>
          </I18nProvider>
        </ClockProvider>,
      );
      expect(document.activeElement).toBe(modalBtnRef.current);
      expect(document.activeElement).not.toBe(triggerRef.current);
    } finally {
      window.removeEventListener('keydown', outerEscapeSpy);
    }
  });

  it('restores focus to fallbackTriggerRef when triggerRef is disconnected or hidden with display: none', async () => {
    const onClose = vi.fn();
    const primaryTriggerRef = createRef<HTMLButtonElement>();
    const fallbackTriggerRef = createRef<HTMLButtonElement>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    const { rerender } = render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button
                    ref={primaryTriggerRef}
                    type="button"
                    data-pl-ai-trigger="true"
                    style={{ display: 'none' }}
                  >
                    Hidden Header Trigger
                  </button>
                  <button ref={fallbackTriggerRef} type="button" data-pl-ai-trigger="true">
                    Fallback Robot Trigger
                  </button>
                  <AiAssistantDrawer
                    isOpen
                    onClose={onClose}
                    triggerRef={primaryTriggerRef}
                    fallbackTriggerRef={fallbackTriggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await screen.findByText('Student');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button
                    ref={primaryTriggerRef}
                    type="button"
                    data-pl-ai-trigger="true"
                    style={{ display: 'none' }}
                  >
                    Hidden Header Trigger
                  </button>
                  <button ref={fallbackTriggerRef} type="button" data-pl-ai-trigger="true">
                    Fallback Robot Trigger
                  </button>
                  <AiAssistantDrawer
                    isOpen={false}
                    onClose={onClose}
                    triggerRef={primaryTriggerRef}
                    fallbackTriggerRef={fallbackTriggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(document.activeElement).toBe(fallbackTriggerRef.current);

    // Also verify disconnected primary trigger falls back cleanly when unmounted.
    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={fallbackTriggerRef} type="button" data-pl-ai-trigger="true">
                    Fallback Robot Trigger
                  </button>
                  <AiAssistantDrawer
                    isOpen
                    onClose={onClose}
                    triggerRef={primaryTriggerRef}
                    fallbackTriggerRef={fallbackTriggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(primaryTriggerRef.current).toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={fallbackTriggerRef} type="button" data-pl-ai-trigger="true">
                    Fallback Robot Trigger
                  </button>
                  <AiAssistantDrawer
                    isOpen={false}
                    onClose={onClose}
                    triggerRef={primaryTriggerRef}
                    fallbackTriggerRef={fallbackTriggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                  />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );
    expect(document.activeElement).toBe(fallbackTriggerRef.current);
  });

  it('PROBE-8 & U8: non-blocking BrandIntroSplash never steals focus or blocks Escape on AiAssistantDrawer', async () => {
    window.sessionStorage.clear();
    const onClose = vi.fn();
    const triggerRef = createRef<HTMLButtonElement>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <div>
                  <button ref={triggerRef} type="button" data-pl-ai-trigger="true">
                    Robot Trigger
                  </button>
                  <AiAssistantDrawer
                    isOpen
                    onClose={onClose}
                    triggerRef={triggerRef}
                    workspace={workspace}
                    uiContext={{ currentRoute: '/map' }}
                  />
                  <BrandIntroSplash />
                </div>
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await screen.findByText('Student');
    const splashOverlay = document.body.querySelector('.pl-splash-overlay') as HTMLElement | null;
    expect(splashOverlay).not.toBeNull();
    expect(splashOverlay?.getAttribute('aria-hidden')).toBe('true');
    expect(splashOverlay?.style.pointerEvents).toBe('none');
    expect(document.body.querySelector('.pl-splash-skip-btn')).toBeNull();

    const aiInput = screen.getByLabelText('Ask HustPower AI Assistant');
    expect(document.activeElement).toBe(aiInput);

    // Non-blocking splash does not intercept Escape; first Escape closes AiAssistantDrawer immediately.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(SPLASH_STORAGE_KEY)).toBeNull();
  });

  it('renders sleek single-row header, personalized greeting + quick-action chip, Grammarly-disabled pill composer, and closes history popover on first Escape', async () => {
    const onClose = vi.fn();
    let sentMessage = '';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return new Response(
          JSON.stringify({
            conversationId: '',
            conversations: [{ conversationId: 'conv-1', title: 'D9 outlets summary' }],
            messages: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { message?: string };
        sentMessage = parsed.message ?? '';
        return new Response(
          sseStream([
            'event: meta\ndata: {"conversationId":"conv-new","role":"ROLE_STUDENT"}\n\n',
            'event: done\ndata: {"conversationId":"conv-new","role":"ROLE_STUDENT","reply":"Checked D9.","toolsUsed":[],"pendingAction":null,"stateChanged":[],"links":[],"usage":null}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={onClose}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(
      await screen.findByText('Hi Nguyen Minh Anh! Need a free outlet or a 100W power bank?'),
    ).toBeTruthy();

    // Compact single-row header with zero bloat chrome.
    expect(document.querySelector('.pl-ai-drawer-subtitle')).toBeNull();
    expect(document.querySelector('.pl-ai-toolbar')).toBeNull();
    expect(document.querySelector('.pl-ai-guest-hint')).toBeNull();
    expect(document.querySelector('.pl-ai-header-avatar .pl-ai-robot-svg')).not.toBeNull();

    // Pill composer attributes & keyboard guards (Shift+Enter & IME composing do not submit).
    const textarea = screen.getByLabelText('Ask HustPower AI Assistant') as HTMLTextAreaElement;
    expect(textarea.getAttribute('rows')).toBe('1');
    expect(textarea.getAttribute('spellcheck')).toBe('false');
    expect(textarea.getAttribute('autocomplete')).toBe('off');
    expect(textarea.getAttribute('data-gramm')).toBe('false');
    expect(textarea.getAttribute('data-gramm_editor')).toBe('false');
    expect(textarea.getAttribute('data-enable-grammarly')).toBe('false');

    fireEvent.change(textarea, { target: { value: 'Line 1' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(sentMessage).toBe('');

    const composingEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(composingEvent, 'isComposing', { value: true });
    textarea.dispatchEvent(composingEvent);
    expect(sentMessage).toBe('');

    // History popover opens and first Escape closes only the popover, returning focus to historyBtn.
    const historyBtn = screen.getByRole('button', { name: 'Conversation history' });
    fireEvent.click(historyBtn);
    expect(await screen.findByRole('menu', { name: 'Conversation history' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Conversation history' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(historyBtn);

    // Click a quick-action chip -> sends prompt cleanly.
    const chips = document.querySelectorAll('.pl-ai-suggestion-btn');
    expect(chips).toHaveLength(3);
    fireEvent.click(chips[0]!);
    await waitFor(() => {
      expect(sentMessage).toContain('D9');
    });
    expect(await screen.findByText('Checked D9.')).toBeTruthy();

    // Verify CSS scoping rule for .pl-ai-robot-svg in aiAssistant.css.
    const aiCss = fs
      .readFileSync(path.resolve(process.cwd(), 'src/features/ai-assistant/aiAssistant.css'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(aiCss).not.toMatch(/(?:^|\n)\.pl-ai-robot-svg\s*\{/);
    expect(aiCss).toContain('.pl-ai-robot-motion .pl-ai-robot-svg');
    expect(aiCss).toContain('.pl-ai-header-avatar .pl-ai-robot-svg');
  });

  it('F4 Medium: old aborted stream finally does not reset isSending of a newly started stream', async () => {
    const onClose = vi.fn();
    const streamControl: {
      rejectA: ((reason?: unknown) => void) | null;
      resolveB: ((value: Response) => void) | null;
    } = { rejectA: null, resolveB: null };
    let chatCallIndex = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(authenticatedStudentMeResponse());
      }
      if (url.includes('/api/v1/ai/history')) {
        return Promise.resolve(emptyHistoryResponse());
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        chatCallIndex += 1;
        if (chatCallIndex === 1) {
          return new Promise<Response>((_resolve, reject) => {
            streamControl.rejectA = reject;
          });
        }
        return new Promise<Response>((resolve) => {
          streamControl.resolveB = resolve;
        });
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });

    const workspace = makeWorkspaceStub();
    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={onClose}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await screen.findByText('Student');
    const textarea = screen.getByLabelText('Ask HustPower AI Assistant') as HTMLTextAreaElement;

    // Start stream A
    fireEvent.change(textarea, { target: { value: 'Prompt A' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();

    // Stop stream A before its promise settles
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();

    // Immediately start stream B
    fireEvent.change(textarea, { target: { value: 'Prompt B' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();

    // Now settle stream A with AbortError -> must NOT clear stream B's active Stop button
    streamControl.rejectA?.(new DOMException('Aborted', 'AbortError'));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();

    // Now resolve stream B cleanly -> Stop disappears and response B renders
    streamControl.resolveB?.(
      new Response(
        sseStream([
          'event: meta\ndata: {"conversationId":"conv-b","role":"ROLE_STUDENT"}\n\n',
          'event: done\ndata: {"conversationId":"conv-b","role":"ROLE_STUDENT","reply":"Answer B ready.","toolsUsed":[],"pendingAction":null,"stateChanged":[],"links":[],"usage":null}\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    expect(await screen.findByText('Answer B ready.')).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    });
  });

  it('R13 fail-first (C7): renders error banner after failed message turn with Retry button that does not duplicate user bubble', async () => {
    const onClose = vi.fn();
    let chatAttempts = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        chatAttempts += 1;
        if (chatAttempts === 1) {
          return new Response(
            JSON.stringify({ code: 'AI_UPSTREAM_UNAVAILABLE', detail: 'Temporary upstream outage' }),
            { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        return new Response(
          sseStream([
            'event: meta\ndata: {"conversationId":"conv-retry","role":"ROLE_STUDENT"}\n\n',
            'event: done\ndata: {"conversationId":"conv-retry","role":"ROLE_STUDENT","reply":"Retry succeeded cleanly.","toolsUsed":[],"pendingAction":null,"stateChanged":[],"links":[],"usage":null}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={onClose}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await screen.findByText('Student');
    const textarea = screen.getByLabelText('Ask HustPower AI Assistant') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Where is D9-T1?' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });

    const errorAlert = await screen.findByRole('alert');
    const userBubbles = document.querySelectorAll('.pl-ai-msg.is-user');
    expect(userBubbles).toHaveLength(1);
    const lastUserBubble = userBubbles[userBubbles.length - 1]!;
    // Error alert must follow the failed user bubble in DOM order.
    expect(
      Boolean(lastUserBubble.compareDocumentPosition(errorAlert) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    const retryBtn = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retryBtn);

    expect(await screen.findByText('Retry succeeded cleanly.')).toBeTruthy();
    expect(document.querySelectorAll('.pl-ai-msg.is-user')).toHaveLength(1);
    expect(chatAttempts).toBe(2);
  });

  it('Item 1: refreshes once on streamAiChat 401, retries stream cleanly, keeps user signed in on post-refresh 401, and logs out once when refresh fails', async () => {
    const onClose = vi.fn();
    let currentToken = 'expired-student-jwt';
    let refreshCallCount = 0;
    let refreshShouldFail = false;
    let chatShouldAlways401 = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCallCount += 1;
        if (refreshShouldFail) {
          return new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
            status: 401,
            headers: { 'Content-Type': 'application/problem+json' },
          });
        }
        currentToken = 'fresh-student-jwt';
        return new Response(
          JSON.stringify({
            token: currentToken,
            expiresAt: '2026-12-06T00:00:00Z',
            user: {
              id: 10,
              username: '20235768',
              role: 'STUDENT',
              displayName: 'Nguyen Minh Anh',
              studentCode: '20235768',
              counterCode: null,
              mustSetPassword: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        const authHeader = new Headers(init?.headers).get('Authorization');
        if (chatShouldAlways401 || authHeader !== 'Bearer fresh-student-jwt') {
          return new Response(
            JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'AI HMAC mismatch' }),
            { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        return new Response(
          sseStream([
            'event: meta\ndata: {"conversationId":"conv-ok","role":"ROLE_STUDENT"}\n\n',
            'event: done\ndata: {"conversationId":"conv-ok","role":"ROLE_STUDENT","reply":"D9-T1 has 6 batteries.","toolsUsed":[],"pendingAction":null,"stateChanged":[],"links":[],"usage":null}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const refreshAiAuthToken = vi.fn(async () => {
      refreshCallCount += 1;
      if (refreshShouldFail) {
        return null;
      }
      currentToken = 'fresh-student-jwt';
      return currentToken;
    });
    const workspace = makeWorkspaceStub({
      getAiAuthToken: () => currentToken,
      refreshAiAuthToken,
    });

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={onClose}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await screen.findByText('Student');
    const textarea = screen.getByLabelText('Ask HustPower AI Assistant') as HTMLTextAreaElement;

    // 1. Expired token -> streamAiChat refreshes once and retries cleanly
    fireEvent.change(textarea, { target: { value: 'Where is D9-T1?' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(await screen.findByText('D9-T1 has 6 batteries.')).toBeTruthy();
    expect(refreshCallCount).toBe(1);
    expect(screen.queryByRole('alert')).toBeNull();

    // 2. Retry still returns 401 after refresh succeeds -> shows HUST_POWER_AUTH_SECRET, keeps student signed in
    chatShouldAlways401 = true;
    fireEvent.change(textarea, { target: { value: 'Secret mismatch test' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    const mismatchAlert = await screen.findByRole('alert');
    expect(mismatchAlert.textContent).toContain('HUST_POWER_AUTH_SECRET');
    expect(screen.getByText('Student')).toBeTruthy();
    expect(refreshCallCount).toBe(2);

    // 3. Refresh fails -> logs out cleanly via AuthProvider (Student -> Guest), NEVER shows HUST_POWER_AUTH_SECRET
    refreshShouldFail = true;
    fireEvent.change(textarea, { target: { value: 'Expired session test' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.queryByText('Student')).toBeNull();
      expect(screen.getByText('Guest')).toBeTruthy();
    });
    expect(screen.queryByText(/HUST_POWER_AUTH_SECRET/)).toBeNull();
  });

  it('Item 1: getAiHistory and confirmAiAction route 401/503 through resolveAiRequestError with single-flight refresh', async () => {
    let staffToken = 'expired-staff-jwt';
    let refreshCalls = 0;
    const onUnauthorized = vi.fn();

    const apiClient = createApiClient({
      getAuthToken: () => staffToken,
      getStaffToken: () => staffToken,
      refreshAuth: async () => {
        refreshCalls += 1;
        staffToken = 'fresh-staff-jwt';
        return staffToken;
      },
      onUnauthorized,
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        const authHeader = new Headers(init?.headers).get('Authorization');

        if (url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 3,
                username: 'staff_d9',
                role: 'STAFF',
                displayName: 'Staff D9',
                studentCode: null,
                counterCode: 'D9-T1',
                mustSetPassword: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/api/v1/ai/history')) {
          if (authHeader !== 'Bearer fresh-staff-jwt') {
            return new Response(JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF' }), {
              status: 401,
              headers: { 'Content-Type': 'application/problem+json' },
            });
          }
          return new Response(
            JSON.stringify({
              conversationId: '',
              conversations: [{ conversationId: 'conv-staff-1', title: 'Counter D9-T1' }],
              messages: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/ai/chat')) {
          return new Response(
            sseStream([
              'event: meta\ndata: {"conversationId":"conv-staff-1","role":"ROLE_STAFF"}\n\n',
              'event: action\ndata: {"actionId":"act-staff-1","conversationId":"conv-staff-1","tool":"restock_counter","summary":"Restock D9-T1","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"}\n\n',
              'event: done\ndata: {"conversationId":"conv-staff-1","role":"ROLE_STAFF","reply":"Confirm restock?","toolsUsed":[],"pendingAction":{"actionId":"act-staff-1","conversationId":"conv-staff-1","tool":"restock_counter","summary":"Restock D9-T1","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"},"stateChanged":[],"links":[],"usage":null}\n\n',
            ]),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        if (url.endsWith('/api/v1/ai/actions/confirm')) {
          return new Response(
            JSON.stringify({
              status: 503,
              code: 'SERVICE_UNAVAILABLE',
              detail: 'HUST_POWER_AUTH_SECRET is missing',
            }),
            { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            canRefresh: true,
            user: {
              id: 3,
              username: 'staff_d9',
              role: 'STAFF',
              displayName: 'Staff D9',
              studentCode: null,
              counterCode: 'D9-T1',
              mustSetPassword: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        return new Response(
          sseStream([
            'event: meta\ndata: {"conversationId":"conv-staff-1","role":"ROLE_STAFF"}\n\n',
            'event: action\ndata: {"actionId":"act-staff-1","conversationId":"conv-staff-1","tool":"restock_counter","summary":"Restock D9-T1","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"}\n\n',
            'event: done\ndata: {"conversationId":"conv-staff-1","role":"ROLE_STAFF","reply":"Confirm restock?","toolsUsed":[],"pendingAction":{"actionId":"act-staff-1","conversationId":"conv-staff-1","tool":"restock_counter","summary":"Restock D9-T1","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"},"stateChanged":[],"links":[],"usage":null}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub({
      apiClient,
      getAiAuthToken: () => staffToken,
      refreshAiAuthToken: async () => {
        refreshCalls += 1;
        staffToken = 'fresh-staff-jwt';
        return staffToken;
      },
    });

    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={vi.fn()}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/staff' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    expect(await screen.findByText('Staff')).toBeTruthy();
    expect(refreshCalls).toBe(1);
    expect(onUnauthorized).not.toHaveBeenCalled();

    const textarea = screen.getByLabelText('Ask HustPower AI Assistant') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Restock D9-T1' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });

    const confirmBtn = await screen.findByRole('button', { name: 'Confirm & Execute' });
    fireEvent.click(confirmBtn);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('HUST_POWER_AUTH_SECRET');
    expect(screen.getByText('Staff')).toBeTruthy();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('R14 Gate 2 (C1): surfaces HUST_POWER_AUTH_SECRET diagnostic and keeps user signed in on 503 SERVICE_UNAVAILABLE', async () => {
    const onClose = vi.fn();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
        return authenticatedStudentMeResponse();
      }
      if (url.includes('/api/v1/ai/history')) {
        return emptyHistoryResponse();
      }
      if (url.endsWith('/api/v1/ai/chat')) {
        return new Response(
          JSON.stringify({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            detail: 'HUST_POWER_AUTH_SECRET environment variable is empty',
          }),
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const workspace = makeWorkspaceStub();
    render(
      <ClockProvider>
        <I18nProvider initialLanguage="en">
          <RouterProvider>
            <AuthProvider>
              <MotionShell>
                <AiAssistantDrawer
                  isOpen
                  onClose={onClose}
                  workspace={workspace}
                  uiContext={{ currentRoute: '/map' }}
                />
              </MotionShell>
            </AuthProvider>
          </RouterProvider>
        </I18nProvider>
      </ClockProvider>,
    );

    await screen.findByText('Student');
    const textarea = screen.getByLabelText('Ask HustPower AI Assistant') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Where is D9-T1?' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });

    const errorAlert = await screen.findByRole('alert');
    expect(errorAlert.textContent).toContain('HUST_POWER_AUTH_SECRET');
    expect(errorAlert.textContent).not.toMatch(/database probe/i);
    expect(screen.getByText('Student')).toBeTruthy();
  });

  it.each([
    {
      role: 'STUDENT' as const,
      aiRole: 'ROLE_STUDENT' as const,
      badge: 'Student',
      username: '20235768',
      studentCode: '20235768',
      counterCode: null,
      route: '/map',
    },
    {
      role: 'STAFF' as const,
      aiRole: 'ROLE_STAFF' as const,
      badge: 'Staff',
      username: 'staff_d9',
      studentCode: null,
      counterCode: 'D9-T1',
      route: '/staff',
    },
    {
      role: 'ADMIN' as const,
      aiRole: 'ROLE_ADMIN' as const,
      badge: 'Admin',
      username: 'admin_hust',
      studentCode: null,
      counterCode: null,
      route: '/admin',
    },
  ])(
    'never renders technical usage meta lines in restored history, new replies, retried replies, or tool confirmation bubbles for $role',
    async ({ role, aiRole, badge, username, studentCode, counterCode, route }) => {
      let chatCalls = 0;

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof Request
              ? input.url
              : String(input);

        if (url.endsWith('/api/v1/auth/session') || url.endsWith('/api/v1/auth/me')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              canRefresh: true,
              user: {
                id: 42,
                username,
                role,
                displayName: `Test ${badge}`,
                studentCode,
                counterCode,
                mustSetPassword: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url.includes('/api/v1/ai/history') && url.includes('conversationId=conv-hist-1')) {
          return new Response(
            JSON.stringify({
              conversationId: 'conv-hist-1',
              conversations: [{ conversationId: 'conv-hist-1', title: 'Restored D9 check' }],
              messages: [
                {
                  id: 1,
                  role: 'user',
                  content: 'Check D9-306 history',
                  createdAt: '2026-12-06T03:00:00Z',
                },
                {
                  id: 2,
                  role: 'assistant',
                  content: 'History reply: D9-306 has 4 free ports.',
                  createdAt: '2026-12-06T03:00:02Z',
                  toolsUsed: ['lookup_rooms'],
                  links: [{ label: 'Open D9-306', to: '/map/D9/D9-306' }],
                  provider: 'groq',
                  model: 'openai/gpt-oss-120b',
                  promptTokens: 90,
                  completionTokens: 30,
                  latencyMs: 180,
                },
                {
                  id: 3,
                  role: 'tool',
                  content: 'History tool: D9-T1 confirmed.',
                  createdAt: '2026-12-06T03:00:05Z',
                  toolsUsed: ['create_quick_hold'],
                  provider: 'groq',
                  model: 'openai/gpt-oss-120b',
                  promptTokens: 40,
                  completionTokens: 20,
                  latencyMs: 95,
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url.includes('/api/v1/ai/history')) {
          return new Response(
            JSON.stringify({
              conversationId: '',
              conversations: [{ conversationId: 'conv-hist-1', title: 'Restored D9 check' }],
              messages: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url.endsWith('/api/v1/ai/chat')) {
          chatCalls += 1;
          if (chatCalls === 1) {
            return new Response(
              JSON.stringify({ code: 'AI_UPSTREAM_UNAVAILABLE', detail: 'Temporary outage' }),
              { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
            );
          }
          return new Response(
            sseStream([
              `event: meta\ndata: {"conversationId":"conv-live-1","role":"${aiRole}"}\n\n`,
              'event: delta\ndata: {"text":"Retried live reply ready."}\n\n',
              `event: action\ndata: {"actionId":"act-role-${role}","conversationId":"conv-live-1","tool":"create_quick_hold","summary":"Execute action for ${role}","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"}\n\n`,
              `event: done\ndata: {"conversationId":"conv-live-1","role":"${aiRole}","reply":"Retried live reply ready.","toolsUsed":["prepare_quick_hold"],"pendingAction":{"actionId":"act-role-${role}","conversationId":"conv-live-1","tool":"create_quick_hold","summary":"Execute action for ${role}","params":{"counterId":1},"requiresConfirm":true,"status":"PENDING"},"stateChanged":[],"links":[],"usage":{"provider":"groq","model":"openai/gpt-oss-120b","promptTokens":90,"completionTokens":30,"totalTokens":120,"latencyMs":180}}\n\n`,
            ]),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }

        if (url.endsWith('/api/v1/ai/actions/confirm')) {
          return new Response(
            JSON.stringify({
              executed: true,
              tool: 'create_quick_hold',
              result: { holdId: 101 },
              message: `Tool bubble confirmed for ${role}.`,
              stateChanged: ['lending'],
              links: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({}), { status: 200 });
      });

      const workspace = makeWorkspaceStub({ studentCode: studentCode ?? undefined });

      render(
        <ClockProvider>
          <I18nProvider initialLanguage="en">
            <RouterProvider>
              <AuthProvider>
                <MotionShell>
                  <AiAssistantDrawer
                    isOpen
                    onClose={vi.fn()}
                    workspace={workspace}
                    uiContext={{ currentRoute: route }}
                  />
                </MotionShell>
              </AuthProvider>
            </RouterProvider>
          </I18nProvider>
        </ClockProvider>,
      );

      expect(await screen.findByText(badge)).toBeTruthy();

      const assertNoUsageMetaInDrawer = () => {
        const dialog = screen.getByRole('dialog');
        expect(dialog.querySelector('.pl-ws-meta-line')).toBeNull();
        expect(dialog.textContent).not.toMatch(
          /groq|openai\/gpt-oss-120b|120\s*token|180\s*ms|60\s*token|95\s*ms/i,
        );
      };

      // 1. Restored conversation history carrying provider/model/tokens/latency
      const historyBtn = screen.getByRole('button', { name: 'Conversation history' });
      fireEvent.click(historyBtn);
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Restored D9 check' }));

      expect(await screen.findByText('History reply: D9-306 has 4 free ports.')).toBeTruthy();
      expect(await screen.findByText('History tool: D9-T1 confirmed.')).toBeTruthy();
      assertNoUsageMetaInDrawer();

      // 2. Prompt fails once -> Retry succeeds with usage payload -> Tool confirmation bubble
      const textarea = screen.getByLabelText('Ask HustPower AI Assistant');
      fireEvent.change(textarea, { target: { value: `Check status for ${role}` } });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));

      const retryBtn = await screen.findByRole('button', { name: 'Retry' });
      fireEvent.click(retryBtn);

      expect(await screen.findByText('Retried live reply ready.')).toBeTruthy();
      assertNoUsageMetaInDrawer();

      fireEvent.click(screen.getByRole('button', { name: 'Confirm & Execute' }));
      expect(await screen.findByText(`Tool bubble confirmed for ${role}.`)).toBeTruthy();
      assertNoUsageMetaInDrawer();
    },
  );
});
