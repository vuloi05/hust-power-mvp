import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  getAiAdminConfig,
  getAiRouterStatus,
  getAiUsageAnalytics,
  isAbortError,
  updateAiAdminConfig,
  type ApiClient,
} from '../../api';
import type {
  AiAdminConfig,
  AiAdminConfigUpdateRequest,
  AiRouterStatusResponse,
  AiUsageAnalyticsResponse,
  AiUsageRange,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import { formatLocaleTimestamp, translateProblemError, useI18n } from '../../i18n';
import './adminAi.css';

export interface AdminAiPageProps {
  readonly apiClient: ApiClient;
  readonly onUnauthorized?: () => void;
}

interface ConfigDraft {
  readonly primaryProvider: string;
  readonly reasoningEffort: string;
  readonly groqModel: string;
  readonly groqFallbackModel: string;
  readonly openrouterModel: string;
  readonly openrouterFallbackModel: string;
  readonly orcarouterModel: string;
  readonly orcarouterFallbackModel: string;
  readonly temperature: string;
  readonly maxTokens: string;
  readonly maxToolSteps: string;
  readonly rateLimitRpmAnonymous: string;
  readonly rateLimitRpmStudent: string;
  readonly rateLimitRpmStaff: string;
  readonly guestChatEnabled: boolean;
  readonly studentAutoToolsEnabled: boolean;
  readonly rtkCompressionEnabled: boolean;
  readonly customSystemNotes: string;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 220;
const CHART_PAD_LEFT = 54;
const CHART_PAD_RIGHT = 24;
const CHART_PAD_TOP = 18;
const CHART_PAD_BOTTOM = 34;

function configToDraft(cfg: AiAdminConfig): ConfigDraft {
  return {
    primaryProvider: cfg.primaryProvider,
    reasoningEffort: cfg.reasoningEffort,
    groqModel: cfg.groqModel,
    groqFallbackModel: cfg.groqFallbackModel,
    openrouterModel: cfg.openrouterModel,
    openrouterFallbackModel: cfg.openrouterFallbackModel,
    orcarouterModel: cfg.orcarouterModel,
    orcarouterFallbackModel: cfg.orcarouterFallbackModel,
    temperature: String(cfg.temperature),
    maxTokens: String(cfg.maxTokens),
    maxToolSteps: String(cfg.maxToolSteps ?? 6),
    rateLimitRpmAnonymous: String(cfg.rateLimitRpmAnonymous),
    rateLimitRpmStudent: String(cfg.rateLimitRpmStudent),
    rateLimitRpmStaff: String(cfg.rateLimitRpmStaff),
    guestChatEnabled: cfg.guestChatEnabled,
    studentAutoToolsEnabled: cfg.studentAutoToolsEnabled,
    rtkCompressionEnabled: cfg.rtkCompressionEnabled,
    customSystemNotes: cfg.customSystemNotes ?? '',
  };
}

function formatBucketTick(rawBucket: string): string {
  if (!rawBucket) {
    return '';
  }
  const timeMatch = /T(\d{2}:\d{2})/.exec(rawBucket);
  if (rawBucket.includes('T') && timeMatch) {
    // Show MM-DD for daily buckets or HH:MM for hourly buckets.
    return rawBucket.endsWith('00:00:00') || rawBucket.includes('00:00:00+')
      ? rawBucket.slice(5, 10)
      : timeMatch[1] ?? rawBucket.slice(0, 10);
  }
  return rawBucket.slice(0, 10);
}

function renderTokenUsageChart(
  analytics: AiUsageAnalyticsResponse | null,
  range: AiUsageRange,
  ariaLabel: string,
  emptyNotice: string,
) {
  const series = analytics?.timeSeries ?? [];
  const plotW = CHART_WIDTH - CHART_PAD_LEFT - CHART_PAD_RIGHT;
  const plotH = CHART_HEIGHT - CHART_PAD_TOP - CHART_PAD_BOTTOM;
  const baseLineY = CHART_PAD_TOP + plotH;

  if (series.length === 0) {
    return (
      <svg
        className="pl-admin-ai-chart"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={ariaLabel}
        focusable="false"
      >
        <line
          x1={CHART_PAD_LEFT}
          y1={CHART_PAD_TOP}
          x2={CHART_PAD_LEFT}
          y2={baseLineY}
          className="pl-admin-ai-chart-axis"
        />
        <line
          x1={CHART_PAD_LEFT}
          y1={baseLineY}
          x2={CHART_WIDTH - CHART_PAD_RIGHT}
          y2={baseLineY}
          className="pl-admin-ai-chart-axis"
        />
        <line
          x1={CHART_PAD_LEFT}
          y1={CHART_PAD_TOP + plotH * 0.5}
          x2={CHART_WIDTH - CHART_PAD_RIGHT}
          y2={CHART_PAD_TOP + plotH * 0.5}
          className="pl-admin-ai-chart-grid"
        />
        <text
          x={CHART_PAD_LEFT + plotW / 2}
          y={CHART_PAD_TOP + plotH / 2 - 6}
          textAnchor="middle"
          className="pl-admin-ai-chart-empty-text"
        >
          {emptyNotice}
        </text>
      </svg>
    );
  }

  const maxTokens = Math.max(1, ...series.map((point) => point.tokens));
  const maxRequests = Math.max(1, ...series.map((point) => point.requests));
  const slotWidth = plotW / series.length;
  const barWidth = Math.max(6, Math.min(32, slotWidth * 0.56));
  const labelStride = Math.max(1, Math.ceil(series.length / 8));

  const linePoints = series
    .map((point, idx) => {
      const cx = CHART_PAD_LEFT + idx * slotWidth + slotWidth / 2;
      const cy = baseLineY - (point.requests / maxRequests) * (plotH - 8);
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  const yTicks = [0, 0.5, 1];

  return (
    <svg
      key={`chart-${range}-${series.length}`}
      className="pl-admin-ai-chart"
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      role="img"
      aria-label={ariaLabel}
      focusable="false"
    >
      {yTicks.map((ratio) => {
        const yPos = baseLineY - ratio * plotH;
        const tickValue = Math.round(maxTokens * ratio);
        return (
          <g key={`ytick-${ratio}`}>
            <line
              x1={CHART_PAD_LEFT}
              y1={yPos}
              x2={CHART_WIDTH - CHART_PAD_RIGHT}
              y2={yPos}
              className={ratio === 0 ? 'pl-admin-ai-chart-axis' : 'pl-admin-ai-chart-grid'}
            />
            <text
              x={CHART_PAD_LEFT - 6}
              y={yPos + 3}
              textAnchor="end"
              className="pl-admin-ai-chart-label"
            >
              {tickValue}
            </text>
          </g>
        );
      })}

      <line
        x1={CHART_PAD_LEFT}
        y1={CHART_PAD_TOP}
        x2={CHART_PAD_LEFT}
        y2={baseLineY}
        className="pl-admin-ai-chart-axis"
      />

      {series.map((point, idx) => {
        const xCenter = CHART_PAD_LEFT + idx * slotWidth + slotWidth / 2;
        const barH = Math.max(2, (point.tokens / maxTokens) * plotH);
        const barY = baseLineY - barH;
        const showLabel = idx % labelStride === 0 || idx === series.length - 1;
        return (
          <g key={`bar-${point.bucket}-${idx}`}>
            <rect
              x={xCenter - barWidth / 2}
              y={barY}
              width={barWidth}
              height={barH}
              rx={2}
              className="pl-admin-ai-chart-bar"
            />
            {showLabel && (
              <text
                x={xCenter}
                y={baseLineY + 16}
                textAnchor="middle"
                className="pl-admin-ai-chart-label"
              >
                {formatBucketTick(point.bucket)}
              </text>
            )}
          </g>
        );
      })}

      <polyline points={linePoints} className="pl-admin-ai-chart-line" />

      {series.map((point, idx) => {
        const cx = CHART_PAD_LEFT + idx * slotWidth + slotWidth / 2;
        const cy = baseLineY - (point.requests / maxRequests) * (plotH - 8);
        return (
          <circle
            key={`dot-${point.bucket}-${idx}`}
            cx={cx}
            cy={cy}
            r={3}
            className="pl-admin-ai-chart-dot"
          />
        );
      })}
    </svg>
  );
}

function parseStrictFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function AdminAiPage({ apiClient, onUnauthorized }: AdminAiPageProps) {
  const { language, t } = useI18n();
  const tRef = useRef(t);

  const [config, setConfig] = useState<AiAdminConfig | null>(null);
  const [draft, setDraft] = useState<ConfigDraft | null>(null);
  const [routerStatus, setRouterStatus] = useState<AiRouterStatusResponse | null>(null);
  const [usage, setUsage] = useState<AiUsageAnalyticsResponse | null>(null);
  const [range, setRange] = useState<AiUsageRange>('24h');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const isSavingRef = useRef<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  const primaryProviderId = useId();
  const reasoningEffortId = useId();
  const groqModelId = useId();
  const groqFallbackId = useId();
  const openrouterModelId = useId();
  const openrouterFallbackId = useId();
  const orcarouterModelId = useId();
  const orcarouterFallbackId = useId();
  const temperatureId = useId();
  const maxTokensId = useId();
  const maxToolStepsId = useId();
  const rpmAnonId = useId();
  const rpmStudentId = useId();
  const rpmStaffId = useId();
  const guestChatId = useId();
  const studentAutoToolsId = useId();
  const rtkEnabledId = useId();
  const customNotesId = useId();

  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const handleRefresh = useCallback(() => {
    setReloadSeq((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadConfigAndRouter() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const [cfgRes, routerRes] = await Promise.all([
          getAiAdminConfig(apiClient, controller.signal),
          getAiRouterStatus(apiClient, controller.signal),
        ]);
        if (controller.signal.aborted) {
          return;
        }
        setConfig(cfgRes);
        setDraft(configToDraft(cfgRes));
        setRouterStatus(routerRes);
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setErrorMsg(translateProblemError(tRef.current, error));
        if (
          typeof error === 'object' &&
          error !== null &&
          'status' in error &&
          (error as { status: number }).status === 401
        ) {
          onUnauthorized?.();
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadConfigAndRouter();
    return () => controller.abort();
  }, [apiClient, onUnauthorized, reloadSeq]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadUsageAnalytics() {
      try {
        const usageRes = await getAiUsageAnalytics(range, apiClient, controller.signal);
        if (!controller.signal.aborted) {
          setUsage(usageRes);
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setErrorMsg(translateProblemError(tRef.current, error));
        if (
          typeof error === 'object' &&
          error !== null &&
          'status' in error &&
          (error as { status: number }).status === 401
        ) {
          onUnauthorized?.();
        }
      }
    }

    void loadUsageAnalytics();
    return () => controller.abort();
  }, [apiClient, onUnauthorized, range, reloadSeq]);

  const handleSaveConfig = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || isSaving || isSavingRef.current) {
      return;
    }
    setErrorMsg(null);
    setSaveSuccessMsg(null);

    if (
      !draft.groqModel.trim() ||
      !draft.groqFallbackModel.trim() ||
      !draft.openrouterModel.trim() ||
      !draft.openrouterFallbackModel.trim() ||
      !draft.orcarouterModel.trim() ||
      !draft.orcarouterFallbackModel.trim()
    ) {
      setErrorMsg(t.admin.ai.validationModelRequired);
      return;
    }

    const parsedTemp = parseStrictFiniteNumber(draft.temperature);
    if (parsedTemp === null || parsedTemp < 0 || parsedTemp > 1.5) {
      setErrorMsg(t.admin.ai.validationNumberRange(t.admin.ai.temperatureLabel, 0, 1.5));
      return;
    }

    const parsedMaxTokens = parseStrictFiniteNumber(draft.maxTokens);
    if (
      parsedMaxTokens === null ||
      !Number.isInteger(parsedMaxTokens) ||
      parsedMaxTokens < 128 ||
      parsedMaxTokens > 8192
    ) {
      setErrorMsg(t.admin.ai.validationNumberRange(t.admin.ai.maxTokensLabel, 128, 8192));
      return;
    }

    const parsedMaxSteps = parseStrictFiniteNumber(draft.maxToolSteps);
    if (
      parsedMaxSteps === null ||
      !Number.isInteger(parsedMaxSteps) ||
      parsedMaxSteps < 1 ||
      parsedMaxSteps > 12
    ) {
      setErrorMsg(t.admin.ai.validationNumberRange(t.admin.ai.maxToolStepsLabel, 1, 12));
      return;
    }

    const rpmAnon = parseStrictFiniteNumber(draft.rateLimitRpmAnonymous);
    const rpmStudent = parseStrictFiniteNumber(draft.rateLimitRpmStudent);
    const rpmStaff = parseStrictFiniteNumber(draft.rateLimitRpmStaff);
    const parsedRpmFields = [
      [rpmAnon, t.admin.ai.rateLimitAnonLabel],
      [rpmStudent, t.admin.ai.rateLimitStudentLabel],
      [rpmStaff, t.admin.ai.rateLimitStaffLabel],
    ] as const;
    for (const [val, label] of parsedRpmFields) {
      if (val === null || !Number.isInteger(val) || val < 1 || val > 1000) {
        setErrorMsg(t.admin.ai.validationNumberRange(label, 1, 1000));
        return;
      }
    }
    if (rpmAnon === null || rpmStudent === null || rpmStaff === null) {
      return;
    }

    const payload: AiAdminConfigUpdateRequest = {
      primaryProvider: draft.primaryProvider,
      reasoningEffort: draft.reasoningEffort,
      groqModel: draft.groqModel.trim(),
      groqFallbackModel: draft.groqFallbackModel.trim(),
      openrouterModel: draft.openrouterModel.trim(),
      openrouterFallbackModel: draft.openrouterFallbackModel.trim(),
      orcarouterModel: draft.orcarouterModel.trim(),
      orcarouterFallbackModel: draft.orcarouterFallbackModel.trim(),
      temperature: parsedTemp,
      maxTokens: parsedMaxTokens,
      maxToolSteps: parsedMaxSteps,
      rateLimitRpmAnonymous: rpmAnon,
      rateLimitRpmStudent: rpmStudent,
      rateLimitRpmStaff: rpmStaff,
      guestChatEnabled: draft.guestChatEnabled,
      studentAutoToolsEnabled: draft.studentAutoToolsEnabled,
      rtkCompressionEnabled: draft.rtkCompressionEnabled,
      customSystemNotes: draft.customSystemNotes.trim() || null,
    };

    isSavingRef.current = true;
    setIsSaving(true);
    try {
      const updated = await updateAiAdminConfig(payload, apiClient);
      setConfig(updated);
      setDraft(configToDraft(updated));
      setSaveSuccessMsg(t.admin.ai.saveSuccess);
    } catch (error) {
      setErrorMsg(translateProblemError(t, error));
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const totalRoleTokens = Math.max(
    1,
    ...(usage?.byRole.map((item) => item.totalTokens) ?? [1]),
  );

  return (
    <div className="pl-admin-shell">
      <section className="pl-panel pl-admin-ai-section" aria-labelledby="pl-admin-ai-heading">
        <div className="pl-panel-header">
          <div>
            <h2 id="pl-admin-ai-heading" className="pl-panel-title">
              <Icon name="pl-spark" size={20} />
              <span>{t.admin.ai.heading}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note">{t.admin.ai.subtitle}</p>
          </div>
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
            aria-label={t.common.refresh}
            title={t.common.refresh}
            onClick={handleRefresh}
            disabled={isLoading}
          >
            <Icon name="pl-refresh" size={16} />
            <span className="pl-btn-label-desktop">{t.common.refresh}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="pl-ws-action-banner is-error" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {saveSuccessMsg && (
          <p className="pl-chip pl-chip-up" role="status">
            <Icon name="pl-check" size={16} />
            <span>{saveSuccessMsg}</span>
          </p>
        )}

        {isLoading && !config && <p className="pl-note">{t.common.loading}</p>}

        {/* Section A: Live AI Config */}
        {draft && (
          <form className="pl-ws-staff-form" onSubmit={(e) => void handleSaveConfig(e)}>
            <div className="pl-panel-header">
              <h3 className="pl-ws-subheading">
                <Icon name="pl-shield" size={16} />
                <span>{t.admin.ai.configSectionTitle}</span>
              </h3>
              <div className="pl-admin-ai-audit-bar">
                <span className="pl-chip pl-tabular">
                  {t.admin.ai.updatedByLabel}: {config?.updatedBy ?? '--'}
                </span>
                <span className="pl-chip pl-tabular">
                  {t.admin.ai.updatedAtLabel}:{' '}
                  {config?.updatedAt
                    ? formatLocaleTimestamp(config.updatedAt, language)
                    : t.admin.ai.neverUpdatedLabel}
                </span>
              </div>
            </div>

            <div className="pl-admin-form-grid">
              <div className="pl-ws-form-row">
                <label htmlFor={primaryProviderId} className="pl-ws-label">
                  {t.admin.ai.primaryProviderLabel}
                </label>
                <select
                  id={primaryProviderId}
                  className="pl-ws-select"
                  value={draft.primaryProvider}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, primaryProvider: e.target.value } : null,
                    )
                  }
                >
                  <option value="groq">groq</option>
                  <option value="orcarouter">orcarouter</option>
                  <option value="openrouter">openrouter</option>
                </select>
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={reasoningEffortId} className="pl-ws-label">
                  {t.admin.ai.reasoningEffortLabel}
                </label>
                <select
                  id={reasoningEffortId}
                  className="pl-ws-select"
                  value={draft.reasoningEffort}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, reasoningEffort: e.target.value } : null,
                    )
                  }
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                </select>
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={groqModelId} className="pl-ws-label">
                  {t.admin.ai.groqModelLabel}
                </label>
                <input
                  id={groqModelId}
                  type="text"
                  className="pl-ws-input pl-mono"
                  value={draft.groqModel}
                  onChange={(e) =>
                    setDraft((prev) => (prev ? { ...prev, groqModel: e.target.value } : null))
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={groqFallbackId} className="pl-ws-label">
                  {t.admin.ai.groqFallbackModelLabel}
                </label>
                <input
                  id={groqFallbackId}
                  type="text"
                  className="pl-ws-input pl-mono"
                  value={draft.groqFallbackModel}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, groqFallbackModel: e.target.value } : null,
                    )
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={openrouterModelId} className="pl-ws-label">
                  {t.admin.ai.openrouterModelLabel}
                </label>
                <input
                  id={openrouterModelId}
                  type="text"
                  className="pl-ws-input pl-mono"
                  value={draft.openrouterModel}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, openrouterModel: e.target.value } : null,
                    )
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={openrouterFallbackId} className="pl-ws-label">
                  {t.admin.ai.openrouterFallbackModelLabel}
                </label>
                <input
                  id={openrouterFallbackId}
                  type="text"
                  className="pl-ws-input pl-mono"
                  value={draft.openrouterFallbackModel}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, openrouterFallbackModel: e.target.value } : null,
                    )
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={orcarouterModelId} className="pl-ws-label">
                  {t.admin.ai.orcarouterModelLabel}
                </label>
                <input
                  id={orcarouterModelId}
                  type="text"
                  className="pl-ws-input pl-mono"
                  value={draft.orcarouterModel}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, orcarouterModel: e.target.value } : null,
                    )
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={orcarouterFallbackId} className="pl-ws-label">
                  {t.admin.ai.orcarouterFallbackModelLabel}
                </label>
                <input
                  id={orcarouterFallbackId}
                  type="text"
                  className="pl-ws-input pl-mono"
                  value={draft.orcarouterFallbackModel}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, orcarouterFallbackModel: e.target.value } : null,
                    )
                  }
                  maxLength={120}
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={temperatureId} className="pl-ws-label">
                  {t.admin.ai.temperatureLabel}
                </label>
                <input
                  id={temperatureId}
                  type="number"
                  step={0.05}
                  className="pl-ws-input pl-tabular"
                  value={draft.temperature}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, temperature: e.target.value } : null,
                    )
                  }
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={maxTokensId} className="pl-ws-label">
                  {t.admin.ai.maxTokensLabel}
                </label>
                <input
                  id={maxTokensId}
                  type="number"
                  step={1}
                  className="pl-ws-input pl-tabular"
                  value={draft.maxTokens}
                  onChange={(e) =>
                    setDraft((prev) => (prev ? { ...prev, maxTokens: e.target.value } : null))
                  }
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={maxToolStepsId} className="pl-ws-label">
                  {t.admin.ai.maxToolStepsLabel}
                </label>
                <input
                  id={maxToolStepsId}
                  type="number"
                  step={1}
                  className="pl-ws-input pl-tabular"
                  value={draft.maxToolSteps}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, maxToolSteps: e.target.value } : null,
                    )
                  }
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={rpmAnonId} className="pl-ws-label">
                  {t.admin.ai.rateLimitAnonLabel}
                </label>
                <input
                  id={rpmAnonId}
                  type="number"
                  step={1}
                  className="pl-ws-input pl-tabular"
                  value={draft.rateLimitRpmAnonymous}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, rateLimitRpmAnonymous: e.target.value } : null,
                    )
                  }
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={rpmStudentId} className="pl-ws-label">
                  {t.admin.ai.rateLimitStudentLabel}
                </label>
                <input
                  id={rpmStudentId}
                  type="number"
                  step={1}
                  className="pl-ws-input pl-tabular"
                  value={draft.rateLimitRpmStudent}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, rateLimitRpmStudent: e.target.value } : null,
                    )
                  }
                  required
                />
              </div>

              <div className="pl-ws-form-row">
                <label htmlFor={rpmStaffId} className="pl-ws-label">
                  {t.admin.ai.rateLimitStaffLabel}
                </label>
                <input
                  id={rpmStaffId}
                  type="number"
                  step={1}
                  className="pl-ws-input pl-tabular"
                  value={draft.rateLimitRpmStaff}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, rateLimitRpmStaff: e.target.value } : null,
                    )
                  }
                  required
                />
              </div>
            </div>

            <div className="pl-admin-ai-toggles">
              <label htmlFor={guestChatId} className="pl-ws-checkbox-pill">
                <input
                  id={guestChatId}
                  type="checkbox"
                  checked={draft.guestChatEnabled}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, guestChatEnabled: e.target.checked } : null,
                    )
                  }
                />
                <span>{t.admin.ai.guestChatEnabledLabel}</span>
              </label>

              <label htmlFor={studentAutoToolsId} className="pl-ws-checkbox-pill">
                <input
                  id={studentAutoToolsId}
                  type="checkbox"
                  checked={draft.studentAutoToolsEnabled}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, studentAutoToolsEnabled: e.target.checked } : null,
                    )
                  }
                />
                <span>{t.admin.ai.studentAutoToolsEnabledLabel}</span>
              </label>

              <label htmlFor={rtkEnabledId} className="pl-ws-checkbox-pill">
                <input
                  id={rtkEnabledId}
                  type="checkbox"
                  checked={draft.rtkCompressionEnabled}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, rtkCompressionEnabled: e.target.checked } : null,
                    )
                  }
                />
                <span>{t.admin.ai.rtkCompressionEnabledLabel}</span>
              </label>
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={customNotesId} className="pl-ws-label">
                {t.admin.ai.customSystemNotesLabel}
              </label>
              <textarea
                id={customNotesId}
                className="pl-admin-ai-textarea"
                rows={3}
                maxLength={4000}
                placeholder={t.admin.ai.customSystemNotesPlaceholder}
                value={draft.customSystemNotes}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev ? { ...prev, customSystemNotes: e.target.value } : null,
                  )
                }
              />
            </div>

            <div className="pl-admin-form-actions">
              <button type="submit" className="pl-btn pl-btn-primary" disabled={isSaving}>
                <Icon name="pl-check" size={16} />
                <span>
                  {isSaving ? t.admin.ai.savingConfigButton : t.admin.ai.saveConfigButton}
                </span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Section B: 9Router Key Pool & RTK Status */}
      {routerStatus && (
        <section className="pl-panel pl-admin-ai-section" aria-labelledby="pl-admin-router-heading">
          <div className="pl-panel-header">
            <h3 id="pl-admin-router-heading" className="pl-panel-title">
              <Icon name="pl-layers" size={20} />
              <span>{t.admin.ai.routerSectionTitle}</span>
            </h3>
            <span
              className={`pl-chip ${
                routerStatus.status === 'degraded' ? 'pl-chip-down' : 'pl-chip-up'
              }`}
            >
              {routerStatus.status === 'degraded'
                ? t.admin.ai.routerDegradedBadge
                : t.admin.ai.routerOnlineBadge}
            </span>
          </div>

          <div className="pl-admin-kpi-grid">
            <article className="pl-admin-kpi-card">
              <span className="pl-admin-kpi-label">{t.admin.ai.primaryProviderLabel}</span>
              <strong className="pl-admin-kpi-value">{routerStatus.primaryProvider}</strong>
              <span className="pl-admin-kpi-meta pl-tabular">
                {t.admin.ai.totalRoutedLabel}: {routerStatus.totalRouted ?? 0}
              </span>
            </article>

            <article className="pl-admin-kpi-card">
              <span className="pl-admin-kpi-label">{t.admin.ai.totalFailoversLabel}</span>
              <strong className="pl-admin-kpi-value">{routerStatus.totalFailovers ?? 0}</strong>
              <span className="pl-admin-kpi-meta">
                {t.admin.ai.rtkStatusLabel}:{' '}
                {routerStatus.rtkCompression.enabled
                  ? t.common.activeBadge
                  : t.common.inactiveBadge}
              </span>
            </article>

            <article className="pl-admin-kpi-card">
              <span className="pl-admin-kpi-label">{t.admin.ai.rtkCompressionsLabel}</span>
              <strong className="pl-admin-kpi-value">
                {routerStatus.rtkCompression.totalCompressions}
              </strong>
              <span className="pl-admin-kpi-meta pl-tabular">
                {t.admin.ai.rtkCharsSavedLabel}: {routerStatus.rtkCompression.totalCharsSaved}
              </span>
            </article>

            <article className="pl-admin-kpi-card">
              <span className="pl-admin-kpi-label">{t.admin.ai.rtkTokensSavedLabel}</span>
              <strong className="pl-admin-kpi-value">
                {routerStatus.rtkCompression.estimatedTokensSaved ??
                  Math.round(routerStatus.rtkCompression.totalCharsSaved / 4)}
              </strong>
              <span className="pl-admin-kpi-meta">{t.admin.ai.rtkCompressionEnabledLabel}</span>
            </article>
          </div>

          <div className="pl-admin-table-wrap">
            <table className="pl-admin-table">
              <thead>
                <tr>
                  <th>{t.admin.ai.providerVendorCol}</th>
                  <th>{t.admin.ai.providerModelCol}</th>
                  <th>{t.admin.ai.providerKeysCol}</th>
                  <th>{t.admin.ai.providerRequestsCol}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(routerStatus.providers).map(([providerName, info]) => (
                  <tr key={providerName}>
                    <td className="pl-mono">{providerName}</td>
                    <td className="pl-mono">{info.model ?? '--'}</td>
                    <td className="pl-mono pl-tabular">
                      {info.healthyKeys} / {info.configuredKeys}
                    </td>
                    <td className="pl-mono pl-tabular">
                      {info.successfulRequests ?? 0} / {info.totalRequests ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pl-admin-table-wrap">
            <table className="pl-admin-table">
              <thead>
                <tr>
                  <th>{t.admin.ai.keyProviderCol}</th>
                  <th>{t.admin.ai.keyMaskCol}</th>
                  <th>{t.admin.ai.keyStatusCol}</th>
                  <th>{t.admin.ai.keyUsageCol}</th>
                  <th>{t.admin.ai.keyRateLimitCol}</th>
                  <th>{t.admin.ai.keyCooldownCol}</th>
                </tr>
              </thead>
              <tbody>
                {routerStatus.keys.map((keyItem, idx) => {
                  const statusLabel = keyItem.isDead
                    ? t.admin.ai.keyStatusDead
                    : keyItem.cooldownRemainingSec > 0 || !keyItem.active
                      ? t.admin.ai.keyStatusCooldown
                      : t.admin.ai.keyStatusActive;
                  const chipClass = keyItem.isDead
                    ? 'pl-chip-down'
                    : keyItem.cooldownRemainingSec > 0 || !keyItem.active
                      ? 'pl-chip-loading'
                      : 'pl-chip-up';

                  return (
                    <tr key={`${keyItem.provider}-${keyItem.keyMask}-${idx}`}>
                      <td className="pl-mono">{keyItem.provider}</td>
                      <td className="pl-mono pl-tabular">{keyItem.keyMask}</td>
                      <td>
                        <span className={`pl-chip ${chipClass}`}>{statusLabel}</span>
                      </td>
                      <td className="pl-mono pl-tabular">{keyItem.usageCount}</td>
                      <td className="pl-mono pl-tabular">{keyItem.rateLimitCount}</td>
                      <td className="pl-mono pl-tabular">{keyItem.cooldownRemainingSec}s</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Section C: Token Usage Analytics & Pure SVG Chart */}
      <section className="pl-panel pl-admin-ai-section" aria-labelledby="pl-admin-usage-heading">
        <div className="pl-panel-header">
          <h3 id="pl-admin-usage-heading" className="pl-panel-title">
            <Icon name="pl-clock" size={20} />
            <span>{t.admin.ai.usageSectionTitle}</span>
          </h3>
          <div className="pl-admin-filter-row" role="group" aria-label={t.admin.ai.usageSectionTitle}>
            {(['24h', '7d', '30d'] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`pl-btn pl-ws-compact-btn ${range === r ? 'pl-btn-primary' : ''}`}
                aria-pressed={range === r}
                onClick={() => setRange(r)}
              >
                {t.admin.ai.rangeLabels[r]}
              </button>
            ))}
          </div>
        </div>

        <div className="pl-admin-kpi-grid">
          <article className="pl-admin-kpi-card">
            <span className="pl-admin-kpi-label">{t.admin.ai.kpiTotalRequests}</span>
            <strong className="pl-admin-kpi-value">{usage?.summary.totalRequests ?? 0}</strong>
            <span className="pl-admin-kpi-meta pl-tabular">{t.admin.ai.rangeLabels[range]}</span>
          </article>

          <article className="pl-admin-kpi-card">
            <span className="pl-admin-kpi-label">{t.admin.ai.kpiTotalTokens}</span>
            <strong className="pl-admin-kpi-value">{usage?.summary.totalTokens ?? 0}</strong>
            <span className="pl-admin-kpi-meta pl-tabular">
              {t.admin.ai.kpiPromptCompletion(
                usage?.summary.promptTokens ?? 0,
                usage?.summary.completionTokens ?? 0,
              )}
            </span>
          </article>

          <article className="pl-admin-kpi-card">
            <span className="pl-admin-kpi-label">{t.admin.ai.kpiAvgLatency}</span>
            <strong className="pl-admin-kpi-value">{usage?.summary.avgLatencyMs ?? 0}ms</strong>
            <span className="pl-admin-kpi-meta pl-tabular">
              {t.admin.ai.rtkCharsSavedLabel}: {usage?.summary.totalRtkCharsSaved ?? 0}
            </span>
          </article>

          <article className="pl-admin-kpi-card">
            <span className="pl-admin-kpi-label">{t.admin.ai.kpiErrors}</span>
            <strong className="pl-admin-kpi-value">{usage?.summary.errorCount ?? 0}</strong>
            <span className="pl-admin-kpi-meta pl-tabular">
              429: {usage?.summary.rateLimitedCount ?? 0}
            </span>
          </article>
        </div>

        <div className="pl-admin-ai-chart-card">
          <div className="pl-admin-ai-chart-head">
            <h4 className="pl-ws-subheading">{t.admin.ai.chartTitle}</h4>
            <div className="pl-admin-ai-legend">
              <span className="pl-admin-ai-legend-item">
                <span className="pl-admin-ai-swatch pl-admin-ai-swatch--tokens" aria-hidden="true" />
                <span>{t.admin.ai.chartTokensLegend}</span>
              </span>
              <span className="pl-admin-ai-legend-item">
                <span className="pl-admin-ai-swatch pl-admin-ai-swatch--requests" aria-hidden="true" />
                <span>{t.admin.ai.chartRequestsLegend}</span>
              </span>
            </div>
          </div>

          <div className="pl-admin-ai-chart-wrap">
            {renderTokenUsageChart(
              usage,
              range,
              t.admin.ai.chartAriaLabel(t.admin.ai.rangeLabels[range]),
              t.admin.ai.chartEmptyNotice,
            )}
          </div>
        </div>

        <div className="pl-admin-ai-split-grid">
          <div className="pl-admin-ai-section">
            <h4 className="pl-ws-subheading">{t.admin.ai.byProviderTitle}</h4>
            {!usage || usage.byProviderModel.length === 0 ? (
              <p className="pl-note pl-ws-compact-note">{t.admin.ai.noBreakdownData}</p>
            ) : (
              <div className="pl-admin-table-wrap">
                <table className="pl-admin-table">
                  <thead>
                    <tr>
                      <th>{t.admin.ai.colProvider}</th>
                      <th>{t.admin.ai.colModel}</th>
                      <th>{t.admin.ai.colRequests}</th>
                      <th>{t.admin.ai.colTokens}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.byProviderModel.map((row) => (
                      <tr key={`${row.provider}-${row.model}`}>
                        <td className="pl-mono">{row.provider}</td>
                        <td className="pl-mono">{row.model}</td>
                        <td className="pl-mono pl-tabular">{row.requests}</td>
                        <td className="pl-mono pl-tabular">{row.totalTokens}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pl-admin-ai-section">
            <h4 className="pl-ws-subheading">{t.admin.ai.byRoleTitle}</h4>
            {!usage || usage.byRole.length === 0 ? (
              <p className="pl-note pl-ws-compact-note">{t.admin.ai.noBreakdownData}</p>
            ) : (
              <ul className="pl-admin-ai-role-list">
                {usage.byRole.map((row) => {
                  const pct = Math.min(
                    100,
                    Math.max(4, Math.round((row.totalTokens / totalRoleTokens) * 100)),
                  );
                  return (
                    <li key={row.role} className="pl-admin-ai-role-item">
                      <div className="pl-admin-ai-role-head">
                        <span className="pl-mono">{row.role}</span>
                        <span className="pl-mono pl-tabular">
                          {row.requests} req · {row.totalTokens} tok
                        </span>
                      </div>
                      <div className="pl-admin-ai-role-track" aria-hidden="true">
                        <div
                          className="pl-admin-ai-role-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="pl-admin-ai-section">
          <h4 className="pl-ws-subheading">{t.admin.ai.recentLogsTitle}</h4>
          {!usage || usage.recentLogs.length === 0 ? (
            <p className="pl-note pl-ws-compact-note">{t.admin.ai.noLogsData}</p>
          ) : (
            <div className="pl-admin-table-wrap">
              <table className="pl-admin-table">
                <thead>
                  <tr>
                    <th>{t.admin.ai.colTime}</th>
                    <th>{t.admin.ai.colUser}</th>
                    <th>{t.admin.ai.colRole}</th>
                    <th>{t.admin.ai.colProvider}</th>
                    <th>{t.admin.ai.colModel}</th>
                    <th>{t.admin.ai.colTokens}</th>
                    <th>{t.admin.ai.colLatency}</th>
                    <th>{t.admin.ai.colStatus}</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.recentLogs.map((log) => {
                    const statusChip =
                      log.status === 'SUCCESS'
                        ? 'pl-chip-up'
                        : log.status === 'FAILOVER'
                          ? 'pl-chip-loading'
                          : 'pl-chip-down';
                    const localizedStatus =
                      (t.admin.ai.logStatuses as Record<string, string>)[log.status] ??
                      log.status;
                    return (
                      <tr key={log.id}>
                        <td className="pl-tabular">
                          {log.createdAt
                            ? formatLocaleTimestamp(log.createdAt, language)
                            : '--'}
                        </td>
                        <td className="pl-mono">{log.username}</td>
                        <td className="pl-mono">{log.role}</td>
                        <td className="pl-mono">{log.provider}</td>
                        <td className="pl-mono">{log.model}</td>
                        <td className="pl-mono pl-tabular">{log.totalTokens}</td>
                        <td className="pl-mono pl-tabular">{log.latencyMs}ms</td>
                        <td>
                          <span className={`pl-chip ${statusChip}`}>{localizedStatus}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
