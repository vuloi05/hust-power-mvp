import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cancelHold, createHold, extendLoan } from '../../api';
import type { SuggestedCounter } from '../../api/problemDetail';
import { getRemainingMs } from '../../config/clock';
import { useI18n } from '../../i18n';
import { useAuth } from '../auth';
import type { WorkspaceController } from '../workspace';
import { ActiveHoldCard } from './ActiveHoldCard';
import { ActiveLoanPanel } from './ActiveLoanPanel';
import { CountersGrid } from './CountersGrid';
import { QuickHoldModal } from './QuickHoldModal';

export interface LendingWorkspaceProps {
  readonly workspace: WorkspaceController;
}

const HOLD_EXPIRY_RESYNC_INTERVAL_MS = 5000;
const MAX_HOLD_EXPIRY_RESYNC_RETRIES = 5;

export function LendingWorkspace({ workspace }: LendingWorkspaceProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const {
    apiClient,
    counters,
    countersLoading,
    refreshCounters,
    lendingStatus,
    setLendingStatus,
    lendingPolicy,
    preferredCounterId,
    setPreferredCounterId,
    studentCode,
    requireStudentIdentity,
    refreshStudentState,
    handleApiError,
    setActionBanner,
    tickNowMs,
    rateLimitRemainingSeconds,
  } = workspace;

  const [suggestedAlternatives, setSuggestedAlternatives] = useState<
    readonly SuggestedCounter[]
  >([]);
  const [isHolding, setIsHolding] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [isExtending, setIsExtending] = useState<boolean>(false);
  const [modalCounterId, setModalCounterId] = useState<number | null>(null);
  const [quickHoldError, setQuickHoldError] = useState<string | null>(null);
  const holdingRef = useRef<boolean>(false);
  const cancellingRef = useRef<boolean>(false);
  const extendingRef = useRef<boolean>(false);
  const lastExpiredHoldIdRef = useRef<number | null>(null);

  const isAuthenticated = auth.isProvided
    ? auth.status === 'authenticated' && auth.user !== null
    : Boolean(studentCode.trim());

  const selectedCounter = useMemo(() => {
    const preferred = counters.find((c) => c.id === preferredCounterId);
    if (preferred && preferred.availableBatteries > 0) {
      return preferred;
    }
    return counters.find((c) => c.availableBatteries > 0) ?? counters[0] ?? null;
  }, [counters, preferredCounterId]);

  const modalCounter = useMemo(
    () => (modalCounterId !== null ? counters.find((c) => c.id === modalCounterId) ?? null : null),
    [counters, modalCounterId],
  );

  const handleRefreshCounters = useCallback(() => {
    void refreshCounters();
  }, [refreshCounters]);

  const handleSelectCounter = useCallback(
    (counterId: number) => {
      const target = counters.find((c) => c.id === counterId);
      if (!target || target.availableBatteries <= 0) {
        return;
      }
      setPreferredCounterId(counterId);
      setSuggestedAlternatives([]);
      setQuickHoldError(null);
      setModalCounterId(counterId);
    },
    [counters, setPreferredCounterId],
  );

  const handleCreateHold = useCallback(
    async (
      counterId: number,
      needExtensionCord: boolean,
      laptopBatteryPercent: number | undefined,
      requestedLoanMinutes: number,
    ): Promise<boolean> => {
      if (holdingRef.current) {
        return false;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return false;
      }
      holdingRef.current = true;
      setIsHolding(true);
      setSuggestedAlternatives([]);
      setQuickHoldError(null);
      try {
        const hold = await createHold(
          {
            counterId,
            studentCode: identity.studentCode,
            needExtensionCord,
            laptopBatteryPercent,
            requestedLoanMinutes,
          },
          apiClient,
        );
        setLendingStatus((prev) => ({
          ...prev,
          activeHold: hold,
        }));
        setActionBanner(null);
        setQuickHoldError(null);
        // Close the modal immediately on success so the refetch does not flash
        // the "already have an active hold/loan" notice inside the open dialog.
        setModalCounterId(null);
        void Promise.all([
          refreshCounters(),
          refreshStudentState(identity.studentCode),
        ]);
        return true;
      } catch (error) {
        const banner = handleApiError(error, 'student');
        if (banner?.suggestedAlternatives && banner.suggestedAlternatives.length > 0) {
          setSuggestedAlternatives(banner.suggestedAlternatives);
        }
        setQuickHoldError(
          banner?.code === 'RATE_LIMIT_EXCEEDED'
            ? t.problemCodes.RATE_LIMIT_EXCEEDED
            : (banner?.message ?? t.problemCodes.NETWORK_ERROR),
        );
        return false;
      } finally {
        holdingRef.current = false;
        setIsHolding(false);
      }
    },
    [
      apiClient,
      handleApiError,
      refreshCounters,
      refreshStudentState,
      requireStudentIdentity,
      setActionBanner,
      setLendingStatus,
      t.problemCodes.NETWORK_ERROR,
      t.problemCodes.RATE_LIMIT_EXCEEDED,
    ],
  );

  const handleCancelHold = useCallback(
    async (holdId: number) => {
      if (cancellingRef.current) {
        return;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return;
      }
      cancellingRef.current = true;
      setIsCancelling(true);
      try {
        await cancelHold(holdId, identity.studentCode, apiClient);
        setLendingStatus((prev) => ({
          ...prev,
          activeHold: null,
        }));
        setActionBanner(null);
        await Promise.all([
          refreshCounters(),
          refreshStudentState(identity.studentCode),
        ]);
      } catch (error) {
        handleApiError(error, 'student');
      } finally {
        cancellingRef.current = false;
        setIsCancelling(false);
      }
    },
    [
      apiClient,
      handleApiError,
      refreshCounters,
      refreshStudentState,
      requireStudentIdentity,
      setActionBanner,
      setLendingStatus,
    ],
  );

  const handleExtendLoan = useCallback(
    async (loanId: number, extendMinutes: 30 | 60) => {
      if (extendingRef.current) {
        return;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return;
      }
      extendingRef.current = true;
      setIsExtending(true);
      try {
        const updated = await extendLoan(
          loanId,
          { studentCode: identity.studentCode, extendMinutes },
          apiClient,
        );
        setLendingStatus((prev) => ({
          ...prev,
          activeLoan: updated,
        }));
        setActionBanner(null);
      } catch (error) {
        handleApiError(error, 'student');
      } finally {
        extendingRef.current = false;
        setIsExtending(false);
      }
    },
    [apiClient, handleApiError, requireStudentIdentity, setActionBanner, setLendingStatus],
  );

  const handleHoldExpiredResync = useCallback(() => {
    void refreshCounters();
    void refreshStudentState(studentCode || undefined);
  }, [refreshCounters, refreshStudentState, studentCode]);

  const onHoldExpiredResyncRef = useRef(handleHoldExpiredResync);
  useEffect(() => {
    onHoldExpiredResyncRef.current = handleHoldExpiredResync;
  }, [handleHoldExpiredResync]);

  const activeHold = lendingStatus.activeHold;
  const holdRemainingMs = activeHold ? getRemainingMs(activeHold.expiresAt, tickNowMs) : 0;
  const holdExpired = activeHold !== null && holdRemainingMs <= 0;
  const activeHoldId = activeHold?.holdId ?? null;
  const activeHoldStatus = activeHold?.status ?? null;

  useEffect(() => {
    if (activeHoldId === null) {
      lastExpiredHoldIdRef.current = null;
      return undefined;
    }
    if (activeHoldStatus !== 'HELD' || !holdExpired) {
      return undefined;
    }
    if (lastExpiredHoldIdRef.current !== activeHoldId) {
      lastExpiredHoldIdRef.current = activeHoldId;
      onHoldExpiredResyncRef.current();
    }

    let retryCount = 0;
    const retryIntervalId = window.setInterval(() => {
      retryCount += 1;
      onHoldExpiredResyncRef.current();
      if (retryCount >= MAX_HOLD_EXPIRY_RESYNC_RETRIES) {
        window.clearInterval(retryIntervalId);
      }
    }, HOLD_EXPIRY_RESYNC_INTERVAL_MS);

    return () => {
      window.clearInterval(retryIntervalId);
    };
  }, [activeHoldId, activeHoldStatus, holdExpired]);

  return (
    <div className="pl-ws-lending-layout">
      {activeHold && (
        <ActiveHoldCard
          variant="panel"
          activeHold={activeHold}
          tickNowMs={tickNowMs}
          onCancelHold={handleCancelHold}
          isCancelling={isCancelling}
          rateLimitRemainingSeconds={rateLimitRemainingSeconds}
        />
      )}

      {lendingStatus.activeLoan && (
        <ActiveLoanPanel
          activeLoan={lendingStatus.activeLoan}
          history={lendingStatus.history}
          tickNowMs={tickNowMs}
          onExtendLoan={handleExtendLoan}
          isExtending={isExtending}
          rateLimitRemainingSeconds={rateLimitRemainingSeconds}
          extensionWindowMinutes={lendingPolicy.extensionWindowMinutes}
          loanReminderMinutes={lendingPolicy.loanReminderMinutes}
          showActiveLoan
          showHistory={false}
        />
      )}

      <CountersGrid
        counters={counters}
        selectedCounterId={selectedCounter?.id ?? null}
        onSelectCounter={handleSelectCounter}
        isLoading={countersLoading}
        onRetry={handleRefreshCounters}
      />

      {isAuthenticated && (
        <ActiveLoanPanel
          activeLoan={null}
          history={lendingStatus.history}
          tickNowMs={tickNowMs}
          onExtendLoan={handleExtendLoan}
          isExtending={isExtending}
          rateLimitRemainingSeconds={rateLimitRemainingSeconds}
          extensionWindowMinutes={lendingPolicy.extensionWindowMinutes}
          loanReminderMinutes={lendingPolicy.loanReminderMinutes}
          showActiveLoan={false}
          showHistory
        />
      )}

      <QuickHoldModal
        isOpen={modalCounter !== null}
        counter={modalCounter}
        isAuthenticated={isAuthenticated}
        activeHold={lendingStatus.activeHold}
        activeLoan={lendingStatus.activeLoan}
        policy={lendingPolicy}
        suggestedAlternatives={suggestedAlternatives}
        onCreateHold={handleCreateHold}
        onSelectCounter={handleSelectCounter}
        onClose={() => {
          setModalCounterId(null);
          setQuickHoldError(null);
        }}
        isHolding={isHolding}
        rateLimitRemainingSeconds={rateLimitRemainingSeconds}
        errorMessage={quickHoldError}
      />
    </div>
  );
}
