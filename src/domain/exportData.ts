// 書き出し（バックアップのJSONと、表計算ソフト用のCSV）を作る純粋関数

import { buildCategoryIndex, type Category, type CategoryGroup } from './categories';
import { toCsv, type CsvCell } from './csv';
import type { MemberRow, ReceiptRow } from './model';

export const BACKUP_SCHEMA = 'kakeibo-backup/v1';

/** 書き出すデータ（形は docs/アーキテクチャ.md「付録：バックアップの形式」を参照） */
export interface BackupData {
  schema: typeof BACKUP_SCHEMA;
  exported_at: string;
  scope: 'mine' | 'household';
  year: number | null;
  household: Record<string, unknown> | null;
  members: MemberRow[];
  category_groups: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  recurring_expenses: Record<string, unknown>[];
  receipts: ReceiptRow[];
  settlements: Record<string, unknown>[];
}

const omit = <T extends Record<string, unknown>>(row: T, keys: string[]): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!keys.includes(k)) out[k] = v;
  return out;
};

/**
 * 「自分の分」のバックアップを、世帯まとめての書き出し（export_household 関数）と同じ形で組み立てる。
 * 渡すデータは、行レベルセキュリティを通して読んだ「自分に見えるデータ」だけにすること。
 */
export function buildMyBackup(args: {
  exportedAt: string;
  year: number | null;
  household: Record<string, unknown> | null;
  members: MemberRow[];
  categoryGroups: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  recurringExpenses: Record<string, unknown>[];
  receipts: (Record<string, unknown> & { date: string; items: Record<string, unknown>[] })[];
  settlements: (Record<string, unknown> & { month: string })[];
}): BackupData {
  const inYear = (d: string) => args.year === null || Number(d.slice(0, 4)) === args.year;
  return {
    schema: BACKUP_SCHEMA,
    exported_at: args.exportedAt,
    scope: 'mine',
    year: args.year,
    household: args.household ? omit(args.household, ['created_at', 'updated_at']) : null,
    members: args.members.map((m) => ({ id: m.id, display_name: m.display_name })),
    category_groups: args.categoryGroups.map((g) => omit(g, ['household_id'])),
    categories: args.categories.map((c) => omit(c, ['household_id'])),
    recurring_expenses: args.recurringExpenses.map((r) => omit(r, ['household_id'])),
    receipts: args.receipts
      .filter((r) => inYear(r.date))
      .map(
        (r) =>
          ({
            ...omit(r, ['household_id', 'items']),
            items: r.items.map((i) => omit(i, ['household_id', 'receipt_id'])),
          }) as unknown as ReceiptRow,
      ),
    settlements: args.settlements.filter((s) => inYear(s.month)).map((s) => omit(s, ['household_id'])),
  };
}

export const CSV_HEADER = [
  '日付',
  '種類',
  '店名',
  '品名',
  '金額',
  '大カテゴリー',
  '小カテゴリー',
  '区分',
  '持ち主',
  '支払った人',
  '定期',
  '医療を受けた人',
  '医療機関名',
];

/** 書き出したデータから、品目1行ずつのCSVを作る（論理削除した明細は含めない） */
export function backupToCsv(data: BackupData): string {
  const index = buildCategoryIndex(
    data.category_groups as unknown as CategoryGroup[],
    data.categories as unknown as Category[],
  );
  const memberName = new Map(data.members.map((m) => [m.id, m.display_name]));
  const name = (id: string | null | undefined) => (id ? (memberName.get(id) ?? '') : '');

  const rows: CsvCell[][] = [];
  const receipts = [...data.receipts]
    .filter((r) => !r.deleted_at)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const r of receipts) {
    const items = [...r.items].sort((a, b) => a.sort - b.sort);
    for (const i of items) {
      const cat = index.categoryById.get(i.category_id);
      const group = cat ? index.groupById.get(cat.group_id) : undefined;
      rows.push([
        r.date,
        r.kind === 'bill' ? '請求書' : 'レシート',
        r.store ?? '',
        i.name,
        i.amount,
        group?.name ?? '',
        cat?.name ?? '',
        i.scope === 'shared' ? '共有' : '個人',
        i.scope === 'private' ? name(i.owner_member_id) : '',
        name(r.paid_by),
        r.source === 'recurring' ? '定期' : '',
        i.patient_member_id ? name(i.patient_member_id) : (i.patient_name ?? ''),
        i.provider_name ?? '',
      ]);
    }
  }
  return toCsv(CSV_HEADER, rows);
}
