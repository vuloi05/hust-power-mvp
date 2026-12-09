import { useMemo } from 'react';
import { sanitizeShiftCode } from '../../api';
import type { CurrentShiftsResponse, ShiftCode } from '../../api/types';
import { Icon } from '../../components/Icon';
import { Select, type SelectOption } from '../../components/Select';
import { useI18n } from '../../i18n';

export interface ShiftStatusBarProps {
  readonly shiftsData: CurrentShiftsResponse | null;
  readonly selectedShiftCode: string;
  readonly previewNextShift: boolean;
  readonly resolvedShiftCode?: ShiftCode;
  readonly onSelectShift: (shiftCode: string) => void;
  readonly isLoading?: boolean;
}

const FALLBACK_SELECTABLE_SHIFTS: readonly ShiftCode[] = [
  'CA_1',
  'CA_2',
  'CA_3',
  'CA_4',
  'SELF_STUDY',
];

export function ShiftStatusBar({
  shiftsData,
  selectedShiftCode,
  previewNextShift,
  resolvedShiftCode,
  onSelectShift,
  isLoading = false,
}: ShiftStatusBarProps) {
  const { t } = useI18n();
  const currentShift = shiftsData?.currentShift ?? null;
  const selectableShifts = (shiftsData?.allShifts ?? []).filter(
    (shift) => shift.code !== 'BETWEEN_SHIFTS',
  );

  const isBetweenShifts = currentShift?.code === 'BETWEEN_SHIFTS';
  const effectiveNextCode =
    currentShift?.nextShiftCode ?? resolvedShiftCode ?? 'CA_1';
  const nextShiftLabel = t.shifts.names[effectiveNextCode];

  const handleChange = (rawValue: string) => {
    const safeCode = sanitizeShiftCode(rawValue);
    onSelectShift(safeCode ?? '');
  };

  const shiftOptions = useMemo<readonly SelectOption<string>[]>(() => {
    const defaultLabel = currentShift
      ? `${t.shifts.currentPeriodBadge}: ${t.shifts.names[currentShift.code]}`
      : t.shifts.currentPeriodBadge;
    const dynamicShifts =
      selectableShifts.length > 0
        ? selectableShifts.map((shift) => {
            const shiftName = t.shifts.names[shift.code];
            return {
              value: shift.code,
              label: shiftName.includes(shift.startTime)
                ? shiftName
                : `${shiftName} (${shift.startTime}–${shift.endTime})`,
            };
          })
        : FALLBACK_SELECTABLE_SHIFTS.map((code) => ({
            value: code,
            label: t.shifts.names[code],
          }));
    return [{ value: '', label: defaultLabel }, ...dynamicShifts];
  }, [currentShift, selectableShifts, t.shifts.currentPeriodBadge, t.shifts.names]);

  const showCurrentShiftWindow =
    currentShift !== null &&
    !t.shifts.names[currentShift.code].includes(currentShift.startTime);

  return (
    <section className="pl-ws-shift-bar" aria-label={t.shifts.sectionLabel}>
      <div className="pl-ws-shift-summary">
        <div className="pl-ws-shift-badges">
          <span className="pl-chip">
            <Icon name="pl-clock" size={16} />
            <span>
              {currentShift
                ? t.shifts.names[currentShift.code]
                : t.shifts.sectionLabel}
              {showCurrentShiftWindow && (
                <>
                  {' '}
                  <span className="pl-tabular pl-ws-shift-window">
                    · {t.shifts.timeWindow(currentShift.startTime, currentShift.endTime)}
                  </span>
                </>
              )}
            </span>
          </span>

          {currentShift && !isBetweenShifts && (
            <span className="pl-chip pl-chip-up">
              {t.shifts.currentPeriodBadge}
            </span>
          )}

          {isBetweenShifts && (
            <span className="pl-chip pl-chip-loading">
              {t.shifts.betweenShiftsLabel}
            </span>
          )}
        </div>

        <div className="pl-ws-shift-control">
          <label htmlFor="pl-shift-select" className="pl-sr-only">
            {t.shifts.selectShiftAria}
          </label>
          <Select
            id="pl-shift-select"
            className="pl-ws-select"
            ariaLabel={t.shifts.selectShiftAria}
            options={shiftOptions}
            value={sanitizeShiftCode(selectedShiftCode) ?? ''}
            onChange={handleChange}
            disabled={isLoading}
          />
        </div>
      </div>

      <div className="pl-ws-shift-status-slot">
        {(isBetweenShifts || previewNextShift) && !selectedShiftCode ? (
          <p className="pl-ws-shift-preview" role="status">
            <Icon name="pl-alert" size={16} />
            <span>{t.shifts.previewBanner(nextShiftLabel)}</span>
          </p>
        ) : currentShift && !isBetweenShifts ? (
          <p className="pl-ws-shift-reset-note pl-tabular">
            {t.shifts.autoResetNotice(currentShift.endTime)}
          </p>
        ) : (
          <p className="pl-ws-shift-reset-note pl-ws-shift-placeholder" aria-hidden="true">
            {t.common.loading}
          </p>
        )}
      </div>
    </section>
  );
}
