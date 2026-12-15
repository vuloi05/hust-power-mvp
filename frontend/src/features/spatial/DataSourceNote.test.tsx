import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, type LanguageCode } from '../../i18n';
import { DataSourceNote } from './DataSourceNote';

afterEach(() => {
  cleanup();
});

describe('DataSourceNote', () => {
  it('renders localized summary with capacity estimate across vi, en, and ja and toggles accessible link-free details', () => {
    const expectedByLang: Record<
      LanguageCode,
      { summary: RegExp; toggleOpen: string; toggleClose: string; s1: string; s2: string }
    > = {
      vi: {
        summary: /^Nguồn: Tài liệu công khai HUST \(2016–2019\), sức chứa ước tính$/,
        toggleOpen: 'Chi tiết nguồn',
        toggleClose: 'Ẩn chi tiết nguồn',
        s1: 'Bảng kiểm kê phòng học & giảng đường HUST',
        s2: 'Lịch thi giữa kỳ Viện Điện tử - Viễn thông HUST',
      },
      en: {
        summary: /^Source: HUST public documents \(2016–2019\), capacity estimated$/,
        toggleOpen: 'Source details',
        toggleClose: 'Hide source details',
        s1: 'HUST Official Classroom & Lecture Hall Inventory',
        s2: 'HUST School of Electronics & Telecommunications Midterm Exam Schedule',
      },
      ja: {
        summary: /^出典: HUST公開資料 \(2016–2019\)・収容人数は推定$/,
        toggleOpen: '出典の詳細',
        toggleClose: '出典を閉じる',
        s1: 'HUST 教室・講義室公式集計表',
        s2: 'HUST 電子通信学部 中間試験時間割',
      },
    };

    for (const lang of ['vi', 'en', 'ja'] as const) {
      const expected = expectedByLang[lang];
      const { container, unmount } = render(
        <I18nProvider initialLanguage={lang}>
          <DataSourceNote
            sourceRef="S1,S2"
            fallbackBuildingCode="D3-5"
            hasEstimatedCapacity
            testIdPrefix="room-source"
          />
        </I18nProvider>,
      );

      expect(screen.getByTestId('room-source-summary').textContent).toMatch(expected.summary);

      const toggleBtn = screen.getByTestId('room-source-toggle');
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(toggleBtn.textContent).toContain(expected.toggleOpen);
      expect(screen.queryByTestId('room-source-details')).toBeNull();

      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
      expect(toggleBtn.textContent).toContain(expected.toggleClose);

      const details = screen.getByTestId('room-source-details');
      const panelId = toggleBtn.getAttribute('aria-controls');
      expect(panelId).toBeTruthy();
      expect(details.id).toBe(panelId);
      expect(details.textContent).toContain('2019');
      expect(details.textContent).toContain('2016');
      expect(details.textContent).toContain(expected.s1);
      expect(details.textContent).toContain(expected.s2);

      // Link-free & emoji-free guarantees
      expect(container.querySelectorAll('a')).toHaveLength(0);
      expect(container.textContent).not.toMatch(/https?:\/\//i);
      expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);

      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByTestId('room-source-details')).toBeNull();

      unmount();
    }
  });

  it('omits capacity estimate phrasing when hasEstimatedCapacity is false (OFFICE_LAB capacitySeats === null)', () => {
    render(
      <I18nProvider initialLanguage="en">
        <DataSourceNote
          sourceRef="S6,S9"
          fallbackBuildingCode="C7"
          hasEstimatedCapacity={false}
          testIdPrefix="lab-source"
        />
      </I18nProvider>,
    );

    const summary = screen.getByTestId('lab-source-summary').textContent ?? '';
    expect(summary).toBe('Source: HUST public documents (2024–2026)');
    expect(summary).not.toContain('estimated');

    fireEvent.click(screen.getByTestId('lab-source-toggle'));
    const details = screen.getByTestId('lab-source-details');
    expect(details.textContent).toContain('2026');
    expect(details.textContent).toContain('2024–2026');
    expect(screen.queryByTestId('lab-source-fallback-notice')).toBeNull();
  });

  it('falls back to BUILDING_VERIFIED_SOURCES for empty 0-room floors such as D5 F3 and C7 F1', () => {
    const { rerender } = render(
      <I18nProvider initialLanguage="vi">
        <DataSourceNote
          sourceRefs={[]}
          fallbackBuildingCode="D5"
          hasEstimatedCapacity={false}
          isEmptyFloorFallback
          testIdPrefix="empty-floor-source"
        />
      </I18nProvider>,
    );

    expect(screen.getByTestId('empty-floor-source-summary').textContent).toBe(
      'Nguồn: Tài liệu công khai HUST (2019)',
    );
    fireEvent.click(screen.getByTestId('empty-floor-source-toggle'));
    expect(screen.getByTestId('empty-floor-source-fallback-notice')).toBeTruthy();
    expect(screen.getByTestId('empty-floor-source-details').textContent).toContain(
      'Bảng kiểm kê phòng học & giảng đường HUST',
    );

    rerender(
      <I18nProvider key="ja-empty-floor" initialLanguage="ja">
        <DataSourceNote
          sourceRefs={[]}
          fallbackBuildingCode="C7"
          hasEstimatedCapacity={false}
          isEmptyFloorFallback
          testIdPrefix="empty-floor-source"
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('empty-floor-source-summary').textContent).toBe(
      '出典: HUST公開資料 (2020–2026)',
    );
  });

  it('returns null when no verified source codes or building fallback exist', () => {
    const { container } = render(
      <I18nProvider initialLanguage="en">
        <DataSourceNote sourceRef={null} fallbackBuildingCode="D9" />
      </I18nProvider>,
    );
    expect(container.firstChild).toBeNull();
  });

  it('collapses expanded disclosure on Escape, restores focus to toggle, and stops propagation to parent/window listeners', () => {
    const parentKeyDown = vi.fn();
    const windowKeyDown = vi.fn();
    window.addEventListener('keydown', windowKeyDown);

    const { container } = render(
      <div data-testid="esc-parent">
        <I18nProvider initialLanguage="en">
          <DataSourceNote
            sourceRef="S6,S9"
            fallbackBuildingCode="C7"
            hasEstimatedCapacity={false}
            testIdPrefix="esc-source"
          />
        </I18nProvider>
      </div>,
    );
    const parentEl = container.querySelector('[data-testid="esc-parent"]')!;
    parentEl.addEventListener('keydown', parentKeyDown);

    try {
      const root = screen.getByTestId('esc-source');
      const toggleBtn = screen.getByTestId('esc-source-toggle');
      expect(root.getAttribute('data-pl-disclosure-open')).toBe('false');

      fireEvent.click(toggleBtn);
      expect(root.getAttribute('data-pl-disclosure-open')).toBe('true');
      const details = screen.getByTestId('esc-source-details');

      fireEvent.keyDown(details, { key: 'Escape' });

      expect(root.getAttribute('data-pl-disclosure-open')).toBe('false');
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByTestId('esc-source-details')).toBeNull();
      expect(document.activeElement).toBe(toggleBtn);
      expect(parentKeyDown).not.toHaveBeenCalled();
      expect(windowKeyDown).not.toHaveBeenCalled();

      // Once collapsed, Escape propagates normally for ancestor navigation handlers.
      fireEvent.keyDown(toggleBtn, { key: 'Escape' });
      expect(parentKeyDown).toHaveBeenCalledTimes(1);
      expect(windowKeyDown).toHaveBeenCalledTimes(1);
    } finally {
      parentEl.removeEventListener('keydown', parentKeyDown);
      window.removeEventListener('keydown', windowKeyDown);
    }
  });

  it('yields Escape to higher-priority overlays (aria-modal="true", data-pl-select-open="true") outside DataSourceNote', () => {
    render(
      <I18nProvider initialLanguage="en">
        <DataSourceNote
          sourceRef="S6,S9"
          fallbackBuildingCode="C7"
          hasEstimatedCapacity={false}
          testIdPrefix="overlay-source"
        />
      </I18nProvider>,
    );

    const root = screen.getByTestId('overlay-source');
    const toggleBtn = screen.getByTestId('overlay-source-toggle');
    fireEvent.click(toggleBtn);
    expect(root.getAttribute('data-pl-disclosure-open')).toBe('true');

    const selectOverlay = document.createElement('div');
    selectOverlay.setAttribute('data-pl-select-open', 'true');
    document.body.appendChild(selectOverlay);
    try {
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(root.getAttribute('data-pl-disclosure-open')).toBe('true');
      expect(screen.getByTestId('overlay-source-details')).toBeTruthy();
    } finally {
      selectOverlay.remove();
    }

    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);

    try {
      fireEvent.keyDown(modal, { key: 'Escape' });
      expect(root.getAttribute('data-pl-disclosure-open')).toBe('true');
      expect(screen.getByTestId('overlay-source-details')).toBeTruthy();
    } finally {
      modal.remove();
    }
  });

  it('scopes Escape in multi-instance setups to the active/focused disclosure only', () => {
    render(
      <I18nProvider initialLanguage="en">
        <DataSourceNote
          sourceRef="S1"
          fallbackBuildingCode="D5"
          hasEstimatedCapacity={false}
          testIdPrefix="first-source"
        />
        <DataSourceNote
          sourceRef="S6,S9"
          fallbackBuildingCode="C7"
          hasEstimatedCapacity={false}
          testIdPrefix="second-source"
        />
      </I18nProvider>,
    );

    const firstRoot = screen.getByTestId('first-source');
    const firstToggle = screen.getByTestId('first-source-toggle');
    const secondRoot = screen.getByTestId('second-source');
    const secondToggle = screen.getByTestId('second-source-toggle');

    fireEvent.click(firstToggle);
    fireEvent.click(secondToggle);
    expect(firstRoot.getAttribute('data-pl-disclosure-open')).toBe('true');
    expect(secondRoot.getAttribute('data-pl-disclosure-open')).toBe('true');

    secondToggle.focus();
    expect(document.activeElement).toBe(secondToggle);

    fireEvent.keyDown(secondToggle, { key: 'Escape' });

    expect(secondRoot.getAttribute('data-pl-disclosure-open')).toBe('false');
    expect(screen.queryByTestId('second-source-details')).toBeNull();
    expect(document.activeElement).toBe(secondToggle);
    expect(firstRoot.getAttribute('data-pl-disclosure-open')).toBe('true');
    expect(screen.getByTestId('first-source-details')).toBeTruthy();

    // Also verify activeElement scoping when Escape originates from document.body.
    fireEvent.click(secondToggle);
    secondToggle.focus();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(secondRoot.getAttribute('data-pl-disclosure-open')).toBe('false');
    expect(document.activeElement).toBe(secondToggle);
    expect(firstRoot.getAttribute('data-pl-disclosure-open')).toBe('true');
  });
});
