// 精算（負担比率と差額）の計算。精算のお金のやり取りは支出として扱わない。

export interface SettlementItem {
  amount: number;
  scope: 'shared' | 'private';
  ownerMemberId: string | null;
  paidBy: string;
}

export interface SettlementInput {
  /** 世帯の2人のメンバーID */
  memberIds: [string, string];
  /** 比率の基準のメンバー（このメンバーが ratioPct %） */
  ratioMemberId: string;
  ratioPct: number;
  /** 比率が同じときに端数を負担する代表者 */
  representativeId: string;
  /** その月の品目（論理削除した明細は含めない） */
  items: SettlementItem[];
}

export interface MemberSettlement {
  memberId: string;
  /** 負担比率（%） */
  pct: number;
  /** 共有支出のうちの負担 */
  sharedBurden: number;
  /** 相手に立て替えてもらった、自分の個人品目の合計 */
  advancedByPartner: number;
  /** 負担額 = 共有の負担 + 立て替えてもらった分 */
  burden: number;
  /** 支払額 = 自分が払った共有品目 + 相手の分の立て替え */
  paid: number;
}

export interface Transfer {
  fromMemberId: string;
  toMemberId: string;
  amount: number;
}

export interface SettlementResult {
  sharedTotal: number;
  members: [MemberSettlement, MemberSettlement];
  /** 受け渡し（0円なら null） */
  transfer: Transfer | null;
}

/**
 * 月の精算額を計算する。
 * 共有品目の合計を、月の合計で1回だけ分ける。
 *   比率の小さい側の負担 = floor(共有合計 × 比率 ÷ 100)
 *   比率の大きい側の負担 = 共有合計 − 小さい側の負担
 *   比率が同じときは、代表者を「大きい側」とする。
 * 共有合計が負（値引きなど）でも、そのまま計算する。
 */
export function calculateSettlement(input: SettlementInput): SettlementResult {
  const [a, b] = input.memberIds;
  if (input.ratioPct < 0 || input.ratioPct > 100 || !Number.isInteger(input.ratioPct)) {
    throw new Error('負担比率は0〜100の整数にしてください');
  }
  const pctOf = (id: string) => (id === input.ratioMemberId ? input.ratioPct : 100 - input.ratioPct);
  const pctA = pctOf(a);
  const pctB = pctOf(b);

  const sharedTotal = input.items.filter((i) => i.scope === 'shared').reduce((s, i) => s + i.amount, 0);

  // 小さい側を決める（同じなら代表者が大きい側）
  let smaller: string;
  if (pctA < pctB) smaller = a;
  else if (pctB < pctA) smaller = b;
  else smaller = input.representativeId === a ? b : a;
  const smallerPct = pctOf(smaller);
  const smallerBurden = Math.floor((sharedTotal * smallerPct) / 100);
  const largerBurden = sharedTotal - smallerBurden;
  const sharedBurdenOf = (id: string) => (id === smaller ? smallerBurden : largerBurden);

  const calc = (id: string): MemberSettlement => {
    const advancedByPartner = input.items
      .filter((i) => i.scope === 'private' && i.ownerMemberId === id && i.paidBy !== id)
      .reduce((s, i) => s + i.amount, 0);
    const paid = input.items
      .filter((i) => i.paidBy === id && (i.scope === 'shared' || i.ownerMemberId !== id))
      .reduce((s, i) => s + i.amount, 0);
    const sharedBurden = sharedBurdenOf(id);
    return {
      memberId: id,
      pct: pctOf(id),
      sharedBurden,
      advancedByPartner,
      burden: sharedBurden + advancedByPartner,
      paid,
    };
  };

  const ma = calc(a);
  const mb = calc(b);
  // a が払いすぎていれば、b が a に渡す
  const net = ma.paid - ma.burden;
  let transfer: Transfer | null = null;
  if (net > 0) transfer = { fromMemberId: b, toMemberId: a, amount: net };
  else if (net < 0) transfer = { fromMemberId: a, toMemberId: b, amount: -net };

  return { sharedTotal, members: [ma, mb], transfer };
}

/** 記録済みの精算（追加の精算を含む） */
export interface RecordedSettlement {
  amount: number;
  fromMemberId: string | null;
  toMemberId: string | null;
}

/** 受け渡しを「基準のメンバーが受け取る額」（負なら渡す額）に直す */
function signedFor(memberId: string, t: { amount: number; fromMemberId: string | null; toMemberId: string | null } | null): number {
  if (!t || t.amount === 0) return 0;
  if (t.toMemberId === memberId) return t.amount;
  if (t.fromMemberId === memberId) return -t.amount;
  return 0;
}

/**
 * 精算済みの月について、記録した額と、今の明細で計算し直した額との差（追加で必要な受け渡し）を出す。
 * 差が無ければ null。
 */
export function settlementDifference(
  memberIds: [string, string],
  recorded: RecordedSettlement[],
  recalculated: Transfer | null,
): Transfer | null {
  const [a, b] = memberIds;
  const recordedForA = recorded.reduce((s, r) => s + signedFor(a, r), 0);
  const nowForA = signedFor(a, recalculated);
  const diff = nowForA - recordedForA;
  if (diff > 0) return { fromMemberId: b, toMemberId: a, amount: diff };
  if (diff < 0) return { fromMemberId: a, toMemberId: b, amount: -diff };
  return null;
}
