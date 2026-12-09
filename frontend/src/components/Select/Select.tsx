import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../Icon';
import './select.css';

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

export type SelectSize = 'default' | 'compact';

export interface SelectProps<T extends string = string> {
  readonly id?: string;
  readonly options: readonly SelectOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly ariaLabel?: string;
  readonly ariaLabelledBy?: string;
  readonly className?: string;
  readonly size?: SelectSize;
  readonly tabular?: boolean;
  readonly 'data-testid'?: string;
}

const LISTBOX_MAX_HEIGHT_PX = 280;
const LISTBOX_MIN_HEIGHT_PX = 80;
const VIEWPORT_MARGIN_PX = 12;
const VIEWPORT_HEIGHT_RESERVE_PX = 120;
const POPUP_GAP_PX = 4;
const ESTIMATED_OPTION_HEIGHT_PX = 40;
const LISTBOX_VERTICAL_PADDING_PX = 16;
const PAGE_STEP_COUNT = 10;
const TYPEAHEAD_RESET_MS = 500;
const KEYBOARD_CLICK_SUPPRESS_MS = 80;

interface PopupPosition {
  readonly top?: number;
  readonly bottom?: number;
  readonly left: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly placement: 'top' | 'bottom';
}

function getOptionId(baseId: string, index: number): string {
  return `${baseId}-opt-${index}`;
}

function normalizeForTypeahead(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'D')
    .toLowerCase();
}

function findFirstEnabledIndex<T extends string>(
  options: readonly SelectOption<T>[],
): number {
  return options.findIndex((option) => !option.disabled);
}

function findLastEnabledIndex<T extends string>(
  options: readonly SelectOption<T>[],
): number {
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i]?.disabled) {
      return i;
    }
  }
  return -1;
}

function findAdjacentEnabledIndex<T extends string>(
  options: readonly SelectOption<T>[],
  fromIndex: number,
  direction: 1 | -1,
): number {
  if (options.length === 0) {
    return -1;
  }
  let idx = fromIndex + direction;
  while (idx >= 0 && idx < options.length) {
    if (!options[idx]?.disabled) {
      return idx;
    }
    idx += direction;
  }
  return fromIndex >= 0 && !options[fromIndex]?.disabled
    ? fromIndex
    : direction === 1
      ? findFirstEnabledIndex(options)
      : findLastEnabledIndex(options);
}

function findSteppedEnabledIndex<T extends string>(
  options: readonly SelectOption<T>[],
  fromIndex: number,
  direction: 1 | -1,
  steps: number,
): number {
  let current =
    fromIndex >= 0 && fromIndex < options.length
      ? fromIndex
      : direction === 1
        ? findFirstEnabledIndex(options)
        : findLastEnabledIndex(options);
  if (current < 0) {
    return -1;
  }
  for (let step = 0; step < steps; step += 1) {
    const next = findAdjacentEnabledIndex(options, current, direction);
    if (next === current) {
      break;
    }
    current = next;
  }
  return current;
}

function findTypeaheadIndex<T extends string>(
  options: readonly SelectOption<T>[],
  normalizedQuery: string,
  startFromIndex: number,
): number {
  if (options.length === 0 || normalizedQuery.length === 0) {
    return -1;
  }
  for (let offset = 0; offset < options.length; offset += 1) {
    const idx = (startFromIndex + offset) % options.length;
    const option = options[idx];
    if (!option || option.disabled) {
      continue;
    }
    if (normalizeForTypeahead(option.label).startsWith(normalizedQuery)) {
      return idx;
    }
  }
  return -1;
}

