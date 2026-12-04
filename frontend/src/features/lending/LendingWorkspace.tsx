import { useCallback, useMemo, useRef, useState } from 'react';
import { cancelHold, createHold, extendLoan } from '../../api';
import type { SuggestedCounter } from '../../api/problemDetail';
import type { WorkspaceController } from '../workspace';
import { ActiveLoanPanel } from './ActiveLoanPanel';
import { CountersGrid } from './CountersGrid';
import { QuickHoldPanel } from './QuickHoldPanel';

export interface LendingWorkspaceProps {
  readonly workspace: WorkspaceController;
}

export function LendingWorkspace({ workspace }: LendingWorkspaceProps) {
  const {
    apiClient,
    counters,
    countersLoading,
    refreshCounters,
    lendingStatus,
    setLendingStatus,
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
  const holdingRef = useRef<boolean>(false);
  const cancellingRef = useRef<boolean>(false);
  const extendingRef = useRef<boolean>(false);

  const selectedCounter = useMemo(
    () => counters.find((c) => c.id === preferredCounterId) ?? counters[0] ?? null,
    [counters, preferredCounterId],
  );

  const handleRefreshCounters = useCallback(() => {
    void refreshCounters();
  }, [refreshCounters]);

  const handleSelectCounter = useCallback(
    (counterId: number) => {
      setPreferredCounterId(counterId);
      setSuggestedAlternatives([]);
    },
    [setPreferredCounterId],
  );

  const handleCreateHold = useCallback(
    async (
      counterId: number,
      needExtensionCord: boolean,
      laptopBatteryPercent?: number,
    ) => {
      if (holdingRef.current) {
        return;
      }
      const identity = requireStudentIdentity();
      if (!identity.authorized) {
        return;
      }
      holdingRef.current = true;
      setIsHolding(true);
      setSuggestedAlternatives([]);
      try {
        const hold = await createHold(
          {
            counterId,
            studentCode: identity.studentCode,
            needExtensionCord,
            laptopBatteryPercent,
          },
          apiClient,
        );
        setLendingStatus((prev) => ({
          ...prev,
          activeHold: hold,
        }));
        setActionBanner(null);
        void refreshCounters();
      } catch (error) {
        const banner = handleApiError(error, 'student');
        if (banner?.suggestedAlternatives && banner.suggestedAlternatives.length > 0) {
          setSuggestedAlternatives(banner.suggestedAlternatives);
        }
      } finally {
        holdingRef.current = false;
        setIsHolding(false);
      }
    },
    [
      apiClient,
      handleApiError,
      refreshCounters,
      requireStudentIdentity,
      setActionBanner,
      setLendingStatus,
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
        void refreshCounters();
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

  return (
    <div className="pl-ws-lending-grid">
      <CountersGrid
        counters={counters}
        selectedCounterId={selectedCounter?.id ?? null}
        onSelectCounter={handleSelectCounter}
        isLoading={countersLoading}
        onRetry={handleRefreshCounters}
      />

      <div className="pl-ws-lending-side">
        <QuickHoldPanel
          selectedCounter={selectedCounter}
          activeHold={lendingStatus.activeHold}
          tickNowMs={tickNowMs}
          suggestedAlternatives={suggestedAlternatives}
          onCreateHold={handleCreateHold}
          onCancelHold={handleCancelHold}
          onSelectCounter={handleSelectCounter}
          onHoldExpiredResync={handleHoldExpiredResync}
          isHolding={isHolding}
          isCancelling={isCancelling}
          rateLimitRemainingSeconds={rateLimitRemainingSeconds}
        />

        <ActiveLoanPanel
          activeLoan={lendingStatus.activeLoan}
          history={lendingStatus.history}
          tickNowMs={tickNowMs}
          onExtendLoan={handleExtendLoan}
          isExtending={isExtending}
          rateLimitRemainingSeconds={rateLimitRemainingSeconds}
        />
      </div>
    </div>
  );
}
