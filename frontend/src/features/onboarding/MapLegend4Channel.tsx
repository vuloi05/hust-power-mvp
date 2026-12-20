import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  BRAND_SPLASH_STATE_CHANGE_EVENT,
  hasActiveBrandSplash,
} from '../../components/BrandSplash';
import { Icon, StatusMarker } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n } from '../../i18n';

export interface MapLegend4ChannelProps {
  readonly variant?: 'dock' | 'modal' | 'inline';
  readonly isOpen?: boolean;
  readonly onClose?: () => void;
}

export function MapLegend4Channel({
  variant = 'dock',
  isOpen = true,
  onClose,
}: MapLegend4ChannelProps) {
  const { t } = useI18n();
  const modalRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (variant !== 'modal' || !isOpen || !onClose || typeof window === 'undefined') {
      return undefined;
    }

    const syncFocusWithSplash = (): void => {
      if (!hasActiveBrandSplash()) {
        focusModalInitialElement(modalRef.current);
      }
    };

    syncFocusWithSplash();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (hasActiveBrandSplash()) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      trapModalTabKey(event, modalRef.current);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener(BRAND_SPLASH_STATE_CHANGE_EVENT, syncFocusWithSplash);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener(BRAND_SPLASH_STATE_CHANGE_EVENT, syncFocusWithSplash);
    };
  }, [isOpen, onClose, variant]);

  if (variant === 'modal' && !isOpen) {
    return null;
  }

  const visibleLegendItems = t.legendItems.filter((item) => item.status !== 'camera-detected');

  if (variant === 'inline') {
    return (
      <section className="pl-legend-inline" aria-label={t.nav.openLegend}>
        <ul className="pl-legend-inline-list">
          {visibleLegendItems.map((item) => (
            <li
              key={item.status}
              className="pl-legend-inline-item"
              title={item.description}
            >
              <span className={`pl-legend-swatch ${item.swatchClass}`}>
                <StatusMarker status={item.status} />
              </span>
              <span className="pl-legend-inline-label">{item.label}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const content = (
    <section
      ref={variant === 'modal' ? modalRef : undefined}
      className={`pl-panel pl-legend-panel ${variant === 'modal' ? 'pl-ws-modal-card' : ''}`}
      aria-labelledby="pl-legend-heading"
    >
      <div className="pl-panel-header">
        <h2 id="pl-legend-heading" className="pl-panel-title">
          <Icon name="pl-layers" size={20} />
          <span>{t.nav.openLegend}</span>
        </h2>
        {variant === 'modal' && onClose && (
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn"
            onClick={onClose}
            aria-label={t.common.close}
            title={t.common.close}
          >
            <Icon name="pl-close" size={16} />
          </button>
        )}
      </div>

      <ul className="pl-legend-list">
        {visibleLegendItems.map((item) => (
          <li key={item.status} className="pl-legend-item">
            <span className={`pl-legend-swatch ${item.swatchClass}`}>
              <StatusMarker status={item.status} />
            </span>
            <div className="pl-legend-copy">
              <span className="pl-legend-name">{item.label}</span>
              <span className="pl-legend-desc">{item.description}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  if (variant === 'modal') {
    const modalNode = (
      <div
        className="pl-ws-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pl-legend-heading"
      >
        <div
          role="presentation"
          className="pl-ws-backdrop-dismiss"
          onClick={onClose}
        />
        {content}
      </div>
    );
    return typeof document !== 'undefined'
      ? createPortal(modalNode, document.body)
      : modalNode;
  }

  return content;
}
