// 月の一覧と集計（自分に見える範囲だけで計算する）

import type { CategoryIndex } from './categories';
import type { ReceiptRow } from './model';

export type ListFilter = 'all' | 'shared' | 'mine';

/** 一覧に出す品目の区分：共有 / 自分の個人 / 相手の個人（自分に見えるのは立て替えだけ） */
export type ItemClass = 'shared' | 'mine' | 'partner';

export interface ViewItem {
  receiptId: string;
  itemId: string;
  date: string;
  store: string | null;
  kind: 'receipt' | 'bill';
  name: string;
  amount: number;
  categoryId: string;
  itemClass: ItemClass;
  ownerMemberId: string | null;
  paidBy: string;
  /** 立て替え（持ち主と支払った人が違う個人品目） */
  isAdvance: boolean;
  isRecurring: boolean;
}

/** 支出を品目の一覧にする（論理削除した明細は除く） */
export function flattenItems(receipts: ReceiptRow[], meId: string): ViewItem[] {
  const out: ViewItem[] = [];
  for (const r of receipts) {
    if (r.deleted_at) continue;
    for (const i of r.items) {
      const itemClass: ItemClass = i.scope === 'shared' ? 'shared' : i.owner_member_id === meId ? 'mine' : 'partner';
      out.push({
        receiptId: r.id,
        itemId: i.id,
        date: r.date,
        store: r.store,
        kind: r.kind,
        name: i.name,
        amount: i.amount,
        categoryId: i.category_id,
        itemClass,
        ownerMemberId: i.owner_member_id,
        paidBy: r.paid_by,
        isAdvance: i.scope === 'private' && i.owner_member_id !== r.paid_by,
        isRecurring: r.source === 'recurring',
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.receiptId.localeCompare(b.receiptId));
}

/** 絞り込み。「すべて」には、相手の個人の立て替え分も「立替」の印付きで含める */
export function filterItems(items: ViewItem[], filter: ListFilter): ViewItem[] {
  if (filter === 'shared') return items.filter((i) => i.itemClass === 'shared');
  if (filter === 'mine') return items.filter((i) => i.itemClass === 'mine');
  return items;
}

export interface MonthTotals {
  /** 共有分 */
  shared: number;
  /** 自分の個人分 */
  mine: number;
  /** 共有＋自分の個人 */
  total: number;
  /** 普段の支出（特別な支出の印が無い大カテゴリー） */
  regular: number;
  /** 特別な支出（特別な支出の印が付いた大カテゴリー） */
  special: number;
}

/** 自分の家計として数える品目か（相手の個人の立て替え分は相手の家計なので数えない） */
const counts = (i: ViewItem) => i.itemClass !== 'partner';

export function isSpecialItem(index: CategoryIndex, categoryId: string): boolean {
  const c = index.categoryById.get(categoryId);
  return c ? index.groupById.get(c.group_id)?.is_special === true : false;
}

export function monthTotals(items: ViewItem[], index: CategoryIndex): MonthTotals {
  const t: MonthTotals = { shared: 0, mine: 0, total: 0, regular: 0, special: 0 };
  for (const i of items) {
    if (!counts(i)) continue;
    if (i.itemClass === 'shared') t.shared += i.amount;
    else t.mine += i.amount;
    t.total += i.amount;
    if (isSpecialItem(index, i.categoryId)) t.special += i.amount;
    else t.regular += i.amount;
  }
  return t;
}

export interface CategoryRow {
  id: string;
  name: string;
  total: number;
  prevTotal: number;
}

export interface GroupRow extends CategoryRow {
  isSpecial: boolean;
  subs: CategoryRow[];
}

/**
 * 費目別の合計（大カテゴリーごと。小カテゴリーの内訳と前月の合計付き）。
 * 今月か前月のどちらかで金額がある費目だけを出す。
 */
export function categoryTable(items: ViewItem[], prevItems: ViewItem[], index: CategoryIndex): GroupRow[] {
  const sum = (list: ViewItem[]) => {
    const m = new Map<string, number>();
    for (const i of list) if (counts(i)) m.set(i.categoryId, (m.get(i.categoryId) ?? 0) + i.amount);
    return m;
  };
  const now = sum(items);
  const prev = sum(prevItems);
  const rows: GroupRow[] = [];
  for (const g of index.groups) {
    const subs: CategoryRow[] = [];
    for (const c of index.categories) {
      if (c.group_id !== g.id) continue;
      const total = now.get(c.id) ?? 0;
      const prevTotal = prev.get(c.id) ?? 0;
      if (total === 0 && prevTotal === 0 && !now.has(c.id) && !prev.has(c.id)) continue;
      subs.push({ id: c.id, name: c.name, total, prevTotal });
    }
    if (subs.length === 0) continue;
    rows.push({
      id: g.id,
      name: g.name,
      isSpecial: g.is_special,
      total: subs.reduce((s, c) => s + c.total, 0),
      prevTotal: subs.reduce((s, c) => s + c.prevTotal, 0),
      subs,
    });
  }
  return rows;
}
