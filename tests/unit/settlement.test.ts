import { describe, expect, it } from 'vitest';
import { calculateSettlement, settlementDifference, type SettlementItem } from '../../src/domain/settlement';

const A = 'member-a';
const B = 'member-b';
const shared = (amount: number, paidBy: string): SettlementItem => ({ amount, scope: 'shared', ownerMemberId: null, paidBy });
const priv = (amount: number, owner: string, paidBy: string): SettlementItem => ({ amount, scope: 'private', ownerMemberId: owner, paidBy });

const base = { memberIds: [A, B] as [string, string], ratioMemberId: A, representativeId: A };

describe('精算', () => {
  it('50:50：2人の支払いの差の半分を渡す。自分で払った自分の個人品目は関係しない', () => {
    const r = calculateSettlement({
      ...base,
      ratioPct: 50,
      items: [shared(10000, A), shared(4000, B), priv(3000, A, A), priv(2000, B, B)],
    });
    expect(r.sharedTotal).toBe(14000);
    expect(r.members[0]).toMatchObject({ sharedBurden: 7000, paid: 10000, burden: 7000 });
    expect(r.members[1]).toMatchObject({ sharedBurden: 7000, paid: 4000, burden: 7000 });
    expect(r.transfer).toEqual({ fromMemberId: B, toMemberId: A, amount: 3000 });
  });

  it('60:40：比率の小さい側の負担を floor で出し、残りを大きい側が負担する', () => {
    const r = calculateSettlement({ ...base, ratioPct: 60, items: [shared(12345, A), shared(5000, B)] });
    // 共有合計 17345。B（40%）の負担 = floor(17345 × 40 / 100) = floor(6938) = 6938
    expect(r.sharedTotal).toBe(17345);
    expect(r.members[1].sharedBurden).toBe(6938);
    expect(r.members[0].sharedBurden).toBe(17345 - 6938);
    // A の支払い 12345 − 負担 10407 = 1938 を B が A に渡す
    expect(r.transfer).toEqual({ fromMemberId: B, toMemberId: A, amount: 1938 });
  });

  it('片方だけが払った月：払っていない側が自分の負担分を渡す', () => {
    const r = calculateSettlement({ ...base, ratioPct: 60, items: [shared(80000, B), shared(5000, B)] });
    expect(r.members[0]).toMatchObject({ paid: 0, burden: 51000 });
    expect(r.members[1]).toMatchObject({ paid: 85000, burden: 34000 });
    expect(r.transfer).toEqual({ fromMemberId: A, toMemberId: B, amount: 51000 });
  });

  it('立て替えあり：相手に立て替えてもらった個人品目は、自分の負担に加え、相手の支払いに数える', () => {
    const r = calculateSettlement({
      ...base,
      ratioPct: 50,
      items: [shared(6000, A), priv(1500, B, A), priv(700, A, B)],
    });
    // A：支払い 6000 + 1500（B の分の立て替え）= 7500、負担 3000 + 700 = 3700
    // B：支払い 700（A の分の立て替え）、負担 3000 + 1500 = 4500
    expect(r.members[0]).toMatchObject({ paid: 7500, burden: 3700, advancedByPartner: 700 });
    expect(r.members[1]).toMatchObject({ paid: 700, burden: 4500, advancedByPartner: 1500 });
    expect(r.transfer).toEqual({ fromMemberId: B, toMemberId: A, amount: 3800 });
  });

  it('端数が出るケース：比率が同じなら代表者が端数を負担する。共有合計が負でもそのまま計算する', () => {
    const odd = calculateSettlement({ ...base, ratioPct: 50, representativeId: B, items: [shared(1001, A)] });
    // 代表者 B が「大きい側」：A = floor(1001 × 50 / 100) = 500、B = 501
    expect(odd.members[0].sharedBurden).toBe(500);
    expect(odd.members[1].sharedBurden).toBe(501);
    expect(odd.transfer).toEqual({ fromMemberId: B, toMemberId: A, amount: 501 });

    const oddRepA = calculateSettlement({ ...base, ratioPct: 50, representativeId: A, items: [shared(1001, A)] });
    expect(oddRepA.members[0].sharedBurden).toBe(501);
    expect(oddRepA.members[1].sharedBurden).toBe(500);

    const negative = calculateSettlement({ ...base, ratioPct: 70, items: [shared(-1001, A)] });
    // B（30%）= floor(-1001 × 30 / 100) = floor(-300.3) = -301、A = -1001 − (-301) = -700
    expect(negative.members[1].sharedBurden).toBe(-301);
    expect(negative.members[0].sharedBurden).toBe(-700);
    expect(negative.transfer).toEqual({ fromMemberId: A, toMemberId: B, amount: 301 });

    const zero = calculateSettlement({ ...base, ratioPct: 50, items: [] });
    expect(zero.transfer).toBeNull();
  });

  it('精算済みの月が変わったとき：記録との差額を出す', () => {
    const recorded = [{ amount: 1938, fromMemberId: B, toMemberId: A }];
    expect(settlementDifference([A, B], recorded, { fromMemberId: B, toMemberId: A, amount: 1938 })).toBeNull();
    expect(settlementDifference([A, B], recorded, { fromMemberId: B, toMemberId: A, amount: 2500 })).toEqual({
      fromMemberId: B, toMemberId: A, amount: 562,
    });
    expect(settlementDifference([A, B], recorded, null)).toEqual({ fromMemberId: A, toMemberId: B, amount: 1938 });
    // 追加の精算を記録すると、差は無くなる
    expect(
      settlementDifference([A, B], [...recorded, { amount: 562, fromMemberId: B, toMemberId: A }], {
        fromMemberId: B, toMemberId: A, amount: 2500,
      }),
    ).toBeNull();
  });
});
