import { supabase } from '../lib/supabase';
import { currentMonthTokyo } from '../domain/dates';
import { monthsToCreate } from '../domain/recurring';
import { fetchAll } from './fetchAll';

export interface RecurringRow {
  id: string;
  name: string;
  amount: number;
  category_id: string;
  scope: 'shared' | 'private';
  owner_member_id: string | null;
  paid_by: string;
  day: number;
  start_month: string;
  end_month: string | null;
}

const COLS = 'id, name, amount, category_id, scope, owner_member_id, paid_by, day, start_month, end_month';

export async function loadRecurring(): Promise<RecurringRow[]> {
  const { data, error } = await supabase.from('recurring_expenses').select(COLS).order('created_at');
  if (error) throw error;
  return data;
}

export type RecurringInput = Omit<RecurringRow, 'id'>;

export async function insertRecurring(householdId: string, input: RecurringInput): Promise<void> {
  const { error } = await supabase.from('recurring_expenses').insert({ ...input, household_id: householdId });
  if (error) throw error;
}

export async function updateRecurring(id: string, input: RecurringInput): Promise<void> {
  const { error } = await supabase.from('recurring_expenses').update(input).eq('id', id);
  if (error) throw error;
}

export async function deleteRecurring(id: string): Promise<void> {
  const { error } = await supabase.from('recurring_expenses').delete().eq('id', id);
  if (error) throw error;
}

/**
 * アプリを開いたときに、開始月から今月（Asia/Tokyo）までで未作成の月の明細を作る。
 * 自分に見える定義だけが対象（相手が自分で払う相手の個人の定期支出は、相手のアプリで作られる）。
 * 戻り値：作った件数
 */
export async function generateRecurringReceipts(now: Date = new Date()): Promise<number> {
  const defs = await loadRecurring();
  if (defs.length === 0) return 0;
  // 作成済みの月（論理削除したものも含む）
  const existing = await fetchAll<{ recurring_id: string; target_month: string }>((from, to) =>
    supabase
      .from('receipts')
      .select('recurring_id, target_month')
      .not('recurring_id', 'is', null)
      .order('id')
      .range(from, to) as unknown as PromiseLike<{
      data: { recurring_id: string; target_month: string }[] | null;
      error: { message: string } | null;
    }>,
  );
  const byDef = new Map<string, string[]>();
  for (const e of existing) {
    const list = byDef.get(e.recurring_id) ?? [];
    list.push(e.target_month);
    byDef.set(e.recurring_id, list);
  }
  const currentMonth = currentMonthTokyo(now);
  const todo = defs.flatMap((d) =>
    monthsToCreate(d, byDef.get(d.id) ?? [], currentMonth).map((month) => ({ recurring_id: d.id, month })),
  );
  let created = 0;
  for (let i = 0; i < todo.length; i += 500) {
    const { data, error } = await supabase.rpc('create_recurring_receipts', { p_items: todo.slice(i, i + 500) });
    if (error) throw error;
    created += Number(data ?? 0);
  }
  return created;
}
