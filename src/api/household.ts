import { supabase } from '../lib/supabase';
import type { Household, Member } from './types';

export interface HouseholdInfo {
  me: Member;
  partner: Member | null;
  members: Member[];
  household: Household;
}

/**
 * ログイン中のユーザーの世帯情報を読む。
 * 世帯に登録されていなければ null（＝「世帯への登録待ちです」）。
 */
export async function loadHouseholdInfo(userId: string): Promise<HouseholdInfo | null> {
  const { data: members, error } = await supabase
    .from('members')
    .select('id, household_id, user_id, display_name')
    .order('created_at');
  if (error) throw error;
  const me = members?.find((m) => m.user_id === userId);
  if (!me) return null;

  const { data: household, error: hErr } = await supabase
    .from('households')
    .select('id, ratio_member_id, ratio_pct, representative_member_id, admin_member_id')
    .eq('id', me.household_id)
    .single();
  if (hErr) throw hErr;

  return {
    me,
    partner: members.find((m) => m.id !== me.id) ?? null,
    members,
    household,
  };
}
