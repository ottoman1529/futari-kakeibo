// 下書き（保存前の支出）の型と、保存前のチェック

import type { CategoryIndex } from './categories';
import { LARGE_AMOUNT, MAX_ABS_AMOUNT } from './money';
import { isValidDate, monthOf } from './dates';

export type DraftScope = 'shared' | 'private';

export interface DraftItem {
  /** 画面上の識別用 */
  key: string;
  /** 保存済みの品目を編集するときのID */
  id?: string;
  name: string;
  amount: number | null;
  quantity: number | null;
  categoryId: string | null;
  /** 大カテゴリーだけが分かっているとき（小カテゴリーを選ばせる） */
  groupHintId: string | null;
  /** AIが書いた費目の文字列（未分類になった理由の表示用） */
  rawCategory: string | null;
  /** 費目一覧に無く「未分類」にしたもの */
  categoryUnknown: boolean;
  scope: DraftScope;
  /** scope が private のときの持ち主 */
  ownerMemberId: string | null;
  /** 医療を受けた人（メンバー） */
  patientMemberId: string | null;
  /** 医療を受けた人（自由入力の名前） */
  patientName: string;
  /** 医療機関・薬局の名前 */
  providerName: string;
}

export interface DraftReceipt {
  key: string;
  /** 保存済みの支出を編集するときのID */
  id?: string;
  kind: 'receipt' | 'bill';
  store: string;
  date: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  paidBy: string | null;
  source: 'ai' | 'manual' | 'recurring';
  /** AIが読んだ合計（照合用。データベースには保存しない） */
  aiTotal: number | null;
  items: DraftItem[];
}

