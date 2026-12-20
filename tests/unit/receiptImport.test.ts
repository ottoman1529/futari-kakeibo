import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAiOutput, MAX_INPUT_BYTES } from '../../src/domain/receiptImport';
import { largeItems, possibleDuplicates, totalMismatch } from '../../src/domain/draft';
import { buildPrompt } from '../../src/domain/prompt';
import { visibleCategoryPaths } from '../../src/domain/categories';
import { index } from '../fixtures/categories';

const fixture = (name: string) => readFileSync(resolve(__dirname, '../fixtures', name), 'utf8');

describe('AIの出力の取り込み', () => {
  it('正常系：スキーマどおりのJSONを読み、費目を対応づける（大と小が同名の費目も扱える）', () => {
    const r = parseAiOutput(fixture('ai-normal.json'), index);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.receipts).toHaveLength(1);
    const receipt = r.receipts[0]!;
    expect(receipt.kind).toBe('receipt');
    expect(receipt.store).toBe('架空マート 駅前店');
    expect(receipt.date).toBe('2025-03-04');
    expect(receipt.aiTotal).toBe(1036);
    expect(receipt.items.map((i) => i.categoryId)).toEqual(['c-grocery', 'c-grocery', 'c-daily', 'c-food']);
    expect(receipt.items.every((i) => i.scope === 'shared')).toBe(true);
    expect(totalMismatch(receipt)).toBeNull();
  });

  it('コードブロック付き：全角数字・「¥」「円」「,」付きの金額を数値に直す。大カテゴリーだけの費目は小カテゴリーを選ばせる', () => {
    const r = parseAiOutput(fixture('ai-codeblock.txt'), index);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const receipt = r.receipts[0]!;
    expect(receipt.aiTotal).toBe(1200);
    expect(receipt.items.map((i) => i.amount)).toEqual([550, 650]);
    expect(receipt.items[0]!.quantity).toBe(1);
    // 「食費/カフェ」はテスト用の費目一覧に無いが、大カテゴリーは分かる
    expect(receipt.items[0]!.categoryId).toBeNull();
    expect(receipt.items[0]!.groupHintId).toBe('g-food');
    // 「食費」だけ
    expect(receipt.items[1]!.categoryId).toBeNull();
    expect(receipt.items[1]!.groupHintId).toBe('g-food');
    // 品名の中の { } で読み取りが崩れない
    expect(receipt.items[1]!.name).toBe('ケーキ {季節限定}');
  });

  it('説明文付き：前後の文章や途中の「{」があっても最初のJSONを読む。日付の書き方の揺れも直す', () => {
    const r = parseAiOutput(fixture('ai-with-text.txt'), index);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.receipts[0]!.date).toBe('2025-03-06');
    expect(r.receipts[0]!.items[0]!.amount).toBe(980);
    // 「健康・医療/薬代」はテスト用の一覧に無い小カテゴリー → 大カテゴリーだけ分かる
    expect(r.receipts[0]!.items[0]!.groupHintId).toBe('g-med');
    // 医療機関名の初期値は店名
    expect(r.receipts[0]!.items[0]!.providerName).toBe('架空ドラッグ');
  });

  it('壊れたJSON：日本語のエラーを返す。1MBを超える入力は拒否する', () => {
    const r = parseAiOutput(fixture('ai-broken.txt'), index);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]).toContain('JSONが見つからないか、壊れています');

    const big = 'a'.repeat(MAX_INPUT_BYTES + 1);
    const r2 = parseAiOutput(big, index);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors[0]).toContain('1MB');
  });

  it('合計不一致と必須項目の不足：足りない項目をレシートと行で示す。一覧に無い費目は未分類にする', () => {
    const r = parseAiOutput(fixture('ai-mismatch.json'), index);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual(['2件目（レシート）の2行目（名前なし金額なし）：amount（金額）がありません']);

    // 2件目を取り除くと、1件目は読める
    const json = JSON.parse(fixture('ai-mismatch.json'));
    json.receipts = json.receipts.slice(0, 1);
    const ok = parseAiOutput(JSON.stringify(json), index);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const receipt = ok.receipts[0]!;
    // 品目の合計（398 + 1980 = 2378）と total（3000）がずれている
    expect(totalMismatch(receipt)).toBe(2378 - 3000);
    // 「日用品/収納用品」は一覧に無い小カテゴリー → 大カテゴリーだけ分かる
    expect(receipt.items[1]!.groupHintId).toBe('g-daily');

    const unknown = parseAiOutput(
      JSON.stringify({ receipts: [{ items: [{ name: 'x', amount: 1, category: '謎の費目/謎' }] }] }),
      index,
    );
    expect(unknown.ok && unknown.receipts[0]!.items[0]!.categoryId).toBe('c-uncat');
    expect(unknown.ok && unknown.receipts[0]!.items[0]!.categoryUnknown).toBe(true);
  });

  it('請求書の混在：請求書は使用期間を読み、kind省略はレシートとみなす。100万円以上の品目と二重登録を検出する', () => {
    const r = parseAiOutput(fixture('ai-mixed-bill.txt'), index);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [bill, receipt] = r.receipts;
    expect(bill!.kind).toBe('bill');
    expect(bill!.store).toBe('架空電力株式会社');
    expect(bill!.date).toBe('2025-04-25');
    expect(bill!.periodFrom).toBe('2025-02-27');
    expect(bill!.periodTo).toBe('2025-03-27');
    expect(bill!.items[0]!.categoryId).toBe('c-elec');
    expect(receipt!.kind).toBe('receipt');
    expect(receipt!.periodFrom).toBeNull();
    expect(receipt!.items[1]!.amount).toBe(-50);
    expect(largeItems(receipt!).map((i) => i.name)).toEqual(['テレビ', '調整']);
    expect(totalMismatch(receipt!)).toBeNull();

    const dup = possibleDuplicates(bill!, [
      { id: 'x1', date: '2025-04-01', store: '架空電力株式会社', visibleSum: 6509 },
      { id: 'x2', date: '2025-03-25', store: '架空電力株式会社', visibleSum: 6509 },
      { id: 'x3', date: '2025-04-10', store: 'ほか', visibleSum: 6000 },
    ]);
    expect(dup.map((d) => d.id)).toEqual(['x1']);
  });
});

describe('プロンプト', () => {
  it('世帯の費目一覧を「大/小」の形で埋め込む（非表示は除く）', () => {
    const prompt = buildPrompt(visibleCategoryPaths(index));
    expect(prompt).toContain('- 食費/食料品');
    expect(prompt).toContain('- 食費/食費');
    expect(prompt).toContain('- その他/未分類');
    expect(prompt).toContain('kakeibo-receipt/v1');
    expect(prompt).not.toContain('{{費目一覧}}');
  });
});
