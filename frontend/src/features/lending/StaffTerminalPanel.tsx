import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  getStaffLoans,
  isAbortError,
  staffCheckoutLoan,
  staffRestockCounter,
  staffReturnLoan,
  staffSwapLoan,
} from '../../api';
import type { CounterSummary, LoanResponse } from '../../api/types';
import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';
import { useAuth } from '../auth';
import type { StaffSession, WorkspaceController } from '../workspace';
import type { QrScannerMode } from './QrScannerModal';
import {
  normalizeParsedQrValue,
  parsePowerLinkQrPayload,
  type ParsedQrScan,
} from './qrPayload';

const LazyQrScannerModal = lazy(() =>
  import('./QrScannerModal').then((mod) => ({ default: mod.QrScannerModal })),
);

export interface StaffTerminalPanelProps {
  readonly workspace: WorkspaceController;
}

interface StaffTerminalSessionBodyProps {
  readonly workspace: WorkspaceController;
  readonly staffSession: StaffSession;
}

function formatScanPreviewLabel(
  parsed: ParsedQrScan,
  staffCopy: ReturnType<typeof useI18n>['t']['staff'],
): string | null {
  switch (parsed.kind) {
    case 'hold':
      return staffCopy.qrScanPreviewHold(parsed.pickupCode, parsed.studentCode);
    case 'legacy-hold':
    case 'pickup-code':
      return staffCopy.qrScanPreviewLegacyHold(parsed.pickupCode);
    case 'student':
      return staffCopy.qrScanPreviewStudent(parsed.studentCode);
    case 'unknown':
      return null;
  }
}

function StaffLoginCard({ workspace }: StaffTerminalPanelProps) {
  const { t } = useI18n();
  const { loginStaff, rateLimitRemainingSeconds } = workspace;

  const usernameId = useId();
  const passwordId = useId();

  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const isLoggingInRef = useRef<boolean>(false);

  const rateLimited = rateLimitRemainingSeconds > 0;

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLoggingInRef.current || isLoggingIn) {
      return;
    }
    isLoggingInRef.current = true;
    setIsLoggingIn(true);
    try {
      const ok = await loginStaff(username, password);
      if (ok) {
        setPassword('');
      }
    } finally {
      isLoggingInRef.current = false;
      setIsLoggingIn(false);
    }
  };

  return (
    <section className="pl-panel pl-ws-staff-login-panel" aria-labelledby="pl-staff-login-heading">
      <div className="pl-panel-header">
        <div>
          <h2 id="pl-staff-login-heading" className="pl-panel-title">
            <Icon name="pl-staff" size={20} />
            <span>{t.staff.loginTitle}</span>
          </h2>
          <p className="pl-note pl-ws-compact-note">{t.staff.subtitle}</p>
        </div>
      </div>

      <form className="pl-ws-staff-login-form" onSubmit={handleLoginSubmit}>
        <div className="pl-ws-form-row">
          <label htmlFor={usernameId} className="pl-ws-label">
            {t.staff.usernameLabel}
          </label>
          <input
            id={usernameId}
            type="text"
            className="pl-ws-input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
          />
        </div>

        <div className="pl-ws-form-row">
          <label htmlFor={passwordId} className="pl-ws-label">
            {t.staff.passwordLabel}
          </label>
          <input
            id={passwordId}
            type="password"
            className="pl-ws-input"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </div>

        <button
          type="submit"
          className="pl-btn pl-btn-primary pl-ws-full-btn"
          disabled={isLoggingIn || rateLimited}
        >
          <Icon name="pl-staff" size={16} />
          <span>{t.staff.loginButton}</span>
        </button>
      </form>
    </section>
  );
}

