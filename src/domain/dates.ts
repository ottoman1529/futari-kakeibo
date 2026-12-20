// 日付の扱い。月の境目と「今日」「今月」は Asia/Tokyo で判断する。
// 日付は 'YYYY-MM-DD'、月は 'YYYY-MM-01' の文字列で扱う。

const tokyoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Asia/Tokyo での今日（'YYYY-MM-DD'） */
export function todayTokyo(now: Date = new Date()): string {
  return tokyoFormatter.format(now);
}

/** Asia/Tokyo での今月（'YYYY-MM-01'） */
export function currentMonthTokyo(now: Date = new Date()): string {
  return monthOf(todayTokyo(now));
}

/** 日付の月（'YYYY-MM-01'） */
export function monthOf(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** 月を n か月ずらす */
export function addMonths(month: string, n: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${String(yy).padStart(4, '0')}-${String(mm + 1).padStart(2, '0')}-01`;
}

/** その月の日数 */
export function daysInMonth(month: string): number {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** その月の最終日（'YYYY-MM-DD'） */
export function lastDayOfMonth(month: string): string {
  return `${month.slice(0, 8)}${String(daysInMonth(month)).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' として正しい日付か */
export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(`${s.slice(0, 7)}-01`) && y >= 1900 && y <= 2200;
}

/** 'YYYY/M/D' や '2025年3月4日' などを 'YYYY-MM-DD' に直す。読めなければ null */
export function normalizeDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .trim();
  const m = s.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/);
  if (!m) return null;
  const out = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  return isValidDate(out) ? out : null;
}

/** 月の表示（例：2025年3月） */
export function formatMonth(month: string): string {
  return `${Number(month.slice(0, 4))}年${Number(month.slice(5, 7))}月`;
}

/** 日付の表示（例：3/4） */
export function formatShortDate(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

/** 'YYYYMMDD'（ファイル名用） */
export function compactDate(date: string): string {
  return date.replaceAll('-', '');
}
