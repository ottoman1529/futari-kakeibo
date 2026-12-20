// データベースの行の型（必要な列だけ）

export type Scope = 'shared' | 'private';
export type ReceiptKind = 'receipt' | 'bill';
export type ReceiptSource = 'ai' | 'manual' | 'recurring';

export interface Member {
  id: string;
  household_id: string;
  user_id: string;
  display_name: string;
}

export interface Household {
  id: string;
  ratio_member_id: string | null;
  ratio_pct: number;
  representative_member_id: string | null;
  admin_member_id: string | null;
}