let keySeq = 0;
/** 画面上の識別用のキー */
export function newKey(prefix = 'k'): string {
  keySeq += 1;
  return `${prefix}${Date.now().toString(36)}${keySeq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyItem(partial: Partial<DraftItem> = {}): DraftItem {
  return {
    key: newKey('i'),
    name: '',
    amount: null,
    quantity: null,
    categoryId: null,
    groupHintId: null,
    rawCategory: null,
    categoryUnknown: false,
    scope: 'shared',
    ownerMemberId: null,
    patientMemberId: null,
    patientName: '',
    providerName: '',
    ...partial,
  };
}

export function emptyReceipt(partial: Partial<DraftReceipt> = {}): DraftReceipt {
  return {
    key: newKey('r'),
    kind: 'receipt',
    store: '',
    date: null,
    periodFrom: null,
    periodTo: null,
    paidBy: null,
    source: 'manual',
    aiTotal: null,
    items: [emptyItem()],
    ...partial,
  };
}

/** 品目の合計（金額が空の行は数えない） */
export function itemsSum(items: { amount: number | null }[]): number {
  return items.reduce((s, i) => s + (i.amount ?? 0), 0);
}

/** AIの合計と品目の合計がずれているか（ずれていれば差額、合っていれば null） */
export function totalMismatch(r: DraftReceipt): number | null {
  if (r.aiTotal === null) return null;
  const diff = itemsSum(r.items) - r.aiTotal;
  return diff === 0 ? null : diff;
}

/** 100万円以上の品目 */
export function largeItems(r: DraftReceipt): DraftItem[] {
  return r.items.filter((i) => i.amount !== null && Math.abs(i.amount) >= LARGE_AMOUNT);
}

/** 二重登録の判定に使う、すでにある支出（自分に見える範囲の品目の合計） */
export interface ExistingExpense {
  id: string;
  date: string;
  store: string | null;
  visibleSum: number;
}

/**
 * 二重登録かもしれない支出：同じ月に、品目の合計が同じ金額の支出（定期支出で作られた分を含む）
 * 編集中の支出そのものは除く。
 */
export function possibleDuplicates(r: DraftReceipt, existing: ExistingExpense[]): ExistingExpense[] {
  if (!r.date || !isValidDate(r.date) || r.items.length === 0) return [];
  const month = monthOf(r.date);
  const sum = itemsSum(r.items);
  return existing.filter((e) => e.id !== r.id && monthOf(e.date) === month && e.visibleSum === sum);
}

/** 医療の記録欄を出す品目か（大カテゴリーの「医療費」の印で判断する） */
export function isMedicalItem(index: CategoryIndex, item: DraftItem): boolean {
  const groupId = item.categoryId ? index.categoryById.get(item.categoryId)?.group_id : item.groupHintId;
  return groupId ? index.groupById.get(groupId)?.is_medical === true : false;
}

/** 保存できるかを確かめ、足りない項目を日本語で返す（空なら保存できる） */
export function validateForSave(r: DraftReceipt, index: CategoryIndex, meId: string): string[] {
  const errors: string[] = [];
  if (!r.date) errors.push('日付を入力してください');
  else if (!isValidDate(r.date)) errors.push('日付が正しくありません');
  if (r.periodFrom && !isValidDate(r.periodFrom)) errors.push('使用期間（開始）が正しくありません');
  if (r.periodTo && !isValidDate(r.periodTo)) errors.push('使用期間（終了）が正しくありません');
  if (r.periodFrom && r.periodTo && r.periodFrom > r.periodTo) errors.push('使用期間の開始が終了より後になっています');
  if (!r.paidBy) errors.push('支払った人を選んでください');
  if (r.store.length > 200) errors.push('店名は200文字までです');
  if (r.items.length === 0) errors.push('品目を1件以上入力してください');
  if (r.items.length > 300) errors.push('品目は300件までです');
  r.items.forEach((item, i) => {
    const label = `${i + 1}行目${item.name ? `（${item.name}）` : ''}`;
    if (!item.name.trim()) errors.push(`${label}：品名を入力してください`);
    else if (item.name.length > 200) errors.push(`${label}：品名は200文字までです`);
    if (item.amount === null) errors.push(`${label}：金額を入力してください`);
    else if (Math.abs(item.amount) > MAX_ABS_AMOUNT) errors.push(`${label}：金額が大きすぎます`);
    if (!item.categoryId || !index.categoryById.has(item.categoryId)) errors.push(`${label}：費目を選んでください`);
    if (item.scope === 'private' && !item.ownerMemberId) errors.push(`${label}：個人の持ち主を選んでください`);
    // 相手が持ち主かつ相手が支払った個人の品目は、自分からは見えなくなるため登録できない（DBでも拒否する）
    if (item.scope === 'private' && item.ownerMemberId && item.ownerMemberId !== meId && item.ownerMemberId === r.paidBy) {
      errors.push(`${label}：相手が払った相手の個人の品目は登録できません（相手のアプリで登録してください）`);
    }
  });
  return errors;
}

/** 保存用の関数（save_receipt）に渡す形にする */
export function toSavePayload(r: DraftReceipt, index: CategoryIndex) {
  return {
    id: r.id ?? null,
    kind: r.kind,
    store: r.store.trim() || null,
    date: r.date,
    period_from: r.kind === 'bill' ? r.periodFrom : null,
    period_to: r.kind === 'bill' ? r.periodTo : null,
    paid_by: r.paidBy,
    source: r.source === 'recurring' ? undefined : r.source,
    items: r.items.map((i) => {
      const medical = isMedicalItem(index, i);
      return {
        id: i.id ?? null,
        name: i.name.trim(),
        amount: i.amount,
        quantity: i.quantity,
        category_id: i.categoryId,
        scope: i.scope,
        owner_member_id: i.scope === 'private' ? i.ownerMemberId : null,
        patient_member_id: medical ? i.patientMemberId : null,
        patient_name: medical && !i.patientMemberId ? i.patientName.trim() || null : null,
        provider_name: medical ? i.providerName.trim() || null : null,
      };
    }),
  };
}

/** 保存済みの支出（自分に見える品目だけ）を、編集用の下書きにする */
export function receiptRowToDraft(row: import('./model').ReceiptRow): DraftReceipt {
  return {
    key: newKey('r'),
    id: row.id,
    kind: row.kind,
    store: row.store ?? '',
    date: row.date,
    periodFrom: row.period_from,
    periodTo: row.period_to,
    paidBy: row.paid_by,
    source: row.source,
    aiTotal: null,
    items: row.items.map((i) => ({
      key: newKey('i'),
      id: i.id,
      name: i.name,
      amount: i.amount,
      quantity: i.quantity === null ? null : Number(i.quantity),
      categoryId: i.category_id,
      groupHintId: null,
      rawCategory: null,
      categoryUnknown: false,
      scope: i.scope,
      ownerMemberId: i.owner_member_id,
      patientMemberId: i.patient_member_id,
      patientName: i.patient_name ?? '',
      providerName: i.provider_name ?? '',
    })),
  };
}
