import { addMonths, formatMonth } from '../domain/dates';

/** 月の切り替え（前の月・次の月） */
export function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="month-picker">
      <button type="button" className="small" onClick={() => onChange(addMonths(month, -1))} aria-label="前の月">
        ‹ 前月
      </button>
      <strong>{formatMonth(month)}</strong>
      <button type="button" className="small" onClick={() => onChange(addMonths(month, 1))} aria-label="次の月">
        翌月 ›
      </button>
    </div>
  );
}
