// CSVへの変換（Excelで文字化けしないよう、BOM付きUTF-8・CRLF）

/** CSVの1つのセル。文字列か数値 */
export type CsvCell = string | number | null | undefined;

/**
 * 文字列のセルを無害化する（CSVインジェクション対策）。
 * 先頭が = + - @ タブ 改行 のものは、先頭に ' を付けて、Excelで数式として実行されないようにする。
 */
export function neutralizeCell(value: string): string {
  return /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
}

/** 1つのセルをCSVの文字列にする（数値はそのまま、文字列は無害化して必要なら引用符で囲む） */
export function formatCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const s = neutralizeCell(value);
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replaceAll('"', '""')}"` : s;
}

/** 表をCSVの文字列にする（先頭にBOMを付ける） */
export function toCsv(header: string[], rows: CsvCell[][]): string {
  const lines = [header, ...rows].map((row) => row.map(formatCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
