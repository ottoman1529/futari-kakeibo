import { useEffect, useState } from 'react';
import { useApp } from '../lib/appContext';
import {
  deleteRecurring,
  generateRecurringReceipts,
  insertRecurring,
  loadRecurring,
  updateRecurring,
  type RecurringInput,
  type RecurringRow,
} from '../api/recurring';
import { errorMessage } from '../api/fetchAll';
import { categoryPath } from '../domain/categories';
import { currentMonthTokyo, formatMonth } from '../domain/dates';
import { formatYen, MAX_ABS_AMOUNT } from '../domain/money';
import { AmountInput } from '../components/AmountInput';
import { CategorySelect } from '../components/CategorySelect';

type ScopeChoice = 'shared' | 'me' | 'partner';

interface FormState {
  id?: string;
  name: string;
  amount: number | null;
  categoryId: string | null;
  scope: ScopeChoice;
  paidBy: string;
  day: number;
  startMonth: string; // 'YYYY-MM'
  endMonth: string; // 'YYYY-MM' または ''
}

/** 定期支出（毎月の自動登録） */
export function RecurringPage() {
  const { me, partner, members, household, categories, memberName, bumpData } = useApp();
  const [rows, setRows] = useState<RecurringRow[] | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [original, setOriginal] = useState<RecurringRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reload = () =>
    loadRecurring()
      .then(setRows)
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    reload();
  }, []);

  const scopeOf = (r: { scope: string; owner_member_id: string | null }): ScopeChoice =>
    r.scope === 'shared' ? 'shared' : r.owner_member_id === me.id ? 'me' : 'partner';

  const startNew = () => {
    setOriginal(null);
    setError(null);
    setForm({
      name: '',
      amount: null,
      categoryId: null,
      scope: 'shared',
      paidBy: me.id,
      day: 27,
      startMonth: currentMonthTokyo().slice(0, 7),
      endMonth: '',
    });
  };

  const startEdit = (r: RecurringRow) => {
    setOriginal(r);
    setError(null);
    setForm({
      id: r.id,
      name: r.name,
      amount: r.amount,
      categoryId: r.category_id,
      scope: scopeOf(r),
      paidBy: r.paid_by,
      day: r.day,
      startMonth: r.start_month.slice(0, 7),
      endMonth: r.end_month ? r.end_month.slice(0, 7) : '',
    });
  };

  const save = async () => {
    if (!form) return;
    const errs: string[] = [];
    if (!form.name.trim()) errs.push('名前を入力してください');
    if (form.amount === null) errs.push('金額を入力してください');
    else if (Math.abs(form.amount) > MAX_ABS_AMOUNT) errs.push('金額が大きすぎます');
    if (!form.categoryId) errs.push('費目を選んでください');
    if (!form.startMonth) errs.push('開始月を入力してください');
    if (form.endMonth && form.endMonth < form.startMonth) errs.push('終了月は開始月以降にしてください');
    if (form.scope === 'partner' && form.paidBy === partner?.id) {
      errs.push('相手が払う相手の個人の定期支出は登録できません（相手のアプリで登録してください）');
    }
    if (errs.length > 0) {
      setError(errs.join('\n'));
      return;
    }
    const input: RecurringInput = {
      name: form.name.trim(),
      amount: form.amount!,
      category_id: form.categoryId!,
      scope: form.scope === 'shared' ? 'shared' : 'private',
      owner_member_id: form.scope === 'shared' ? null : form.scope === 'me' ? me.id : (partner?.id ?? null),
      paid_by: form.paidBy,
      day: form.day,
      start_month: `${form.startMonth}-01`,
      end_month: form.endMonth ? `${form.endMonth}-01` : null,
    };
    setSaving(true);
    try {
      if (form.id) await updateRecurring(form.id, input);
      else await insertRecurring(household.id, input);
      // 開始月から今月までの未作成の月をすぐに作る
      const n = await generateRecurringReceipts();
      if (n > 0) bumpData();
      setForm(null);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (r: RecurringRow) => {
    if (!window.confirm(`「${r.name}」を削除しますか？\n作成済みの明細は残ります。`)) return;
    try {
      await deleteRecurring(r.id);
      setForm(null);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const payerLocked = original !== null && original.paid_by !== me.id;
  const ownerLocked = original !== null && original.scope === 'private' && original.owner_member_id !== me.id;

  return (
    <div className="page">
      <h1>定期支出</h1>
      <p className="muted">
        家賃や保険のように毎月同じ支出を、アプリを開いたときに自動で明細にします。明細は作った時点の内容で確定します。金額や費目を変えると、これから作る月から反映されます（作成済みの月は変わりません）。
      </p>

      {error && !form && <p className="error">{error}</p>}

      {form ? (
        <section className="card">
          <h2>{form.id ? '定期支出を編集' : '定期支出を追加'}</h2>
          <label htmlFor="rc-name">名前</label>
          <input id="rc-name" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid2">
            <div>
              <label htmlFor="rc-amount">金額（円）</label>
              <AmountInput id="rc-amount" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
            </div>
            <div>
              <label htmlFor="rc-day">毎月の計上日</label>
              <select id="rc-day" value={form.day} onChange={(e) => setForm({ ...form, day: Number(e.target.value) })}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}日
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="muted small-text">その月に無い日（例：2月30日）は月末に寄せます。</p>
          <label>費目</label>
          <CategorySelect value={form.categoryId} onChange={(id) => setForm({ ...form, categoryId: id })} />
          <div className="grid2">
            <div>
              <label htmlFor="rc-payer">支払った人</label>
              <select
                id="rc-payer"
                value={form.paidBy}
                disabled={payerLocked}
                onChange={(e) => setForm({ ...form, paidBy: e.target.value })}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rc-scope">区分</label>
              <select
                id="rc-scope"
                value={form.scope}
                disabled={ownerLocked}
                onChange={(e) => setForm({ ...form, scope: e.target.value as ScopeChoice })}
              >
                <option value="shared">共有</option>
                <option value="me">自分の個人</option>
                {partner && (
                  <option value="partner" disabled={form.paidBy === partner.id}>
                    {partner.display_name}の個人
                  </option>
                )}
              </select>
            </div>
          </div>
          {payerLocked && <p className="muted small-text">支払った人を変えられるのは、今の支払った人だけです。</p>}
          {ownerLocked && <p className="muted small-text">区分を変えられるのは、今の持ち主だけです。</p>}
          <div className="grid2">
            <div>
              <label htmlFor="rc-start">開始月</label>
              <input id="rc-start" type="month" value={form.startMonth} onChange={(e) => setForm({ ...form, startMonth: e.target.value })} />
            </div>
            <div>
              <label htmlFor="rc-end">終了月（空なら無期限）</label>
              <input id="rc-end" type="month" value={form.endMonth} onChange={(e) => setForm({ ...form, endMonth: e.target.value })} />
            </div>
          </div>
          {error && <p className="error pre">{error}</p>}
          <div className="actions">
            {form.id && original && (
              <button type="button" className="danger" onClick={() => remove(original)} disabled={saving}>
                削除
              </button>
            )}
            <button type="button" onClick={() => setForm(null)} disabled={saving}>
              やめる
            </button>
            <button type="button" className="primary" onClick={save} disabled={saving}>
              {saving ? '保存しています…' : '保存する'}
            </button>
          </div>
        </section>
      ) : (
        <button type="button" className="primary" onClick={startNew}>
          ＋ 定期支出を追加
        </button>
      )}

      <section className="card">
        <h2>登録している定期支出</h2>
        {!rows && <p className="muted">読み込み中…</p>}
        {rows && rows.length === 0 && <p className="muted">まだありません。</p>}
        <ul className="item-list">
          {rows?.map((r) => (
            <li key={r.id}>
              <button type="button" className="row-button" onClick={() => startEdit(r)}>
                <div className="row-main">
                  <span>{r.name}</span>
                  <span className="amount">{formatYen(r.amount)}</span>
                </div>
                <div className="row-sub muted">
                  毎月{r.day}日・{categoryPath(categories, r.category_id)}・
                  {r.scope === 'shared' ? '共有' : r.owner_member_id === me.id ? '自分の個人' : `${memberName(r.owner_member_id)}の個人`}・
                  支払い：{memberName(r.paid_by)}
                  <br />
                  {formatMonth(r.start_month)}〜{r.end_month ? formatMonth(r.end_month) : ''}
                </div>
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small-text">相手が自分で払う相手の個人の定期支出は、ここには表示されず、相手のアプリを開いたときに作られます。</p>
      </section>
    </div>
  );
}
