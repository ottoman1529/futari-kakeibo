// AIが返したJSON（kakeibo-receipt/v1）を、寛容に読み取って下書きにする純粋関数

import { resolveCategory, type CategoryIndex } from './categories';
import { normalizeDate } from './dates';
import { emptyItem, newKey, type DraftItem, type DraftReceipt } from './draft';
import { parseAmount, parseQuantity } from './money';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const RECEIPT_SCHEMA = 'kakeibo-receipt/v1';
/** 受け付ける入力の最大サイズ（1MB） */
export const MAX_INPUT_BYTES = 1024 * 1024;

export type ImportResult =
  | { ok: true; receipts: DraftReceipt[]; warnings: string[] }
  | { ok: false; errors: string[] };

/**
 * 文字列の中から、最初に読み取れるJSONオブジェクトを取り出す。
 * 前後の説明文や ``` の囲みがあってもよい。見つからなければ null。
 */
export function extractFirstJsonObject(
  text: string,
  accept: (value: Record<string, unknown>) => boolean = () => true,
): Record<string, unknown> | null {
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    const end = findMatchingBrace(text, start);
    if (end === -1) continue;
    const candidate = text.slice(start, end + 1);
    try {
      const value: unknown = JSON.parse(candidate);
      if (isObject(value) && accept(value)) return value;
    } catch {
      // この位置からは読めなかったので、次の「{」を試す
    }
  }
  return null;
}

/** 文字列リテラルを考慮して、対応する「}」の位置を探す */
function findMatchingBrace(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/**
 * AIの出力を読み取って、下書きの一覧にする。
 * @param text 貼り付けられた文字列
 * @param index 世帯の費目
 */
export function parseAiOutput(text: string, index: CategoryIndex): ImportResult {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > MAX_INPUT_BYTES) {
    return { ok: false, errors: ['貼り付けた内容が大きすぎます（1MBまで）'] };
  }
  if (text.trim() === '') {
    return { ok: false, errors: ['AIの返答を貼り付けてください'] };
  }

  // 壊れたJSONの内側の品目だけを拾わないよう、receipts か items を持つオブジェクトだけを受け付ける
  const root = extractFirstJsonObject(text, (v) => 'receipts' in v || 'items' in v);
  if (!root) {
    return {
      ok: false,
      errors: ['JSONが見つからないか、壊れています。AIの返答のコードブロックを、最初から最後までコピーしてください'],
    };
  }

  const warnings: string[] = [];
  if (root.schema !== undefined && root.schema !== RECEIPT_SCHEMA) {
    warnings.push(`形式名が「${str(root.schema)}」になっています（${RECEIPT_SCHEMA} として読みました）`);
  }

  // receipts が無く、1件分のレシートが直接書かれている場合も受け付ける
  let rawReceipts: unknown[];
  if (Array.isArray(root.receipts)) rawReceipts = root.receipts;
  else if (Array.isArray(root.items)) rawReceipts = [root];
  else return { ok: false, errors: ['receipts（レシートの一覧）がありません'] };

  if (rawReceipts.length === 0) {
    return { ok: false, errors: ['receipts が空です。写真が読み取れなかった可能性があります'] };
  }

  const errors: string[] = [];
  const receipts: DraftReceipt[] = [];

  rawReceipts.forEach((raw, ri) => {
    const label = `${ri + 1}件目`;
    if (!isObject(raw)) {
      errors.push(`${label}：レシートの形になっていません`);
      return;
    }

    const kindRaw = str(raw.kind);
    const kind: DraftReceipt['kind'] = kindRaw === 'bill' ? 'bill' : 'receipt';
    if (kindRaw && kindRaw !== 'bill' && kindRaw !== 'receipt') {
      warnings.push(`${label}：種類「${kindRaw}」はレシートとして読みました`);
    }
    const store = str(raw.store).slice(0, 200);
    const name = store || (kind === 'bill' ? '請求書' : 'レシート');
    const rlabel = `${label}（${name}）`;

    let date: string | null = null;
    if (raw.date !== null && raw.date !== undefined && raw.date !== '') {
      date = normalizeDate(raw.date);
      if (!date) warnings.push(`${rlabel}：日付「${str(raw.date)}」が読めませんでした。入力してください`);
    }

    let periodFrom: string | null = null;
    let periodTo: string | null = null;
    if (isObject(raw.period)) {
      periodFrom = normalizeDate(raw.period.from);
      periodTo = normalizeDate(raw.period.to);
    }

    let aiTotal: number | null = null;
    if (raw.total !== null && raw.total !== undefined && raw.total !== '') {
      aiTotal = parseAmount(raw.total);
      if (aiTotal === null) warnings.push(`${rlabel}：合計「${str(raw.total)}」が読めませんでした`);
    }

    if (!Array.isArray(raw.items)) {
      errors.push(`${rlabel}：items（品目の一覧）がありません`);
      return;
    }
    if (raw.items.length === 0) {
      errors.push(`${rlabel}：items（品目の一覧）が空です`);
      return;
    }

    const items: DraftItem[] = [];
    raw.items.forEach((rawItem, ii) => {
      const ilabel = `${rlabel}の${ii + 1}行目`;
      if (!isObject(rawItem)) {
        errors.push(`${ilabel}：品目の形になっていません`);
        return;
      }
      const itemName = str(rawItem.name).slice(0, 200);
      const amount = parseAmount(rawItem.amount);
      if (!itemName) errors.push(`${ilabel}：name（品名）がありません`);
      if (rawItem.amount === undefined || rawItem.amount === null || rawItem.amount === '') {
        errors.push(`${ilabel}${itemName ? `（${itemName}）` : ''}：amount（金額）がありません`);
      } else if (amount === null) {
        errors.push(`${ilabel}${itemName ? `（${itemName}）` : ''}：amount（金額）「${str(rawItem.amount)}」が数値として読めません`);
      }

      const rawCategory = typeof rawItem.category === 'string' ? rawItem.category.trim() : null;
      const resolved = resolveCategory(index, rawCategory);
      let categoryId: string | null = null;
      let groupHintId: string | null = null;
      let categoryUnknown = false;
      if (resolved.status === 'ok') categoryId = resolved.categoryId;
      else if (resolved.status === 'groupOnly') groupHintId = resolved.groupId;
      else {
        categoryId = index.uncategorized?.id ?? null;
        categoryUnknown = resolved.status === 'unknown';
      }

      items.push(
        emptyItem({
          name: itemName,
          amount,
          quantity: parseQuantity(rawItem.quantity),
          categoryId,
          groupHintId,
          rawCategory,
          categoryUnknown,
          // 医療機関名の初期値は店名
          providerName: store,
        }),
      );
    });

    receipts.push({
      key: newKey('r'),
      kind,
      store,
      date,
      periodFrom: kind === 'bill' ? periodFrom : null,
      periodTo: kind === 'bill' ? periodTo : null,
      paidBy: null,
      source: 'ai',
      aiTotal,
      items,
    });
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, receipts, warnings };
}
