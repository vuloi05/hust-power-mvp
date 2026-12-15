import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { hasActiveBrandSplash } from '../../components/BrandSplash';
import { Icon } from '../../components/Icon/Icon';
import { useI18n } from '../../i18n';
import './dataSourceNote.css';
import {
  VERIFIED_SOURCE_CATALOG,
  collectFloorSourceCodes,
  formatSourceYearRange,
  getVerifiedSourceLabel,
} from './verifiedSources';

export interface DataSourceNoteProps {
  readonly sourceRef?: string | null;
  readonly sourceRefs?: readonly (string | null | undefined)[];
  readonly fallbackBuildingCode?: string | null;
  readonly hasEstimatedCapacity?: boolean;
  readonly isEmptyFloorFallback?: boolean;
  readonly compact?: boolean;
  readonly testIdPrefix?: string;
  readonly className?: string;
}

export function DataSourceNote({
  sourceRef,
  sourceRefs,
  fallbackBuildingCode = null,
  hasEstimatedCapacity = false,
  isEmptyFloorFallback = false,
  compact = false,
  testIdPrefix = 'data-source-note',
  className,
}: DataSourceNoteProps) {
  const { language, t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const rawPanelId = useId();
  const panelId = `pl-source-panel-${rawPanelId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const combinedRefs = useMemo(() => {
    const refs: (string | null | undefined)[] = [];
    if (sourceRef !== undefined) {
      refs.push(sourceRef);
    }
    if (sourceRefs && sourceRefs.length > 0) {
      refs.push(...sourceRefs);
    }
    return refs;
  }, [sourceRef, sourceRefs]);

  const directCodes = useMemo(
    () => collectFloorSourceCodes(combinedRefs),
    [combinedRefs],
  );
  const resolvedCodes = useMemo(
    () => collectFloorSourceCodes(combinedRefs, fallbackBuildingCode),
    [combinedRefs, fallbackBuildingCode],
  );

  useEffect(() => {
    if (!expanded || resolvedCodes.length === 0 || typeof window === 'undefined') {
      return undefined;
    }
    // Capture Escape before SpatialStage's window listener while yielding to higher-priority overlays and sibling disclosures.
    const handleCaptureKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || hasActiveBrandSplash()) {
        return;
      }
      if (typeof document !== 'undefined') {
        const blockingOverlay = document.querySelector(
          '[aria-modal="true"], [data-pl-select-open="true"], .pl-ai-drawer, [role="menu"], [role="listbox"]',
        );
        if (blockingOverlay && !blockingOverlay.contains(rootRef.current)) {
          return;
        }
        const targetDisclosure =
          event.target instanceof Element
            ? event.target.closest('[data-pl-disclosure-open="true"]')
            : null;
        const activeDisclosure =
          document.activeElement instanceof Element
            ? document.activeElement.closest('[data-pl-disclosure-open="true"]')
            : null;
        const scopedDisclosure = targetDisclosure ?? activeDisclosure;
        if (scopedDisclosure && scopedDisclosure !== rootRef.current) {
          return;
        }
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setExpanded(false);
      toggleRef.current?.focus();
    };
    window.addEventListener('keydown', handleCaptureKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, { capture: true });
    };
  }, [expanded, resolvedCodes.length]);

  if (resolvedCodes.length === 0 && !isEmptyFloorFallback) {
    return null;
  }

  const usedBuildingFallback = directCodes.length === 0 && resolvedCodes.length > 0;
  const yearRange = formatSourceYearRange(resolvedCodes);
  const summaryText = yearRange
    ? hasEstimatedCapacity
      ? t.spatial.dataSource.summaryWithCapacityEstimate(yearRange)
      : t.spatial.dataSource.summaryGeneral(yearRange)
    : t.spatial.dataSource.summaryFallbackNoYear;

  const toggleLabel = expanded
    ? t.spatial.dataSource.detailsCloseLabel
    : t.spatial.dataSource.detailsToggleLabel;

  return (
    <div
      ref={rootRef}
      className={[
        'pl-source-note',
        compact ? 'is-compact' : '',
        expanded ? 'is-expanded' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={testIdPrefix}
      data-pl-disclosure-open={expanded && resolvedCodes.length > 0 ? 'true' : 'false'}
    >
      <div className="pl-source-note-row">
        <p className="pl-source-note-summary" data-testid={`${testIdPrefix}-summary`}>
          {summaryText}
        </p>
        {resolvedCodes.length > 0 && (
          <button
            ref={toggleRef}
            type="button"
            className="pl-source-note-toggle"
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={toggleLabel}
            data-testid={`${testIdPrefix}-toggle`}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <span>{toggleLabel}</span>
            <Icon
              name="pl-chevron-down"
              size={16}
              className={`pl-source-note-chevron ${expanded ? 'is-open' : ''}`.trim()}
            />
          </button>
        )}
      </div>

      {expanded && resolvedCodes.length > 0 && (
        <div
          id={panelId}
          className="pl-source-note-panel"
          data-testid={`${testIdPrefix}-details`}
        >
          <p className="pl-source-note-heading">{t.spatial.dataSource.detailsHeading}</p>
          {(isEmptyFloorFallback || usedBuildingFallback) && (
            <p
              className="pl-source-note-fallback"
              data-testid={`${testIdPrefix}-fallback-notice`}
            >
              {t.spatial.dataSource.emptyBuildingFallbackNotice}
            </p>
          )}
          <ul className="pl-source-note-list">
            {resolvedCodes.map((code) => {
              const entry = VERIFIED_SOURCE_CATALOG[code];
              return (
                <li key={code} className="pl-source-note-item">
                  <span className="pl-source-note-year pl-tabular">{entry.yearLabel}</span>
                  <span className="pl-source-note-sep" aria-hidden="true">
                    {' — '}
                  </span>
                  <span className="pl-source-note-label">
                    {getVerifiedSourceLabel(entry, language)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
