// AIに渡すプロンプトのテンプレート（世帯の費目一覧を埋め込んで生成する）

import { RECEIPT_SCHEMA } from './receiptImport';

/** 費目一覧を埋め込む場所 */
export const CATEGORY_PLACEHOLDER = '{{費目一覧}}';

export const PROMPT_TEMPLATE = `あなたは家計簿の入力係です。添付した写真（レシート、または電気・ガス・水道などの検針票・請求書。複数枚・混在あり）を読み取り、次のルールに従って JSON を作ってください。

# 出力のルール
- 出力は、下の「JSONの形」に従う JSON だけにし、\`\`\`json で始まるコードブロック1つで返してください。説明文や前置き、後書きは付けないでください。
- 写真ごとに、レシート（"kind": "receipt"）か請求書・検針票（"kind": "bill"）かを判別してください。
- 写真が複数あれば、receipts 配列に1枚ずつ入れてください。
- 金額は円の整数で書いてください（「¥」「円」「,」は付けない）。
- 各品目の amount は、その行の合計金額（単価×数量）で、税込み・値引き後の金額にしてください。
  - 外税のレシートでは、消費税を各品目の金額に含めて書いてください（端数は合計が total と一致するように調整）。
  - 品目ごとの値引きは、その品目の金額から引いてください。
  - レシート全体への値引き（小計値引き・クーポンなど）は、品目の金額に比例して配分してください。
- total はレシート・請求書に書かれた支払いの合計金額にしてください。
- category は、下の「費目一覧」の中から最も近いものを「大カテゴリー/小カテゴリー」の形でそのまま選んでください。一覧に無い費目は作らないでください。迷う場合は「その他/未分類」にしてください。
- 請求書・検針票の場合
  - 請求金額を1品目として書き、費目は請求元に合わせて選んでください（例：電力会社なら「水道・光熱費/電気代」、ガス会社なら「水道・光熱費/ガス・灯油代」、水道局なら「水道・光熱費/水道代」）。
  - date は支払期限日にしてください。支払期限日が無ければ請求日にしてください。
  - 使用期間が読み取れれば period に書いてください。読めなければ null にしてください。
- 日付は YYYY-MM-DD の形にしてください（和暦は西暦に直す）。
- 読めない項目は null にしてください。推測で埋めないでください。
- カード番号や会員番号などは書かないでください。

# 費目一覧（大カテゴリー/小カテゴリー）
${CATEGORY_PLACEHOLDER}

# JSONの形
\`\`\`json
{
  "schema": "${RECEIPT_SCHEMA}",
  "receipts": [
    {
      "kind": "receipt",
      "store": "店名 または null",
      "date": "YYYY-MM-DD または null",
      "period": null,
      "total": 1234,
      "items": [
        { "name": "品名", "amount": 298, "quantity": 1, "category": "食費/食料品" }
      ]
    },
    {
      "kind": "bill",
      "store": "請求元 または null",
      "date": "YYYY-MM-DD または null",
      "period": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" },
      "total": 6509,
      "items": [
        { "name": "電気料金", "amount": 6509, "category": "水道・光熱費/電気代" }
      ]
    }
  ]
}
\`\`\`
`;

/** 費目一覧を埋め込んだプロンプトを作る */
export function buildPrompt(categoryPaths: string[]): string {
  const list = categoryPaths.length > 0 ? categoryPaths.map((p) => `- ${p}`).join('\n') : '- その他/未分類';
  return PROMPT_TEMPLATE.replace(CATEGORY_PLACEHOLDER, list);
}
