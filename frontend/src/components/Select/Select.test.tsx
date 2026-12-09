import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Select, type SelectOption } from './index';

const INITIAL_INNER_WIDTH = window.innerWidth;
const INITIAL_INNER_HEIGHT = window.innerHeight;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: INITIAL_INNER_WIDTH,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: INITIAL_INNER_HEIGHT,
  });
});

const SAMPLE_OPTIONS: readonly SelectOption[] = [
  { value: 'all', label: 'Tất cả tòa nhà' },
  { value: 'D9', label: 'Nhà D9' },
  { value: 'TQB', label: 'Thư viện TQB' },
  { value: 'D4', label: 'Nhà D4 (Bảo trì)', disabled: true },
  { value: 'OC1', label: 'Ổ cắm tầng 1' },
  { value: 'OC2', label: 'Ổ cắm tầng 2' },
  { value: 'DC', label: 'Đình chỉ tạm thời' },
];

function ControlledSelectHarness({
  initialValue = 'all',
  options = SAMPLE_OPTIONS,
  onChangeSpy,
  disabled = false,
  placeholder,
}: {
  readonly initialValue?: string;
  readonly options?: readonly SelectOption[];
  readonly onChangeSpy?: (next: string) => void;
  readonly disabled?: boolean;
  readonly placeholder?: string;
}) {
  const [value, setValue] = useState<string>(initialValue);
  return (
    <div>
      <label htmlFor="building-select">Chọn tòa nhà</label>
      <Select
        id="building-select"
        options={options}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        tabular
        onChange={(next) => {
          setValue(next);
          onChangeSpy?.(next);
        }}
      />
      <button type="button" data-testid="outside-btn">
        Outside
      </button>
    </div>
  );
}

