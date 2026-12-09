import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon } from '../../components/Icon';
import { useI18n, type LanguageCode } from '../../i18n';

interface LanguageOption {
  readonly code: LanguageCode;
  readonly shortLabel: string;
  readonly nativeName: string;
}

const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: 'vi', shortLabel: 'VI', nativeName: 'Tiếng Việt' },
  { code: 'en', shortLabel: 'EN', nativeName: 'English' },
  { code: 'ja', shortLabel: 'JA', nativeName: '日本語' },
];

export function LanguageSwitcher() {
  const { language, setLanguage, t } = useI18n();
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') {
      return undefined;
    }

    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node && containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const focusOptionAt = (index: number): void => {
    const wrapped = (index + LANGUAGE_OPTIONS.length) % LANGUAGE_OPTIONS.length;
    optionRefs.current[wrapped]?.focus();
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
      const selectedIdx = Math.max(
        0,
        LANGUAGE_OPTIONS.findIndex((opt) => opt.code === language),
      );
      window.requestAnimationFrame(() => {
        focusOptionAt(selectedIdx);
      });
    }
  };

  const handleOptionKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusOptionAt(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusOptionAt(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusOptionAt(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusOptionAt(LANGUAGE_OPTIONS.length - 1);
    } else if (event.key === 'Tab') {
      setIsOpen(false);
    }
  };

  const handleSelect = (code: LanguageCode): void => {
    setLanguage(code);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="pl-ws-dropdown pl-ws-lang-dropdown">
      <button
        ref={triggerRef}
        type="button"
        className="pl-btn pl-ws-lang-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-label={`${t.localeMeta.switcherLabel}: ${t.localeMeta.nativeName}`}
        title={t.localeMeta.switcherLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <Icon name="pl-language" size={16} />
        <span className="pl-mono pl-ws-lang-code">{t.localeMeta.shortLabel}</span>
        <Icon
          name="pl-chevron-down"
          size={16}
          className={`pl-ws-chevron ${isOpen ? 'is-open' : ''}`.trim()}
        />
      </button>

      {isOpen && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={t.localeMeta.switcherLabel}
          className="pl-ws-dropdown-menu pl-ws-lang-menu"
        >
          {LANGUAGE_OPTIONS.map((opt, index) => {
            const isSelected = language === opt.code;
            return (
              <li key={opt.code} role="none">
                <button
                  ref={(el) => {
                    optionRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`pl-ws-dropdown-item ${isSelected ? 'is-selected' : ''}`.trim()}
                  onClick={() => handleSelect(opt.code)}
                  onKeyDown={(event) => handleOptionKeyDown(event, index)}
                >
                  <span className="pl-mono pl-ws-lang-option-code">{opt.shortLabel}</span>
                  <span className="pl-ws-dropdown-item-label">{opt.nativeName}</span>
                  {isSelected && (
                    <Icon name="pl-check" size={16} className="pl-ws-dropdown-item-check" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
