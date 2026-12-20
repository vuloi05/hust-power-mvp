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
  getStaffCheckoutPreview,
  getStaffCounterUnits,
  getStaffHolds,
  getStaffLendingSettings,
  getStaffLoans,
  isAbortError,
  lookupStaffLoans,
  patchStaffCounterUnit,
  staffCancelHold,
  staffCheckoutLoan,
  staffRestockCounter,
  staffReturnLoan,
  staffSwapLoan,
} from '../../api';
import type {
  BatteryUnitDto,
  BatteryUnitStatus,
  CounterSummary,
  LoanResponse,
  ReturnedUnitStatus,
  StaffCheckoutPreview,
  StaffHoldView,
  StaffLendingSettingsView,
  StaffLoanLookupView,
} from '../../api/types';
import { Icon } from '../../components/Icon';
import { Select, type SelectOption } from '../../components/Select';
import { translateProblemError, useI18n, type LanguageCode } from '../../i18n';
import { useAuth } from '../auth';
import type { StaffSession, WorkspaceController } from '../workspace';
import { StaffCheckoutConfirmModal } from './StaffCheckoutConfirmModal';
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

interface PendingCheckoutRequest {
  readonly source: 'hold' | 'terminal';
  readonly studentCodeOrQr: string;
  readonly counterId: number;
  readonly holdId?: number;
  readonly needExtensionCord?: boolean;
  readonly requestedLoanMinutes?: number;
  readonly preview: StaffCheckoutPreview;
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

function formatHoChiMinhTime(isoTimestamp: string, language: LanguageCode): string {
  const parsedMs = Date.parse(isoTimestamp);
  if (Number.isNaN(parsedMs)) {
    return isoTimestamp.slice(11, 19);
  }
  const locale = language === 'vi' ? 'vi-VN' : language === 'ja' ? 'ja-JP' : 'en-GB';
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(parsedMs));
}

