import { memo, useMemo } from 'react';
import type { SuggestedCounter } from '../../api/problemDetail';
import type { CounterSummary } from '../../api/types';
import { ComplexSvg, Icon, StatusMarker } from '../../components/Icon';
import { pickLocalizedLocationNote, useI18n } from '../../i18n';

export interface CountersGridProps {
  readonly counters: readonly CounterSummary[];
  readonly selectedCounterId: number | null;
  readonly onSelectCounter: (counterId: number) => void;
  readonly isLoading?: boolean;
  readonly onRetry?: () => void;
}

export const CountersGrid = memo(function CountersGrid({
  counters,
  selectedCounterId,
  onSelectCounter,
  isLoading = false,
  onRetry,
}: CountersGridProps) {
  const { language, t } = useI18n();

  const selectedCounter = useMemo(
    () => counters.find((c) => c.id === selectedCounterId) ?? counters[0] ?? null,
    [counters, selectedCounterId],
  );

  const resolveCableCopy = (counter: CounterSummary): string => {
    if (
      language === 'en' &&
      typeof counter.spec.cablesIncluded === 'string' &&
      counter.spec.cablesIncluded.trim().length > 0
    ) {
      return counter.spec.cablesIncluded;
    }
    return t.lending.builtInCableLabel;
  };

  const resolve180wCopy = (counter: CounterSummary): string => {
    if (
      language === 'en' &&
      typeof counter.spec.gaming180wAdvisory === 'string' &&
      counter.spec.gaming180wAdvisory.trim().length > 0
    ) {
      return counter.spec.gaming180wAdvisory;
    }
    return t.lending.gaming180wBody;
  };

  const handleSwitchAlternative = (alt: SuggestedCounter | null) => {
    if (!alt) {
      return;
    }
    onSelectCounter(alt.counterId);
  };

  return (
    <section className="pl-panel pl-ws-counters-panel" aria-labelledby="pl-counters-heading">
      <div className="pl-panel-header">
        <div>
          <h2 id="pl-counters-heading" className="pl-panel-title">
            <Icon name="pl-power-bank" size={20} />
            <span>{t.lending.title}</span>
          </h2>
          <p className="pl-note pl-ws-compact-note">{t.lending.subtitle}</p>
        </div>
        {onRetry && (
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
            aria-label={t.common.refresh}
            title={t.common.refresh}
            onClick={onRetry}
            disabled={isLoading}
          >
            <Icon name="pl-refresh" size={16} />
            <span className="pl-btn-label-desktop">{t.common.refresh}</span>
          </button>
        )}
      </div>

      {counters.length === 0 ? (
        <div className="pl-ws-empty-state">
          <p className="pl-note">{t.lending.countersEmpty}</p>
        </div>
      ) : (
        <div className="pl-ws-counters-grid">
          {counters.map((counter) => {
            const isSelected = selectedCounter?.id === counter.id;
            const outOfStock = counter.availableBatteries <= 0;
            return (
              <div
                key={counter.id}
                className={`pl-ws-counter-card ${isSelected ? 'is-selected' : ''} ${
                  outOfStock ? 'is-empty' : ''
                }`}
              >
                <button
                  type="button"
                  className="pl-ws-counter-select-btn"
                  aria-pressed={isSelected}
                  onClick={() => onSelectCounter(counter.id)}
                >
                  <div className="pl-ws-counter-head">
                    <strong className="pl-tabular">{counter.code}</strong>
                    <span
                      className={`pl-chip ${outOfStock ? 'pl-chip-down' : 'pl-chip-up'}`}
                    >
                      <StatusMarker
                        status={outOfStock ? 'maintenance' : 'powerbank-ready'}
                      />
                      <span>
                        {outOfStock
                          ? t.lending.counterOutOfStockBadge
                          : t.lending.counterAvailableBadge}
                      </span>
                    </span>
                  </div>

                  <p className="pl-ws-counter-note">
                    {counter.buildingCode} · {t.spatial.controls.floorOption(counter.floorNumber)} ·{' '}
                    {pickLocalizedLocationNote(language, counter)}
                  </p>

                  <div className="pl-ws-meter-group">
                    <div className="pl-ws-meter-label pl-tabular">
                      <span>
                        {t.lending.stockBatteries(
                          counter.availableBatteries,
                          counter.totalBatteries,
                        )}
                      </span>
                    </div>
                    <progress
                      className="pl-ws-meter"
                      value={counter.availableBatteries}
                      max={Math.max(1, counter.totalBatteries)}
                    />
                  </div>

                  <div className="pl-ws-meter-group">
                    <div className="pl-ws-meter-label pl-tabular">
                      <span>
                        {t.lending.stockCords(
                          counter.availableExtensionCords,
                          counter.totalExtensionCords,
                        )}
                      </span>
                    </div>
                    <progress
                      className="pl-ws-meter pl-ws-meter--cord"
                      value={counter.availableExtensionCords}
                      max={Math.max(1, counter.totalExtensionCords)}
                    />
                  </div>
                </button>

                {outOfStock && counter.nearestAvailableCounter && (
                  <div className="pl-ws-counter-alt">
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn"
                      onClick={() =>
                        handleSwitchAlternative(counter.nearestAvailableCounter)
                      }
                    >
                      <Icon name="pl-chevron-right" size={16} />
                      <span>
                        {t.lending.switchCounterButton(
                          counter.nearestAvailableCounter.counterCode,
                        )}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selectedCounter && (
        <section
          className="pl-ws-hardware-card"
          aria-labelledby="pl-hardware-spec-heading"
        >
          <div className="pl-ws-hardware-visuals">
            <ComplexSvg
              name="powerbank-100w-cutaway"
              animated
              width={168}
              height={96}
            />
            <div className="pl-ws-energy-connector">
              <svg
                viewBox="0 0 72 32"
                width={72}
                height={32}
                aria-hidden="true"
                focusable="false"
              >
                <line
                  x1="4"
                  y1="16"
                  x2="68"
                  y2="16"
                  stroke="var(--pl-border-control)"
                  strokeWidth="1.25"
                />
                <line
                  x1="4"
                  y1="16"
                  x2="68"
                  y2="16"
                  className="pl-svg-energy-flow"
                  stroke="var(--pl-status-powerbank-ready-fg)"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                />
                <circle
                  cx="68"
                  cy="16"
                  r="3"
                  fill="var(--pl-status-powerbank-ready-fg)"
                />
              </svg>
              <span className="pl-chip pl-tabular">100W PD</span>
            </div>
            <ComplexSvg
              name="adapter-extension-kit"
              animated
              width={148}
              height={96}
            />
          </div>

          <div className="pl-ws-hardware-details">
            <h3 id="pl-hardware-spec-heading" className="pl-ws-subheading">
              <Icon name="pl-usb-c" size={16} />
              <span>
                {t.lending.hardwareSpecTitle} · {selectedCounter.code}
              </span>
            </h3>

            <ul className="pl-ws-spec-list">
              <li className="pl-tabular">
                {t.lending.wattageLabel(selectedCounter.spec.wattage)}
              </li>
              <li>
                {t.lending.portsLabel}:{' '}
                <strong className="pl-mono">{selectedCounter.spec.ports}</strong>
              </li>
              <li>{resolveCableCopy(selectedCounter)}</li>
              <li>
                {selectedCounter.spec.roundPinAdapterAvailable
                  ? t.lending.roundPinSupported
                  : t.lending.roundPinUnavailable}
              </li>
            </ul>

            <div className="pl-ws-advisory-box" role="note">
              <div className="pl-ws-advisory-title">
                <Icon name="pl-alert" size={16} />
                <strong>{t.lending.gaming180wTitle}</strong>
              </div>
              <p className="pl-ws-advisory-body">{resolve180wCopy(selectedCounter)}</p>
            </div>
          </div>
        </section>
      )}
    </section>
  );
});
