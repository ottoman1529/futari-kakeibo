import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../lib/appContext';
import { editDraftStorage } from '../lib/draftStorage';
import { useExistingExpenses } from '../lib/useExistingExpenses';
import { deleteReceipt, loadReceipt, saveReceipt } from '../api/receipts';
import { errorMessage } from '../api/fetchAll';
import { receiptRowToDraft, toSavePayload, type DraftReceipt } from '../domain/draft';
import type { ReceiptRow } from '../domain/model';
import { categoryPath } from '../domain/categories';
import { formatYen } from '../domain/money';
import { DraftEditor } from '../components/DraftEditor';
import { Message } from '../components/Message';

/** 支出の詳細・編集・削除 */
export function ReceiptPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { me, categories, memberName, bumpData } = useApp();
  const [row, setRow] = useState<ReceiptRow | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftReceipt | null>(() => editDraftStorage.load(id));
  const existing = useExistingExpenses(draft ? [draft] : []);

  useEffect(() => {
    loadReceipt(id)
      .then(setRow)
      .catch((e) => setError(errorMessage(e)));
  }, [id]);

  useEffect(() => {
    if (draft) editDraftStorage.save(id, draft);
  }, [id, draft]);

  if (error) return <Message title="読み込みに失敗しました">{error}</Message>;
  if (row === undefined) return <Message title="読み込み中…" />;
  if (row === null || row.deleted_at) {
    return (
      <Message title="明細が見つかりません">
        <Link to="/">一覧へ戻る</Link>
      </Message>
    );
  }

  const visibleSum = row.items.reduce((s, i) => s + i.amount, 0);

  if (draft) {
    const onSave = async (d: DraftReceipt) => {
      await saveReceipt(toSavePayload(d, categories));
      editDraftStorage.clear();
      bumpData();
      setDraft(null);
      setRow(await loadReceipt(id));
    };
    return (
      <div className="page">
        <h1>明細を編集</h1>
        <DraftEditor
          draft={draft}
          onChange={setDraft}
          onSave={onSave}
          onCancel={() => {
            editDraftStorage.clear();
            setDraft(null);
          }}
          existing={existing}
          originalPaidBy={row.paid_by}
          originalOwners={new Map(row.items.map((i) => [i.id, i.owner_member_id]))}
        />
        <p className="muted">2人が同時に編集した場合は、後から保存した方の内容になります。</p>
      </div>
    );
  }

  const onDelete = async () => {
    const msg =
      row.source === 'recurring'
        ? 'この月の定期支出の明細を削除しますか？（この月は作り直されません）'
        : 'この明細を削除しますか？（あなたに見えている品目が削除されます）';
    if (!window.confirm(msg)) return;
    try {
      await deleteReceipt(row.id);
      bumpData();
      navigate('/');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="page">
      <h1>
        {row.store ?? (row.kind === 'bill' ? '請求書' : 'レシート')}
        {row.source === 'recurring' && <span className="badge">定期</span>}
      </h1>
      <section className="card">
        <dl className="kv">
          <dt>種類</dt>
          <dd>{row.kind === 'bill' ? '請求書' : 'レシート'}</dd>
          <dt>日付</dt>
          <dd>{row.date}</dd>
          {row.kind === 'bill' && (row.period_from || row.period_to) && (
            <>
              <dt>使用期間</dt>
              <dd>
                {row.period_from ?? '？'} 〜 {row.period_to ?? '？'}
              </dd>
            </>
          )}
          <dt>支払った人</dt>
          <dd>{memberName(row.paid_by)}</dd>
          <dt>入力元</dt>
          <dd>{row.source === 'ai' ? 'AI取り込み' : row.source === 'manual' ? '手入力' : '定期'}</dd>
        </dl>
        <ul className="item-list">
          {row.items.map((i) => {
            const advance = i.scope === 'private' && i.owner_member_id !== row.paid_by;
            return (
              <li key={i.id}>
                <div className="row-main">
                  <span>{i.name}</span>
                  <span className="amount">{formatYen(i.amount)}</span>
                </div>
                <div className="row-sub muted">
                  {categoryPath(categories, i.category_id)}・
                  {i.scope === 'shared' ? '共有' : i.owner_member_id === me.id ? '自分の個人' : `${memberName(i.owner_member_id)}の個人`}
                  {advance && <span className="badge">立替</span>}
                  {(i.patient_member_id || i.patient_name || i.provider_name) && (
                    <>
                      ・医療：{i.patient_member_id ? memberName(i.patient_member_id) : (i.patient_name ?? '')}
                      {i.provider_name ? `（${i.provider_name}）` : ''}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="sum">
          見える品目の小計：<strong>{formatYen(visibleSum)}</strong>
        </p>
      </section>
      <div className="actions">
        <button type="button" className="danger" onClick={onDelete}>
          削除
        </button>
        <button type="button" className="primary" onClick={() => setDraft(receiptRowToDraft(row))}>
          編集
        </button>
      </div>
    </div>
  );
}
