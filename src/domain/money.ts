// 金額・数値の読み取り（AIの出力や手入力を寛容に数値へ直す）

/** 全角の数字・記号を半角に直す */
export function toHalfWidth(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，、]/g, ',')
    .replace(/[．。]/g, '.')
    .replace(/[－−ー―‐]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[￥]/g, '¥')
    .replace(/\u3000/g, ' ');
}

/**
 * 円の金額を整数に直す。読めなければ null。
 * 例：1234 / "1,234" / "¥1,234" / "１，２３４円" / "-200" / "△200"（△▲は負の数）
 */
export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round(value) : null;
  }
  if (typeof value !== 'string') return null;
  let s = toHalfWidth(value).trim();
  let negative = false;
  if (/^[△▲]/.test(s)) {
    negative = true;
    s = s.slice(1);
  }
  s = s.replace(/[¥\\円,\s]/g, '').replace(/^JPY/i, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** 数量を読む（正の数でなければ null） */
export function parseQuantity(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const s = typeof value === 'number' ? String(value) : typeof value === 'string' ? toHalfWidth(value).trim().replace(/[個点本枚袋]$/, '') : '';
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 100000 ? Math.round(n * 1000) / 1000 : null;
}

/** 金額の表示（例：1,234円） */
export function formatYen(n: number): string {
  return `${n.toLocaleString('ja-JP')}円`;
}

/** データベースで受け付ける金額の上限（±1億円） */
export const MAX_ABS_AMOUNT = 100_000_000;
/** これ以上の品目は確認を出す */
export const LARGE_AMOUNT = 1_000_000;