function computePopupPosition(
  triggerRect: DOMRect,
  listboxEl: HTMLElement | null,
  optionCount: number,
): PopupPosition {
  const viewportWidth = window.innerWidth || 1024;
  const viewportHeight = window.innerHeight || 768;
  const cappedListboxMaxHeight = Math.max(
    LISTBOX_MIN_HEIGHT_PX,
    Math.min(LISTBOX_MAX_HEIGHT_PX, viewportHeight - VIEWPORT_HEIGHT_RESERVE_PX),
  );

  const estimatedContentHeight = Math.min(
    cappedListboxMaxHeight,
    Math.max(
      ESTIMATED_OPTION_HEIGHT_PX,
      optionCount * ESTIMATED_OPTION_HEIGHT_PX + LISTBOX_VERTICAL_PADDING_PX,
    ),
  );
  const measuredHeight =
    listboxEl && listboxEl.scrollHeight > 0
      ? Math.min(cappedListboxMaxHeight, listboxEl.scrollHeight)
      : estimatedContentHeight;

  const spaceBelow = Math.max(
    0,
    viewportHeight - triggerRect.bottom - VIEWPORT_MARGIN_PX - POPUP_GAP_PX,
  );
  const spaceAbove = Math.max(
    0,
    triggerRect.top - VIEWPORT_MARGIN_PX - POPUP_GAP_PX,
  );

  const shouldFlipUp =
    spaceBelow < measuredHeight && spaceAbove > spaceBelow;

  const maxAvailableWidth = Math.max(
    80,
    viewportWidth - VIEWPORT_MARGIN_PX * 2,
  );
  const minWidth = Math.min(Math.max(0, triggerRect.width), maxAvailableWidth);
  const measuredWidth =
    listboxEl && listboxEl.offsetWidth > 0
      ? Math.max(minWidth, listboxEl.offsetWidth)
      : minWidth;
  const effectiveWidth = Math.min(measuredWidth, maxAvailableWidth);
  const maxLeft = Math.max(
    VIEWPORT_MARGIN_PX,
    viewportWidth - VIEWPORT_MARGIN_PX - effectiveWidth,
  );
  const left = Math.min(Math.max(VIEWPORT_MARGIN_PX, triggerRect.left), maxLeft);

  if (shouldFlipUp) {
    const maxHeight = Math.max(
      LISTBOX_MIN_HEIGHT_PX,
      Math.min(cappedListboxMaxHeight, spaceAbove),
    );
    const bottom = Math.max(
      VIEWPORT_MARGIN_PX,
      viewportHeight - triggerRect.top + POPUP_GAP_PX,
    );
    return {
      bottom,
      left,
      minWidth,
      maxWidth: maxAvailableWidth,
      maxHeight,
      placement: 'top',
    };
  }

  const maxHeight = Math.max(
    LISTBOX_MIN_HEIGHT_PX,
    Math.min(cappedListboxMaxHeight, spaceBelow),
  );
  const top = Math.max(
    VIEWPORT_MARGIN_PX,
    Math.min(
      triggerRect.bottom + POPUP_GAP_PX,
      viewportHeight - VIEWPORT_MARGIN_PX - LISTBOX_MIN_HEIGHT_PX,
    ),
  );
  return {
    top,
    left,
    minWidth,
    maxWidth: maxAvailableWidth,
    maxHeight,
    placement: 'bottom',
  };
}

