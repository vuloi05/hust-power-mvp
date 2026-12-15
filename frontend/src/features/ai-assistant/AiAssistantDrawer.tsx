import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  confirmAiAction,
  extendLoan,
  getAiHistory,
  isAbortError,
  resolveAiRequestError,
  sanitizeAiRichCards,
  streamAiChat,
} from '../../api';
import { ApiError } from '../../api/problemDetail';
import type {
  AiChatContext,
  AiHistoryConversation,
  AiHoldQrCard,
  AiLink,
  AiPendingAction,
  AiRichCard,
  AiRole,
  HoldResponse,
  HoldStatus,
} from '../../api/types';
import { hasActiveBrandSplash } from '../../components/BrandSplash';
import { Icon } from '../../components/Icon';
import { focusModalInitialElement } from '../../components/Layout';
import { systemNowMs, useClock } from '../../config/clock';
import { formatLocaleTimestamp, translateProblemError, useI18n } from '../../i18n';
import { Link } from '../../router';
import { useAuth } from '../auth';
import { HoldQrModal } from '../lending/HoldQrModal';
import type { WorkspaceController } from '../workspace';
import { useTickNow } from '../workspace/useTickNow';
import { AiActionCard, isSafeAiLink } from './AiActionCard';
import {
  AiRichCardList,
  reconcileHoldQrCard,
  resolveAiToolLabel,
  resolveCounterDisplayName,
  resolveSafeDisplayName,
} from './AiRichCard';
import { AiRobotSvg2D } from './AiRobotSvg2D';
import './aiAssistant.css';

export interface AiChatMessageItem {
  readonly id: string;
  readonly role: 'user' | 'assistant' | 'tool';
  readonly content: string;
  readonly createdAt?: string | null;
  readonly toolsUsed?: readonly string[];
  readonly pendingAction?: AiPendingAction | null;
  readonly links?: readonly AiLink[];
  readonly cards?: readonly AiRichCard[];
  readonly isStreaming?: boolean;
}

export interface AiAssistantDrawerProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly triggerRef?: RefObject<HTMLButtonElement | null>;
  readonly fallbackTriggerRef?: RefObject<HTMLButtonElement | null>;
  readonly workspace: WorkspaceController;
  readonly uiContext: AiChatContext;
  readonly hasMobileNav?: boolean;
  readonly onStreamingChange?: (isStreaming: boolean) => void;
}

const ONBOARDING_MODAL_TITLE_ID = 'pl-onboarding-title';
const MAX_COMPOSER_HEIGHT_PX = 108;
const MAX_TRACKED_HOLD_OUTCOMES = 20;

function recordBoundedHoldOutcome(
  prev: Readonly<Record<number, HoldStatus>>,
  holdId: number,
  status: HoldStatus,
): Readonly<Record<number, HoldStatus>> {
  if (prev[holdId] === status) {
    return prev;
  }
  const entries = Object.entries(prev)
    .filter(([k]) => Number(k) !== holdId)
    .slice(-(MAX_TRACKED_HOLD_OUTCOMES - 1));
  return {
    ...Object.fromEntries(entries),
    [holdId]: status,
  };
}

function AiToolSourcesDisclosure({
  toolsUsed,
}: {
  readonly toolsUsed: readonly string[];
}) {
  const { t } = useI18n();
  const uniqueLabels = Array.from(
    new Set(toolsUsed.map((toolName) => resolveAiToolLabel(t, toolName))),
  );
  if (uniqueLabels.length === 0) {
    return null;
  }
  const summaryText =
    uniqueLabels.length === 1
      ? t.ai.checkedSourcesSingle(uniqueLabels[0]!)
      : t.ai.checkedSourcesMultiple(uniqueLabels.length, uniqueLabels.join(', '));

  return (
    <details className="pl-ai-sources-disclosure" aria-label={t.ai.toolsUsedLabel}>
      <summary className="pl-ai-sources-summary">
        <Icon name="pl-layers" size={16} />
        <span className="pl-ai-sources-summary-text">{summaryText}</span>
        <Icon name="pl-chevron-down" size={16} className="pl-ai-sources-chevron" />
      </summary>
      <ul className="pl-ai-sources-list" aria-label={t.ai.checkedSourcesHeading}>
        {uniqueLabels.map((label) => (
          <li key={label} className="pl-chip">
            {label}
          </li>
        ))}
      </ul>
    </details>
  );
}

function isExitingOnboardingModal(dialog: Element): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  if (document.body?.dataset.plGuideModalState !== 'closed') {
    return false;
  }
  return (
    dialog.getAttribute('aria-labelledby') === ONBOARDING_MODAL_TITLE_ID ||
    dialog.querySelector('.pl-onboarding-card') !== null
  );
}

export function hasActiveAriaModalDialog(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  for (const dialog of dialogs) {
    if (!isExitingOnboardingModal(dialog)) {
      return true;
    }
  }
  return false;
}

function isFocusableTriggerElement(
  el: HTMLButtonElement | null | undefined,
): el is HTMLButtonElement {
  if (!el || !el.isConnected || el.disabled) {
    return false;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    let current: HTMLElement | null = el;
    while (current) {
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
      current = current.parentElement;
    }
  }
  return true;
}

