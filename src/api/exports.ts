import { supabase } from '../lib/supabase';
import { buildMyBackup, type BackupData } from '../domain/exportData';
import { fetchAll } from './fetchAll';

export interface ConsentRow {
  member_id: string;
  allowed: boolean;
}

export async function loadConsents(): Promise<ConsentRow[]> {
  const { data, error } = await supabase.from('export_consents').select('member_id, allowed');
  if (error) throw error;
  return data;
}

/** 自分の許可だけを変える（相手の分は行レベルセキュリティで変えられない） */
export async function setMyConsent(householdId: string, memberId: string, allowed: boolean): Promise<void> {
  const { data, error } = await supabase
    .from('export_consents')
    .update({ allowed })
    .eq('member_id', memberId)
    .select('member_id');
  if (error) throw error;
  if (!data || data.length === 0) {
    const { error: insErr } = await supabase
      .from('export_consents')
      .insert({ household_id: householdId, member_id: memberId, allowed });
    if (insErr) throw insErr;
  }
}

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
type Row = Record<string, unknown>;

/** 「自分の分」：自分に見えるデータだけを読み、バックアップの形にする */
export async function exportMine(year: number | null): Promise<BackupData> {
  const all = (table: string, select = '*', order = 'id') =>
    fetchAll<Row>((from, to) => supabase.from(table).select(select).order(order).range(from, to) as unknown as Page<Row>);

  const receiptsQuery = (from: number, to: number) => {
    let q = supabase.from('receipts').select('*, items:line_items(*)').order('date').order('id');
    if (year !== null) q = q.gte('date', `${year}-01-01`).lte('date', `${year}-12-31`);
    return q.range(from, to) as unknown as Page<Row & { date: string; items: Row[] }>;
  };
  const settlementsQuery = (from: number, to: number) => {
    let q = supabase.from('settlements').select('*').order('month').order('recorded_at');
    if (year !== null) q = q.gte('month', `${year}-01-01`).lte('month', `${year}-12-01`);
    return q.range(from, to) as unknown as Page<Row & { month: string }>;
  };

  const [households, members, groups, categories, recurring, receipts, settlements] = await Promise.all([
    all('households'),
    all('members', 'id, display_name', 'created_at'),
    all('category_groups', '*', 'sort'),
    all('categories', '*', 'sort'),
    all('recurring_expenses', '*', 'created_at'),
    fetchAll(receiptsQuery),
    fetchAll(settlementsQuery),
  ]);

  return buildMyBackup({
    exportedAt: new Date().toISOString(),
    year,
    household: households[0] ?? null,
    members: members as { id: string; display_name: string }[],
    categoryGroups: groups,
    categories,
    recurringExpenses: recurring,
    receipts: receipts.map((r) => ({ ...r, items: [...r.items].sort((a, b) => Number(a.sort) - Number(b.sort)) })),
    settlements,
  });
}

/** 「世帯まとめて」：2人とも許可している場合だけ、データベースの関数が世帯の全データを返す */
export async function exportHousehold(year: number | null): Promise<BackupData> {
  const { data, error } = await supabase.rpc('export_household', { p_year: year });
  if (error) throw error;
  return data as BackupData;
}
