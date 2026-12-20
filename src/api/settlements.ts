import { supabase } from '../lib/supabase';

export interface SettlementRow {
  id: string;
  month: string;
  recorded_at: string;
  recorded_by: string | null;
  ratio_member_id: string;
  ratio_pct: number;
  amount: number;
  from_member_id: string | null;
  to_member_id: string | null;
  is_adjustment: boolean;
}

const COLS = 'id, month, recorded_at, recorded_by, ratio_member_id, ratio_pct, amount, from_member_id, to_member_id, is_adjustment';

export async function loadSettlements(month: string): Promise<SettlementRow[]> {
  const { data, error } = await supabase.from('settlements').select(COLS).eq('month', month).order('recorded_at');
  if (error) throw error;
  return data;
}

export async function recordSettlement(input: Omit<SettlementRow, 'id' | 'recorded_at' | 'recorded_by'> & { household_id: string }): Promise<void> {
  const { error } = await supabase.from('settlements').insert(input);
  if (error) throw error;
}

export async function deleteSettlement(id: string): Promise<void> {
  const { error } = await supabase.from('settlements').delete().eq('id', id);
  if (error) throw error;
}

export async function updateRatio(householdId: string, ratioPct: number): Promise<void> {
  const { error } = await supabase.from('households').update({ ratio_pct: ratioPct }).eq('id', householdId);
  if (error) throw error;
}