export function resolveAiRole(
  authStatus: 'loading' | 'authenticated' | 'unauthenticated',
  userRole?: 'STUDENT' | 'STAFF' | 'ADMIN' | null,
): AiRole {
  if (authStatus !== 'authenticated' || !userRole) {
    return 'ANONYMOUS';
  }
  switch (userRole) {
    case 'STUDENT':
      return 'ROLE_STUDENT';
    case 'STAFF':
      return 'ROLE_STAFF';
    case 'ADMIN':
      return 'ROLE_ADMIN';
  }
}

function renderSafeFormattedLine(line: string, keyPrefix: string): ReactNode {
  // Tokenize **bold** and `code` strictly as React nodes (zero HTML injection).
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={key} className="pl-ai-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

function renderSafeText(content: string): ReactNode {
  const paragraphs = content.split(/\n{2,}/);
  return paragraphs.map((paragraph, pIdx) => {
    const lines = paragraph.split('\n');
    return (
      <p key={`p-${pIdx}`}>
        {lines.map((line, lIdx) => (
          <Fragment key={`l-${pIdx}-${lIdx}`}>
            {lIdx > 0 && <br />}
            {renderSafeFormattedLine(line, `p-${pIdx}-l-${lIdx}`)}
          </Fragment>
        ))}
      </p>
    );
  });
}

export function AiAssistantDrawer(props: AiAssistantDrawerProps) {
  const auth = useAuth();
  const isAuthenticated = auth.status === 'authenticated' && auth.user !== null;
  const userIdentityKey = isAuthenticated
    ? `${auth.user?.username ?? ''}:${auth.user?.role ?? ''}`
    : 'anonymous';

  return <AiAssistantDrawerInner key={userIdentityKey} {...props} />;
}

function AiAssistantDrawerInner({
  isOpen,
  onClose,
  triggerRef,
  fallbackTriggerRef,
  workspace,
  uiContext,
  hasMobileNav = false,
  onStreamingChange,
}: AiAssistantDrawerProps) {
  const { language, t } = useI18n();
  const auth = useAuth();
  const reducedMotion = useReducedMotion() ?? false;

  const titleId = useId();
  const inputId = useId();
  const historyMenuId = useId();
  const drawerRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const historyBtnRef = useRef<HTMLButtonElement | null>(null);
  const historyPopoverRef = useRef<HTMLDivElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const confirmingActionsRef = useRef<Set<string>>(new Set());
  const extendingLoanRef = useRef<boolean>(false);
  const isSendingRef = useRef<boolean>(false);
  const hasLoadedHistoryRef = useRef<boolean>(false);
  const prevOpenRef = useRef<boolean>(false);
  const closedByOutsidePointerRef = useRef<boolean>(false);
  const qrReturnFocusRef = useRef<HTMLButtonElement | null>(null);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<readonly AiHistoryConversation[]>([]);
  const [messages, setMessages] = useState<readonly AiChatMessageItem[]>([]);
  const [draft, setDraft] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [qrModalCard, setQrModalCard] = useState<AiHoldQrCard | null>(null);
  const [isQrSyncing, setIsQrSyncing] = useState<boolean>(false);
  const [isExtendingLoan, setIsExtendingLoan] = useState<boolean>(false);
  const [prevActiveHold, setPrevActiveHold] = useState<HoldResponse | null>(
    workspace.lendingStatus.activeHold,
  );
  const [trackedHoldOutcomes, setTrackedHoldOutcomes] = useState<
    Readonly<Record<number, HoldStatus>>
  >({});
  const focusHistoryOnOpenRef = useRef<'first' | 'last' | null>(null);
  const [prevOpenForHistory, setPrevOpenForHistory] = useState<boolean>(isOpen);
  if (prevOpenForHistory !== isOpen) {
    setPrevOpenForHistory(isOpen);
    if (!isOpen && isHistoryOpen) {
      setIsHistoryOpen(false);
    }
  }
  const [liveStatusLabel, setLiveStatusLabel] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<{
    readonly message: string;
    readonly showSignIn: boolean;
  } | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [confirmingActionIds, setConfirmingActionIds] = useState<readonly string[]>([]);

  const isHistoryOpenRef = useRef<boolean>(isHistoryOpen);
  useLayoutEffect(() => {
    isHistoryOpenRef.current = isHistoryOpen;
  }, [isHistoryOpen]);

  useEffect(() => {
    if (!isHistoryOpen || typeof document === 'undefined') {
      return;
    }
    const targetMode = focusHistoryOnOpenRef.current;
    focusHistoryOnOpenRef.current = null;
    if (!targetMode) {
      return;
    }
    const items = historyPopoverRef.current?.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled])',
    );
    if (items && items.length > 0) {
      const target = targetMode === 'last' ? items[items.length - 1] : items[0];
      target?.focus();
    }
  }, [isHistoryOpen]);

  const handleHistoryMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      historyPopoverRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ) ?? [],
    );
    if (items.length === 0) {
      if (event.key === 'Tab') {
        setIsHistoryOpen(false);
      }
      return;
    }
    const activeIndex = items.findIndex((item) => item === document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIndex = activeIndex >= 0 ? (activeIndex + 1) % items.length : 0;
      items[nextIndex]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prevIndex =
        activeIndex >= 0 ? (activeIndex - 1 + items.length) % items.length : items.length - 1;
      items[prevIndex]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      setIsHistoryOpen(false);
    }
  };

  const aiRole = resolveAiRole(auth.status, auth.user?.role);
  const isAuthenticated = auth.status === 'authenticated' && auth.user !== null;
  const isStudentRole = isAuthenticated && aiRole === 'ROLE_STUDENT';
  const authStudentCode = auth.user?.studentCode ?? null;
  const displayName = resolveSafeDisplayName(auth.user?.displayName, auth.user?.username);

  const hasLiveRichCard =
    isOpen &&
    isStudentRole &&
    messages.some((msg) => (msg.cards?.length ?? 0) > 0);
  const { nowMs } = useClock();
  const localTickNowMs = useTickNow(hasLiveRichCard || qrModalCard !== null);
  const effectiveNowMs = nowMs !== systemNowMs ? localTickNowMs : workspace.tickNowMs;

  const currentHold = workspace.lendingStatus.activeHold;
  if (prevActiveHold !== currentHold) {
    setPrevActiveHold(currentHold);
    if (currentHold && currentHold.status !== 'HELD') {
      setTrackedHoldOutcomes((prev) =>
        recordBoundedHoldOutcome(prev, currentHold.holdId, currentHold.status),
      );
    }
    if (prevActiveHold && prevActiveHold.status === 'HELD' && currentHold?.holdId !== prevActiveHold.holdId) {
      const heldAtMs = Date.parse(prevActiveHold.heldAt);
      const convertedToLoan = [
        ...(workspace.lendingStatus.activeLoan ? [workspace.lendingStatus.activeLoan] : []),
        ...workspace.lendingStatus.history,
      ].some((loan) => {
        if (loan.counterCode.trim().toUpperCase() !== prevActiveHold.counterCode.trim().toUpperCase()) {
          return false;
        }
        const checkedOutMs = Date.parse(loan.checkedOutAt);
        return (
          Number.isFinite(checkedOutMs) &&
          (!Number.isFinite(heldAtMs) || checkedOutMs >= heldAtMs - 5_000)
        );
      });

      const expiresMs = Date.parse(prevActiveHold.expiresAt);
      const inferredOutcome: HoldStatus = convertedToLoan
        ? 'CONVERTED'
        : Number.isFinite(expiresMs) && effectiveNowMs >= expiresMs
          ? 'EXPIRED'
          : 'CANCELLED';

      setTrackedHoldOutcomes((prev) =>
        recordBoundedHoldOutcome(prev, prevActiveHold.holdId, inferredOutcome),
      );
    }
  }

  const loadHistory = useCallback(
    async (targetConversationId?: string) => {
      if (!isAuthenticated) {
        return;
      }
      historyAbortRef.current?.abort();
      const controller = new AbortController();
      historyAbortRef.current = controller;
      setIsLoadingHistory(true);
      try {
        const res = await getAiHistory(
          targetConversationId,
          workspace.apiClient,
          controller.signal,
        );
        if (controller.signal.aborted) {
          return;
        }
        setConversations(res.conversations ?? []);
        if (targetConversationId) {
          setConversationId(res.conversationId || targetConversationId);
          setMessages(
            res.messages.map((item, idx) => ({
              id: `hist-${item.id ?? idx}`,
              role:
                item.role === 'user' || item.role === 'tool'
                  ? item.role
                  : 'assistant',
              content: item.content,
              createdAt: item.createdAt ?? null,
              toolsUsed: item.toolsUsed ?? [],
              pendingAction: item.pendingAction ?? null,
              links: item.links ?? [],
              cards: sanitizeAiRichCards(item.cards),
            })),
          );
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          return;
        }
        const resolution = await resolveAiRequestError({
          error,
          apiClient: workspace.apiClient,
          t,
          signal: controller.signal,
          onUnauthorized: auth.notifyUnauthorized,
        });
        if (controller.signal.aborted) {
          return;
        }
        setErrorBanner({
          message: resolution.message,
          showSignIn: resolution.kind === 'unauthorized',
        });
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingHistory(false);
        }
      }
    },
    [auth, isAuthenticated, t, workspace.apiClient],
  );

  // Lazy-load history only when the user actually opens the drawer.
  useEffect(() => {
    if (!isOpen || !isAuthenticated || hasLoadedHistoryRef.current) {
      return;
    }
    hasLoadedHistoryRef.current = true;
    void loadHistory();
  }, [isAuthenticated, isOpen, loadHistory]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
      historyAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    onStreamingChange?.(isSending);
  }, [isSending, onStreamingChange]);

  useEffect(() => {
    return () => {
      onStreamingChange?.(false);
    };
  }, [onStreamingChange]);

  // Auto-resize composer textarea cleanly between 1 line and MAX_COMPOSER_HEIGHT_PX.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) {
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_COMPOSER_HEIGHT_PX)}px`;
  }, [draft, isOpen]);

  const lastMessageContent = messages[messages.length - 1]?.content ?? '';
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const container = messagesContainerRef.current;
    if (container && container.scrollHeight > 0) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    if (messagesEndRef.current && typeof messagesEndRef.current.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({
        block: 'end',
        behavior: reducedMotion || isSending ? 'auto' : 'smooth',
      });
    }
  }, [isOpen, isSending, messages.length, lastMessageContent, liveStatusLabel, errorBanner, reducedMotion]);

  // Initial focus, Escape + outside pointerdown dismissal, and focus restoration.
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    if (!isOpen) {
      if (prevOpenRef.current) {
        prevOpenRef.current = false;
        const skipRestore = closedByOutsidePointerRef.current;
        closedByOutsidePointerRef.current = false;
        if (!skipRestore && !hasActiveAriaModalDialog() && !hasActiveBrandSplash()) {
          const preferredOpener = triggerRef?.current;
          if (isFocusableTriggerElement(preferredOpener)) {
            preferredOpener.focus();
          } else if (isFocusableTriggerElement(fallbackTriggerRef?.current)) {
            fallbackTriggerRef.current.focus();
          }
        }
      }
      return undefined;
    }

    prevOpenRef.current = true;
    closedByOutsidePointerRef.current = false;
    if (!hasActiveAriaModalDialog() && !hasActiveBrandSplash()) {
      focusModalInitialElement(drawerRef.current, inputRef.current);
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      if (hasActiveAriaModalDialog() || hasActiveBrandSplash()) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (isHistoryOpenRef.current) {
        setIsHistoryOpen(false);
        historyBtnRef.current?.focus();
        return;
      }
      closedByOutsidePointerRef.current = false;
      onClose();
    };

    const handlePointerDown = (event: PointerEvent): void => {
      if (hasActiveAriaModalDialog()) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (drawerRef.current?.contains(target)) {
        if (
          isHistoryOpenRef.current &&
          !historyPopoverRef.current?.contains(target) &&
          !historyBtnRef.current?.contains(target)
        ) {
          setIsHistoryOpen(false);
        }
        return;
      }
      if (
        triggerRef?.current?.contains(target) ||
        fallbackTriggerRef?.current?.contains(target)
      ) {
        return;
      }
      // Avoid closing during pointerdown on any AI trigger so its click handler toggles cleanly.
      if (target instanceof Element && target.closest('[data-pl-ai-trigger="true"]')) {
        return;
      }
      setIsHistoryOpen(false);
      closedByOutsidePointerRef.current = true;
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [fallbackTriggerRef, isOpen, onClose, triggerRef]);

  const handleCloseDrawer = useCallback(() => {
    setIsHistoryOpen(false);
    closedByOutsidePointerRef.current = false;
    onClose();
  }, [onClose]);

  const handleNewConversation = () => {
    const activeStream = streamAbortRef.current;
    streamAbortRef.current = null;
    activeStream?.abort();
    historyAbortRef.current?.abort();
    isSendingRef.current = false;
    setIsSending(false);
    setIsLoadingHistory(false);
    setIsHistoryOpen(false);
    setLiveStatusLabel(null);
    setConversationId(null);
    setMessages([]);
    setErrorBanner(null);
    setLastFailedPrompt(null);
    inputRef.current?.focus();
  };

  const handleStopStreaming = () => {
    const activeStream = streamAbortRef.current;
    streamAbortRef.current = null;
    activeStream?.abort();
    isSendingRef.current = false;
    setIsSending(false);
    setLiveStatusLabel(null);
  };

  const submitPrompt = useCallback(
    async (rawText: string, options?: { readonly skipAppendUser?: boolean }) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSendingRef.current) {
        return;
      }

      isSendingRef.current = true;
      setIsSending(true);
      setIsHistoryOpen(false);
      setErrorBanner(null);
      setLastFailedPrompt(null);
      setLiveStatusLabel(t.ai.streamingLabel);

      const userMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const assistantMsgId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      setMessages((prev) => [
        ...prev,
        ...(options?.skipAppendUser
          ? []
          : [{ id: userMsgId, role: 'user' as const, content: trimmed }]),
        {
          id: assistantMsgId,
          role: 'assistant' as const,
          content: '',
          toolsUsed: [],
          links: [],
          isStreaming: true,
        },
      ]);
      if (!options?.skipAppendUser) {
        setDraft('');
      } else {
        setDraft((prev) => (prev.trim() === trimmed ? '' : prev));
      }

      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;

      let activeConvId = conversationId;
      let streamedText = '';
      let streamedAction: AiPendingAction | null = null;

      try {
        const result = await streamAiChat({
          request: {
            message: trimmed,
            conversationId: activeConvId ?? undefined,
            language,
            stream: true,
            context: uiContext,
          },
          getLanguage: () => language,
          getAuthToken: workspace.getAiAuthToken,
          refreshAuth: workspace.refreshAiAuthToken,
          signal: controller.signal,
          onMeta: (meta) => {
            if (meta.conversationId) {
              activeConvId = meta.conversationId;
              setConversationId(meta.conversationId);
            }
          },
          onStatus: (status) => {
            setLiveStatusLabel(`${t.ai.toolStatusPrefix}: ${status.label}`);
          },
          onDelta: (delta) => {
            if (delta.text) {
              streamedText += delta.text;
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMsgId ? { ...msg, content: streamedText } : msg,
                ),
              );
            }
          },
          onAction: (action) => {
            streamedAction = action;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId ? { ...msg, pendingAction: action } : msg,
              ),
            );
          },
          onDone: (done) => {
            if (done.conversationId) {
              activeConvId = done.conversationId;
              setConversationId(done.conversationId);
            }
            const resolvedReply = done.reply || streamedText;
            const resolvedAction = done.pendingAction ?? streamedAction;
            const resolvedCards = sanitizeAiRichCards(done.cards);
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId
                  ? {
                      ...msg,
                      content: resolvedReply,
                      toolsUsed: done.toolsUsed,
                      pendingAction: resolvedAction,
                      stateChanged: done.stateChanged,
                      links: done.links,
                      cards: resolvedCards,
                      isStreaming: false,
                    }
                  : msg,
              ),
            );
            if (done.stateChanged.length > 0) {
              workspace.applyAiStateChanges(done.stateChanged);
            }
          },
        });

        if (!result && !controller.signal.aborted) {
          const unexpectedErr = new ApiError({
            status: 502,
            code: 'UNEXPECTED_RESPONSE',
          });
          const resolution = await resolveAiRequestError({
            error: unexpectedErr,
            apiClient: workspace.apiClient,
            t,
            signal: controller.signal,
            onUnauthorized: auth.notifyUnauthorized,
          });
          if (controller.signal.aborted) {
            return;
          }
          setErrorBanner({
            message: resolution.message,
            showSignIn: false,
          });
          setLastFailedPrompt(trimmed);
          if (streamedText.trim().length > 0) {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId ? { ...msg, isStreaming: false } : msg,
              ),
            );
          } else {
            setDraft((prev) => (prev.trim().length === 0 ? trimmed : prev));
            setMessages((prev) =>
              prev.filter((msg) => msg.id !== assistantMsgId),
            );
          }
          return;
        }

        if (isAuthenticated && !controller.signal.aborted) {
          void getAiHistory(undefined, workspace.apiClient)
            .then((hist) => {
              setConversations(hist.conversations ?? []);
            })
            .catch(() => {
              // Non-fatal background refresh of conversation list.
            });
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, isStreaming: false } : msg,
            ),
          );
          return;
        }
        const resolution = await resolveAiRequestError({
          error,
          apiClient: workspace.apiClient,
          t,
          signal: controller.signal,
          onUnauthorized: auth.notifyUnauthorized,
        });
        if (controller.signal.aborted) {
          return;
        }
        const showSignIn =
          resolution.kind === 'unauthorized' ||
          (error instanceof ApiError && error.code === 'FORBIDDEN_GUEST_CHAT');
        setErrorBanner({
          message: resolution.message,
          showSignIn,
        });
        setLastFailedPrompt(showSignIn ? null : trimmed);
        if (!showSignIn) {
          setDraft((prev) => (prev.trim().length === 0 ? trimmed : prev));
        }
        setMessages((prev) =>
          prev.filter(
            (msg) => msg.id !== assistantMsgId || msg.content.trim().length > 0,
          ),
        );
      } finally {
        if (streamAbortRef.current === controller) {
          streamAbortRef.current = null;
          isSendingRef.current = false;
          setIsSending(false);
          setLiveStatusLabel(null);
        }
      }
    },
    [auth, conversationId, isAuthenticated, language, t, uiContext, workspace],
  );

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitPrompt(draft);
  };

  const handleComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitPrompt(draft);
    }
  };

  const handleConfirmAction = useCallback(
    async (action: AiPendingAction) => {
      if (confirmingActionsRef.current.has(action.actionId)) {
        return;
      }
      confirmingActionsRef.current.add(action.actionId);
      setConfirmingActionIds((prev) => [...prev, action.actionId]);
      setErrorBanner(null);

      try {
        const res = await confirmAiAction(
          {
            actionId: action.actionId,
            conversationId: action.conversationId ?? conversationId ?? undefined,
          },
          workspace.apiClient,
        );

        setMessages((prev) => [
          ...prev.map((msg) =>
            msg.pendingAction?.actionId === action.actionId
              ? {
                  ...msg,
                  pendingAction: {
                    ...msg.pendingAction,
                    status: res.executed ? 'EXECUTED' : 'FAILED',
                  },
                }
              : msg,
          ),
          {
            id: `tool-${Date.now()}-${action.actionId}`,
            role: 'tool',
            content: res.message,
            toolsUsed: [res.tool],
            links: res.links ?? [],
            cards: sanitizeAiRichCards(res.cards),
          },
        ]);

        if (res.stateChanged.length > 0) {
          workspace.applyAiStateChanges(res.stateChanged);
        }
      } catch (error) {
        const nextStatus =
          error instanceof ApiError && error.code === 'HOLD_EXPIRED'
            ? 'EXPIRED'
            : 'FAILED';
        setMessages((prev) =>
          prev.map((msg) =>
            msg.pendingAction?.actionId === action.actionId
              ? {
                  ...msg,
                  pendingAction: {
                    ...msg.pendingAction,
                    status: nextStatus,
                  },
                }
              : msg,
          ),
        );
        const resolution = await resolveAiRequestError({
          error,
          apiClient: workspace.apiClient,
          t,
          onUnauthorized: auth.notifyUnauthorized,
        });
        setErrorBanner({
          message: resolution.message,
          showSignIn:
            resolution.kind === 'unauthorized' ||
            (error instanceof ApiError && error.code === 'FORBIDDEN_GUEST_CHAT'),
        });
      } finally {
        confirmingActionsRef.current.delete(action.actionId);
        setConfirmingActionIds((prev) => prev.filter((id) => id !== action.actionId));
      }
    },
    [auth, conversationId, t, workspace],
  );

  const handleCancelAction = useCallback((actionId: string) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.pendingAction?.actionId === actionId
          ? {
              ...msg,
              pendingAction: {
                ...msg.pendingAction,
                status: 'CANCELLED',
              },
            }
          : msg,
      ),
    );
  }, []);

  const handleAiLinkClick = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      onClose();
    }
  }, [onClose]);

  const handleOpenHoldQrModal = useCallback(
    (card: AiHoldQrCard, buttonEl: HTMLButtonElement | null) => {
      qrReturnFocusRef.current = buttonEl;
      setQrModalCard(card);

      if (workspace.lendingStatus.activeHold?.holdId !== card.holdId) {
        setIsQrSyncing(true);
        void Promise.resolve(workspace.refreshStudentState())
          .catch(() => {
            // Non-fatal: modal renders reconciled or honest terminal state if sync fails.
          })
          .finally(() => {
            setIsQrSyncing(false);
          });
      }
    },
    [workspace],
  );

  const handleExtendLoanFromCard = useCallback(
    async (loanId: number, extendMinutes: 30 | 60) => {
      if (extendingLoanRef.current || !isStudentRole) {
        return;
      }
      extendingLoanRef.current = true;
      setIsExtendingLoan(true);
      setErrorBanner(null);
      try {
        const updated = await extendLoan(
          loanId,
          {
            studentCode: authStudentCode ?? (workspace.studentCode || undefined),
            extendMinutes,
          },
          workspace.apiClient,
        );
        workspace.setLendingStatus((prev) => ({
          ...prev,
          activeLoan: updated,
        }));
        void workspace.refreshStudentState();
        setMessages((prev) => [
          ...prev,
          {
            id: `tool-extend-${Date.now()}-${loanId}`,
            role: 'tool',
            content: t.ai.loanCardExtendSuccess(extendMinutes, updated.counterCode),
            toolsUsed: ['extend_loan'],
          },
        ]);
      } catch (error) {
        const message =
          error instanceof ApiError
            ? translateProblemError(t, error)
            : t.problemCodes.NETWORK_ERROR;
        setErrorBanner({
          message,
          showSignIn: error instanceof ApiError && error.status === 401,
        });
      } finally {
        extendingLoanRef.current = false;
        setIsExtendingLoan(false);
      }
    },
    [authStudentCode, isStudentRole, t, workspace],
  );

  const roleSuggestions = t.ai.suggestions[aiRole];
  const hasHoldCardInConversation =
    isStudentRole &&
    messages.some((msg) =>
      (msg.cards ?? []).some(
        (card) =>
          card.type === 'HOLD_QR' &&
          reconcileHoldQrCard(
            card,
            workspace.lendingStatus,
            workspace.counters,
            effectiveNowMs,
            language,
            trackedHoldOutcomes,
          ).isActiveHeld,
      ),
    );
  const followUpChips = hasHoldCardInConversation
    ? t.ai.holdFollowUpSuggestions
    : t.ai.followUpSuggestions[aiRole];
  const showFollowUpChips =
    messages.length > 0 && !isSending && !isLoadingHistory && followUpChips.length > 0;

  const matchedModalHold =
    qrModalCard && workspace.lendingStatus.activeHold?.holdId === qrModalCard.holdId
      ? workspace.lendingStatus.activeHold
      : null;
  const reconciledModalCard = qrModalCard
    ? reconcileHoldQrCard(
        qrModalCard,
        workspace.lendingStatus,
        workspace.counters,
        effectiveNowMs,
        language,
        trackedHoldOutcomes,
      )
    : null;
  const modalCounterName = qrModalCard
    ? resolveCounterDisplayName(
        qrModalCard.counterCode,
        qrModalCard.counterName,
        workspace.counters,
        language,
      )
    : undefined;

  const drawerNode = (
    <AnimatePresence>
      {isOpen && (
        <m.aside
          key="ai-assistant-popup"
          ref={drawerRef}
          className={`pl-ai-drawer ${hasMobileNav ? 'has-mobile-nav' : ''}`.trim()}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          style={{ transformOrigin: 'bottom right' }}
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 32, mass: 0.85 }
          }
        >
          <header className="pl-ai-drawer-header">
            <div className="pl-ai-header-brand">
              <span className="pl-ai-header-avatar" aria-hidden="true">
                <AiRobotSvg2D
                  size={24}
                  isStreaming={isSending}
                  isOpen={isOpen}
                  reducedMotion={reducedMotion}
                />
              </span>
              <h2 id={titleId} className="pl-ai-header-title">
                {t.ai.headerTitle}
              </h2>
              <span className="pl-chip pl-chip-loading pl-ai-role-badge" aria-label={t.ai.roleLabel}>
                {t.ai.shortRoleBadges[aiRole]}
              </span>
            </div>
            <div className="pl-ai-header-actions">
              <button
                ref={historyBtnRef}
                type="button"
                className={`pl-btn pl-ai-header-icon-btn ${isHistoryOpen ? 'is-active' : ''}`.trim()}
                aria-label={t.ai.historySelectLabel}
                title={t.ai.historySelectLabel}
                aria-expanded={isHistoryOpen}
                aria-haspopup="menu"
                aria-controls={historyMenuId}
                disabled={isSending}
                onClick={() => {
                  focusHistoryOnOpenRef.current = isHistoryOpen ? null : 'first';
                  setIsHistoryOpen((prev) => !prev);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    focusHistoryOnOpenRef.current = 'first';
                    setIsHistoryOpen(true);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    focusHistoryOnOpenRef.current = 'last';
                    setIsHistoryOpen(true);
                  }
                }}
              >
                <Icon name="pl-clock" size={16} />
              </button>
              <button
                type="button"
                className="pl-btn pl-ai-header-icon-btn"
                aria-label={t.ai.newConversationButton}
                title={t.ai.newConversationButton}
                disabled={isSending}
                onClick={handleNewConversation}
              >
                <Icon name="pl-plus" size={16} />
              </button>
              <button
                type="button"
                className="pl-btn pl-ai-header-icon-btn"
                aria-label={t.ai.closeDrawerAria}
                title={t.common.close}
                onClick={handleCloseDrawer}
              >
                <Icon name="pl-close" size={16} />
              </button>
            </div>
          </header>

          {isHistoryOpen && (
            <div
              ref={historyPopoverRef}
              id={historyMenuId}
              className="pl-ai-history-popover"
              role="menu"
              tabIndex={-1}
              aria-label={t.ai.historySelectLabel}
              onKeyDown={handleHistoryMenuKeyDown}
            >
              <button
                type="button"
                role="menuitem"
                className={`pl-ai-history-item ${conversationId === null ? 'is-active' : ''}`.trim()}
                disabled={isSending || isLoadingHistory}
                onClick={handleNewConversation}
              >
                <Icon name="pl-plus" size={16} />
                <span className="pl-ai-history-item-title">{t.ai.historyNewOption}</span>
                {conversationId === null && (
                  <Icon name="pl-check" size={16} className="pl-ai-history-item-check" />
                )}
              </button>
              {conversations.length === 0 ? (
                <p className="pl-ai-history-empty">{t.ai.historyEmpty}</p>
              ) : (
                conversations.map((conv) => (
                  <button
                    key={conv.conversationId}
                    type="button"
                    role="menuitem"
                    className={`pl-ai-history-item ${
                      conversationId === conv.conversationId ? 'is-active' : ''
                    }`.trim()}
                    disabled={isSending || isLoadingHistory}
                    onClick={() => {
                      setIsHistoryOpen(false);
                      void loadHistory(conv.conversationId);
                    }}
                  >
                    <Icon name="pl-clock" size={16} />
                    <span className="pl-ai-history-item-title">{conv.title}</span>
                    {conversationId === conv.conversationId && (
                      <Icon name="pl-check" size={16} className="pl-ai-history-item-check" />
                    )}
                  </button>
                ))
              )}
            </div>
          )}

          <div ref={messagesContainerRef} className="pl-ai-messages" aria-live="polite">
            {isLoadingHistory && (
              <p className="pl-note pl-ws-compact-note" role="status">
                {t.ai.loadingHistory}
              </p>
            )}

            {messages.length === 0 && !isLoadingHistory && (
              <div className="pl-ai-empty-state">
                <div className="pl-ai-welcome-row">
                  <span className="pl-ai-welcome-avatar" aria-hidden="true">
                    <AiRobotSvg2D size={28} isOpen={isOpen} reducedMotion={reducedMotion} />
                  </span>
                  <p className="pl-ai-welcome-greeting">
                    {t.ai.welcomeGreeting(displayName, aiRole)}
                  </p>
                </div>
                <div className="pl-ai-suggestions" aria-label={t.ai.suggestionsTitle}>
                  {roleSuggestions.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      className="pl-btn pl-ai-suggestion-btn"
                      disabled={isSending}
                      onClick={() => void submitPrompt(promptText)}
                    >
                      {promptText}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const authorLabel =
                msg.role === 'user'
                  ? t.ai.roleUserLabel
                  : msg.role === 'tool'
                    ? t.ai.roleToolLabel
                    : t.ai.roleAssistantLabel;
              const safeLinks = (msg.links ?? []).filter((link) => isSafeAiLink(link.to));
              const isThinkingEmpty = Boolean(msg.isStreaming && msg.content.trim().length === 0);

              return (
                <article
                  key={msg.id}
                  className={`pl-ai-msg is-${msg.role}`}
                >
                  <div className="pl-ai-msg-meta">
                    <span className="pl-ai-msg-author">{authorLabel}</span>
                    {msg.createdAt && (
                      <span className="pl-tabular">
                        {formatLocaleTimestamp(msg.createdAt, language)}
                      </span>
                    )}
                  </div>

                  {isThinkingEmpty ? (
                    <div
                      className="pl-ai-thinking-dots"
                      role="status"
                      aria-label={t.ai.streamingLabel}
                    >
                      <span />
                      <span />
                      <span />
                    </div>
                  ) : (
                    msg.content && (
                      <div className="pl-ai-msg-body">{renderSafeText(msg.content)}</div>
                    )
                  )}

                  {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <AiToolSourcesDisclosure toolsUsed={msg.toolsUsed} />
                  )}

                  {msg.cards && msg.cards.length > 0 && (
                    <AiRichCardList
                      cards={msg.cards}
                      isStudentRole={isStudentRole}
                      lendingStatus={workspace.lendingStatus}
                      counters={workspace.counters}
                      trackedHoldOutcomes={trackedHoldOutcomes}
                      nowMsValue={effectiveNowMs}
                      extensionWindowMinutes={workspace.lendingPolicy.extensionWindowMinutes}
                      loanReminderMinutes={workspace.lendingPolicy.loanReminderMinutes}
                      rateLimitRemainingSeconds={workspace.rateLimitRemainingSeconds}
                      isExtendingLoan={isExtendingLoan}
                      onOpenQrModal={handleOpenHoldQrModal}
                      onExtendLoan={handleExtendLoanFromCard}
                    />
                  )}

                  {msg.pendingAction && (
                    <AiActionCard
                      action={msg.pendingAction}
                      isConfirming={confirmingActionIds.includes(
                        msg.pendingAction.actionId,
                      )}
                      onConfirm={(act) => void handleConfirmAction(act)}
                      onCancel={handleCancelAction}
                    />
                  )}

                  {safeLinks.length > 0 && (
                    <div className="pl-ai-links-row">
                      {safeLinks.map((link) => (
                        <Link
                          key={`${link.to}-${link.label}`}
                          to={link.to}
                          className="pl-btn pl-ws-compact-btn"
                          onClick={handleAiLinkClick}
                        >
                          <Icon name="pl-compass" size={16} />
                          <span>{link.label}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}

            {liveStatusLabel && (
              <div className="pl-ai-status-pill" role="status">
                <Icon name="pl-spark" size={16} />
                <span>{liveStatusLabel}</span>
              </div>
            )}

            {errorBanner && (
              <div className="pl-ws-action-banner is-error" role="alert">
                <div className="pl-ws-action-banner-copy">
                  <Icon name="pl-alert" size={16} />
                  <span>{errorBanner.message}</span>
                </div>
                <div className="pl-ai-error-actions">
                  {lastFailedPrompt && (
                    <button
                      type="button"
                      className="pl-btn pl-ws-compact-btn"
                      disabled={isSending}
                      onClick={() => void submitPrompt(lastFailedPrompt, { skipAppendUser: true })}
                    >
                      {t.common.retry}
                    </button>
                  )}
                  {errorBanner.showSignIn && (
                    <Link
                      to="/login"
                      className="pl-btn pl-btn-primary pl-ws-compact-btn"
                      onClick={handleCloseDrawer}
                    >
                      {t.ai.signInCta}
                    </Link>
                  )}
                </div>
              </div>
            )}

            {showFollowUpChips && (
              <div
                className="pl-ai-followup-row"
                role="group"
                aria-label={t.ai.followUpSuggestionsTitle}
                data-testid="ai-followup-chips"
              >
                {followUpChips.map((chipText) => (
                  <button
                    key={chipText}
                    type="button"
                    className="pl-btn pl-ai-followup-chip"
                    onClick={() => void submitPrompt(chipText)}
                  >
                    {chipText}
                  </button>
                ))}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form className="pl-ai-composer" onSubmit={handleFormSubmit}>
            <div className="pl-ai-composer-pill">
              <label htmlFor={inputId} className="pl-sr-only">
                {t.ai.inputLabel}
              </label>
              <textarea
                ref={inputRef}
                id={inputId}
                rows={1}
                className="pl-ai-composer-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={t.ai.inputPlaceholder}
                maxLength={4000}
                disabled={isSending}
                spellCheck={false}
                autoComplete="off"
                data-gramm="false"
                data-gramm_editor="false"
                data-enable-grammarly="false"
              />
              {isSending ? (
                <button
                  type="button"
                  className="pl-btn pl-ai-send-btn pl-btn-icon-mobile"
                  aria-label={t.ai.stopButton}
                  title={t.ai.stopButton}
                  onClick={handleStopStreaming}
                >
                  <Icon name="pl-close" size={16} />
                  <span className="pl-btn-label-desktop">{t.ai.stopButton}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  className="pl-btn pl-btn-primary pl-ai-send-btn pl-btn-icon-mobile"
                  disabled={draft.trim().length === 0}
                  aria-label={t.ai.sendButton}
                  title={t.ai.sendButton}
                >
                  <Icon name="pl-send" size={16} />
                  <span className="pl-btn-label-desktop">{t.ai.sendButton}</span>
                </button>
              )}
            </div>
          </form>
        </m.aside>
      )}
    </AnimatePresence>
  );

  const modalPortal = isStudentRole ? (
    <HoldQrModal
      isOpen={qrModalCard !== null}
      showTerminalStates
      activeHold={matchedModalHold}
      fallbackHold={reconciledModalCard?.card ?? qrModalCard}
      counterName={modalCounterName}
      isLoading={isQrSyncing}
      tickNowMs={effectiveNowMs}
      onClose={() => setQrModalCard(null)}
      onResync={() => void workspace.refreshStudentState()}
      onOpenLending={() => {
        const targetCounterCode = qrModalCard?.counterCode;
        setQrModalCard(null);
        workspace.jumpToLending(targetCounterCode);
        handleCloseDrawer();
      }}
      returnFocusRef={qrReturnFocusRef}
    />
  ) : null;

  return typeof document !== 'undefined' ? (
    <>
      {createPortal(drawerNode, document.body)}
      {modalPortal}
    </>
  ) : (
    <>
      {drawerNode}
      {modalPortal}
    </>
  );
}