function StaffTerminalSessionBody({
  workspace,
  staffSession,
}: StaffTerminalSessionBodyProps) {
  const { t } = useI18n();
  const auth = useAuth();
  const {
    apiClient,
    counters,
    refreshCounters,
    logoutStaff,
    handleApiError,
    setActionBanner,
    studentCode,
    refreshStudentState,
    lendingMutationSeq,
    rateLimitRemainingSeconds,
  } = workspace;

  const activeCounterSelectId = useId();
  const studentOrQrId = useId();
  const holdIdInputId = useId();
  const checkoutCordId = useId();
  const checkoutUploadInputId = useId();
  const returnLookupInputId = useId();
  const loanIdInputId = useId();
  const conditionNoteId = useId();
  const addBatteriesId = useId();
  const addCordsId = useId();

  const [selectedCounterId, setSelectedCounterId] = useState<number | null>(null);
  const [studentOrQr, setStudentOrQr] = useState<string>('');
  const [holdIdDraft, setHoldIdDraft] = useState<string>('');
  const [checkoutNeedCord, setCheckoutNeedCord] = useState<boolean>(false);

  const [returnLookupQuery, setReturnLookupQuery] = useState<string>('');
  const [matchedReturnLoan, setMatchedReturnLoan] = useState<LoanResponse | null>(null);
  const [lookupEmptyNotice, setLookupEmptyNotice] = useState<string | null>(null);
  const [isLookingUpLoan, setIsLookingUpLoan] = useState<boolean>(false);

  const [loanIdDraft, setLoanIdDraft] = useState<string>('');
  const [conditionNote, setConditionNote] = useState<string>('');

  const [addedBatteries, setAddedBatteries] = useState<string>('2');
  const [addedCords, setAddedCords] = useState<string>('1');

  const [serverLoans, setServerLoans] = useState<readonly LoanResponse[] | null>([]);
  const [sessionTrackedLoans, setSessionTrackedLoans] = useState<readonly LoanResponse[]>([]);
  const [isLoadingLoans, setIsLoadingLoans] = useState<boolean>(true);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const isBusyRef = useRef<boolean>(false);

  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [scannerMode, setScannerMode] = useState<QrScannerMode>('checkout');
  const [scannerInitialError, setScannerInitialError] = useState<string | null>(null);

  const checkoutSubmitRef = useRef<HTMLButtonElement | null>(null);
  const checkoutUploadInputRef = useRef<HTMLInputElement | null>(null);
  const loansAbortRef = useRef<AbortController | null>(null);
  const loansRequestSeqRef = useRef<number>(0);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const lookupSeqRef = useRef<number>(0);
  const lastHandledLendingSeqRef = useRef<number>(0);

  const defaultCounter =
    counters.find((c) => c.code === staffSession.counterCode) ?? counters[0] ?? null;
  const activeCounterId = selectedCounterId ?? defaultCounter?.id ?? 1;
  const activeCounter =
    counters.find((c) => c.id === activeCounterId) ?? defaultCounter ?? null;
  const activeCounterCode = activeCounter?.code ?? null;
  const activeCounterIdRef = useRef<number>(activeCounterId);

  const fetchActiveAndOverdueLoans = useCallback(
    async (counterId: number | undefined, signal: AbortSignal): Promise<readonly LoanResponse[] | null> => {
      const [activeList, overdueList] = await Promise.all([
        getStaffLoans({ counterId, status: 'ACTIVE' }, apiClient, signal),
        getStaffLoans({ counterId, status: 'OVERDUE' }, apiClient, signal),
      ]);
      if (activeList === null || overdueList === null) {
        return null;
      }
      const merged = new Map<number, LoanResponse>();
      for (const loan of overdueList) {
        merged.set(loan.loanId, loan);
      }
      for (const loan of activeList) {
        if (!merged.has(loan.loanId)) {
          merged.set(loan.loanId, loan);
        }
      }
      return Array.from(merged.values());
    },
    [apiClient],
  );

  const loadStaffLoans = useCallback(
    async (counterId?: number) => {
      loansAbortRef.current?.abort();
      const controller = new AbortController();
      loansAbortRef.current = controller;
      const seq = ++loansRequestSeqRef.current;
      const requestedCounterId = counterId ?? activeCounterIdRef.current;

      setIsLoadingLoans(true);
      try {
        const list = await fetchActiveAndOverdueLoans(requestedCounterId, controller.signal);
        if (
          !controller.signal.aborted &&
          seq === loansRequestSeqRef.current &&
          requestedCounterId === activeCounterIdRef.current
        ) {
          setServerLoans(list);
        }
      } catch (error) {
        if (
          !isAbortError(error) &&
          !controller.signal.aborted &&
          seq === loansRequestSeqRef.current &&
          requestedCounterId === activeCounterIdRef.current
        ) {
          handleApiError(error, 'staff');
        }
      } finally {
        if (!controller.signal.aborted && seq === loansRequestSeqRef.current) {
          setIsLoadingLoans(false);
        }
      }
    },
    [fetchActiveAndOverdueLoans, handleApiError],
  );

  useEffect(() => {
    activeCounterIdRef.current = activeCounterId;
    loansAbortRef.current?.abort();
    const controller = new AbortController();
    loansAbortRef.current = controller;
    const seq = ++loansRequestSeqRef.current;
    const requestedCounterId = activeCounterId;

    async function fetchLoans() {
      // Reset stale loans and show loading state synchronously before the async boundary.
      setServerLoans([]);
      setIsLoadingLoans(true);
      try {
        const list = await fetchActiveAndOverdueLoans(requestedCounterId, controller.signal);
        if (
          !controller.signal.aborted &&
          seq === loansRequestSeqRef.current &&
          requestedCounterId === activeCounterIdRef.current
        ) {
          setServerLoans(list);
        }
      } catch (error) {
        if (
          !isAbortError(error) &&
          !controller.signal.aborted &&
          seq === loansRequestSeqRef.current &&
          requestedCounterId === activeCounterIdRef.current
        ) {
          handleApiError(error, 'staff');
        }
      } finally {
        if (!controller.signal.aborted && seq === loansRequestSeqRef.current) {
          setIsLoadingLoans(false);
        }
      }
    }

    void fetchLoans();
    return () => {
      controller.abort();
      lookupAbortRef.current?.abort();
    };
  }, [activeCounterId, fetchActiveAndOverdueLoans, handleApiError]);

  useEffect(() => {
    if (
      lendingMutationSeq === 0 ||
      lendingMutationSeq === lastHandledLendingSeqRef.current
    ) {
      return;
    }
    lastHandledLendingSeqRef.current = lendingMutationSeq;
    void loadStaffLoans(activeCounterIdRef.current);
  }, [lendingMutationSeq, loadStaffLoans]);

  const upsertTrackedLoan = (loan: LoanResponse) => {
    setSessionTrackedLoans((prev) => {
      const remaining = prev.filter((item) => item.loanId !== loan.loanId);
      return [loan, ...remaining];
    });
  };

  const displayedLoans: readonly LoanResponse[] = useMemo(
    () =>
      serverLoans !== null
        ? serverLoans
        : sessionTrackedLoans.filter(
            (loan) =>
              (loan.status === 'ACTIVE' || loan.status === 'OVERDUE') &&
              (!activeCounterCode || loan.counterCode === activeCounterCode),
          ),
    [activeCounterCode, serverLoans, sessionTrackedLoans],
  );

  const parsedCheckoutScan = useMemo(
    () => parsePowerLinkQrPayload(studentOrQr),
    [studentOrQr],
  );
  const checkoutPreviewLabel = useMemo(
    () => formatScanPreviewLabel(parsedCheckoutScan, t.staff),
    [parsedCheckoutScan, t.staff],
  );

  const applyDecodedCheckoutScan = useCallback((rawText: string) => {
    const parsed = parsePowerLinkQrPayload(rawText);
    const normalized = normalizeParsedQrValue(parsed);
    setStudentOrQr(normalized);
    if (parsed.kind === 'legacy-hold' && parsed.holdId !== undefined) {
      setHoldIdDraft((prev) => (prev.trim() === '' ? String(parsed.holdId) : prev));
    }
    window.setTimeout(() => {
      checkoutSubmitRef.current?.focus();
    }, 0);
  }, []);

  const handleReturnLookup = useCallback(
    async (rawInput: string) => {
      const parsed = parsePowerLinkQrPayload(rawInput);
      const normalized = normalizeParsedQrValue(parsed);
      setReturnLookupQuery(normalized);
      setLookupEmptyNotice(null);

      if (!normalized) {
        setMatchedReturnLoan(null);
        return;
      }

      if (parsed.kind === 'student' || parsed.kind === 'hold') {
        lookupAbortRef.current?.abort();
        const controller = new AbortController();
        lookupAbortRef.current = controller;
        const seq = ++lookupSeqRef.current;

        setIsLookingUpLoan(true);
        try {
          // Cross-counter lookup omits counterId so a student can return/swap at any counter.
          const remoteLoans = await getStaffLoans(
            {
              studentCode: parsed.studentCode,
              status: ['ACTIVE', 'OVERDUE'],
            },
            apiClient,
            controller.signal,
          );
          if (controller.signal.aborted || seq !== lookupSeqRef.current) {
            return;
          }

          const candidates =
            remoteLoans !== null
              ? remoteLoans
              : [...displayedLoans, ...sessionTrackedLoans].filter(
                  (loan) =>
                    (loan.status === 'ACTIVE' || loan.status === 'OVERDUE') &&
                    loan.studentCode.toLowerCase() === parsed.studentCode.toLowerCase(),
                );

          const matched =
            candidates.find((loan) => loan.status === 'OVERDUE') ??
            candidates.find((loan) => loan.status === 'ACTIVE') ??
            candidates[0] ??
            null;

          if (matched) {
            setMatchedReturnLoan(matched);
            setLoanIdDraft(String(matched.loanId));
            setLookupEmptyNotice(null);
          } else {
            setMatchedReturnLoan(null);
            setLookupEmptyNotice(t.staff.noActiveLoanForStudent(parsed.studentCode));
          }
        } catch (error) {
          if (!isAbortError(error) && !controller.signal.aborted && seq === lookupSeqRef.current) {
            handleApiError(error, 'staff');
          }
        } finally {
          if (!controller.signal.aborted && seq === lookupSeqRef.current) {
            setIsLookingUpLoan(false);
          }
        }
        return;
      }

      const lower = normalized.toLowerCase();
      const numericId = Number(normalized);
      const localMatch =
        displayedLoans.find(
          (loan) =>
            (Number.isSafeInteger(numericId) && numericId > 0 && loan.loanId === numericId) ||
            loan.studentCode.toLowerCase() === lower ||
            loan.batterySerial.toLowerCase() === lower,
        ) ?? null;

      if (localMatch) {
        setMatchedReturnLoan(localMatch);
        setLoanIdDraft(String(localMatch.loanId));
        setLookupEmptyNotice(null);
      } else {
        setMatchedReturnLoan(null);
        const targetLabel =
          parsed.kind === 'pickup-code' || parsed.kind === 'legacy-hold'
            ? parsed.pickupCode
            : normalized;
        setLookupEmptyNotice(t.staff.noActiveLoanForStudent(targetLabel));
      }
    },
    [apiClient, displayedLoans, handleApiError, sessionTrackedLoans, t.staff],
  );

  const openScanner = useCallback((mode: QrScannerMode, initialError: string | null = null) => {
    setScannerMode(mode);
    setScannerInitialError(initialError);
    setScannerOpen(true);
  }, []);

  const handleScannerDecoded = useCallback(
    (decodedText: string) => {
      if (scannerMode === 'checkout') {
        applyDecodedCheckoutScan(decodedText);
      } else {
        void handleReturnLookup(decodedText);
      }
    },
    [applyDecodedCheckoutScan, handleReturnLookup, scannerMode],
  );

  const handleDirectCheckoutUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const { decodeImageFile } = await import('@hust-power/qr-decoder');
      const result = await decodeImageFile(file);
      if (result && result.text.trim().length > 0) {
        applyDecodedCheckoutScan(result.text);
        return;
      }
      openScanner('checkout', t.staff.qrDecodeFailed);
    } catch {
      openScanner('checkout', t.staff.qrDecodeFailed);
    } finally {
      if (checkoutUploadInputRef.current) {
        checkoutUploadInputRef.current.value = '';
      }
    }
  };

  const handleCheckoutSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusyRef.current || isBusy || !studentOrQr.trim()) {
      return;
    }
    const parsed = parsePowerLinkQrPayload(studentOrQr);
    const normalizedLookup = normalizeParsedQrValue(parsed);
    if (!normalizedLookup) {
      return;
    }

    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    try {
      const parsedHoldId =
        holdIdDraft.trim() !== '' && Number.isFinite(Number(holdIdDraft))
          ? Number(holdIdDraft)
          : parsed.kind === 'legacy-hold' && parsed.holdId !== undefined
            ? parsed.holdId
            : undefined;
      const loan = await staffCheckoutLoan(
        {
          studentCodeOrQr: normalizedLookup,
          counterId: activeCounterId,
          holdId: parsedHoldId,
          needExtensionCord: checkoutNeedCord,
        },
        apiClient,
      );
      upsertTrackedLoan(loan);
      setLoanIdDraft(String(loan.loanId));
      setSuccessMessage(t.staff.actionSuccessCheckout(loan.loanId, loan.batterySerial));
      setActionBanner(null);
      setStudentOrQr('');
      setHoldIdDraft('');
      await Promise.all([refreshCounters(), loadStaffLoans(activeCounterId)]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleReturnLoan = async (targetLoanId?: number) => {
    const id = targetLoanId ?? Number(loanIdDraft);
    if (isBusyRef.current || isBusy || !Number.isFinite(id) || id <= 0) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    try {
      const updated = await staffReturnLoan(
        id,
        {
          counterId: activeCounterId,
          conditionNote: conditionNote.trim() || undefined,
        },
        apiClient,
      );
      upsertTrackedLoan(updated);
      setSuccessMessage(t.staff.actionSuccessReturn(updated.loanId));
      setActionBanner(null);
      if (String(updated.loanId) === loanIdDraft.trim()) {
        setLoanIdDraft('');
        setConditionNote('');
      }
      if (matchedReturnLoan?.loanId === updated.loanId) {
        setMatchedReturnLoan(null);
        setReturnLookupQuery('');
        setLookupEmptyNotice(null);
      }
      await Promise.all([refreshCounters(), loadStaffLoans(activeCounterId)]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleSwapLoan = async (targetLoanId?: number) => {
    const id = targetLoanId ?? Number(loanIdDraft);
    if (isBusyRef.current || isBusy || !Number.isFinite(id) || id <= 0) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    try {
      const updated = await staffSwapLoan(
        id,
        { counterId: activeCounterId },
        apiClient,
      );
      upsertTrackedLoan(updated);
      if (matchedReturnLoan?.loanId === updated.loanId) {
        setMatchedReturnLoan(updated);
      }
      setSuccessMessage(
        t.staff.actionSuccessSwap(updated.loanId, updated.batterySerial),
      );
      setActionBanner(null);
      await Promise.all([refreshCounters(), loadStaffLoans(activeCounterId)]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const batteriesDelta = Math.max(0, Math.round(Number(addedBatteries) || 0));
  const cordsDelta = Math.max(0, Math.round(Number(addedCords) || 0));
  const isZeroRestock = batteriesDelta === 0 && cordsDelta === 0;

  const handleRestockSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusyRef.current || isBusy || isZeroRestock) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    try {
      const updatedCounter: CounterSummary = await staffRestockCounter(
        activeCounterId,
        {
          addedBatteries: batteriesDelta,
          addedExtensionCords: cordsDelta,
        },
        apiClient,
      );
      setSuccessMessage(t.staff.actionSuccessRestock(updatedCounter.code));
      setActionBanner(null);
      await refreshCounters();
    } catch (error) {
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleLookupInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleReturnLookup(returnLookupQuery);
    }
  };

  const rateLimited = rateLimitRemainingSeconds > 0;

  return (
    <div className="pl-ws-staff-workspace">
      <section className="pl-panel pl-ws-staff-header-panel">
        <div className="pl-ws-staff-session-bar">
          <div>
            <h2 className="pl-panel-title">
              <Icon name="pl-staff" size={20} />
              <span>{t.staff.title}</span>
            </h2>
            <p className="pl-note pl-ws-compact-note">{t.staff.subtitle}</p>
          </div>

          <div className="pl-ws-staff-session-actions">
            <div className="pl-ws-staff-counter-control">
              <label htmlFor={activeCounterSelectId} className="pl-ws-label">
                {t.staff.counterSelectLabel}
              </label>
              <select
                id={activeCounterSelectId}
                aria-label={t.staff.counterSelectLabel}
                className="pl-ws-select pl-tabular"
                value={activeCounterId}
                onChange={(event) => {
                  const nextId = Number(event.target.value);
                  activeCounterIdRef.current = nextId;
                  loansAbortRef.current?.abort();
                  loansRequestSeqRef.current += 1;
                  setServerLoans([]);
                  setIsLoadingLoans(true);
                  setSelectedCounterId(nextId);
                }}
              >
                {counters.map((counter) => (
                  <option key={counter.id} value={counter.id}>
                    {counter.code} ({counter.availableBatteries}/{counter.totalBatteries})
                  </option>
                ))}
              </select>
            </div>
            <span className="pl-chip pl-chip-up pl-tabular">
              {t.staff.sessionBadge(staffSession.counterCode ?? defaultCounter?.code ?? 'D9-T1')}
            </span>
            {!auth.isProvided && (
              <button
                type="button"
                className="pl-btn"
                onClick={logoutStaff}
              >
                {t.staff.logoutButton}
              </button>
            )}
          </div>
        </div>

        {successMessage && (
          <p className="pl-chip pl-chip-up" role="status">
            <Icon name="pl-check" size={16} />
            <span>{successMessage}</span>
          </p>
        )}
      </section>

      <div className="pl-ws-staff-grid">
        <section className="pl-panel" aria-labelledby="pl-staff-checkout-heading">
          <div className="pl-panel-header">
            <h3 id="pl-staff-checkout-heading" className="pl-panel-title">
              <Icon name="pl-qr" size={20} />
              <span>{t.staff.quickTerminalTitle}</span>
            </h3>
          </div>

          <div className="pl-ws-staff-scan-actions">
            <button
              type="button"
              className="pl-btn pl-ws-compact-btn"
              onClick={() => openScanner('checkout')}
              disabled={isBusy || rateLimited}
              data-testid="staff-scan-qr-checkout"
            >
              <Icon name="pl-camera" size={16} />
              <span>{t.staff.scanQrCheckoutButton}</span>
            </button>
            <input
              ref={checkoutUploadInputRef}
              id={checkoutUploadInputId}
              type="file"
              accept="image/*"
              className="pl-sr-only"
              data-testid="staff-upload-qr-checkout-input"
              onChange={(event) => void handleDirectCheckoutUpload(event)}
            />
            <button
              type="button"
              className="pl-btn pl-ws-compact-btn"
              onClick={() => checkoutUploadInputRef.current?.click()}
              disabled={isBusy || rateLimited}
              data-testid="staff-upload-qr-checkout"
            >
              <Icon name="pl-upload" size={16} />
              <span>{t.staff.uploadQrImageButton}</span>
            </button>
          </div>

          <form className="pl-ws-staff-form" onSubmit={handleCheckoutSubmit}>
            <div className="pl-ws-form-row">
              <label htmlFor={studentOrQrId} className="pl-ws-label">
                {t.staff.studentOrQrLabel}
              </label>
              <input
                id={studentOrQrId}
                type="text"
                className="pl-ws-input pl-tabular"
                value={studentOrQr}
                onChange={(event) => setStudentOrQr(event.target.value)}
                placeholder={t.staff.studentOrQrPlaceholder}
                data-testid="staff-checkout-input"
                required
              />
            </div>

            {checkoutPreviewLabel && (
              <div
                className="pl-chip pl-chip-loading pl-qr-preview-chip pl-tabular"
                role="status"
                data-testid="staff-checkout-qr-preview"
              >
                <Icon name="pl-qr" size={16} />
                <span>{checkoutPreviewLabel}</span>
              </div>
            )}

            <div className="pl-ws-form-row">
              <label htmlFor={holdIdInputId} className="pl-ws-label">
                {t.staff.holdIdLabel}
              </label>
              <input
                id={holdIdInputId}
                type="number"
                min={1}
                className="pl-ws-input pl-tabular"
                value={holdIdDraft}
                onChange={(event) => setHoldIdDraft(event.target.value)}
              />
            </div>

            <label htmlFor={checkoutCordId} className="pl-ws-checkbox-pill">
              <input
                id={checkoutCordId}
                type="checkbox"
                checked={checkoutNeedCord}
                onChange={(event) => setCheckoutNeedCord(event.target.checked)}
              />
              <span>{t.lending.needExtensionCordLabel}</span>
            </label>

            <button
              ref={checkoutSubmitRef}
              type="submit"
              className="pl-btn pl-btn-primary pl-ws-full-btn"
              disabled={isBusy || rateLimited}
              data-testid="staff-checkout-submit"
            >
              <Icon name="pl-power-bank" size={16} />
              <span>{t.staff.checkoutButton}</span>
            </button>
          </form>
        </section>

        <section className="pl-panel" aria-labelledby="pl-staff-return-heading">
          <div className="pl-panel-header">
            <h3 id="pl-staff-return-heading" className="pl-panel-title">
              <Icon name="pl-swap" size={20} />
              <span>{t.staff.lookupTitle}</span>
            </h3>
          </div>

          <div className="pl-ws-staff-form">
            <div className="pl-ws-form-row">
              <label htmlFor={returnLookupInputId} className="pl-ws-label">
                {t.staff.returnLookupLabel}
              </label>
              <div className="pl-ws-staff-lookup-row">
                <input
                  id={returnLookupInputId}
                  type="text"
                  className="pl-ws-input pl-tabular"
                  value={returnLookupQuery}
                  onChange={(event) => setReturnLookupQuery(event.target.value)}
                  onKeyDown={handleLookupInputKeyDown}
                  placeholder={t.staff.returnLookupPlaceholder}
                  data-testid="staff-return-lookup-input"
                />
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  disabled={isBusy || isLookingUpLoan || !returnLookupQuery.trim()}
                  onClick={() => void handleReturnLookup(returnLookupQuery)}
                  data-testid="staff-return-lookup-submit"
                >
                  <Icon name="pl-search" size={16} />
                  <span>{isLookingUpLoan ? t.staff.returnLookupSearching : t.staff.returnLookupButton}</span>
                </button>
                <button
                  type="button"
                  className="pl-btn pl-ws-compact-btn"
                  disabled={isBusy || rateLimited}
                  onClick={() => openScanner('return')}
                  data-testid="staff-scan-qr-return"
                >
                  <Icon name="pl-camera" size={16} />
                  <span>{t.staff.scanQrReturnButton}</span>
                </button>
              </div>
            </div>

            {matchedReturnLoan && (
              <div
                className="pl-qr-matched-loan-banner"
                role="status"
                data-testid="staff-matched-loan-banner"
              >
                <div className="pl-qr-matched-loan-head">
                  <strong>{t.staff.matchedLoanBannerTitle}</strong>
                  <span
                    className={`pl-chip ${
                      matchedReturnLoan.status === 'OVERDUE' ? 'pl-chip-down' : 'pl-chip-up'
                    }`}
                  >
                    {t.lending.loanStatuses[matchedReturnLoan.status]}
                  </span>
                </div>
                <p className="pl-ws-meta-line pl-tabular">
                  #{matchedReturnLoan.loanId} · {matchedReturnLoan.studentCode} ·{' '}
                  {matchedReturnLoan.batterySerial} · {matchedReturnLoan.counterCode}
                </p>
              </div>
            )}

            {lookupEmptyNotice && (
              <p
                className="pl-note pl-ws-compact-note"
                role="status"
                data-testid="staff-lookup-empty-notice"
              >
                {lookupEmptyNotice}
              </p>
            )}

            <div className="pl-ws-form-row">
              <label htmlFor={loanIdInputId} className="pl-ws-label">
                {t.staff.loanIdLabel}
              </label>
              <input
                id={loanIdInputId}
                type="number"
                min={1}
                className="pl-ws-input pl-tabular"
                value={loanIdDraft}
                onChange={(event) => setLoanIdDraft(event.target.value)}
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={conditionNoteId} className="pl-ws-label">
                {t.staff.conditionNoteLabel}
              </label>
              <input
                id={conditionNoteId}
                type="text"
                className="pl-ws-input"
                value={conditionNote}
                onChange={(event) => setConditionNote(event.target.value)}
                maxLength={250}
              />
            </div>

            <div className="pl-ws-staff-btn-pair">
              <button
                type="button"
                className="pl-btn pl-btn-primary"
                disabled={isBusy || rateLimited || !loanIdDraft.trim()}
                onClick={() => void handleReturnLoan()}
              >
                <Icon name="pl-check" size={16} />
                <span>{t.staff.returnButton}</span>
              </button>
              <button
                type="button"
                className="pl-btn"
                disabled={isBusy || rateLimited || !loanIdDraft.trim()}
                onClick={() => void handleSwapLoan()}
              >
                <Icon name="pl-swap" size={16} />
                <span>{t.staff.swapButton}</span>
              </button>
            </div>
          </div>
        </section>

        <section className="pl-panel" aria-labelledby="pl-staff-restock-heading">
          <div className="pl-panel-header">
            <h3 id="pl-staff-restock-heading" className="pl-panel-title">
              <Icon name="pl-extension-cord" size={20} />
              <span>{t.staff.restockTitle}</span>
            </h3>
          </div>

          <form className="pl-ws-staff-form" onSubmit={handleRestockSubmit}>
            <div className="pl-ws-form-row">
              <label htmlFor={addBatteriesId} className="pl-ws-label">
                {t.staff.addBatteriesLabel}
              </label>
              <input
                id={addBatteriesId}
                type="number"
                min={0}
                className="pl-ws-input pl-tabular"
                value={addedBatteries}
                onChange={(event) => setAddedBatteries(event.target.value)}
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={addCordsId} className="pl-ws-label">
                {t.staff.addCordsLabel}
              </label>
              <input
                id={addCordsId}
                type="number"
                min={0}
                className="pl-ws-input pl-tabular"
                value={addedCords}
                onChange={(event) => setAddedCords(event.target.value)}
              />
            </div>

            {isZeroRestock && (
              <p className="pl-ws-inline-error" role="status" data-testid="staff-restock-zero-notice">
                {t.staff.restockZeroDeltaNotice}
              </p>
            )}

            <button
              type="submit"
              className="pl-btn pl-btn-primary pl-ws-full-btn"
              disabled={isBusy || rateLimited || isZeroRestock}
              data-testid="staff-restock-submit"
            >
              <Icon name="pl-check" size={16} />
              <span>{t.staff.restockButton}</span>
            </button>
          </form>
        </section>
      </div>

      <section className="pl-panel pl-ws-staff-loans-panel" aria-labelledby="pl-staff-loans-heading">
        <div className="pl-ws-staff-loans-list">
          <h4 id="pl-staff-loans-heading" className="pl-ws-subheading">
            {t.staff.activeLoansListTitle}
          </h4>
          {isLoadingLoans && (
            <p className="pl-note pl-ws-compact-note" role="status">
              {t.staff.loadingCounterLoans}
            </p>
          )}
          {!isLoadingLoans && serverLoans === null && (
            <p className="pl-note pl-ws-compact-note">
              {t.staff.lookupFallbackNotice}
            </p>
          )}
          {!isLoadingLoans && serverLoans !== null && displayedLoans.length === 0 && (
            <p className="pl-note pl-ws-compact-note" role="status">
              {t.staff.emptyCounterLoans}
            </p>
          )}
          {!isLoadingLoans && displayedLoans.length > 0 && (
            <ul className="pl-ws-history-list">
              {displayedLoans.map((loan) => (
                <li key={loan.loanId} className="pl-ws-staff-loan-row">
                  <span className="pl-tabular">
                    #{loan.loanId} · {loan.studentCode} · {loan.batterySerial}
                  </span>
                  <span
                    className={`pl-chip ${
                      loan.status === 'OVERDUE' ? 'pl-chip-down' : 'pl-chip-up'
                    }`}
                  >
                    {t.lending.loanStatuses[loan.status]}
                  </span>
                  <div className="pl-ws-staff-row-actions">
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
                      aria-label={t.staff.returnButton}
                      title={t.staff.returnButton}
                      disabled={isBusy || rateLimited}
                      onClick={() => void handleReturnLoan(loan.loanId)}
                    >
                      <Icon name="pl-check" size={16} />
                      <span className="pl-btn-label-desktop">{t.staff.returnButton}</span>
                    </button>
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
                      aria-label={t.staff.swapButton}
                      title={t.staff.swapButton}
                      disabled={isBusy || rateLimited || loan.status !== 'ACTIVE'}
                      onClick={() => void handleSwapLoan(loan.loanId)}
                    >
                      <Icon name="pl-swap" size={16} />
                      <span className="pl-btn-label-desktop">{t.staff.swapButton}</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {scannerOpen && (
        <Suspense fallback={null}>
          <LazyQrScannerModal
            isOpen={scannerOpen}
            mode={scannerMode}
            initialError={scannerInitialError}
            onDecoded={handleScannerDecoded}
            onClose={() => {
              setScannerOpen(false);
              setScannerInitialError(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export function StaffTerminalPanel({ workspace }: StaffTerminalPanelProps) {
  const auth = useAuth();
  const effectiveStaffSession: StaffSession | null =
    workspace.staffSession ??
    (auth.isProvided &&
    auth.status === 'authenticated' &&
    auth.user &&
    (auth.user.role === 'STAFF' || auth.user.role === 'ADMIN')
      ? {
          token: auth.token,
          role: `ROLE_${auth.user.role}`,
          counterCode: auth.user.counterCode,
          expiresAt: '',
        }
      : null);

  if (!effectiveStaffSession) {
    return <StaffLoginCard workspace={workspace} />;
  }

  return (
    <StaffTerminalSessionBody
      key={effectiveStaffSession.token ?? auth.user?.username ?? 'cookie'}
      workspace={workspace}
      staffSession={effectiveStaffSession}
    />
  );
}
