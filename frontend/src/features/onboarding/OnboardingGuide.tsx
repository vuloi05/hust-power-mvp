import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BRAND_SPLASH_STATE_CHANGE_EVENT,
  hasActiveBrandSplash,
} from '../../components/BrandSplash';
import { HustPowerLogo, Icon, type IconName } from '../../components/Icon';
import { focusModalInitialElement, trapModalTabKey } from '../../components/Layout';
import { useI18n } from '../../i18n';

const ONBOARDING_STORAGE_KEY = 'powerlink.onboarding.dismissed';
const STEP_ICONS: readonly IconName[] = ['pl-filter', 'pl-leave', 'pl-power-bank'];

export function readOnboardingDismissed(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore storage read errors in restricted browser contexts.
  }
  return false;
}

export function writeOnboardingDismissed(dismissed: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (dismissed) {
        window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage write errors in restricted browser contexts.
  }
}

export interface OnboardingGuideProps {
  readonly isOpen: boolean;
  readonly onClose: (markDismissed: boolean) => void;
}

export function OnboardingGuide({ isOpen, onClose }: OnboardingGuideProps) {
  const { t } = useI18n();
  const [stepIndex, setStepIndex] = useState<number>(0);
  const modalRef = useRef<HTMLElement | null>(null);

  const totalSteps = t.onboarding.steps.length;
  const clampedIndex = Math.min(Math.max(stepIndex, 0), totalSteps - 1);
  const currentStep = t.onboarding.steps[clampedIndex] ?? t.onboarding.steps[0];
  const currentIcon = STEP_ICONS[clampedIndex] ?? 'pl-compass';
  const isLastStep = clampedIndex === totalSteps - 1;

  const handleCloseAndDismiss = useCallback(() => {
    setStepIndex(0);
    onClose(true);
  }, [onClose]);

  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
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
        handleCloseAndDismiss();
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
  }, [handleCloseAndDismiss, isOpen]);

  const modalNode = (
    <AnimatePresence>
      {isOpen && (
        <m.div
          key="onboarding-modal"
          className="pl-ws-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pl-onboarding-title"
        >
          <div
            role="presentation"
            className="pl-ws-backdrop-dismiss"
            onClick={handleCloseAndDismiss}
          />

          <m.section
            ref={modalRef}
            className="pl-panel pl-ws-modal-card pl-onboarding-card"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 14 }}
            transition={{ duration: 0.22 }}
          >
            <div className="pl-panel-header">
              <div>
                <h2 id="pl-onboarding-title" className="pl-panel-title">
                  <HustPowerLogo size={28} />
                  <span>{t.onboarding.title}</span>
                </h2>
                <p className="pl-onboarding-subtitle">{t.onboarding.subtitle}</p>
              </div>
              <button
                type="button"
                className="pl-btn pl-ws-compact-btn"
                onClick={handleCloseAndDismiss}
                aria-label={t.common.close}
                title={t.common.close}
              >
                <Icon name="pl-close" size={16} />
              </button>
            </div>

            <div className="pl-onboarding-progress">
              <span className="pl-chip pl-tabular">
                {t.onboarding.stepCounter(clampedIndex + 1, totalSteps)}
              </span>
              <div className="pl-onboarding-dots" aria-hidden="true">
                {t.onboarding.steps.map((step, idx) => (
                  <span
                    key={step.stepNumber}
                    className={`pl-onboarding-dot ${idx === clampedIndex ? 'is-active' : ''}`}
                  />
                ))}
              </div>
            </div>

            <AnimatePresence mode="wait">
              <m.article
                key={currentStep.stepNumber}
                className="pl-onboarding-step"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
              >
                <div className="pl-onboarding-step-icon">
                  <Icon name={currentIcon} size={24} />
                </div>
                <div className="pl-onboarding-step-body">
                  <h3>{currentStep.title}</h3>
                  <p>{currentStep.summary}</p>
                  <p className="pl-chip pl-chip-loading">{currentStep.actionHint}</p>
                </div>
              </m.article>
            </AnimatePresence>

            <div className="pl-onboarding-actions">
              <button
                type="button"
                className="pl-btn"
                onClick={handleCloseAndDismiss}
              >
                {t.common.skip}
              </button>

              <div className="pl-onboarding-nav-btns">
                {clampedIndex > 0 && (
                  <button
                    type="button"
                    className="pl-btn"
                    onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                  >
                    {t.common.back}
                  </button>
                )}

                {!isLastStep ? (
                  <button
                    type="button"
                    className="pl-btn pl-btn-primary"
                    onClick={() => setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1))}
                  >
                    <span>{t.common.next}</span>
                    <Icon name="pl-chevron-right" size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="pl-btn pl-btn-primary"
                    onClick={handleCloseAndDismiss}
                  >
                    <Icon name="pl-check" size={16} />
                    <span>{t.onboarding.finishButton}</span>
                  </button>
                )}
              </div>
            </div>
          </m.section>
        </m.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode;
}
