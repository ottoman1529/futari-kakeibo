import { useState } from 'react';
import { useApp } from '../lib/appContext';
import {
  emptyItem,
  isMedicalItem,
  itemsSum,
  largeItems,
  possibleDuplicates,
  totalMismatch,
  validateForSave,
  type DraftItem,
  type DraftReceipt,
  type ExistingExpense,
} from '../domain/draft';
import { formatYen } from '../domain/money';
import { formatShortDate } from '../domain/dates';
import { AmountInput } from './AmountInput';
import { CategorySelect } from './CategorySelect';

interface Props {
  draft: DraftReceipt;
  onChange: (d: DraftReceipt) => void;
  /** 保存する（呼び出し元でデータベースに保存する） */
  onSave: (d: DraftReceipt) => Promise<void>;
  onCancel?: () => void;
  cancelLabel?: string;
  /** 二重登録の判定に使う、自分に見えるすでにある支出 */
  existing: ExistingExpense[];
  /** 編集のとき：保存済みの支払った人（今の支払った人だけが変えられる） */
  originalPaidBy?: string;
  /** 編集のとき：保存済みの品目の持ち主（今の持ち主だけが変えられる） */
  originalOwners?: Map<string, string | null>;
  title?: string;
}

type ScopeChoice = 'shared' | 'me' | 'partner';

/**
 * 下書きの確認・修正画面（AI取り込み・手入力・編集で共通）。
 * 入力された文字はすべて文字列として表示する（HTMLとして埋め込まない）。
 */