function StaffTerminalSessionBody({
  workspace,
  staffSession,
}: StaffTerminalSessionBodyProps) {
  const { t, language } = useI18n();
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
  const checkoutDurationId = useId();
  const checkoutUploadInputId = useId();
  const returnLookupInputId = useId();
  const loanIdInputId = useId();
  const conditionNoteId = useId();
  const returnUnitStatusId = useId();
  const returnedChargeId = useId();
  const addBatteriesId = useId();
  const addCordsId = useId();

  const [selectedCounterId, setSelectedCounterId] = useState<number | null>(null);
  const [studentOrQr, setStudentOrQr] = useState<string>('');
  const [holdIdDraft, setHoldIdDraft] = useState<string>('');
  const [checkoutNeedCord, setCheckoutNeedCord] = useState<boolean>(false);
  const effectivePolicy = workspace.lendingPolicy ?? {
    allowedDurationsMinutes: [30, 60, 90, 120],
    defaultDurationMinutes: 120,
    maxLoanDurationMinutes: 120,
    extensionWindowMinutes: 120,
    loanReminderMinutes: 10,
  };
  const [checkoutDurationMinutes, setCheckoutDurationMinutes] = useState<string>('');

  const [returnLookupQuery, setReturnLookupQuery] = useState<string>('');
  const [matchedReturnLoan, setMatchedReturnLoan] = useState<
    StaffLoanLookupView | LoanResponse | null
  >(null);
  const [lookupEmptyNotice, setLookupEmptyNotice] = useState<string | null>(null);
  const [isLookingUpLoan, setIsLookingUpLoan] = useState<boolean>(false);
  const [holdsInlineError, setHoldsInlineError] = useState<string | null>(null);
  const [checkoutInlineError, setCheckoutInlineError] = useState<string | null>(null);
  const [returnInlineError, setReturnInlineError] = useState<string | null>(null);

  const [loanIdDraft, setLoanIdDraft] = useState<string>('');
  const [conditionNote, setConditionNote] = useState<string>('');
  const [returnedUnitStatus, setReturnedUnitStatus] = useState<ReturnedUnitStatus>('CHARGING');
  const [returnedChargeDraft, setReturnedChargeDraft] = useState<string>('');

  const [addedBatteries, setAddedBatteries] = useState<string>('');
  const [addedCords, setAddedCords] = useState<string>('');
  const [confirmingReturnLoanId, setConfirmingReturnLoanId] = useState<number | null>(null);

  const [serverLoans, setServerLoans] = useState<readonly LoanResponse[] | null>([]);
  const [pendingHolds, setPendingHolds] = useState<readonly StaffHoldView[] | null>([]);
  const [counterUnits, setCounterUnits] = useState<readonly BatteryUnitDto[] | null>([]);
  const [staffLendingSettings, setStaffLendingSettings] =
    useState<StaffLendingSettingsView | null>(null);
  const [sessionTrackedLoans, setSessionTrackedLoans] = useState<readonly LoanResponse[]>([]);
  const [isLoadingLoans, setIsLoadingLoans] = useState<boolean>(true);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const isBusyRef = useRef<boolean>(false);

  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [scannerMode, setScannerMode] = useState<QrScannerMode>('checkout');
  const [scannerInitialError, setScannerInitialError] = useState<string | null>(null);

  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckoutRequest | null>(null);
  const [confirmModalError, setConfirmModalError] = useState<string | null>(null);
  const [isConfirmSubmitting, setIsConfirmSubmitting] = useState<boolean>(false);
  const confirmSubmittingRef = useRef<boolean>(false);

  const checkoutSubmitRef = useRef<HTMLButtonElement | null>(null);
  const checkoutUploadInputRef = useRef<HTMLInputElement | null>(null);
  const loansAbortRef = useRef<AbortController | null>(null);
  const loansRequestSeqRef = useRef<number>(0);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const lookupSeqRef = useRef<number>(0);
  const lastHandledLendingSeqRef = useRef<number>(0);

  const isAdmin =
    staffSession.role === 'ROLE_ADMIN' || (auth.isProvided && auth.user?.role === 'ADMIN');
  const staffCounterCode =
    staffSession.counterCode ?? (auth.isProvided ? auth.user?.counterCode ?? null : null);
  const staffCounterIdHint =
    auth.isProvided && typeof auth.user?.counterId === 'number' ? auth.user.counterId : null;
  const staffAssignedCounter =
    (staffCounterCode ? counters.find((c) => c.code === staffCounterCode) : undefined) ??
    (staffCounterIdHint !== null ? counters.find((c) => c.id === staffCounterIdHint) : undefined) ??
    null;
  const defaultCounter = isAdmin
    ? (staffAssignedCounter ?? counters[0] ?? null)
    : staffAssignedCounter;
  const activeCounterId: number | null = isAdmin
    ? (selectedCounterId ?? defaultCounter?.id ?? null)
    : (staffAssignedCounter?.id ?? staffCounterIdHint ?? null);
  const activeCounter =
    activeCounterId !== null
      ? (counters.find((c) => c.id === activeCounterId) ?? defaultCounter ?? null)
      : defaultCounter;
  const activeCounterCode = activeCounter?.code ?? staffCounterCode ?? null;
  const activeCounterIdRef = useRef<number | null>(activeCounterId);

  const refreshCounterOperationalData = useCallback(
    async (counterId: number | null, signal?: AbortSignal) => {
      if (counterId === null) {
        return;
      }
      const [holdsData, unitsData, settingsData] = await Promise.all([
        getStaffHolds({ counterId }, apiClient, signal).catch(() => null),
        getStaffCounterUnits(counterId, apiClient, signal).catch(() => null),
        getStaffLendingSettings(apiClient, signal).catch(() => null),
      ]);
      if (signal?.aborted || counterId !== activeCounterIdRef.current) {
        return;
      }
      setPendingHolds(holdsData);
      setCounterUnits(unitsData);
      if (settingsData !== null) {
        setStaffLendingSettings(settingsData);
      }
    },
    [apiClient],
  );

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
    async (counterId?: number | null) => {
      const requestedCounterId = counterId !== undefined ? counterId : activeCounterIdRef.current;
      if (requestedCounterId === null) {
        return;
      }
      loansAbortRef.current?.abort();
      const controller = new AbortController();
      loansAbortRef.current = controller;
      const seq = ++loansRequestSeqRef.current;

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

    if (requestedCounterId === null) {
      return () => {
        controller.abort();
        lookupAbortRef.current?.abort();
      };
    }

    async function fetchLoans(resolvedCounterId: number) {
      // Reset stale loans and show loading state synchronously before the async boundary.
      setServerLoans([]);
      setPendingHolds([]);
      setCounterUnits([]);
      setIsLoadingLoans(true);
      void refreshCounterOperationalData(resolvedCounterId, controller.signal);
      try {
        const list = await fetchActiveAndOverdueLoans(resolvedCounterId, controller.signal);
        if (
          !controller.signal.aborted &&
          seq === loansRequestSeqRef.current &&
          resolvedCounterId === activeCounterIdRef.current
        ) {
          setServerLoans(list);
        }
      } catch (error) {
        if (
          !isAbortError(error) &&
          !controller.signal.aborted &&
          seq === loansRequestSeqRef.current &&
          resolvedCounterId === activeCounterIdRef.current
        ) {
          handleApiError(error, 'staff');
        }
      } finally {
        if (!controller.signal.aborted && seq === loansRequestSeqRef.current) {
          setIsLoadingLoans(false);
        }
      }
    }

    void fetchLoans(requestedCounterId);
    return () => {
      controller.abort();
      lookupAbortRef.current?.abort();
    };
  }, [activeCounterId, fetchActiveAndOverdueLoans, handleApiError, refreshCounterOperationalData]);

  useEffect(() => {
    if (
      lendingMutationSeq === 0 ||
      lendingMutationSeq === lastHandledLendingSeqRef.current
    ) {
      return;
    }
    lastHandledLendingSeqRef.current = lendingMutationSeq;
    void Promise.all([
      loadStaffLoans(activeCounterIdRef.current),
      refreshCounterOperationalData(activeCounterIdRef.current),
    ]);
  }, [lendingMutationSeq, loadStaffLoans, refreshCounterOperationalData]);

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
    setCheckoutInlineError(null);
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
      setReturnInlineError(null);

      if (!normalized) {
        setMatchedReturnLoan(null);
        return;
      }

      if (parsed.kind === 'pickup-code' || parsed.kind === 'legacy-hold') {
        lookupAbortRef.current?.abort();
        lookupSeqRef.current += 1;
        setIsLookingUpLoan(false);
        setMatchedReturnLoan(null);
        setLookupEmptyNotice(null);
        setReturnInlineError(t.staff.returnLookupRequiresStudentBoundQr);
        return;
      }

      if (parsed.kind === 'student' || parsed.kind === 'hold') {
        lookupAbortRef.current?.abort();
        const controller = new AbortController();
        lookupAbortRef.current = controller;
        const seq = ++lookupSeqRef.current;

        setIsLookingUpLoan(true);
        try {
          // Cross-counter lookup uses dedicated /v1/staff/loans/lookup so ROLE_STAFF can return/swap loans from any counter.
          const remoteLoans = await lookupStaffLoans(
            parsed.kind === 'student'
              ? { studentCode: parsed.studentCode }
              : { loanQr: normalized },
            apiClient,
            controller.signal,
          );
          if (controller.signal.aborted || seq !== lookupSeqRef.current) {
            return;
          }

          const matched =
            remoteLoans.find((loan) => loan.status === 'OVERDUE') ??
            remoteLoans.find((loan) => loan.status === 'ACTIVE') ??
            remoteLoans[0] ??
            null;

          if (matched) {
            setMatchedReturnLoan(matched);
            setLoanIdDraft(String(matched.loanId));
            setLookupEmptyNotice(null);
          } else {
            const targetLabel =
              parsed.kind === 'student' ? parsed.studentCode : parsed.pickupCode;
            setMatchedReturnLoan(null);
            setLookupEmptyNotice(t.staff.noActiveLoanForStudent(targetLabel));
          }
        } catch (error) {
          if (isAbortError(error) || controller.signal.aborted || seq !== lookupSeqRef.current) {
            return;
          }
          // Fall back to local counter loans only when the narrow lookup endpoint is unavailable (404/405).
          const status =
            typeof error === 'object' && error !== null && 'status' in error
              ? Number((error as { status: unknown }).status)
              : null;
          if (status === 404 || status === 405) {
            const targetStudentCode = parsed.studentCode.toLowerCase();
            const localCandidates = [...displayedLoans, ...sessionTrackedLoans].filter(
              (loan) =>
                (loan.status === 'ACTIVE' || loan.status === 'OVERDUE') &&
                loan.studentCode.toLowerCase() === targetStudentCode,
            );
            const localMatched =
              localCandidates.find((loan) => loan.status === 'OVERDUE') ??
              localCandidates.find((loan) => loan.status === 'ACTIVE') ??
              localCandidates[0] ??
              null;
            if (localMatched) {
              setMatchedReturnLoan(localMatched);
              setLoanIdDraft(String(localMatched.loanId));
              setLookupEmptyNotice(null);
            } else {
              const targetLabel =
                parsed.kind === 'student' ? parsed.studentCode : parsed.pickupCode;
              setMatchedReturnLoan(null);
              setLookupEmptyNotice(t.staff.noActiveLoanForStudent(targetLabel));
            }
          } else {
            setReturnInlineError(translateProblemError(t, error));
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
        setLookupEmptyNotice(t.staff.noActiveLoanForStudent(normalized));
      }
    },
    [apiClient, displayedLoans, handleApiError, sessionTrackedLoans, t],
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
    if (isBusyRef.current || isBusy || !studentOrQr.trim() || activeCounterId === null) {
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
    setCheckoutInlineError(null);
    setConfirmModalError(null);
    try {
      const parsedHoldId =
        holdIdDraft.trim() !== '' && Number.isFinite(Number(holdIdDraft))
          ? Number(holdIdDraft)
          : parsed.kind === 'legacy-hold' && parsed.holdId !== undefined
            ? parsed.holdId
            : undefined;
      const parsedDuration =
        checkoutDurationMinutes !== '' ? Number(checkoutDurationMinutes) : undefined;
      const preview = await getStaffCheckoutPreview(
        {
          counterId: activeCounterId,
          studentCodeOrQr: normalizedLookup,
          holdId: parsedHoldId,
          needExtensionCord: checkoutNeedCord,
          ...(parsedDuration !== undefined && Number.isFinite(parsedDuration)
            ? { requestedLoanMinutes: parsedDuration }
            : {}),
        },
        apiClient,
      );
      setPendingCheckout({
        source: 'terminal',
        studentCodeOrQr: normalizedLookup,
        counterId: activeCounterId,
        holdId: preview.holdId ?? parsedHoldId,
        needExtensionCord: checkoutNeedCord,
        ...(parsedDuration !== undefined && Number.isFinite(parsedDuration)
          ? { requestedLoanMinutes: parsedDuration }
          : {}),
        preview,
      });
    } catch (error) {
      setCheckoutInlineError(translateProblemError(t, error));
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleCheckoutHold = async (hold: StaffHoldView) => {
    if (isBusyRef.current || isBusy || activeCounterId === null) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    setHoldsInlineError(null);
    setConfirmModalError(null);
    try {
      const lookup = hold.qrPayload || hold.studentCode;
      const preview = await getStaffCheckoutPreview(
        {
          counterId: activeCounterId,
          studentCodeOrQr: lookup,
          holdId: hold.holdId,
          needExtensionCord: hold.needExtensionCord,
          ...(hold.requestedLoanMinutes !== undefined
            ? { requestedLoanMinutes: hold.requestedLoanMinutes }
            : {}),
        },
        apiClient,
      );
      setPendingCheckout({
        source: 'hold',
        studentCodeOrQr: lookup,
        counterId: activeCounterId,
        holdId: hold.holdId,
        needExtensionCord: hold.needExtensionCord,
        ...(hold.requestedLoanMinutes !== undefined
          ? { requestedLoanMinutes: hold.requestedLoanMinutes }
          : {}),
        preview,
      });
    } catch (error) {
      setHoldsInlineError(translateProblemError(t, error));
      handleApiError(error, 'staff');
      void Promise.all([
        refreshCounters(),
        loadStaffLoans(activeCounterId),
        refreshCounterOperationalData(activeCounterId),
      ]);
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleCloseCheckoutConfirmModal = useCallback(() => {
    if (!confirmSubmittingRef.current) {
      setPendingCheckout(null);
      setConfirmModalError(null);
    }
  }, []);

  const handleConfirmCheckout = async () => {
    if (!pendingCheckout || confirmSubmittingRef.current || isConfirmSubmitting) {
      return;
    }
    confirmSubmittingRef.current = true;
    setIsConfirmSubmitting(true);
    setConfirmModalError(null);
    try {
      const loan = await staffCheckoutLoan(
        {
          studentCodeOrQr: pendingCheckout.studentCodeOrQr,
          counterId: pendingCheckout.counterId,
          holdId: pendingCheckout.holdId,
          needExtensionCord: pendingCheckout.needExtensionCord,
          ...(pendingCheckout.requestedLoanMinutes !== undefined
            ? { requestedLoanMinutes: pendingCheckout.requestedLoanMinutes }
            : {}),
          expectedBatteryUnitId: pendingCheckout.preview.suggestedBatteryUnitId,
        },
        apiClient,
      );
      upsertTrackedLoan(loan);
      setSuccessMessage(t.staff.actionSuccessCheckout(loan.loanId, loan.batterySerial));
      setActionBanner(null);
      if (pendingCheckout.source === 'terminal') {
        setStudentOrQr('');
        setHoldIdDraft('');
      }
      const completedCounterId = pendingCheckout.counterId;
      setPendingCheckout(null);
      setConfirmModalError(null);
      await Promise.all([
        refreshCounters(),
        loadStaffLoans(completedCounterId),
        refreshCounterOperationalData(completedCounterId),
      ]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      setConfirmModalError(translateProblemError(t, error));
      handleApiError(error, 'staff');
      void Promise.all([
        refreshCounters(),
        loadStaffLoans(pendingCheckout.counterId),
        refreshCounterOperationalData(pendingCheckout.counterId),
      ]);
    } finally {
      confirmSubmittingRef.current = false;
      setIsConfirmSubmitting(false);
    }
  };

  const handleCancelPendingHold = async (hold: StaffHoldView) => {
    if (isBusyRef.current || isBusy || activeCounterId === null) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    setHoldsInlineError(null);
    try {
      await staffCancelHold(hold.holdId, apiClient);
      setSuccessMessage(t.staff.actionSuccessCancelHold(hold.pickupCode));
      setActionBanner(null);
      await Promise.all([
        refreshCounters(),
        loadStaffLoans(activeCounterId),
        refreshCounterOperationalData(activeCounterId),
      ]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      setHoldsInlineError(translateProblemError(t, error));
      handleApiError(error, 'staff');
      void Promise.all([
        refreshCounters(),
        loadStaffLoans(activeCounterId),
        refreshCounterOperationalData(activeCounterId),
      ]);
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const parseReturnedChargePercent = (): number | undefined => {
    const trimmed = returnedChargeDraft.trim();
    if (!trimmed) {
      return undefined;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
      return undefined;
    }
    return parsed;
  };

  const handleReturnLoan = async (targetLoanId?: number) => {
    const id = targetLoanId ?? Number(loanIdDraft);
    if (isBusyRef.current || isBusy || !Number.isFinite(id) || id <= 0 || activeCounterId === null) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    setReturnInlineError(null);
    try {
      const parsedCharge = parseReturnedChargePercent();
      const updated = await staffReturnLoan(
        id,
        {
          counterId: activeCounterId,
          conditionNote: conditionNote.trim() || undefined,
          returnedUnitStatus,
          ...(parsedCharge !== undefined ? { returnedChargePercent: parsedCharge } : {}),
        },
        apiClient,
      );
      upsertTrackedLoan(updated);
      setConfirmingReturnLoanId(null);
      setSuccessMessage(t.staff.actionSuccessReturn(updated.loanId));
      setActionBanner(null);
      if (String(updated.loanId) === loanIdDraft.trim()) {
        setLoanIdDraft('');
        setConditionNote('');
      }
      setReturnedUnitStatus('CHARGING');
      setReturnedChargeDraft('');
      if (matchedReturnLoan?.loanId === updated.loanId) {
        setMatchedReturnLoan(null);
        setReturnLookupQuery('');
        setLookupEmptyNotice(null);
      }
      await Promise.all([
        refreshCounters(),
        loadStaffLoans(activeCounterId),
        refreshCounterOperationalData(activeCounterId),
      ]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      setReturnInlineError(translateProblemError(t, error));
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleSwapLoan = async (targetLoanId?: number) => {
    const id = targetLoanId ?? Number(loanIdDraft);
    if (isBusyRef.current || isBusy || !Number.isFinite(id) || id <= 0 || activeCounterId === null) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    setReturnInlineError(null);
    try {
      const parsedCharge = parseReturnedChargePercent();
      const updated = await staffSwapLoan(
        id,
        {
          counterId: activeCounterId,
          returnedUnitStatus,
          ...(parsedCharge !== undefined ? { returnedChargePercent: parsedCharge } : {}),
        },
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
      setReturnedUnitStatus('CHARGING');
      setReturnedChargeDraft('');
      await Promise.all([
        refreshCounters(),
        loadStaffLoans(activeCounterId),
        refreshCounterOperationalData(activeCounterId),
      ]);
      if (studentCode) {
        void refreshStudentState(studentCode);
      }
    } catch (error) {
      setReturnInlineError(translateProblemError(t, error));
      handleApiError(error, 'staff');
    } finally {
      isBusyRef.current = false;
      setIsBusy(false);
    }
  };

  const handleUpdateUnitStatus = async (unit: BatteryUnitDto, nextStatus: BatteryUnitStatus) => {
    if (isBusyRef.current || isBusy || unit.status === 'LOANED' || activeCounterId === null) {
      return;
    }
    isBusyRef.current = true;
    setIsBusy(true);
    setSuccessMessage(null);
    try {
      const updated = await patchStaffCounterUnit(
        activeCounterId,
        unit.id,
        {
          status: nextStatus,
          ...(nextStatus === 'AVAILABLE' ? { chargePercent: 100 } : {}),
        },
        apiClient,
      );
      setCounterUnits((prev) =>
        (prev ?? []).map((item) => (item.id === updated.id ? updated : item)),
      );
      setSuccessMessage(
        t.staff.unitUpdatedSuccess(
          updated.serialCode,
          t.staff.unitStatuses[updated.status],
        ),
      );
      setActionBanner(null);
      await refreshCounters();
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
    if (isBusyRef.current || isBusy || isZeroRestock || activeCounterId === null) {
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

  const counterSelectOptions = useMemo<readonly SelectOption<string>[]>(
    () =>
      counters.map((counter) => ({
        value: String(counter.id),
        label: `${counter.code} (${counter.availableBatteries}/${counter.totalBatteries})`,
      })),
    [counters],
  );

  const checkoutDurationOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      {
        value: '',
        label: t.staff.requestedDurationDefaultOption(
          effectivePolicy.defaultDurationMinutes ?? 120,
        ),
      },
      ...(effectivePolicy.allowedDurationsMinutes ?? [30, 60, 90, 120])
        .filter((mins) => mins <= (effectivePolicy.maxLoanDurationMinutes ?? 120))
        .map((mins) => ({
          value: String(mins),
          label: t.lending.durationOption(mins),
        })),
    ],
    [
      effectivePolicy.allowedDurationsMinutes,
      effectivePolicy.defaultDurationMinutes,
      effectivePolicy.maxLoanDurationMinutes,
      t.lending,
      t.staff,
    ],
  );

  const returnUnitStatusOptions = useMemo<readonly SelectOption<ReturnedUnitStatus>[]>(
    () => [
      { value: 'CHARGING', label: t.staff.unitStatusCharging },
      { value: 'DAMAGED', label: t.staff.unitStatusDamaged },
      { value: 'AVAILABLE', label: t.staff.unitStatusAvailable },
    ],
    [
      t.staff.unitStatusAvailable,
      t.staff.unitStatusCharging,
      t.staff.unitStatusDamaged,
    ],
  );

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
            {isAdmin ? (
              <div className="pl-ws-staff-counter-control">
                <label htmlFor={activeCounterSelectId} className="pl-ws-label">
                  {t.staff.counterSelectLabel}
                </label>
                <Select
                  id={activeCounterSelectId}
                  data-testid="staff-active-counter-select"
                  ariaLabel={t.staff.counterSelectLabel}
                  className="pl-ws-select"
                  tabular
                  options={counterSelectOptions}
                  value={activeCounterId !== null ? String(activeCounterId) : ''}
                  onChange={(rawCounterId) => {
                    const nextId = Number(rawCounterId);
                    activeCounterIdRef.current = nextId;
                    loansAbortRef.current?.abort();
                    loansRequestSeqRef.current += 1;
                    setServerLoans([]);
                    setPendingHolds([]);
                    setCounterUnits([]);
                    setHoldsInlineError(null);
                    setCheckoutInlineError(null);
                    setReturnInlineError(null);
                    setMatchedReturnLoan(null);
                    setLookupEmptyNotice(null);
                    setConfirmingReturnLoanId(null);
                    setIsLoadingLoans(true);
                    setSelectedCounterId(nextId);
                  }}
                />
              </div>
            ) : (
              <span className="pl-chip pl-tabular" data-testid="staff-assigned-counter-lock">
                {t.staff.assignedCounterLocked(activeCounterCode ?? 'D9-T1')}
              </span>
            )}
            <span className="pl-chip pl-chip-up pl-tabular">
              {t.staff.sessionBadge(activeCounterCode ?? 'D9-T1')}
            </span>
            {activeCounter && (
              <>
                <span
                  className="pl-chip pl-tabular"
                  data-testid="staff-header-stock-batteries"
                >
                  {t.lending.stockBatteries(
                    activeCounter.availableBatteries,
                    activeCounter.totalBatteries,
                  )}
                </span>
                <span
                  className="pl-chip pl-tabular"
                  data-testid="staff-header-stock-cords"
                >
                  {t.lending.stockCords(
                    activeCounter.availableExtensionCords,
                    activeCounter.totalExtensionCords,
                  )}
                </span>
              </>
            )}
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

      <section className="pl-panel" aria-labelledby="pl-staff-holds-heading" data-testid="staff-pending-holds-panel">
        <div className="pl-panel-header">
          <h3 id="pl-staff-holds-heading" className="pl-panel-title">
            <Icon name="pl-clock" size={20} />
            <span>{t.staff.pendingHoldsHeading}</span>
          </h3>
          {staffLendingSettings && (
            <span className="pl-chip">
              {staffLendingSettings.allowWalkInUnregisteredCheckout
                ? t.staff.walkInPolicyEnabled
                : t.staff.walkInPolicyDisabled}
            </span>
          )}
        </div>
        {!Array.isArray(pendingHolds) || pendingHolds.length === 0 ? (
          <p className="pl-note pl-ws-compact-note" role="status">
            {t.staff.pendingHoldsEmpty}
          </p>
        ) : (
          <div className="pl-ws-staff-loans-grid">
            {pendingHolds.map((hold) => (
              <article key={hold.holdId} className="pl-ws-staff-loan-card">
                <div className="pl-ws-staff-loan-main">
                  <strong className="pl-tabular">
                    {hold.pickupCode}
                    {hold.studentName ? ` · ${hold.studentName}` : ''}
                  </strong>
                  <span className="pl-note pl-tabular">
                    {t.staff.pendingHoldMeta(
                      hold.studentCode,
                      formatHoChiMinhTime(hold.expiresAt, language),
                    )}
                    {hold.requestedLoanMinutes !== undefined
                      ? ` · ${t.staff.requestedDurationMeta(hold.requestedLoanMinutes)}`
                      : ''}
                  </span>
                </div>
                <div className="pl-staff-hold-actions">
                  <button
                    type="button"
                    className="pl-btn pl-btn-primary pl-ws-compact-btn"
                    disabled={isBusy || rateLimited}
                    data-testid={`staff-hold-checkout-${hold.holdId}`}
                    onClick={() => void handleCheckoutHold(hold)}
                  >
                    <Icon name="pl-check" size={16} />
                    <span>{t.staff.checkoutHoldAction}</span>
                  </button>
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    disabled={isBusy || rateLimited}
                    data-testid={`staff-hold-cancel-${hold.holdId}`}
                    onClick={() => void handleCancelPendingHold(hold)}
                  >
                    <Icon name="pl-close" size={16} />
                    <span>{t.staff.cancelHoldAction}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        {holdsInlineError && (
          <p className="pl-ws-inline-error" role="alert">
            {holdsInlineError}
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
                onChange={(event) => {
                  setStudentOrQr(event.target.value);
                  setCheckoutInlineError(null);
                }}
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
                onChange={(event) => {
                  setHoldIdDraft(event.target.value);
                  setCheckoutInlineError(null);
                }}
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={checkoutDurationId} className="pl-ws-label">
                {t.staff.requestedDurationLabel}
              </label>
              <Select
                id={checkoutDurationId}
                className="pl-ws-select"
                tabular
                ariaLabel={t.staff.requestedDurationLabel}
                options={checkoutDurationOptions}
                value={checkoutDurationMinutes}
                onChange={(nextValue) => {
                  setCheckoutDurationMinutes(nextValue);
                  setCheckoutInlineError(null);
                }}
                data-testid="staff-checkout-duration"
              />
            </div>

            <label htmlFor={checkoutCordId} className="pl-ws-checkbox-pill">
              <input
                id={checkoutCordId}
                type="checkbox"
                checked={checkoutNeedCord}
                onChange={(event) => {
                  setCheckoutNeedCord(event.target.checked);
                  setCheckoutInlineError(null);
                }}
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
            {checkoutInlineError && (
              <p className="pl-ws-inline-error" role="alert">
                {checkoutInlineError}
              </p>
            )}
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
                  onChange={(event) => {
                    setReturnLookupQuery(event.target.value);
                    setReturnInlineError(null);
                  }}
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
                onChange={(event) => {
                  setLoanIdDraft(event.target.value);
                  setReturnInlineError(null);
                }}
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
                onChange={(event) => {
                  setConditionNote(event.target.value);
                  setReturnInlineError(null);
                }}
                maxLength={250}
              />
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={returnUnitStatusId} className="pl-ws-label">
                {t.staff.returnUnitStatusLabel}
              </label>
              <Select
                id={returnUnitStatusId}
                data-testid="staff-return-unit-status"
                className="pl-ws-select"
                ariaLabel={t.staff.returnUnitStatusLabel}
                options={returnUnitStatusOptions}
                value={returnedUnitStatus}
                onChange={(nextValue) => {
                  setReturnedUnitStatus(nextValue);
                  setReturnInlineError(null);
                }}
              />
              <span className="pl-note pl-ws-compact-note">{t.staff.swapUnitStatusLabel}</span>
            </div>

            <div className="pl-ws-form-row">
              <label htmlFor={returnedChargeId} className="pl-ws-label">
                {t.staff.returnedChargeLabel}
              </label>
              <input
                id={returnedChargeId}
                type="number"
                min={0}
                max={100}
                className="pl-ws-input pl-tabular"
                value={returnedChargeDraft}
                onChange={(event) => {
                  setReturnedChargeDraft(event.target.value);
                  setReturnInlineError(null);
                }}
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
            {returnInlineError && (
              <p className="pl-ws-inline-error" role="alert">
                {returnInlineError}
              </p>
            )}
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

            {staffLendingSettings && (
              <p className="pl-note pl-ws-compact-note">
                {t.staff.restockCapHint(staffLendingSettings.maxRestockDelta)}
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
              {displayedLoans.map((loan) => {
                const isConfirmingReturn = confirmingReturnLoanId === loan.loanId;
                return (
                  <li key={loan.loanId} className="pl-ws-staff-loan-row">
                    <span className="pl-tabular">
                      #{loan.loanId} · {loan.studentCode} · {loan.batterySerial} ·{' '}
                      {formatHoChiMinhTime(loan.dueAt, language).slice(0, 5)}
                    </span>
                    <span
                      className={`pl-chip ${
                        loan.status === 'OVERDUE' ? 'pl-chip-down' : 'pl-chip-up'
                      }`}
                    >
                      {t.lending.loanStatuses[loan.status]}
                    </span>
                    <div className="pl-ws-staff-row-actions">
                      {isConfirmingReturn ? (
                        <>
                          <button
                            type="button"
                            className="pl-btn pl-btn-primary pl-ws-compact-btn"
                            data-testid={`staff-return-confirm-${loan.loanId}`}
                            disabled={isBusy || rateLimited}
                            onClick={() => void handleReturnLoan(loan.loanId)}
                          >
                            <Icon name="pl-check" size={16} />
                            <span>{t.staff.returnButton}</span>
                          </button>
                          <button
                            type="button"
                            className="pl-btn pl-ws-compact-btn"
                            data-testid={`staff-return-cancel-${loan.loanId}`}
                            disabled={isBusy}
                            onClick={() => setConfirmingReturnLoanId(null)}
                          >
                            <Icon name="pl-close" size={16} />
                            <span>{t.common.cancel}</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
                            data-testid={`staff-return-trigger-${loan.loanId}`}
                            aria-label={t.staff.returnButton}
                            title={t.staff.returnButton}
                            disabled={isBusy || rateLimited}
                            onClick={() => setConfirmingReturnLoanId(loan.loanId)}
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
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <section className="pl-panel" aria-labelledby="pl-staff-units-heading" data-testid="staff-units-panel">
        <div className="pl-panel-header">
          <h4 id="pl-staff-units-heading" className="pl-ws-subheading">
            {t.staff.unitsInventoryHeading}
          </h4>
        </div>
        {!Array.isArray(counterUnits) || counterUnits.length === 0 ? (
          <p className="pl-note pl-ws-compact-note" role="status">
            {t.staff.unitsInventoryEmpty}
          </p>
        ) : (
          <div className="pl-ws-staff-loans-grid">
            {counterUnits.map((unit: BatteryUnitDto) => (
              <article key={unit.id} className="pl-ws-staff-loan-card">
                <div className="pl-ws-staff-loan-main">
                  <strong className="pl-mono pl-tabular">{unit.serialCode}</strong>
                  <span className="pl-note pl-tabular">
                    {t.staff.unitStatuses[unit.status]} · {unit.chargePercent}%
                  </span>
                </div>
                <div className="pl-ws-staff-loan-actions">
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    disabled={isBusy || rateLimited || unit.status === 'LOANED' || unit.status === 'AVAILABLE'}
                    data-testid={`staff-unit-available-${unit.id}`}
                    onClick={() => void handleUpdateUnitStatus(unit, 'AVAILABLE')}
                  >
                    {t.staff.unitMarkAvailable}
                  </button>
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    disabled={isBusy || rateLimited || unit.status === 'LOANED' || unit.status === 'CHARGING'}
                    data-testid={`staff-unit-charging-${unit.id}`}
                    onClick={() => void handleUpdateUnitStatus(unit, 'CHARGING')}
                  >
                    {t.staff.unitMarkCharging}
                  </button>
                  <button
                    type="button"
                    className="pl-btn pl-ws-compact-btn"
                    disabled={isBusy || rateLimited || unit.status === 'LOANED' || unit.status === 'DAMAGED'}
                    data-testid={`staff-unit-damaged-${unit.id}`}
                    onClick={() => void handleUpdateUnitStatus(unit, 'DAMAGED')}
                  >
                    {t.staff.unitMarkDamaged}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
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

      <StaffCheckoutConfirmModal
        isOpen={pendingCheckout !== null}
        preview={pendingCheckout?.preview ?? null}
        isSubmitting={isConfirmSubmitting}
        errorMessage={confirmModalError}
        onConfirm={handleConfirmCheckout}
        onClose={handleCloseCheckoutConfirmModal}
      />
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
