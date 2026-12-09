import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../api';
import type {
  AiAdminConfig,
  AiRouterStatusResponse,
  AiUsageAnalyticsResponse,
} from '../../api/types';
import { I18nProvider, useI18n } from '../../i18n';
import { RouterProvider } from '../../router';
import { AdminAiPage } from './AdminAiPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_CONFIG: AiAdminConfig = {
  guestChatEnabled: true,
  studentAutoToolsEnabled: true,
  rtkCompressionEnabled: true,
  rateLimitRpmAnonymous: 15,
  rateLimitRpmStudent: 40,
  rateLimitRpmStaff: 80,
  customSystemNotes: 'Prioritize D9-T1 battery counter.',
  primaryProvider: 'groq',
  groqModel: 'openai/gpt-oss-120b',
  groqFallbackModel: 'qwen/qwen3.8-27b',
  openrouterModel: 'nvidia/nemotron-3-ultra-550b-a55b:free',
  openrouterFallbackModel: 'nvidia/nemotron-3-super-120b-a12b:free',
  orcarouterModel: 'deepseek/deepseek-v4-flash-free',
  orcarouterFallbackModel: 'tencent/hy4-preview-free',
  temperature: 0.25,
  maxTokens: 1200,
  maxToolSteps: 6,
  reasoningEffort: 'medium',
  updatedBy: 'admin_hust',
  updatedAt: '2026-12-03T08:15:00Z',
};

const SAMPLE_ROUTER_STATUS: AiRouterStatusResponse = {
  primaryProvider: 'groq',
  status: 'online',
  totalRouted: 42,
  totalFailovers: 1,
  rtkCompression: {
    enabled: true,
    totalCompressions: 18,
    totalCharsSaved: 9600,
    estimatedTokensSaved: 2400,
  },
  providers: {
    groq: {
      vendor: 'groq',
      model: 'openai/gpt-oss-120b',
      configuredKeys: 3,
      healthyKeys: 2,
      cooldownKeys: 1,
      deadKeys: 0,
      totalRequests: 38,
      successfulRequests: 37,
    },
    orcarouter: {
      vendor: 'orcarouter',
      model: 'deepseek/deepseek-v4-flash-free',
      configuredKeys: 5,
      healthyKeys: 1,
      cooldownKeys: 4,
      deadKeys: 0,
      totalRequests: 6,
      successfulRequests: 5,
    },
  },
  keys: [
    {
      provider: 'groq',
      keyMask: 'gsk_***a1b2',
      active: true,
      cooldownRemainingSec: 0,
      usageCount: 25,
      rateLimitCount: 0,
      isDead: false,
    },
    {
      provider: 'groq',
      keyMask: 'gsk_***c3d4',
      active: false,
      cooldownRemainingSec: 18.5,
      usageCount: 13,
      rateLimitCount: 1,
      isDead: false,
    },
    {
      provider: 'orcarouter',
      keyMask: 'sk-orc***9Fv4',
      active: true,
      cooldownRemainingSec: 0,
      usageCount: 6,
      rateLimitCount: 0,
      isDead: false,
    },
  ],
};

function makeUsagePayload(range: string, emptySeries = false): AiUsageAnalyticsResponse {
  return {
    range,
    summary: {
      totalRequests: emptySeries ? 0 : 42,
      errorCount: emptySeries ? 0 : 1,
      rateLimitedCount: 0,
      promptTokens: emptySeries ? 0 : 6200,
      completionTokens: emptySeries ? 0 : 2400,
      totalTokens: emptySeries ? 0 : 8600,
      totalRtkCharsSaved: emptySeries ? 0 : 9600,
      avgLatencyMs: emptySeries ? 0 : 340,
    },
    timeSeries: emptySeries
      ? []
      : [
          { bucket: '2026-12-03T07:00:00+07:00', requests: 12, tokens: 2400 },
          { bucket: '2026-12-03T08:00:00+07:00', requests: 30, tokens: 6200 },
        ],
    byProviderModel: emptySeries
      ? []
      : [
          {
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            requests: 40,
            totalTokens: 8100,
          },
        ],
    byRole: emptySeries
      ? []
      : [
          { role: 'ROLE_STUDENT', requests: 34, totalTokens: 7000 },
          { role: 'ANONYMOUS', requests: 8, totalTokens: 1600 },
        ],
    recentLogs: emptySeries
      ? []
      : [
          {
            id: 1,
            username: '20235768',
            role: 'ROLE_STUDENT',
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            totalTokens: 210,
            latencyMs: 310,
            status: 'SUCCESS',
            createdAt: '2026-12-03T08:10:00Z',
          },
        ],
  };
}

