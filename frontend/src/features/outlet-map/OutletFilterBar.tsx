import { memo, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { OutletType } from '../../api/types';
import { Icon } from '../../components/Icon';
import { Select, type SelectOption } from '../../components/Select';
import { useI18n } from '../../i18n';

export interface CodeAutocompleteItem {
  readonly code: string;
  readonly label: string;
}

export interface OutletFilterState {
  readonly buildingCode: string;
  readonly onlyAvailable: boolean;
  readonly minFreePorts: 1 | 2 | 3 | undefined;
  readonly outletType: OutletType | '';
  readonly searchQuery: string;
}

export interface OutletFilterBarProps {
  readonly filters: OutletFilterState;
  readonly scopedBuildingCode?: string | null;
  readonly activeBuildings?: readonly string[];
  readonly viewOnlyBuildings?: readonly string[];
  readonly codeSuggestions?: readonly CodeAutocompleteItem[];
  readonly searchInput: string;
  readonly onSearchInputChange: (value: string) => void;
  readonly onFiltersChange: (next: OutletFilterState) => void;
  readonly onSearchSubmit: (rawQuery: string) => void;
  readonly onClearFilters: () => void;
}

const DEFAULT_ACTIVE_BUILDINGS = ['D9', 'TQB', 'D4', 'TC'] as const;
const OUTLET_TYPES: readonly OutletType[] = ['TWO_PIN', 'THREE_PIN', 'USB_C'];

export const OutletFilterBar = memo(function OutletFilterBar({
  filters,
  scopedBuildingCode = null,
  activeBuildings,
  viewOnlyBuildings = [],
  codeSuggestions = [],
  searchInput,
  onSearchInputChange,
  onFiltersChange,
  onSearchSubmit,
  onClearFilters,
}: OutletFilterBarProps) {
  const { t } = useI18n();
  const buildingId = useId();
  const minPortsId = useId();
  const outletTypeId = useId();
  const searchId = useId();
  const suggestionsId = useId();
  const onlyAvailId = useId();
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState<boolean>(false);
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState<boolean>(false);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  const matchedSuggestions = useMemo(() => {
    const query = searchInput.trim().toUpperCase();
    if (query.length === 0) {
      return codeSuggestions.slice(0, 6);
    }
    return codeSuggestions
      .filter(
        (item) =>
          item.code.toUpperCase().includes(query) ||
          item.label.toUpperCase().includes(query),
      )
      .slice(0, 8);
  }, [codeSuggestions, searchInput]);

  const buildingOptions = useMemo(
    () =>
      activeBuildings && activeBuildings.length > 0
        ? activeBuildings
        : DEFAULT_ACTIVE_BUILDINGS,
    [activeBuildings],
  );

  const buildingSelectOptions = useMemo<readonly SelectOption<string>[]>(() => {
    const seen = new Set<string>();
    const options: SelectOption<string>[] = [
      { value: '', label: t.outletMap.allBuildingsOption },
    ];
    for (const code of buildingOptions) {
      if (!seen.has(code)) {
        seen.add(code);
        options.push({ value: code, label: code });
      }
    }
    for (const code of viewOnlyBuildings) {
      if (!seen.has(code)) {
        seen.add(code);
        options.push({
          value: code,
          label: `${code} — ${t.spatial.contextualCard.viewOnlyBadge}`,
        });
      }
    }
    if (filters.buildingCode && !seen.has(filters.buildingCode)) {
      options.push({
        value: filters.buildingCode,
        label: filters.buildingCode,
      });
    }
    return options;
  }, [
    buildingOptions,
    filters.buildingCode,
    t.outletMap.allBuildingsOption,
    t.spatial.contextualCard.viewOnlyBadge,
    viewOnlyBuildings,
  ]);

  const minPortsSelectOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: '', label: t.outletMap.minFreePortsAny },
      { value: '1', label: t.outletMap.minFreePortsAtLeast(1) },
      { value: '2', label: t.outletMap.minFreePortsAtLeast(2) },
      { value: '3', label: t.outletMap.minFreePortsAtLeast(3) },
    ],
    [t.outletMap],
  );

  const outletTypeSelectOptions = useMemo<readonly SelectOption<string>[]>(
    () => [
      { value: '', label: t.outletMap.allOutletTypesOption },
      ...OUTLET_TYPES.map((type) => ({
        value: type,
        label: t.outletMap.outletTypes[type],
      })),
    ],
    [t.outletMap.allOutletTypesOption, t.outletMap.outletTypes],
  );

  const hasExplicitBuildingFilter =
    filters.buildingCode !== '' &&
    filters.buildingCode !== (scopedBuildingCode ?? '');

  const activeFilterCount =
    (hasExplicitBuildingFilter ? 1 : 0) +
    (filters.onlyAvailable ? 1 : 0) +
    (filters.minFreePorts !== undefined ? 1 : 0) +
    (filters.outletType !== '' ? 1 : 0);

  const hasActiveFilters =
    activeFilterCount > 0 ||
    filters.searchQuery !== '' ||
    searchInput.trim() !== '';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSuggestionsOpen(false);
    onSearchSubmit(searchInput);
  };

  return (
    <section className="pl-ws-filter-bar" aria-label={t.outletMap.filtersTitle}>
      <div
        className={`pl-ws-filter-controls ${
          isMobileFiltersOpen ? '' : 'is-mobile-collapsed'
        }`.trim()}
      >
        <div className="pl-ws-filter-field">
          <label htmlFor={buildingId} className="pl-sr-only">
            {t.outletMap.buildingFilterLabel}
          </label>
          <Select
            id={buildingId}
            className="pl-ws-select"
            ariaLabel={t.outletMap.buildingFilterLabel}
            options={buildingSelectOptions}
            value={filters.buildingCode}
            onChange={(nextValue) =>
              onFiltersChange({ ...filters, buildingCode: nextValue })
            }
          />
        </div>

        <div className="pl-ws-filter-field">
          <label htmlFor={minPortsId} className="pl-sr-only">
            {t.outletMap.minFreePortsLabel}
          </label>
          <Select
            id={minPortsId}
            className="pl-ws-select"
            ariaLabel={t.outletMap.minFreePortsLabel}
            options={minPortsSelectOptions}
            value={filters.minFreePorts ? String(filters.minFreePorts) : ''}
            onChange={(raw) => {
              const parsed =
                raw === '1' || raw === '2' || raw === '3'
                  ? (Number(raw) as 1 | 2 | 3)
                  : undefined;
              onFiltersChange({ ...filters, minFreePorts: parsed });
            }}
          />
        </div>

        <div className="pl-ws-filter-field">
          <label htmlFor={outletTypeId} className="pl-sr-only">
            {t.outletMap.outletTypeLabel}
          </label>
          <Select
            id={outletTypeId}
            className="pl-ws-select"
            ariaLabel={t.outletMap.outletTypeLabel}
            options={outletTypeSelectOptions}
            value={filters.outletType}
            onChange={(nextValue) =>
              onFiltersChange({
                ...filters,
                outletType: nextValue as OutletType | '',
              })
            }
          />
        </div>

        <label htmlFor={onlyAvailId} className="pl-ws-checkbox-pill">
          <input
            id={onlyAvailId}
            type="checkbox"
            checked={filters.onlyAvailable}
            onChange={(event) =>
              onFiltersChange({ ...filters, onlyAvailable: event.target.checked })
            }
          />
          <span>{t.outletMap.onlyAvailableLabel}</span>
        </label>
      </div>

      <form className="pl-ws-search-form" onSubmit={handleSubmit}>
        <label htmlFor={searchId} className="pl-sr-only">
          {t.outletMap.roomSearchLabel}
        </label>
        <div className="pl-ws-search-autocomplete">
          <input
            id={searchId}
            type="search"
            role="combobox"
            aria-expanded={isSuggestionsOpen && matchedSuggestions.length > 0}
            aria-controls={suggestionsId}
            aria-autocomplete="list"
            className="pl-ws-input pl-tabular"
            value={searchInput}
            onFocus={() => {
              if (blurTimerRef.current !== null) {
                window.clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              setIsSuggestionsOpen(true);
            }}
            onBlur={() => {
              if (blurTimerRef.current !== null) {
                window.clearTimeout(blurTimerRef.current);
              }
              blurTimerRef.current = window.setTimeout(() => {
                setIsSuggestionsOpen(false);
                blurTimerRef.current = null;
              }, 120);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && isSuggestionsOpen) {
                event.preventDefault();
                setIsSuggestionsOpen(false);
              }
            }}
            onChange={(event) => {
              onSearchInputChange(event.target.value);
              setIsSuggestionsOpen(true);
            }}
            placeholder={t.outletMap.roomSearchPlaceholder}
            title={t.outletMap.roomSearchCodeOnlyHint}
            maxLength={32}
          />
          {isSuggestionsOpen && matchedSuggestions.length > 0 && (
            <ul
              id={suggestionsId}
              role="listbox"
              aria-label={t.outletMap.roomSearchSuggestionsAria}
              className="pl-ws-autocomplete-list"
            >
              {matchedSuggestions.map((item) => {
                const isSelected = searchInput.trim().toUpperCase() === item.code.toUpperCase();
                return (
                  <li key={item.code} role="none">
                    <button
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isSelected}
                      className={`pl-ws-autocomplete-item ${isSelected ? 'is-selected' : ''}`.trim()}
                      onMouseDown={(event) => {
                        event.preventDefault();
                      }}
                      onClick={() => {
                        onSearchInputChange(item.code);
                        setIsSuggestionsOpen(false);
                        onSearchSubmit(item.code);
                      }}
                    >
                      <strong className="pl-mono pl-tabular">{item.code}</strong>
                      <span className="pl-note pl-ws-compact-note">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <button
          type="submit"
          className="pl-btn pl-btn-primary pl-ws-compact-btn pl-btn-icon-mobile"
          aria-label={t.common.search}
          title={t.common.search}
        >
          <Icon name="pl-search" size={16} />
          <span className="pl-btn-label-desktop">{t.common.search}</span>
        </button>
        <button
          type="button"
          className="pl-btn pl-ws-compact-btn pl-ws-filter-mobile-toggle pl-btn-icon-mobile"
          aria-expanded={isMobileFiltersOpen}
          aria-label={t.outletMap.filtersToggle(activeFilterCount)}
          title={t.outletMap.filtersToggle(activeFilterCount)}
          onClick={() => setIsMobileFiltersOpen((prev) => !prev)}
        >
          <Icon name="pl-filter" size={16} />
          <span className="pl-btn-label-desktop">
            {t.outletMap.filtersToggle(activeFilterCount)}
          </span>
          {activeFilterCount > 0 && (
            <span
              className="pl-ws-filter-badge"
              data-count={activeFilterCount}
              aria-hidden="true"
            />
          )}
        </button>
        {hasActiveFilters && (
          <button
            type="button"
            className="pl-btn pl-ws-compact-btn pl-btn-icon-mobile"
            aria-label={t.common.clear}
            title={t.common.clear}
            onClick={onClearFilters}
          >
            <Icon name="pl-close" size={16} />
            <span className="pl-btn-label-desktop">{t.common.clear}</span>
          </button>
        )}
      </form>
    </section>
  );
});
