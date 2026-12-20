// データベースから読んだ行の型（書き出しや集計で使う）

export interface LineItemRow {
  id: string;
  name: string;
  quantity: number | null;
  amount: number;
  category_id: string;
  scope: 'shared' | 'private';
  owner_member_id: string | null;
  patient_member_id: string | null;
  patient_name: string | null;
  provider_name: string | null;
  sort: number;
  [key: string]: unknown;
}

export interface ReceiptRow {
  id: string;
  kind: 'receipt' | 'bill';
  store: string | null;
  date: string;
  period_from: string | null;
  period_to: string | null;
  paid_by: string;
  created_by: string | null;
  source: 'ai' | 'manual' | 'recurring';
  recurring_id: string | null;
  target_month: string | null;
  deleted_at: string | null;
  items: LineItemRow[];
  [key: string]: unknown;
}

export interface MemberRow {
  id: string;
  display_name: string;
}
