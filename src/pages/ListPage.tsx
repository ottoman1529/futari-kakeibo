import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../lib/appContext';
import { exportOverdue } from '../lib/exportReminder';
import { loadMonthReceipts, prevMonth } from '../api/receipts';
import { errorMessage } from '../api/fetchAll';
import { currentMonthTokyo, formatShortDate } from '../domain/dates';
import { formatYen } from '../domain/money';
import { categoryPath } from '../domain/categories';
import type { ReceiptRow } from '../domain/model';
import {
  categoryTable,
  filterItems,
  flattenItems,
  monthTotals,
  type ListFilter,
  type ViewItem,
} from '../domain/summary';
import { MonthPicker } from '../components/MonthPicker';

const FILTERS: { value: ListFilter; label: string }[] = [
  { value: 'all', label: 'すべて' },
  { value: 'shared', label: '共有' },
  { value: 'mine', label: '自分の個人' },
];

/** 月ごとの明細一覧と集計 */
export function ListPage() {
  const { me, categories, memberName, dataVersion } = useApp();
  const [params, setParams] = useSearchParams();
  const month = params.get('m') ?? currentMonthTokyo();
  const filter = (params.get('f') as ListFilter | null) ?? 'all';
  const [rows, setRows] = useState<ReceiptRow[] | null>(null);
  const [prevRows, setPrevRows] = useState<ReceiptRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(null);
    Promise.all([loadMonthReceipts(month), loadMonthReceipts(prevMonth(month))])
      .then(([now, prev]) => {
        if (cancelled) return;
        setRows(now);
        setPrevRows(prev);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [month, dataVersion]);

  const items = useMemo(() => (rows ? flattenItems(rows, me.id) : []), [rows, me.id]);
  const prevItems = useMemo(() => flattenItems(prevRows, me.id), [prevRows, me.id]);
  const shown = filterItems(items, filter);
  const totals = monthTotals(items, categories);
  const table = categoryTable(filterItems(items, filter), filterItems(prevItems, filter), categories);

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    next.set(k, v);
    setParams(next, { replace: true });
  };

  // 支出ごとにまとめて表示する
  const groupsByReceipt: { receiptId: string; items: ViewItem[] }[] = [];
  for (const i of shown) {
    const last = groupsByReceipt[groupsByReceipt.length - 1];
    if (last && last.receiptId === i.receiptId) last.items.push(i);
    else groupsByReceipt.push({ receiptId: i.receiptId, items: [i] });
  }

  const classLabel = (i: ViewItem) =>
    i.itemClass === 'shared' ? '共有' : i.itemClass === 'mine' ? '自分' : memberName(i.ownerMemberId);

  return (
    <div className="page">
      {exportOverdue() && (
        <div className="notice">
          30日以上データを書き出していません。<Link to="/settings#export">設定からデータを書き出す</Link>
        </div>
      )}

      <MonthPicker month={month} onChange={(m) => setParam('m', m)} />

      <section className="card totals">
        <div className="total-main">
          <span>今月の支出（共有＋自分の個人）</span>
          <strong>{formatYen(totals.total)}</strong>
        </div>
        <div className="total-grid">
          <div>
            <span className="muted">共有</span>
            <span>{formatYen(totals.shared)}</span>
          </div>
          <div>
            <span className="muted">自分の個人</span>
            <span>{formatYen(totals.mine)}</span>
          </div>
          <div>
            <span className="muted">普段の支出</span>
            <span>{formatYen(totals.regular)}</span>
          </div>
          <div>
            <span className="muted">特別な支出</span>
            <span>{formatYen(totals.special)}</span>
          </div>
        </div>
      </section>

      <div className="segmented" role="group" aria-label="絞り込み">
        {FILTERS.map((f) => (
          <button key={f.value} type="button" className={filter === f.value ? 'on' : ''} onClick={() => setParam('f', f.value)}>
            {f.label}
          </button>
        ))}
      </div>

      {error && <p className="error">読み込みに失敗しました：{error}</p>}
      {!rows && !error && <p className="muted">読み込み中…</p>}

      {rows && (
        <>
          <section className="card">
            <h2>費目別</h2>
            {table.length === 0 ? (
              <p className="muted">この月の支出はありません。</p>
            ) : (
              <table className="cat-table">
                <thead>
                  <tr>
                    <th>費目</th>
                    <th className="num">今月</th>
                    <th className="num">前月</th>
                  </tr>
                </thead>
                <tbody>
                  {table.map((g) => {
                    const open = openGroups.has(g.id);
                    return [
                      <tr key={g.id} className="group-row">
                        <td>
                          <button
                            type="button"
                            className="link"
                            aria-expanded={open}
                            onClick={() =>
                              setOpenGroups((s) => {
                                const n = new Set(s);
                                if (n.has(g.id)) n.delete(g.id);
                                else n.add(g.id);
                                return n;
                              })
                            }
                          >
                            {open ? '▾' : '▸'} {g.name}
                          </button>
                          {g.isSpecial && <span className="badge">特別</span>}
                        </td>
                        <td className="num">{formatYen(g.total)}</td>
                        <td className="num muted">{formatYen(g.prevTotal)}</td>
                      </tr>,
                      ...(open
                        ? g.subs.map((c) => (
                            <tr key={c.id} className="sub-row">
                              <td>{c.name}</td>
                              <td className="num">{formatYen(c.total)}</td>
                              <td className="num muted">{formatYen(c.prevTotal)}</td>
                            </tr>
                          ))
                        : []),
                    ];
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2>明細</h2>
            {groupsByReceipt.length === 0 && <p className="muted">明細はありません。</p>}
            <ul className="receipt-list">
              {groupsByReceipt.map((g) => {
                const first = g.items[0]!;
                return (
                  <li key={g.receiptId}>
                    <Link to={`/receipts/${g.receiptId}`} className="receipt-link">
                      <div className="row-main">
                        <span>
                          <span className="muted">{formatShortDate(first.date)}</span> {first.store ?? (first.kind === 'bill' ? '請求書' : 'レシート')}
                          {first.isRecurring && <span className="badge">定期</span>}
                        </span>
                        <span className="amount">{formatYen(g.items.reduce((s, i) => s + i.amount, 0))}</span>
                      </div>
                      <ul className="sub-items">
                        {g.items.map((i) => (
                          <li key={i.itemId}>
                            <span>
                              {i.name}
                              <span className={`tag tag-${i.itemClass}`}>{classLabel(i)}</span>
                              {i.isAdvance && <span className="badge">立替</span>}
                            </span>
                            <span className="muted small-text">{categoryPath(categories, i.categoryId)}</span>
                            <span className="amount">{formatYen(i.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <Link to="/new" className="fab" aria-label="手入力で追加">
        ＋ 手入力
      </Link>
    </div>
  );
}
