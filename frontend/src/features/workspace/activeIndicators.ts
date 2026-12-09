import type { DeskSessionResponse, HoldResponse, LoanResponse } from '../../api/types';
import {
  FIVE_MINUTES_MS,
  ONE_MINUTE_MS,
  getRemainingMs,
  isLoanExpiringSoon,
  isLoanOverdue,
} from '../../config/clock';
import type { TranslationDictionary } from '../../i18n';
import type { WorkspaceTab } from './types';

export type TabStatusTone = 'none' | 'active' | 'urgent';

export type LendingUrgency =
  | 'none'
  | 'normal'
  | 'expiring-soon'
  | 'overdue'
  | 'hold-urgent'
  | 'hold-expired';

export interface CrossModeStatusSummary {
  readonly deskActive: boolean;
  readonly deskTone: TabStatusTone;
  readonly lendingActive: boolean;
  readonly lendingKind: 'none' | 'hold' | 'loan';
  readonly lendingUrgency: LendingUrgency;
  readonly lendingTone: TabStatusTone;
  readonly lendingRemainingMs: number;
}

export function deriveCrossModeStatusSummary(
  activeDesk: DeskSessionResponse | null,
  activeHold: HoldResponse | null,
  activeLoan: LoanResponse | null,
  nowMsValue: number,
): CrossModeStatusSummary {
  const deskActive = activeDesk !== null && activeDesk.status === 'ACTIVE';
  const deskTone: TabStatusTone = deskActive ? 'active' : 'none';

  let lendingKind: 'none' | 'hold' | 'loan' = 'none';
  let lendingUrgency: LendingUrgency = 'none';
  let lendingTone: TabStatusTone = 'none';
  let lendingRemainingMs = 0;

  if (activeLoan != null) {
    lendingKind = 'loan';
    lendingRemainingMs = getRemainingMs(activeLoan.dueAt, nowMsValue);
    if (isLoanOverdue(activeLoan, nowMsValue)) {
      lendingUrgency = 'overdue';
      lendingTone = 'urgent';
    } else if (isLoanExpiringSoon(activeLoan, nowMsValue, FIVE_MINUTES_MS)) {
      lendingUrgency = 'expiring-soon';
      lendingTone = 'urgent';
    } else if (activeLoan.status === 'ACTIVE') {
      lendingUrgency = 'normal';
      lendingTone = 'active';
    }
  } else if (activeHold != null && activeHold.status === 'HELD') {
    lendingKind = 'hold';
    lendingRemainingMs = getRemainingMs(activeHold.expiresAt, nowMsValue);
    if (lendingRemainingMs <= 0) {
      lendingUrgency = 'hold-expired';
      lendingTone = 'urgent';
    } else if (lendingRemainingMs < ONE_MINUTE_MS) {
      lendingUrgency = 'hold-urgent';
      lendingTone = 'urgent';
    } else {
      lendingUrgency = 'normal';
      lendingTone = 'active';
    }
  }

  return {
    deskActive,
    deskTone,
    lendingActive: lendingTone !== 'none',
    lendingKind,
    lendingUrgency,
    lendingTone,
    lendingRemainingMs,
  };
}

export function getTabStatusTone(
  tab: WorkspaceTab,
  summary?: CrossModeStatusSummary,
): TabStatusTone {
  if (!summary) {
    return 'none';
  }
  if (tab === 'outlet-map') {
    return summary.deskTone;
  }
  if (tab === 'lending') {
    return summary.lendingTone;
  }
  return 'none';
}

export function getTabStatusDescription(
  tab: WorkspaceTab,
  tone: TabStatusTone,
  t: TranslationDictionary,
): string | null {
  if (tone === 'none') {
    return null;
  }
  if (tab === 'outlet-map') {
    return t.nav.tabOutletActiveStatus;
  }
  if (tab === 'lending') {
    return tone === 'urgent'
      ? t.nav.tabLendingUrgentStatus
      : t.nav.tabLendingActiveStatus;
  }
  return null;
}
