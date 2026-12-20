import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/appContext';
import { signOut } from '../lib/auth';
import { lastExportDate, markExported } from '../lib/exportReminder';
import { updateRatio } from '../api/settlements';
import { exportHousehold, exportMine, loadConsents, setMyConsent, type ConsentRow } from '../api/exports';
import {
  addCategory,
  addGroup,
  deleteCategory,
  deleteGroup,
  updateCategory,
  updateGroup,
} from '../api/categories';
import { errorMessage } from '../api/fetchAll';
import { buildPrompt } from '../domain/prompt';
import { visibleCategoryPaths } from '../domain/categories';
import { backupToCsv } from '../domain/exportData';
import { compactDate, todayTokyo } from '../domain/dates';

/** 費目名のチェック（「/」は使えない。AIの出力を「大/小」で分けて読むため） */
function checkName(name: string | null): string | null {
  if (name === null) return null;
  const n = name.trim();
  if (!n) return null;
  if (n.includes('/') || n.includes('／')) {
    window.alert('費目名に「/」は使えません');
    return null;
  }
  if (n.length > 30) {
    window.alert('費目名は30文字までです');
    return null;
  }
  return n;
}

/** ファイルとして保存する */
function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SettingsPage() {
  const { me, partner, members, household, categories, reloadCategories, reloadInfo, memberName } = useApp();
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // ---- 負担比率 ----
  const ratioMemberId = household.ratio_member_id ?? me.id;
  const otherId = members.find((m) => m.id !== ratioMemberId)?.id ?? null;
  const [ratio, setRatio] = useState(household.ratio_pct);
  useEffect(() => setRatio(household.ratio_pct), [household.ratio_pct]);
  const [ratioSaved, setRatioSaved] = useState(false);

  // ---- 書き出し ----
  const [consents, setConsents] = useState<ConsentRow[]>([]);
  const [period, setPeriod] = useState<string>('all');
  const [exportScope, setExportScope] = useState<'mine' | 'household'>('mine');
  const [exporting, setExporting] = useState(false);
  const [exportDone, setExportDone] = useState<string | null>(null);
  const reloadConsents = () => loadConsents().then(setConsents).catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    reloadConsents();
  }, []);
  const myConsent = consents.find((c) => c.member_id === me.id)?.allowed ?? false;
  const partnerConsent = partner ? (consents.find((c) => c.member_id === partner.id)?.allowed ?? false) : true;
  const bothAllowed = myConsent && partnerConsent;
  useEffect(() => {
    if (!bothAllowed) setExportScope('mine');
  }, [bothAllowed]);

  const thisYear = Number(todayTokyo().slice(0, 4));
  const years = Array.from({ length: 8 }, (_, i) => thisYear - i);

  const doExport = (format: 'json' | 'csv') =>
    run(async () => {
      setExporting(true);
      setExportDone(null);
      try {
        const year = period === 'all' ? null : Number(period);
        const data = exportScope === 'household' ? await exportHousehold(year) : await exportMine(year);
        const date = compactDate(todayTokyo());
        if (format === 'json') {
          download(`kakeibo-backup-${date}.json`, JSON.stringify(data, null, 2), 'application/json');
        } else {
          download(`kakeibo-${date}.csv`, backupToCsv(data), 'text/csv;charset=utf-8');
        }
        markExported();
        setExportDone(`書き出しました（${exportScope === 'household' ? '世帯まとめて' : '自分の分'}・${year ?? '全期間'}${year ? '年' : ''}・${format.toUpperCase()}）`);
      } finally {
        setExporting(false);
      }
    });

  const prompt = useMemo(() => buildPrompt(visibleCategoryPaths(categories)), [categories]);
  const [showPrompt, setShowPrompt] = useState(false);

  const nextSort = (list: { sort: number }[]) => (list.length ? Math.max(...list.map((x) => x.sort)) + 10 : 10);

  return (
    <div className="page">
      <h1>設定</h1>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <section className="card">
        <h2>負担比率</h2>
        <p className="muted">共有の支出を分ける比率です。精算していない月は、今の比率で計算します。</p>
        <div className="ratio">
          <label htmlFor="ratio">{memberName(ratioMemberId)}</label>
          <input
            id="ratio"
            type="number"
            min={0}
            max={100}
            step={1}
            value={ratio}
            onChange={(e) => {
              setRatioSaved(false);
              setRatio(Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))));
            }}
          />
          <span>%　／　{memberName(otherId)} {100 - ratio}%</span>
        </div>
        <button
          type="button"
          className="primary"
          disabled={ratio === household.ratio_pct}
          onClick={() =>
            run(async () => {
              await updateRatio(household.id, ratio);
              setRatioSaved(true);
              reloadInfo();
            })
          }
        >
          比率を保存
        </button>
        {ratioSaved && <p className="ok-text">保存しました。</p>}
        <p className="muted small-text">
          比率が同じときに端数を負担する代表者：{memberName(household.representative_member_id)}
        </p>
      </section>

      <section className="card" id="export">
        <h2>データを書き出す（バックアップ）</h2>
        <p className="warn">ファイルは暗号化されていません。共有のフォルダやチャットに置きっぱなしにしないでください。</p>
        <p className="muted small-text">最後に書き出した日（この端末）：{lastExportDate() ?? 'まだありません'}</p>

        <label htmlFor="period">期間</label>
        <select id="period" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">全期間</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}年
            </option>
          ))}
        </select>

        <label>範囲</label>
        <div className="segmented" role="group" aria-label="範囲">
          <button type="button" className={exportScope === 'mine' ? 'on' : ''} onClick={() => setExportScope('mine')}>
            自分の分
          </button>
          <button
            type="button"
            className={exportScope === 'household' ? 'on' : ''}
            disabled={!bothAllowed}
            onClick={() => setExportScope('household')}
          >
            世帯まとめて
          </button>
        </div>
        {exportScope === 'mine' ? (
          <p className="muted small-text">自分に見えるデータだけを書き出します（相手の個人の明細は含まれません）。</p>
        ) : (
          <p className="muted small-text">相手の個人の明細も含めた、世帯の全データを書き出します。</p>
        )}
        {!bothAllowed && (
          <p className="muted small-text">
            「世帯まとめて」は2人とも許可している場合だけ使えます。許可が無い状態で世帯全体を残すには、2人それぞれが「自分の分」を書き出してください。
          </p>
        )}

        <div className="actions">
          <button type="button" disabled={exporting} onClick={() => doExport('json')}>
            JSON（バックアップ用）
          </button>
          <button type="button" disabled={exporting} onClick={() => doExport('csv')}>
            CSV（表計算ソフト用）
          </button>
        </div>
        {exporting && <p className="muted">書き出しています…</p>}
        {exportDone && <p className="ok-text">{exportDone}</p>}

        <h3>世帯まとめての書き出しの許可</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={myConsent}
            onChange={(e) =>
              run(async () => {
                const on = e.target.checked;
                if (on && !window.confirm('許可すると、2人とも許可している間は、相手の個人の明細も書き出されます。許可しますか？')) return;
                await setMyConsent(household.id, me.id, on);
                await reloadConsents();
              })
            }
          />
          自分（{me.display_name}）は許可する
        </label>
        <p className="warn small-text">許可して2人ともオンになると、どちらからでも相手の個人の明細も書き出されます。</p>
        {partner && <p className="muted small-text">{partner.display_name}：{partnerConsent ? '許可している' : '許可していない'}（相手の設定はこちらから変えられません）</p>}
      </section>

      <section className="card">
        <h2>費目</h2>
        <p className="muted small-text">
          世帯で共通です。使われている費目は削除できません（非表示にはできます）。「その他/未分類」はシステム用のため変更できません。
        </p>
        <ul className="cat-admin">
          {categories.groups.map((g) => {
            const subs = categories.categories.filter((c) => c.group_id === g.id);
            return (
              <li key={g.id} className={g.hidden ? 'is-hidden' : ''}>
                <div className="cat-admin-head">
                  <strong>{g.name}</strong>
                  {g.hidden && <span className="badge">非表示</span>}
                  {g.is_special && <span className="badge">特別な支出</span>}
                  {g.is_medical && <span className="badge">医療費</span>}
                </div>
                {!g.is_system && (
                  <div className="cat-admin-actions">
                    <button type="button" className="small" onClick={() => {
                      const n = checkName(window.prompt('大カテゴリーの新しい名前', g.name));
                      if (n) run(async () => { await updateGroup(g.id, { name: n }); await reloadCategories(); });
                    }}>名前</button>
                    <button type="button" className="small" onClick={() => run(async () => { await updateGroup(g.id, { hidden: !g.hidden }); await reloadCategories(); })}>
                      {g.hidden ? '表示する' : '非表示'}
                    </button>
                    <button type="button" className="small" onClick={() => run(async () => { await updateGroup(g.id, { is_special: !g.is_special }); await reloadCategories(); })}>
                      特別な支出{g.is_special ? 'を外す' : 'にする'}
                    </button>
                    <button type="button" className="small" onClick={() => run(async () => { await updateGroup(g.id, { is_medical: !g.is_medical }); await reloadCategories(); })}>
                      医療費{g.is_medical ? 'を外す' : 'にする'}
                    </button>
                    <button type="button" className="small danger" onClick={() => {
                      if (subs.length > 0) { window.alert('小カテゴリーが残っている大カテゴリーは削除できません'); return; }
                      if (window.confirm(`大カテゴリー「${g.name}」を削除しますか？`)) run(async () => { await deleteGroup(g.id); await reloadCategories(); });
                    }}>削除</button>
                  </div>
                )}
                <ul>
                  {subs.map((c) => (
                    <li key={c.id} className={c.hidden ? 'is-hidden' : ''}>
                      <span>
                        {c.name}
                        {c.hidden && <span className="badge">非表示</span>}
                        {c.is_system && <span className="badge">システム</span>}
                      </span>
                      {!c.is_system && (
                        <span className="cat-admin-actions">
                          <button type="button" className="small" onClick={() => {
                            const n = checkName(window.prompt('小カテゴリーの新しい名前', c.name));
                            if (n) run(async () => { await updateCategory(c.id, { name: n }); await reloadCategories(); });
                          }}>名前</button>
                          <button type="button" className="small" onClick={() => run(async () => { await updateCategory(c.id, { hidden: !c.hidden }); await reloadCategories(); })}>
                            {c.hidden ? '表示する' : '非表示'}
                          </button>
                          <button type="button" className="small danger" onClick={() => {
                            if (window.confirm(`小カテゴリー「${c.name}」を削除しますか？`)) {
                              run(async () => {
                                try {
                                  await deleteCategory(c.id);
                                } catch (e) {
                                  const msg = errorMessage(e);
                                  throw new Error(/foreign key|23503|violates/i.test(msg) ? 'この費目は使われているため削除できません（非表示にはできます）' : msg);
                                }
                                await reloadCategories();
                              });
                            }
                          }}>削除</button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {!g.is_system && (
                  <button type="button" className="small" onClick={() => {
                    const n = checkName(window.prompt(`「${g.name}」に追加する小カテゴリーの名前`));
                    if (n) run(async () => { await addCategory(household.id, g.id, n, nextSort(subs)); await reloadCategories(); });
                  }}>＋ 小カテゴリーを追加</button>
                )}
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => {
          const n = checkName(window.prompt('追加する大カテゴリーの名前'));
          if (n) run(async () => { await addGroup(household.id, n, nextSort(categories.groups.filter((g) => !g.is_system))); await reloadCategories(); });
        }}>＋ 大カテゴリーを追加</button>
      </section>

      <section className="card">
        <h2>AIに渡すプロンプト</h2>
        <p className="muted small-text">「レシートを読み込む」でコピーされる内容です（今の費目一覧が埋め込まれます）。</p>
        <button type="button" className="small" onClick={() => setShowPrompt((v) => !v)}>
          {showPrompt ? '閉じる' : '表示する'}
        </button>
        {showPrompt && <pre className="prompt">{prompt}</pre>}
      </section>

      <section className="card">
        <h2>プライバシーについて</h2>
        <p>
          管理者（{memberName(household.admin_member_id) || '未設定'}）は、Supabaseの管理画面から相手の個人の明細も見られます。
        </p>
        <p className="muted small-text">
          アプリの画面やAPIからは、相手が自分で払った相手の個人の明細は見られません（データベースの行レベルセキュリティで制限しています）。
        </p>
      </section>

      <section className="card">
        <p className="muted">ログイン中：{me.display_name}</p>
        <button type="button" onClick={() => signOut()}>
          ログアウト
        </button>
      </section>
    </div>
  );
}
