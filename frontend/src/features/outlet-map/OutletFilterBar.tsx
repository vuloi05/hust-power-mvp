import { memo, useId, useState, type FormEvent } from 'react';
import type { OutletType } from '../../api/types';
import { Icon } from '../../components/Icon';
import { useI18n } from '../../i18n';

export interface OutletFilterState {
  readonly buildingCode: string;
  readonly onlyAvailable: boolean;
  readonly minFreePorts: 1 | 2 | 3 | undefined;
  readonly outletType: OutletType | '';
  readonly searchQuery: string;
}

export interface OutletFilterBarProps {
  readonly filters: OutletFilterState;
  readonly activeBuildings?: readonly string[];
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
  activeBuildings,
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
  const onlyAvailId = useId();
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState<boolean>(false);

  const buildingOptions =
    activeBuildings && activeBuildings.length > 0
      ? activeBuildings
      : DEFAULT_ACTIVE_BUILDINGS;

  const activeFilterCount =
    (filters.buildingCode !== '' ? 1 : 0) +
    (filters.onlyAvailable ? 1 : 0) +
    (filters.minFreePorts !== undefined ? 1 : 0) +
    (filters.outletType !== '' ? 1 : 0);

  const hasActiveFilters =
    activeFilterCount > 0 ||
    filters.searchQuery !== '' ||
    searchInput.trim() !== '';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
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
          <select
            id={buildingId}
            className="pl-ws-select"
            aria-label={t.outletMap.buildingFilterLabel}
            value={filters.buildingCode}
            onChange={(event) =>
              onFiltersChange({ ...filters, buildingCode: event.target.value })
            }
          >
            <option value="">{t.outletMap.allBuildingsOption}</option>
            {buildingOptions.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>

        <div className="pl-ws-filter-field">
          <label htmlFor={minPortsId} className="pl-sr-only">
            {t.outletMap.minFreePortsLabel}
          </label>
          <select
            id={minPortsId}
            className="pl-ws-select"
            aria-label={t.outletMap.minFreePortsLabel}
            value={filters.minFreePorts ? String(filters.minFreePorts) : ''}
            onChange={(event) => {
              const raw = event.target.value;
              const parsed =
                raw === '1' || raw === '2' || raw === '3'
                  ? (Number(raw) as 1 | 2 | 3)
                  : undefined;
              onFiltersChange({ ...filters, minFreePorts: parsed });
            }}
          >
            <option value="">{t.outletMap.minFreePortsAny}</option>
            <option value="1">{t.outletMap.minFreePortsAtLeast(1)}</option>
            <option value="2">{t.outletMap.minFreePortsAtLeast(2)}</option>
            <option value="3">{t.outletMap.minFreePortsAtLeast(3)}</option>
          </select>
        </div>

        <div className="pl-ws-filter-field">
          <label htmlFor={outletTypeId} className="pl-sr-only">
            {t.outletMap.outletTypeLabel}
          </label>
          <select
            id={outletTypeId}
            className="pl-ws-select"
            aria-label={t.outletMap.outletTypeLabel}
            value={filters.outletType}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                outletType: event.target.value as OutletType | '',
              })
            }
          >
            <option value="">{t.outletMap.allOutletTypesOption}</option>
            {OUTLET_TYPES.map((type) => (
              <option key={type} value={type}>
                {t.outletMap.outletTypes[type]}
              </option>
            ))}
          </select>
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
        <input
          id={searchId}
          type="search"
          className="pl-ws-input pl-tabular"
          value={searchInput}
          onChange={(event) => onSearchInputChange(event.target.value)}
          placeholder={t.outletMap.roomSearchPlaceholder}
          maxLength={32}
        />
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