export function Select<T extends string = string>({
  id,
  options,
  value,
  onChange,
  placeholder = '',
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  className,
  size = 'default',
  tabular = false,
  'data-testid': dataTestId,
}: SelectProps<T>) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listboxId = `${generatedId}-listbox`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLUListElement | null>(null);
  const typeaheadBufferRef = useRef<string>('');
  const typeaheadTimerRef = useRef<number | null>(null);
  const suppressKeyboardClickRef = useRef<boolean>(false);
  const suppressTimerRef = useRef<number | null>(null);

  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [popupPosition, setPopupPosition] = useState<PopupPosition | null>(null);

  const selectedIndex = useMemo(
    () => options.findIndex((option) => option.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const selectedEnabledIndex =
    selectedIndex >= 0 && !options[selectedIndex]?.disabled ? selectedIndex : -1;

  const clearTypeahead = useCallback(() => {
    typeaheadBufferRef.current = '';
    if (typeaheadTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = null;
    }
  }, []);

  const clearSuppressKeyboardClick = useCallback(() => {
    suppressKeyboardClickRef.current = false;
    if (suppressTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
  }, []);

  const armSuppressKeyboardClick = useCallback(() => {
    clearSuppressKeyboardClick();
    suppressKeyboardClickRef.current = true;
    if (typeof window !== 'undefined') {
      suppressTimerRef.current = window.setTimeout(() => {
        suppressKeyboardClickRef.current = false;
        suppressTimerRef.current = null;
      }, KEYBOARD_CLICK_SUPPRESS_MS);
    }
  }, [clearSuppressKeyboardClick]);

  useEffect(() => {
    return () => {
      clearTypeahead();
      clearSuppressKeyboardClick();
    };
  }, [clearSuppressKeyboardClick, clearTypeahead]);

  const syncPosition = useCallback(() => {
    if (typeof window === 'undefined' || !triggerRef.current) {
      return;
    }
    const rect = triggerRef.current.getBoundingClientRect();
    setPopupPosition(computePopupPosition(rect, listboxRef.current, options.length));
  }, [options.length]);

  const closeMenu = useCallback(
    (restoreFocus: boolean) => {
      setIsOpen(false);
      setActiveIndex(-1);
      setPopupPosition(null);
      clearTypeahead();
      if (restoreFocus) {
        triggerRef.current?.focus();
      }
    },
    [clearTypeahead],
  );

  const openMenu = useCallback(
    (initialActiveIndex: number) => {
      if (disabled || options.length === 0) {
        return;
      }
      const fallbackIndex =
        initialActiveIndex >= 0 && !options[initialActiveIndex]?.disabled
          ? initialActiveIndex
          : findFirstEnabledIndex(options);
      if (fallbackIndex < 0) {
        return;
      }
      setActiveIndex(fallbackIndex);
      setIsOpen(true);
    },
    [disabled, options],
  );

  const commitIndex = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option || option.disabled) {
        return;
      }
      if (option.value !== value) {
        onChange(option.value);
      }
      closeMenu(true);
    },
    [closeMenu, onChange, options, value],
  );

  const handleTypeaheadChar = useCallback(
    (rawChar: string, openIfClosed: boolean) => {
      const normalizedChar = normalizeForTypeahead(rawChar);
      if (!normalizedChar) {
        return;
      }
      if (typeaheadTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(typeaheadTimerRef.current);
      }
      const nextBuffer = `${typeaheadBufferRef.current}${normalizedChar}`;
      typeaheadBufferRef.current = nextBuffer;
      if (typeof window !== 'undefined') {
        typeaheadTimerRef.current = window.setTimeout(() => {
          typeaheadBufferRef.current = '';
          typeaheadTimerRef.current = null;
        }, TYPEAHEAD_RESET_MS);
      }

      const chars = Array.from(nextBuffer);
      const allSameChar = chars.length > 1 && chars.every((ch) => ch === chars[0]);
      const query = allSameChar ? (chars[0] ?? normalizedChar) : nextBuffer;

      let searchStart = 0;
      if (isOpen && activeIndex >= 0) {
        searchStart =
          allSameChar || nextBuffer.length === 1
            ? (activeIndex + 1) % options.length
            : activeIndex;
      } else if (selectedEnabledIndex >= 0) {
        searchStart = selectedEnabledIndex;
      }

      const matchedIndex = findTypeaheadIndex(options, query, searchStart);
      if (matchedIndex >= 0) {
        if (!isOpen && openIfClosed) {
          openMenu(matchedIndex);
        } else {
          setActiveIndex(matchedIndex);
        }
      } else if (!isOpen && openIfClosed) {
        const defaultIdx =
          selectedEnabledIndex >= 0
            ? selectedEnabledIndex
            : findFirstEnabledIndex(options);
        openMenu(defaultIdx);
      }
    },
    [activeIndex, isOpen, openMenu, options, selectedEnabledIndex],
  );

  // Use layout effect so capture-phase Escape and initial geometry attach synchronously before paint.
  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    syncPosition();

    const handleEscapeCapture = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      // Stop propagation so host modals (AdminUsersPage) and BrandIntroSplash do not close on the same Escape.
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      closeMenu(true);
    };

    const handlePointerDownOutside = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (
        triggerRef.current?.contains(target) ||
        listboxRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    };

    const handleViewportChange = (): void => {
      syncPosition();
    };

    window.addEventListener('keydown', handleEscapeCapture, true);
    document.addEventListener('pointerdown', handlePointerDownOutside, true);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      window.removeEventListener('keydown', handleEscapeCapture, true);
      document.removeEventListener('pointerdown', handlePointerDownOutside, true);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [closeMenu, isOpen, syncPosition]);

  useEffect(() => {
    if (!isOpen || activeIndex < 0 || typeof document === 'undefined') {
      return;
    }
    const activeEl = document.getElementById(getOptionId(generatedId, activeIndex));
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, generatedId, isOpen]);

  const handleKeyNavigation = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (disabled) {
      return;
    }

    if (!isOpen) {
      switch (event.key) {
        case 'Enter':
        case ' ': {
          event.preventDefault();
          // Suppress synthetic detail===0 button click fired by Chromium/CDP after Enter/Space keydown.
          if (event.currentTarget === triggerRef.current) {
            armSuppressKeyboardClick();
          }
          const targetIdx =
            selectedEnabledIndex >= 0
              ? selectedEnabledIndex
              : findFirstEnabledIndex(options);
          openMenu(targetIdx);
          return;
        }
        case 'ArrowDown': {
          event.preventDefault();
          const targetIdx =
            selectedEnabledIndex >= 0
              ? selectedEnabledIndex
              : findFirstEnabledIndex(options);
          openMenu(targetIdx);
          return;
        }
        case 'ArrowUp': {
          event.preventDefault();
          const targetIdx =
            selectedEnabledIndex >= 0
              ? selectedEnabledIndex
              : findLastEnabledIndex(options);
          openMenu(targetIdx);
          return;
        }
        case 'Home': {
          event.preventDefault();
          openMenu(findFirstEnabledIndex(options));
          return;
        }
        case 'End': {
          event.preventDefault();
          openMenu(findLastEnabledIndex(options));
          return;
        }
        default: {
          if (
            event.key.length === 1 &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            event.preventDefault();
            handleTypeaheadChar(event.key, true);
          }
          return;
        }
      }
    }

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        setActiveIndex((prev) => findAdjacentEnabledIndex(options, prev, 1));
        return;
      }
      case 'ArrowUp': {
        event.preventDefault();
        setActiveIndex((prev) => findAdjacentEnabledIndex(options, prev, -1));
        return;
      }
      case 'Home': {
        event.preventDefault();
        setActiveIndex(findFirstEnabledIndex(options));
        return;
      }
      case 'End': {
        event.preventDefault();
        setActiveIndex(findLastEnabledIndex(options));
        return;
      }
      case 'PageDown': {
        event.preventDefault();
        setActiveIndex((prev) =>
          findSteppedEnabledIndex(options, prev, 1, PAGE_STEP_COUNT),
        );
        return;
      }
      case 'PageUp': {
        event.preventDefault();
        setActiveIndex((prev) =>
          findSteppedEnabledIndex(options, prev, -1, PAGE_STEP_COUNT),
        );
        return;
      }
      case 'Enter': {
        event.preventDefault();
        if (event.currentTarget === triggerRef.current) {
          armSuppressKeyboardClick();
        }
        if (activeIndex >= 0) {
          commitIndex(activeIndex);
        } else {
          closeMenu(true);
        }
        return;
      }
      case ' ': {
        event.preventDefault();
        if (event.currentTarget === triggerRef.current) {
          armSuppressKeyboardClick();
        }
        if (typeaheadBufferRef.current.length > 0) {
          handleTypeaheadChar(' ', false);
          return;
        }
        if (activeIndex >= 0) {
          commitIndex(activeIndex);
        } else {
          closeMenu(true);
        }
        return;
      }
      case 'Tab': {
        // Close without preventDefault so native focus order continues cleanly.
        closeMenu(false);
        return;
      }
      default: {
        if (
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey
        ) {
          event.preventDefault();
          handleTypeaheadChar(event.key, false);
        }
      }
    }
  };

  const handleTriggerClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (suppressKeyboardClickRef.current && event.detail === 0) {
      clearSuppressKeyboardClick();
      return;
    }
    clearSuppressKeyboardClick();
    if (disabled) {
      return;
    }
    if (isOpen) {
      closeMenu(false);
      return;
    }
    const targetIdx =
      selectedEnabledIndex >= 0
        ? selectedEnabledIndex
        : findFirstEnabledIndex(options);
    openMenu(targetIdx);
  };

  const handleTriggerKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      clearSuppressKeyboardClick();
    }
  };

  const handleTriggerPointerDown = () => {
    clearSuppressKeyboardClick();
  };

  const displayLabel = selectedOption ? selectedOption.label : placeholder;
  const isShowingPlaceholder = !selectedOption && placeholder !== '';
  const activeOptionId =
    isOpen && activeIndex >= 0 ? getOptionId(generatedId, activeIndex) : undefined;

  const triggerClassNames = [
    'pl-select-trigger',
    size === 'compact' ? 'pl-select-trigger--compact' : '',
    tabular ? 'pl-tabular' : '',
    isOpen ? 'is-open' : '',
    isShowingPlaceholder ? 'is-placeholder' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const listboxStyle: CSSProperties | undefined = popupPosition
    ? {
        top: popupPosition.top !== undefined ? `${popupPosition.top}px` : undefined,
        bottom:
          popupPosition.bottom !== undefined ? `${popupPosition.bottom}px` : undefined,
        left: `${popupPosition.left}px`,
        minWidth: `${popupPosition.minWidth}px`,
        maxWidth: `${popupPosition.maxWidth}px`,
        maxHeight: `${popupPosition.maxHeight}px`,
      }
    : undefined;

  const listboxLabelProps = ariaLabelledBy
    ? ({ 'aria-labelledby': ariaLabelledBy } as const)
    : ariaLabel
      ? ({ 'aria-label': ariaLabel } as const)
      : ({ 'aria-labelledby': triggerId } as const);

  const listboxNode = isOpen ? (
    <ul
      ref={listboxRef}
      id={listboxId}
      role="listbox"
      tabIndex={-1}
      data-pl-select-open="true"
      data-placement={popupPosition?.placement ?? 'bottom'}
      className={`pl-select-listbox ${tabular ? 'pl-tabular' : ''}`.trim()}
      style={listboxStyle}
      onKeyDown={handleKeyNavigation}
      {...listboxLabelProps}
    >
      {options.map((option, index) => {
        const isSelected = option.value === value;
        const isActive = index === activeIndex;
        const isOptionDisabled = Boolean(option.disabled);
        const optionClassNames = [
          'pl-select-option',
          isSelected ? 'is-selected' : '',
          isActive ? 'is-active' : '',
          isOptionDisabled ? 'is-disabled' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <li
            key={option.value}
            id={getOptionId(generatedId, index)}
            role="option"
            aria-selected={isSelected}
            aria-disabled={isOptionDisabled || undefined}
            className={optionClassNames}
            onMouseMove={() => {
              if (!isOptionDisabled && activeIndex !== index) {
                setActiveIndex(index);
              }
            }}
            onMouseDown={(event) => {
              // Keep focus on trigger until click completes so outside-focus handlers stay stable.
              event.preventDefault();
            }}
            onClick={() => {
              if (!isOptionDisabled) {
                commitIndex(index);
              }
            }}
            onKeyDown={(event) => {
              if (!isOptionDisabled && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                event.stopPropagation();
                commitIndex(index);
              }
            }}
          >
            <span className="pl-select-option-label">{option.label}</span>
            {isSelected && (
              <span className="pl-select-option-check" aria-hidden="true">
                <Icon name="pl-check" size={16} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        className={triggerClassNames}
        data-testid={dataTestId}
        onClick={handleTriggerClick}
        onKeyDown={handleKeyNavigation}
        onKeyUp={handleTriggerKeyUp}
        onPointerDown={handleTriggerPointerDown}
      >
        <span className="pl-select-value">{displayLabel}</span>
        <span className="pl-select-chevron" aria-hidden="true">
          <Icon name="pl-chevron-down" size={16} />
        </span>
      </button>
      {listboxNode && typeof document !== 'undefined'
        ? createPortal(listboxNode, document.body)
        : listboxNode}
    </>
  );
}
