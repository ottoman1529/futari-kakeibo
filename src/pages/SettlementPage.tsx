import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../lib/appContext';
import { loadMonthReceipts } from '../api/receipts';
import { deleteSettlement, loadSettlements, recordSettlement, type SettlementRow } from '../api/settlements';
import { errorMessage } from '../api/fetchAll';
import { currentMonthTokyo, formatMonth } from '../domain/dates';
import { formatYen } from '../domain/money';
import type { ReceiptRow } from '../domain/model';
import { calculateSettlement, settlementDifference, type SettlementItem, type Transfer } from '../domain/settlement';
import { MonthPicker } from '../components/MonthPicker';

/** 精算（負担比率と差額） */
export function SettlementPage() {
  const { me, partner, household, memberName, dataVersion } = useApp();
  const [params, setParams] = useSearchParams();
  const month = params.get('m') ?? currentMonthTokyo();
  const [rows, setRows] = useState<ReceiptRow[] | null>(null);
  const [records, setRecords] = useState<SettlementRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(null);
    Promise.all([loadMonthReceipts(month), loadSettlements(month)])
      .then(([r, s]) => {
        if (cancelled) return;
        setRows(r);
        setRecords(s);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [month, dataVersion, version]);

  const ratioMemberId = household.ratio_member_id ?? me.id;
  const representativeId = household.representative_member_id ?? me.id;
  // 精算済みの月は、記録したときの比率で計算し直す。精算していない月は今の比率
  const baseRecord = records.find((r) => !r.is_adjustment) ?? null;
  const ratio = baseRecord
    ? { ratioMemberId: baseRecord.ratio_member_id, ratioPct: baseRecord.ratio_pct }
    : { ratioMemberId, ratioPct: household.ratio_pct };

  const result = useMemo(() => {
    if (!rows || !partner) return null;
    // 論理削除した明細は含めない。精算のやり取り自体は支出ではないので、ここには入らない
    const items: SettlementItem[] = rows
      .filter((r) => !r.deleted_at)
      .flatMap((r) =>
        r.items.map((i) => ({ amount: i.amount, scope: i.scope, ownerMemberId: i.owner_member_id, paidBy: r.paid_by })),
      );
    return calculateSettlement({
      memberIds: [me.id, partner.id],
      ratioMemberId: ratio.ratioMemberId,
      ratioPct: ratio.ratioPct,
      representativeId,
      items,
    });
  }, [rows, partner, me.id, ratio.ratioMemberId, ratio.ratioPct, representativeId]);

  if (!partner) return <div className="page"><p>精算には2人目のメンバーの登録が必要です。</p></div>;

  const diff =
    result && records.length > 0
      ? settlementDifference(
          [me.id, partner.id],
          records.map((r) => ({ amount: r.amount, fromMemberId: r.from_member_id, toMemberId: r.to_member_id })),
          result.transfer,
        )
      : null;

  const describe = (t: Transfer | null) =>
    t ? `${memberName(t.fromMemberId)} → ${memberName(t.toMemberId)}　${formatYen(t.amount)}` : '受け渡しなし（0円）';

  const record = async (transfer: Transfer | null, isAdjustment: boolean) => {
    const msg = isAdjustment
      ? `差額の精算を記録しますか？\n${describe(transfer)}`
      : `${formatMonth(month)}を精算済みにしますか？\n${describe(transfer)}`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      await recordSettlement({
        household_id: household.id,
        month,
        ratio_member_id: ratio.ratioMemberId,
        ratio_pct: ratio.ratioPct,
        amount: transfer?.amount ?? 0,
        from_member_id: transfer?.fromMemberId ?? null,
        to_member_id: transfer?.toMemberId ?? null,
        is_adjustment: isAdjustment,
      });
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cancelRecord = async (r: SettlementRow) => {
    if (!window.confirm('この精算の記録を取り消しますか？')) return;
    try {
      await deleteSettlement(r.id);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const pctOf = (id: string) => (id === ratio.ratioMemberId ? ratio.ratioPct : 100 - ratio.ratioPct);

  return (
    <div className="page">
      <h1>精算</h1>
      <MonthPicker
        month={month}
        onChange={(m) => {
          const next = new URLSearchParams(params);
          next.set('m', m);
          setParams(next, { replace: true });
        }}
      />
      {error && <p className="error">{error}</p>}
      {!result && !error && <p className="muted">読み込み中…</p>}
      {result && (
        <>
          <section className="card">
            <p>
              負担比率：{memberName(me.id)} {pctOf(me.id)}% ／ {memberName(partner.id)} {pctOf(partner.id)}%
              {baseRecord && <span className="muted">（精算を記録したときの比率）</span>}
            </p>
            <div className="total-main">
              <span>共有支出の合計</span>
              <strong>{formatYen(result.sharedTotal)}</strong>
            </div>
            <table className="cat-table">
              <thead>
                <tr>
                  <th></th>
                  <th className="num">支払額</th>
                  <th className="num">負担額</th>
                </tr>
              </thead>
              <tbody>
                {result.members.map((m) => (
                  <tr key={m.memberId}>
                    <td>{memberName(m.memberId)}</td>
                    <td className="num">{formatYen(m.paid)}</td>
                    <td className="num">
                      {formatYen(m.burden)}
                      {m.advancedByPartner !== 0 && (
                        <div className="muted small-text">
                          共有{formatYen(m.sharedBurden)}＋立替{formatYen(m.advancedByPartner)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="transfer">
              <span className="muted">受け渡し（今の明細で計算）</span>
              <strong>{describe(result.transfer)}</strong>
            </div>
            <p className="muted small-text">
              支払額＝自分が払った共有品目と、相手の分の立て替え。負担額＝共有の負担と、相手に立て替えてもらった自分の個人品目。精算のお金のやり取りは支出には含めません。
            </p>
          </section>

          <section className="card">
            <h2>精算の記録</h2>
            {records.length === 0 ? (
              <>
                <p className="muted">この月はまだ精算していません。</p>
                <button type="button" className="primary" disabled={busy} onClick={() => record(result.transfer, false)}>
                  この月を精算済みにする
                </button>
              </>
            ) : (
              <>
                <ul className="item-list">
                  {records.map((r) => (
                    <li key={r.id}>
                      <div className="row-main">
                        <span>
                          {r.is_adjustment ? '追加の精算' : '精算'}：
                          {r.amount === 0 ? '受け渡しなし' : `${memberName(r.from_member_id)} → ${memberName(r.to_member_id)}`}
                        </span>
                        <span className="amount">{formatYen(r.amount)}</span>
                      </div>
                      <div className="row-sub muted">
                        {new Date(r.recorded_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}・比率 {memberName(r.ratio_member_id)}{' '}
                        {r.ratio_pct}%
                        <button type="button" className="link" onClick={() => cancelRecord(r)}>
                          取り消す
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                {diff ? (
                  <div className="warn">
                    <p>精算を記録した後に明細が変わっています。記録した額と、今の明細で計算し直した額との差：</p>
                    <p>
                      <strong>{describe(diff)}</strong>
                    </p>
                    <button type="button" className="primary" disabled={busy} onClick={() => record(diff, true)}>
                      差額の精算を記録する
                    </button>
                  </div>
                ) : (
                  <p className="ok-text">精算済みです（記録した額と今の明細の計算は一致しています）。</p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