describe('AdminAiPage (/admin/ai)', () => {
  it('renders 20-field config with OrcaRouter, 9Router key status, Pure-SVG chart without <title>/hex, validates bounds, and saves PUT config', async () => {
    const putPayloads: unknown[] = [];
    const requestedRanges: string[] = [];

    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/ai/admin/config') && (init?.method ?? 'GET') === 'GET') {
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/config') && init?.method === 'PUT') {
          const parsed = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
          putPayloads.push(parsed);
          return new Response(
            JSON.stringify({
              ...SAMPLE_CONFIG,
              ...parsed,
              updatedBy: 'admin_hust',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/v1/ai/admin/usage')) {
          const match = /range=([^&]+)/.exec(url);
          const rangeKey = match?.[1] ?? '24h';
          requestedRanges.push(rangeKey);
          return new Response(JSON.stringify(makeUsagePayload(rangeKey)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    const { container } = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByDisplayValue('openai/gpt-oss-120b')).toBeTruthy();
    expect(screen.getByDisplayValue('deepseek/deepseek-v4-flash-free')).toBeTruthy();
    expect(screen.getByDisplayValue('tencent/hy4-preview-free')).toBeTruthy();
    expect(screen.getByText(/Updated by:\s*admin_hust/)).toBeTruthy();
    expect(screen.getByText('gsk_***a1b2')).toBeTruthy();
    expect(screen.getByText('gsk_***c3d4')).toBeTruthy();
    expect(screen.getByText('sk-orc***9Fv4')).toBeTruthy();
    expect(screen.getByText('8600')).toBeTruthy();

    const chartSvg = container.querySelector('svg.pl-admin-ai-chart');
    expect(chartSvg).not.toBeNull();
    expect(chartSvg!.querySelector('title')).toBeNull();
    expect(chartSvg!.outerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}/);

    // Switch usage range to 7d
    fireEvent.click(screen.getByRole('button', { name: '7d' }));
    await waitFor(() => {
      expect(requestedRanges).toContain('7d');
    });

    // Out-of-bounds temperature validation blocks PUT
    const tempInput = screen.getByLabelText('Temperature (0.0 - 1.5)');
    fireEvent.change(tempInput, { target: { value: '2.4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save AI Config' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(putPayloads).toHaveLength(0);

    // Valid temperature and OrcaRouter primary provider submit PUT
    const providerSelect = screen.getByRole('combobox', { name: 'Primary Provider' });
    fireEvent.click(providerSelect);
    const providerListbox = document.body.querySelector('[role="listbox"]') as HTMLElement;
    expect(providerListbox).not.toBeNull();
    fireEvent.click(within(providerListbox).getByRole('option', { name: 'orcarouter' }));
    fireEvent.change(tempInput, { target: { value: '0.45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save AI Config' }));
    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    expect(putPayloads[0]).toMatchObject({
      primaryProvider: 'orcarouter',
      orcarouterModel: 'deepseek/deepseek-v4-flash-free',
      orcarouterFallbackModel: 'tencent/hy4-preview-free',
      temperature: 0.45,
      maxToolSteps: 6,
    });
    expect(await screen.findByText('AI configuration saved and applied immediately.')).toBeTruthy();
  });

  it('renders baseline svg.pl-admin-ai-chart when timeSeries is empty', async () => {
    const client = createApiClient({
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/ai/admin/config')) {
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/v1/ai/admin/usage')) {
          return new Response(JSON.stringify(makeUsagePayload('24h', true)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    const { container } = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    expect(
      await screen.findByText('No AI usage records found for this time window.'),
    ).toBeTruthy();
    expect(container.querySelector('svg.pl-admin-ai-chart')).not.toBeNull();
  });

  it('rejects empty or whitespace temperature on programmatic form submit with role="alert" and 0 PUT requests', async () => {
    const putPayloads: unknown[] = [];
    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/ai/admin/config') && (init?.method ?? 'GET') === 'GET') {
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/config') && init?.method === 'PUT') {
          putPayloads.push(JSON.parse(String(init.body ?? '{}')));
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/v1/ai/admin/usage')) {
          return new Response(JSON.stringify(makeUsagePayload('24h')), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    const { container } = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    const tempInput = (await screen.findByLabelText(
      'Temperature (0.0 - 1.5)',
    )) as HTMLInputElement;
    const form = container.querySelector('form.pl-ws-staff-form');
    expect(form).not.toBeNull();

    fireEvent.change(tempInput, { target: { value: '' } });
    fireEvent.submit(form!);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(putPayloads).toHaveLength(0);

    fireEvent.change(tempInput, { target: { value: '   ' } });
    fireEvent.submit(form!);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(putPayloads).toHaveLength(0);
  });

  it('preserves unsaved draft edits when language switches', async () => {
    let configFetchCount = 0;
    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/ai/admin/config')) {
          configFetchCount += 1;
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/v1/ai/admin/usage')) {
          return new Response(JSON.stringify(makeUsagePayload('24h')), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    function LangSwitchHarness() {
      const { setLanguage } = useI18n();
      return (
        <button type="button" onClick={() => setLanguage('vi')}>
          switch-to-vi
        </button>
      );
    }

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <LangSwitchHarness />
          <AdminAiPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    const tempInput = (await screen.findByLabelText(
      'Temperature (0.0 - 1.5)',
    )) as HTMLInputElement;
    expect(configFetchCount).toBe(1);

    fireEvent.change(tempInput, { target: { value: '0.85' } });
    fireEvent.click(screen.getByRole('button', { name: 'switch-to-vi' }));

    expect(await screen.findByText('Cấu hình AI, 9Router & Thống kê Token')).toBeTruthy();
    expect(tempInput.value).toBe('0.85');
    expect(configFetchCount).toBe(1);

    const refreshBtn = screen.getByRole('button', { name: 'Làm mới' });
    expect(refreshBtn.classList.contains('pl-btn-icon-mobile')).toBe(true);
    expect(refreshBtn.getAttribute('aria-label')).toBe('Làm mới');
    expect(refreshBtn.getAttribute('title')).toBe('Làm mới');
    expect(refreshBtn.querySelector('svg')).not.toBeNull();
    expect(refreshBtn.querySelector('.pl-btn-label-desktop')?.textContent).toBe('Làm mới');
  });

  it('preserves unsaved config draft edits when switching usage analytics range (24h -> 7d -> 30d)', async () => {
    let configFetchCount = 0;
    const requestedRanges: string[] = [];
    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/ai/admin/config')) {
          configFetchCount += 1;
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/v1/ai/admin/usage')) {
          const match = /range=([^&]+)/.exec(url);
          requestedRanges.push(match?.[1] ?? '24h');
          return new Response(JSON.stringify(makeUsagePayload(match?.[1] ?? '24h')), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    const tempInput = (await screen.findByLabelText(
      'Temperature (0.0 - 1.5)',
    )) as HTMLInputElement;
    expect(configFetchCount).toBe(1);

    fireEvent.change(tempInput, { target: { value: '0.75' } });
    fireEvent.click(screen.getByRole('button', { name: '7d' }));

    await waitFor(() => {
      expect(requestedRanges).toContain('7d');
    });
    expect(configFetchCount).toBe(1);
    expect(tempInput.value).toBe('0.75');

    fireEvent.click(screen.getByRole('button', { name: '30d' }));
    await waitFor(() => {
      expect(requestedRanges).toContain('30d');
    });
    expect(configFetchCount).toBe(1);
    expect(tempInput.value).toBe('0.75');
  });

  it('R13 fail-first (C3, C4): hides guestChatEnabled and rateLimitRpmAnonymous UI controls and uses RTK Enabled badge instead of Live Telemetry', async () => {
    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (url.endsWith('/api/v1/ai/admin/config')) {
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(makeUsagePayload('24h')), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} />
        </RouterProvider>
      </I18nProvider>,
    );

    await screen.findByLabelText('Temperature (0.0 - 1.5)');
    expect(screen.queryByLabelText(/Anonymous RPM/i)).toBeNull();
    expect(screen.queryByLabelText(/guest chat/i)).toBeNull();
    expect(screen.getByText(/RTK Status:\s*Enabled/)).toBeTruthy();
    expect(screen.queryByText('Live Telemetry')).toBeNull();
  });

  it('Item 1: refreshes once across 3 parallel /v1/ai/admin/* 401 responses, retries with fresh token, and handles secret mismatch vs failed refresh', async () => {
    const onUnauthorized = vi.fn();
    let currentToken = 'expired-admin-jwt';
    const refreshAuth = vi.fn(async () => {
      await Promise.resolve();
      currentToken = 'fresh-admin-jwt';
      return currentToken;
    });

    const client = createApiClient({
      getStaffToken: () => currentToken,
      refreshAuth,
      onUnauthorized,
      fetchImpl: async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        const authHeader = new Headers(init?.headers).get('Authorization');
        if (authHeader !== 'Bearer fresh-admin-jwt') {
          return new Response(
            JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'JWT expired' }),
            { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
          );
        }
        if (url.endsWith('/api/v1/ai/admin/config')) {
          return new Response(JSON.stringify(SAMPLE_CONFIG), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.endsWith('/api/v1/ai/admin/router-status')) {
          return new Response(JSON.stringify(SAMPLE_ROUTER_STATUS), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/v1/ai/admin/usage')) {
          return new Response(JSON.stringify(makeUsagePayload('24h')), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      },
    });

    const firstRender = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} onUnauthorized={onUnauthorized} />
        </RouterProvider>
      </I18nProvider>,
    );

    expect(await screen.findByDisplayValue('openai/gpt-oss-120b')).toBeTruthy();
    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    firstRender.unmount();

    // Case 2: refresh succeeds, retry STILL returns 401 -> shows HUST_POWER_AUTH_SECRET without logout or second refresh
    const onUnauthorizedMismatch = vi.fn();
    const refreshMismatch = vi.fn(async () => 'fresh-admin-jwt-2');
    const mismatchClient = createApiClient({
      getStaffToken: () => 'admin-jwt',
      refreshAuth: refreshMismatch,
      onUnauthorized: onUnauthorizedMismatch,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'Invalid signature' }),
          { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });

    const mismatchRender = render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={mismatchClient} onUnauthorized={onUnauthorizedMismatch} />
        </RouterProvider>
      </I18nProvider>,
    );

    const mismatchAlert = await screen.findByRole('alert');
    await waitFor(() => {
      expect(mismatchAlert.textContent).toContain('HUST_POWER_AUTH_SECRET');
    });
    expect(refreshMismatch).toHaveBeenCalledTimes(1);
    expect(onUnauthorizedMismatch).not.toHaveBeenCalled();
    mismatchRender.unmount();

    // Case 3: refresh fails -> logs out ONCE via onUnauthorized, NEVER shows HUST_POWER_AUTH_SECRET
    const onUnauthorizedExpired = vi.fn();
    const refreshFailed = vi.fn(async () => null);
    const expiredClient = createApiClient({
      getStaffToken: () => 'expired-jwt',
      refreshAuth: refreshFailed,
      onUnauthorized: onUnauthorizedExpired,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ status: 401, code: 'UNAUTHORIZED_STAFF', detail: 'Session expired' }),
          { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={expiredClient} onUnauthorized={onUnauthorizedExpired} />
        </RouterProvider>
      </I18nProvider>,
    );

    const expiredAlert = await screen.findByRole('alert');
    expect(expiredAlert.textContent).not.toContain('HUST_POWER_AUTH_SECRET');
    expect(refreshFailed).toHaveBeenCalledTimes(1);
    expect(onUnauthorizedExpired).toHaveBeenCalledTimes(1);
  });

  it('R14 Gate 2 (C1): surfaces HUST_POWER_AUTH_SECRET diagnostic instead of DB error when AI returns 503 SERVICE_UNAVAILABLE', async () => {
    const onUnauthorized = vi.fn();
    const client = createApiClient({
      getStaffToken: () => 'admin-jwt',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            detail: 'HUST_POWER_AUTH_SECRET environment variable is empty',
          }),
          { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });

    render(
      <I18nProvider initialLanguage="en">
        <RouterProvider>
          <AdminAiPage apiClient={client} onUnauthorized={onUnauthorized} />
        </RouterProvider>
      </I18nProvider>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('HUST_POWER_AUTH_SECRET');
    expect(alert.textContent).not.toMatch(/database probe/i);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