describe('Select (WAI-ARIA APG Select-Only Combobox)', () => {
  it('exposes full WAI-ARIA combobox & portal listbox attributes and label association', () => {
    render(<ControlledSelectHarness />);

    const trigger = screen.getByLabelText('Chọn tòa nhà');
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.getAttribute('type')).toBe('button');
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-activedescendant')).toBeNull();
    expect(trigger.classList.contains('pl-tabular')).toBe(true);

    const listboxId = trigger.getAttribute('aria-controls');
    expect(listboxId).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const listbox = screen.getByRole('listbox');
    expect(listbox.parentElement).toBe(document.body);
    expect(listbox.getAttribute('id')).toBe(listboxId);
    expect(listbox.getAttribute('data-pl-select-open')).toBe('true');
    expect(listbox.getAttribute('tabindex')).toBe('-1');

    const activeId = trigger.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    const activeOption = document.getElementById(activeId!);
    expect(activeOption?.getAttribute('role')).toBe('option');
    expect(activeOption?.getAttribute('aria-selected')).toBe('true');

    const disabledOption = screen.getByRole('option', {
      name: 'Nhà D4 (Bảo trì)',
    });
    expect(disabledOption.getAttribute('aria-disabled')).toBe('true');
  });

  it('supports mouse selection and ignores clicks on disabled options', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledSelectHarness onChangeSpy={onChangeSpy} />);

    const trigger = screen.getByRole('combobox');
    fireEvent.click(trigger);

    const disabledOption = screen.getByRole('option', {
      name: 'Nhà D4 (Bảo trì)',
    });
    fireEvent.click(disabledOption);
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeTruthy();

    const targetOption = screen.getByRole('option', { name: 'Thư viện TQB' });
    fireEvent.click(targetOption);

    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).toHaveBeenCalledWith('TQB');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.textContent).toContain('Thư viện TQB');
  });

  it('does not open when disabled and shows placeholder when value has no match', () => {
    render(
      <ControlledSelectHarness
        initialValue=""
        disabled
        placeholder="Chọn một mục"
      />,
    );

    const trigger = screen.getByRole('combobox') as HTMLButtonElement;
    expect(trigger.disabled).toBe(true);
    expect(trigger.textContent).toContain('Chọn một mục');

    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('supports full keyboard open, Arrow/Home/End/PageUp/PageDown skipping disabled, and Enter/Space commit', () => {
    const onChangeSpy = vi.fn();
    render(
      <ControlledSelectHarness initialValue="TQB" onChangeSpy={onChangeSpy} />,
    );

    const trigger = screen.getByRole('combobox');
    trigger.focus();

    // Closed ArrowDown opens on selected option (TQB)
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    let activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Thư viện TQB');

    // ArrowDown skips disabled D4 -> OC1
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Ổ cắm tầng 1');

    // ArrowUp skips disabled D4 -> TQB
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Thư viện TQB');

    // End jumps to last enabled option
    fireEvent.keyDown(trigger, { key: 'End' });
    activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Đình chỉ tạm thời');

    // Home jumps to first enabled option
    fireEvent.keyDown(trigger, { key: 'Home' });
    activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Tất cả tòa nhà');

    // PageDown jumps toward end, PageUp jumps back toward start
    fireEvent.keyDown(trigger, { key: 'PageDown' });
    activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Đình chỉ tạm thời');

    fireEvent.keyDown(trigger, { key: 'PageUp' });
    activeId = trigger.getAttribute('aria-activedescendant')!;
    expect(document.getElementById(activeId)?.textContent).toContain('Tất cả tòa nhà');

    // ArrowDown to D9 then Space commits & focuses trigger
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: ' ' });
    expect(onChangeSpy).toHaveBeenLastCalledWith('D9');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Closed Enter opens on selected (D9), End + Enter commits DC
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(trigger, { key: 'End' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(onChangeSpy).toHaveBeenLastCalledWith('DC');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('opens on closed Space, ArrowUp, Home, and End with expected initial active option', () => {
    render(<ControlledSelectHarness initialValue="" placeholder="Chọn" />);
    const trigger = screen.getByRole('combobox');
    trigger.focus();

    fireEvent.keyDown(trigger, { key: 'End' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Đình chỉ tạm thời');

    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Đình chỉ tạm thời');

    fireEvent.keyDown(trigger, { key: 'Escape' });
    fireEvent.keyDown(trigger, { key: 'Home' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Tất cả tòa nhà');

    fireEvent.keyDown(trigger, { key: 'Escape' });
    fireEvent.keyDown(trigger, { key: ' ' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Tất cả tòa nhà');
  });

  it('intercepts Escape in capture phase without triggering parent Escape listeners or committing', () => {
    const onChangeSpy = vi.fn();
    const documentCaptureSpy = vi.fn();
    const windowBubbleSpy = vi.fn();

    const onDocCapture = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        documentCaptureSpy();
      }
    };
    const onWinBubble = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        windowBubbleSpy();
      }
    };

    document.addEventListener('keydown', onDocCapture, true);
    window.addEventListener('keydown', onWinBubble, false);

    try {
      render(<ControlledSelectHarness initialValue="all" onChangeSpy={onChangeSpy} />);
      const trigger = screen.getByRole('combobox');
      trigger.focus();

      fireEvent.click(trigger);
      fireEvent.keyDown(trigger, { key: 'ArrowDown' }); // active = D9 (uncommitted)

      expect(document.querySelector('[data-pl-select-open="true"]')).not.toBeNull();

      const escapeEvent = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      const dispatchResult = fireEvent(window, escapeEvent);

      expect(dispatchResult).toBe(false);
      expect(escapeEvent.defaultPrevented).toBe(true);
      expect(documentCaptureSpy).not.toHaveBeenCalled();
      expect(windowBubbleSpy).not.toHaveBeenCalled();
      expect(onChangeSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(document.querySelector('[data-pl-select-open="true"]')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(trigger.textContent).toContain('Tất cả tòa nhà');
    } finally {
      document.removeEventListener('keydown', onDocCapture, true);
      window.removeEventListener('keydown', onWinBubble, false);
    }
  });

  it('closes cleanly on Tab without trapping focus or preventing default', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledSelectHarness initialValue="all" onChangeSpy={onChangeSpy} />);
    const trigger = screen.getByRole('combobox');
    trigger.focus();

    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    fireEvent(trigger, tabEvent);

    expect(tabEvent.defaultPrevented).toBe(false);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('supports 500ms Vietnamese diacritic-insensitive typeahead with repeated-letter cycling', () => {
    vi.useFakeTimers();
    render(<ControlledSelectHarness initialValue="all" />);
    const trigger = screen.getByRole('combobox');
    trigger.focus();

    // Closed printable char 'o' opens listbox and jumps to "Ổ cắm tầng 1"
    fireEvent.keyDown(trigger, { key: 'o' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Ổ cắm tầng 1');

    // Repeated 'o' within 500ms cycles to "Ổ cắm tầng 2"
    vi.advanceTimersByTime(200);
    fireEvent.keyDown(trigger, { key: 'o' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Ổ cắm tầng 2');

    // After 500ms buffer resets, 'd' matches "Đình chỉ tạm thời" (D/đ NFD handling)
    vi.advanceTimersByTime(550);
    fireEvent.keyDown(trigger, { key: 'd' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Đình chỉ tạm thời');

    // Multi-char prefix 'th' after buffer reset matches "Thư viện TQB"
    vi.advanceTimersByTime(550);
    fireEvent.keyDown(trigger, { key: 't' });
    fireEvent.keyDown(trigger, { key: 'h' });
    expect(
      document.getElementById(trigger.getAttribute('aria-activedescendant')!)
        ?.textContent,
    ).toContain('Thư viện TQB');
  });

  it('closes on outside pointerdown without committing', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledSelectHarness initialValue="all" onChangeSpy={onChangeSpy} />);

    const trigger = screen.getByRole('combobox');
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeTruthy();

    const outsideBtn = screen.getByTestId('outside-btn');
    fireEvent.pointerDown(outsideBtn);

    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('flips upward near the bottom edge and clamps horizontally with 12px viewport margin', () => {
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1024,
    });

    render(<ControlledSelectHarness />);
    const trigger = screen.getByRole('combobox');

    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      x: 920,
      y: 740,
      top: 740,
      bottom: 778,
      left: 920,
      right: 1100,
      width: 180,
      height: 38,
      toJSON: () => ({}),
    });

    fireEvent.click(trigger);

    const listbox = screen.getByRole('listbox');
    expect(listbox.getAttribute('data-placement')).toBe('top');
    expect(listbox.style.bottom).toBe('64px');
    expect(listbox.style.maxHeight).toBe('280px');
    // 1024 - 12 - 180 = 832px max left so popup stays within 12px right margin
    expect(listbox.style.left).toBe('832px');
    expect(listbox.style.maxWidth).toBe('1000px');
  });

  it('clamps listbox left, minWidth, and maxWidth safely inside 375px mobile and short viewports', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 375,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 320,
    });

    const { rerender } = render(<ControlledSelectHarness />);
    const trigger = screen.getByRole('combobox');

    // Oversized or off-screen-left trigger clamps to 12px left and 351px (375 - 24) max/min width
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      x: -10,
      y: 48,
      top: 48,
      bottom: 92,
      left: -10,
      right: 410,
      width: 420,
      height: 44,
      toJSON: () => ({}),
    });

    fireEvent.click(trigger);
    let listbox = screen.getByRole('listbox');
    expect(listbox.style.left).toBe('12px');
    expect(listbox.style.minWidth).toBe('351px');
    expect(listbox.style.maxWidth).toBe('351px');
    // Height reserves 120px from 320px viewport -> capped at 200px (within available space)
    expect(listbox.style.maxHeight).toBe('200px');

    // Close and simulate wide measured listbox near right edge of 375px viewport
    fireEvent.keyDown(window, { key: 'Escape' });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      x: 220,
      y: 60,
      top: 60,
      bottom: 104,
      left: 220,
      right: 360,
      width: 140,
      height: 44,
      toJSON: () => ({}),
    });

    rerender(<ControlledSelectHarness />);
    fireEvent.click(trigger);
    listbox = screen.getByRole('listbox');
    // 375 - 12 - 140 = 223px; when trigger left=220, fits within [12, 363]
    expect(listbox.style.left).toBe('220px');

    // Simulate resize where rendered listbox offsetWidth is 300px -> clamps left to 375 - 12 - 300 = 63px
    Object.defineProperty(listbox, 'offsetWidth', {
      configurable: true,
      value: 300,
    });
    fireEvent(window, new Event('resize'));
    expect(listbox.style.left).toBe('63px');
  });

  it('tracks is-selected + is-active classes cleanly and enforces --pl-menu-* tokens without heavy red border regression', () => {
    render(<ControlledSelectHarness initialValue="D9" />);
    const trigger = screen.getByRole('combobox');
    trigger.focus();

    fireEvent.click(trigger);
    const d9Option = screen.getByRole('option', { name: 'Nhà D9' });
    const tqbOption = screen.getByRole('option', { name: 'Thư viện TQB' });

    expect(d9Option.classList.contains('is-selected')).toBe(true);
    expect(d9Option.classList.contains('is-active')).toBe(true);
    expect(d9Option.querySelector('.pl-select-option-check')).not.toBeNull();
    expect(tqbOption.classList.contains('is-selected')).toBe(false);
    expect(tqbOption.classList.contains('is-active')).toBe(false);

    // ArrowDown moves active highlight to TQB while preserving selected checkmark on D9
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(d9Option.classList.contains('is-selected')).toBe(true);
    expect(d9Option.classList.contains('is-active')).toBe(false);
    expect(tqbOption.classList.contains('is-active')).toBe(true);
    expect(tqbOption.querySelector('.pl-select-option-check')).toBeNull();

    const tokensCss = fs
      .readFileSync(path.resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
      .replace(/\r\n/g, '\n');
    const selectCss = fs
      .readFileSync(path.resolve(process.cwd(), 'src/components/Select/select.css'), 'utf8')
      .replace(/\r\n/g, '\n');
    const aiCss = fs
      .readFileSync(
        path.resolve(process.cwd(), 'src/features/ai-assistant/aiAssistant.css'),
        'utf8',
      )
      .replace(/\r\n/g, '\n');

    const menuTokens = [
      '--pl-menu-bg',
      '--pl-menu-border',
      '--pl-menu-radius',
      '--pl-menu-shadow',
      '--pl-menu-pad',
      '--pl-menu-item-radius',
      '--pl-menu-item-hover-bg',
      '--pl-menu-item-active-bg',
      '--pl-menu-item-active-fg',
    ] as const;

    const darkIdx = tokensCss.indexOf('[data-theme="dark"]');
    expect(darkIdx).toBeGreaterThan(-1);
    const lightSection = tokensCss.slice(0, darkIdx);
    const darkSection = tokensCss.slice(darkIdx);
    for (const token of menuTokens) {
      expect(lightSection).toContain(`${token}:`);
      expect(darkSection).toContain(`${token}:`);
    }

    // Verify all var(--pl-*) referenced by select.css & aiAssistant.css exist in tokens.css
    const definedVars = new Set(
      [...tokensCss.matchAll(/(--pl-[a-z0-9-]+)\s*:/gi)].map((m) => m[1]),
    );
    definedVars.add('--pl-header-height');
    for (const cssText of [tokensCss, selectCss, aiCss]) {
      for (const match of cssText.matchAll(/var\((--pl-[a-z0-9-]+)(?:,|\))/gi)) {
        expect(definedVars.has(match[1]), `Undefined CSS token ${match[1]}`).toBe(true);
      }
    }

    // Verify Select and AI history popover consume --pl-menu-* without heavy red inset border regression
    expect(selectCss).toContain('var(--pl-menu-bg)');
    expect(selectCss).toContain('var(--pl-menu-border)');
    expect(selectCss).toContain('var(--pl-menu-radius)');
    expect(selectCss).toContain('var(--pl-menu-shadow)');
    expect(selectCss).toContain('var(--pl-menu-pad)');
    expect(selectCss).toContain('var(--pl-menu-item-radius)');
    expect(selectCss).toContain('var(--pl-menu-item-hover-bg)');
    expect(selectCss).toContain('var(--pl-menu-item-active-bg)');
    expect(selectCss).toContain('var(--pl-menu-item-active-fg)');
    expect(selectCss).toContain('max-width: calc(100vw - 24px);');
    expect(selectCss).toContain('max-height: min(280px, calc(100dvh - 120px));');
    expect(selectCss).not.toContain('box-shadow: inset 0 0 0 1px var(--pl-brand-primary)');

    expect(aiCss).toContain('var(--pl-menu-bg)');
    expect(aiCss).toContain('var(--pl-menu-border)');
    expect(aiCss).toContain('var(--pl-menu-radius)');
    expect(aiCss).toContain('var(--pl-menu-shadow)');
    expect(aiCss).toContain('var(--pl-menu-pad)');
    expect(aiCss).toContain('var(--pl-menu-item-radius)');
    expect(aiCss).toContain('var(--pl-menu-item-hover-bg)');
    expect(aiCss).toContain('var(--pl-menu-item-active-bg)');
    expect(aiCss).toContain('var(--pl-menu-item-active-fg)');
    expect(aiCss).toContain('width: min(340px, calc(100vw - 32px));');
    expect(aiCss).not.toMatch(/\.pl-ai-history-item\.is-active\s*\{[^}]*border-color:\s*var\(--pl-brand-primary\)/s);
  });

  it('supports ariaLabel, compact size, hover active tracking, toggle close, and scroll/resize repositioning', () => {
    const onChangeSpy = vi.fn();
    render(
      <Select
        options={SAMPLE_OPTIONS}
        value="D9"
        onChange={onChangeSpy}
        ariaLabel="Tòa nhà"
        size="compact"
      />,
    );

    const trigger = screen.getByRole('combobox', { name: 'Tòa nhà' });
    expect(trigger.classList.contains('pl-select-trigger--compact')).toBe(true);

    let rectTop = 100;
    let rectBottom = 134;
    vi.spyOn(trigger, 'getBoundingClientRect').mockImplementation(() => ({
      x: 24,
      y: rectTop,
      top: rectTop,
      bottom: rectBottom,
      left: 24,
      right: 224,
      width: 200,
      height: 34,
      toJSON: () => ({}),
    }));

    fireEvent.click(trigger);
    const listbox = screen.getByRole('listbox', { name: 'Tòa nhà' });
    expect(listbox.style.top).toBe('138px');

    // Hovering enabled option updates aria-activedescendant; disabled option does not
    const tqbOption = screen.getByRole('option', { name: 'Thư viện TQB' });
    fireEvent.mouseMove(tqbOption);
    expect(trigger.getAttribute('aria-activedescendant')).toBe(tqbOption.getAttribute('id'));

    const disabledOption = screen.getByRole('option', { name: 'Nhà D4 (Bảo trì)' });
    fireEvent.mouseMove(disabledOption);
    expect(trigger.getAttribute('aria-activedescendant')).toBe(tqbOption.getAttribute('id'));

    // Scroll updates popup position
    rectTop = 210;
    rectBottom = 244;
    fireEvent(window, new Event('scroll'));
    expect(listbox.style.top).toBe('248px');

    // Resize updates popup position
    rectTop = 160;
    rectBottom = 194;
    fireEvent(window, new Event('resize'));
    expect(listbox.style.top).toBe('198px');

    // Clicking trigger again closes without committing
    fireEvent.click(trigger);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('keeps listbox open on Chromium synthetic detail=0 click after closed Enter, without submitting parent form', () => {
    const onSubmitSpy = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    const onChangeSpy = vi.fn();

    render(
      <form onSubmit={onSubmitSpy}>
        <ControlledSelectHarness initialValue="all" onChangeSpy={onChangeSpy} />
      </form>,
    );

    const trigger = screen.getByRole('combobox');
    trigger.focus();

    // Exact Chromium/CDP Enter sequence: keyDown -> keyPress -> synthetic click(detail=0) -> keyUp
    fireEvent.keyDown(trigger, { key: 'Enter', code: 'Enter', charCode: 13 });
    fireEvent.keyPress(trigger, { key: 'Enter', code: 'Enter', charCode: 13 });
    fireEvent.click(trigger, { detail: 0 });
    fireEvent.keyUp(trigger, { key: 'Enter', code: 'Enter', charCode: 13 });

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect(onSubmitSpy).not.toHaveBeenCalled();
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Real pointer click afterward still toggles closed cleanly
    fireEvent.pointerDown(trigger);
    fireEvent.click(trigger, { detail: 1 });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps listbox closed on Chromium synthetic detail=0 click after Enter commit on trigger', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledSelectHarness initialValue="all" onChangeSpy={onChangeSpy} />);

    const trigger = screen.getByRole('combobox');
    trigger.focus();

    fireEvent.click(trigger, { detail: 1 });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter', code: 'Enter', charCode: 13 });
    fireEvent.keyPress(trigger, { key: 'Enter', code: 'Enter', charCode: 13 });
    fireEvent.click(trigger, { detail: 0 });
    fireEvent.keyUp(trigger, { key: 'Enter', code: 'Enter', charCode: 13 });

    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).toHaveBeenCalledWith('D9');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
