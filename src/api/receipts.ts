import { supabase } from '../lib/supabase';
import type { ReceiptRow } from '../domain/model';
import type { ExistingExpense } from '../domain/draft';
import { addMonths, lastDayOfMonth } from '../domain/dates';
import { fetchAll } from './fetchAll';

const RECEIPT_COLS =
  'id, kind, store, date, period_from, period_to, paid_by, created_by, source, recurring_id, target_month, deleted_at, created_at, updated_at, items:line_items(id, name, quantity, amount, category_id, scope, owner_member_id, patient_member_id, patient_name, provider_name, sort)';

/**
 * 期間内の支出を、自分に見える品目付きで読む（行レベルセキュリティにより、見えるものだけが返る）。
 * 論理削除した明細も含めて返すので、表示や集計では除くこと。
 */
export async function loadReceipts(fromDate: string, toDate: string): Promise<ReceiptRow[]> {
  const rows = await fetchAll<ReceiptRow>((from, to) =>
    supabase
      .from('receipts')
      .select(RECEIPT_COLS)
      .gte('date', fromDate)
      .lte('date', toDate)
      .order('date')
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: ReceiptRow[] | null; error: { message: string } | null }>,
  );
  for (const r of rows) r.items.sort((a, b) => a.sort - b.sort);
  return rows;
}

/** 1か月分（monthStart は 'YYYY-MM-01'） */
export function loadMonthReceipts(monthStart: string): Promise<ReceiptRow[]> {
  return loadReceipts(monthStart, lastDayOfMonth(monthStart));
}

export async function loadReceipt(id: string): Promise<ReceiptRow | null> {
  const { data, error } = await supabase.from('receipts').select(RECEIPT_COLS).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as ReceiptRow;
  row.items.sort((a, b) => a.sort - b.sort);
  return row;
}

/** 二重登録の判定用：指定した月々の、自分に見える支出（論理削除したものは除く） */
export async function loadExistingExpenses(months: string[]): Promise<ExistingExpense[]> {
  if (months.length === 0) return [];
  const sorted = [...new Set(months)].sort();
  const rows = await loadReceipts(sorted[0]!, lastDayOfMonth(sorted[sorted.length - 1]!));
  const wanted = new Set(sorted);
  return rows
    .filter((r) => !r.deleted_at && wanted.has(`${r.date.slice(0, 7)}-01`))
    .map((r) => ({ id: r.id, date: r.date, store: r.store, visibleSum: r.items.reduce((s, i) => s + i.amount, 0) }));
}

/** 保存（新規・編集）。戻り値は支出のID */
export async function saveReceipt(payload: unknown): Promise<string> {
  const { data, error } = await supabase.rpc('save_receipt', { p_receipt: payload });
  if (error) throw error;
  return data as string;
}

export async function deleteReceipt(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_receipt', { p_receipt_id: id });
  if (error) throw error;
}

/** 前月の初日 */
export const prevMonth = (month: string) => addMonths(month, -1);