export function DraftEditor({
  draft,
  onChange,
  onSave,
  onCancel,
  cancelLabel = 'やめる',
  existing,
  originalPaidBy,
  originalOwners,
  title,
}: Props) {
  const { me, partner, members, categories, memberName } = useApp();
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<DraftReceipt>) => onChange({ ...draft, ...patch });
  const setItem = (key: string, patch: Partial<DraftItem>) =>
    set({ items: draft.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });

  const scopeOf = (i: DraftItem): ScopeChoice =>
    i.scope === 'shared' ? 'shared' : i.ownerMemberId === me.id ? 'me' : 'partner';
  const scopePatch = (choice: ScopeChoice): Partial<DraftItem> =>
    choice === 'shared'
      ? { scope: 'shared', ownerMemberId: null }
      : { scope: 'private', ownerMemberId: choice === 'me' ? me.id : (partner?.id ?? null) };

  // 支払った人を変えられるのは、今の支払った人だけ
  const payerLocked = originalPaidBy !== undefined && originalPaidBy !== me.id;
  // 個人品目の持ち主を変えられるのは、今の持ち主だけ
  const ownerLocked = (i: DraftItem) => {
    if (!i.id || !originalOwners) return false;
    const owner = originalOwners.get(i.id);
    return owner !== undefined && owner !== null && owner !== me.id;
  };
  // 相手が支払った場合、「相手の個人」は選べない（自分から見えなくなるため）
  const partnerChoiceDisabled = draft.paidBy !== null && draft.paidBy === partner?.id;

  const setAllScopes = (choice: ScopeChoice) =>
    set({ items: draft.items.map((i) => (ownerLocked(i) ? i : { ...i, ...scopePatch(choice) })) });

  const mismatch = totalMismatch(draft);
  const large = largeItems(draft);
  const dups = possibleDuplicates(draft, existing);
  const sum = itemsSum(draft.items);

  const save = async () => {
    const errs = validateForSave(draft, categories, me.id);
    setErrors(errs);
    if (errs.length > 0) return;
    if (large.length > 0) {
      const names = large.map((i) => `${i.name}（${formatYen(i.amount ?? 0)}）`).join('、');
      if (!window.confirm(`100万円以上の品目があります：${names}\nこのまま保存しますか？`)) return;
    }
    setSaving(true);
    try {
      await onSave(draft);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card draft">
      {title && <h2>{title}</h2>}

      <div className="segmented" role="group" aria-label="種類">
        <button type="button" className={draft.kind === 'receipt' ? 'on' : ''} onClick={() => set({ kind: 'receipt' })}>
          レシート
        </button>
        <button type="button" className={draft.kind === 'bill' ? 'on' : ''} onClick={() => set({ kind: 'bill' })}>
          請求書
        </button>
        {draft.source === 'recurring' && <span className="badge">定期</span>}
      </div>

      <div className="grid2">
        <div>
          <label htmlFor={`${draft.key}-store`}>{draft.kind === 'bill' ? '請求元' : '店名'}</label>
          <input
            id={`${draft.key}-store`}
            value={draft.store}
            maxLength={200}
            onChange={(e) => set({ store: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${draft.key}-date`}>{draft.kind === 'bill' ? '日付（支払期限日）' : '日付'}</label>
          <input
            id={`${draft.key}-date`}
            type="date"
            value={draft.date ?? ''}
            className={draft.date ? '' : 'needs-input'}
            onChange={(e) => set({ date: e.target.value || null })}
          />
        </div>
      </div>

      {draft.kind === 'bill' && (
        <div className="grid2">
          <div>
            <label htmlFor={`${draft.key}-pfrom`}>使用期間（開始）</label>
            <input
              id={`${draft.key}-pfrom`}
              type="date"
              value={draft.periodFrom ?? ''}
              onChange={(e) => set({ periodFrom: e.target.value || null })}
            />
          </div>
          <div>
            <label htmlFor={`${draft.key}-pto`}>使用期間（終了）</label>
            <input
              id={`${draft.key}-pto`}
              type="date"
              value={draft.periodTo ?? ''}
              onChange={(e) => set({ periodTo: e.target.value || null })}
            />
          </div>
        </div>
      )}

      <div>
        <label htmlFor={`${draft.key}-payer`}>支払った人</label>
        <select
          id={`${draft.key}-payer`}
          value={draft.paidBy ?? ''}
          disabled={payerLocked}
          className={draft.paidBy ? '' : 'needs-input'}
          onChange={(e) => set({ paidBy: e.target.value || null })}
        >
          <option value="" disabled>
            選ぶ
          </option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name}
              {m.id === me.id ? '（自分）' : ''}
            </option>
          ))}
        </select>
        {payerLocked && <p className="muted">支払った人を変えられるのは、今の支払った人（{memberName(originalPaidBy)}）だけです。</p>}
      </div>

      <div className="bulk">
        <span className="muted">全品目を：</span>
        <button type="button" className="small" onClick={() => setAllScopes('shared')}>
          共有
        </button>
        <button type="button" className="small" onClick={() => setAllScopes('me')}>
          自分の個人
        </button>
        {partner && (
          <button type="button" className="small" disabled={partnerChoiceDisabled} onClick={() => setAllScopes('partner')}>
            {partner.display_name}の個人
          </button>
        )}
      </div>

      <ol className="items">
        {draft.items.map((item, idx) => {
          const locked = ownerLocked(item);
          const medical = isMedicalItem(categories, item);
          return (
            <li key={item.key} className="item-edit">
              <div className="item-head">
                <span className="muted">{idx + 1}</span>
                <input
                  aria-label="品名"
                  placeholder="品名"
                  value={item.name}
                  maxLength={200}
                  className={item.name.trim() ? 'name' : 'name needs-input'}
                  onChange={(e) => setItem(item.key, { name: e.target.value })}
                />
                <AmountInput value={item.amount} onChange={(v) => setItem(item.key, { amount: v })} />
              </div>
              <div className="item-sub">
                <CategorySelect
                  value={item.categoryId}
                  groupHintId={item.categoryId ? null : item.groupHintId}
                  onChange={(id) => setItem(item.key, { categoryId: id, groupHintId: null, categoryUnknown: false })}
                />
                <select
                  aria-label="区分"
                  value={scopeOf(item)}
                  disabled={locked}
                  onChange={(e) => setItem(item.key, scopePatch(e.target.value as ScopeChoice))}
                >
                  <option value="shared">共有</option>
                  <option value="me">自分の個人</option>
                  {partner && (
                    <option value="partner" disabled={partnerChoiceDisabled && scopeOf(item) !== 'partner'}>
                      {partner.display_name}の個人
                    </option>
                  )}
                </select>
              </div>
              {item.categoryUnknown && (
                <p className="warn small-text">
                  AIの費目「{item.rawCategory ?? ''}」は一覧に無いため、未分類にしました。選び直してください。
                </p>
              )}
              {!item.categoryId && item.groupHintId && (
                <p className="warn small-text">
                  大カテゴリー「{categories.groupById.get(item.groupHintId)?.name ?? ''}」の中から、小カテゴリーを選んでください。
                </p>
              )}
              {locked && <p className="muted small-text">{memberName(originalOwners?.get(item.id ?? '') ?? null)}の個人の品目です（区分は持ち主だけが変えられます）。</p>}
              {medical && (
                <div className="medical">
                  <div>
                    <label>医療を受けた人（任意）</label>
                    <select
                      value={item.patientMemberId ?? (item.patientName ? '__other' : '')}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '__other') setItem(item.key, { patientMemberId: null, patientName: item.patientName || '' });
                        else setItem(item.key, { patientMemberId: v || null, patientName: '' });
                      }}
                    >
                      <option value="">未入力</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name}
                        </option>
                      ))}
                      <option value="__other">そのほか（名前を入力）</option>
                    </select>
                    {!item.patientMemberId && (
                      <input
                        placeholder="名前（そのほかの場合）"
                        maxLength={50}
                        value={item.patientName}
                        onChange={(e) => setItem(item.key, { patientName: e.target.value })}
                      />
                    )}
                  </div>
                  <div>
                    <label>医療機関・薬局の名前（任意）</label>
                    <input
                      maxLength={200}
                      value={item.providerName}
                      placeholder={draft.store}
                      onChange={(e) => setItem(item.key, { providerName: e.target.value })}
                    />
                  </div>
                </div>
              )}
              <div className="item-actions">
                <button
                  type="button"
                  className="small danger"
                  disabled={draft.items.length <= 1}
                  onClick={() => set({ items: draft.items.filter((i) => i.key !== item.key) })}
                >
                  この行を削除
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="small"
        onClick={() => set({ items: [...draft.items, emptyItem({ providerName: draft.store })] })}
      >
        ＋ 品目を追加
      </button>

      <p className="sum">
        品目の合計：<strong>{formatYen(sum)}</strong>
        {draft.aiTotal !== null && <span className="muted">（AIが読んだ合計：{formatYen(draft.aiTotal)}）</span>}
      </p>

      {mismatch !== null && (
        <p className="warn">
          品目の合計とレシートの合計が {formatYen(Math.abs(mismatch))} {mismatch > 0 ? '多く' : '少なく'}なっています。確認してください（このまま保存もできます）。
        </p>
      )}
      {large.length > 0 && <p className="warn">100万円以上の品目があります。金額を確認してください。</p>}
      {dups.length > 0 && (
        <div className="warn">
          登録済みかもしれません。同じ月に、同じ金額の支出があります：
          <ul>
            {dups.map((d) => (
              <li key={d.id}>
                {formatShortDate(d.date)} {d.store ?? '（店名なし）'} {formatYen(d.visibleSum)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {errors.length > 0 && (
        <ul className="errors" role="alert">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}

      <div className="actions">
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={saving}>
            {cancelLabel}
          </button>
        )}
        <button type="button" className="primary" onClick={save} disabled={saving}>
          {saving ? '保存しています…' : '保存する'}
        </button>
      </div>
    </section>
  );
}
