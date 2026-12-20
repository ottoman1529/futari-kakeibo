// 定期支出：どの月の明細を作るかの判定（純粋関数）

import { addMonths, daysInMonth } from './dates';

export interface RecurringDefinition {
  id: string;
  /** 'YYYY-MM-01' */
  start_month: string;
  /** 'YYYY-MM-01' または null（無期限） */
  end_month: string | null;
}

/**
 * 作る必要のある月の一覧（古い順）。
 * 開始月から「今月」と「終了月」の早い方までのうち、まだ明細が無い月。
 * すでにある月（論理削除した月も含む）は作り直さない。
 * @param existingMonths すでに明細がある月（'YYYY-MM-01'）。論理削除した明細の月も含めること
 * @param currentMonth Asia/Tokyo での今月（'YYYY-MM-01'）
 */
export function monthsToCreate(def: RecurringDefinition, existingMonths: Iterable<string>, currentMonth: string): string[] {
  const existing = new Set(existingMonths);
  const last = def.end_month && def.end_month < currentMonth ? def.end_month : currentMonth;
  const out: string[] = [];
  // 念のため、極端な期間でも止まるように上限を設ける（100年分）
  for (let m = def.start_month, n = 0; m <= last && n < 1200; m = addMonths(m, 1), n++) {
    if (!existing.has(m)) out.push(m);
  }
  return out;
}

/** その月の計上日（その月に無い日は月末に寄せる）。'YYYY-MM-DD' */
export function bookingDate(month: string, day: number): string {
  const d = Math.min(Math.max(1, day), daysInMonth(month));
  return `${month.slice(0, 8)}${String(d).padStart(2, '0')}`;
}
