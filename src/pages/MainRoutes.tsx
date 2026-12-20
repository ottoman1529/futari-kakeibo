import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import type { HouseholdInfo } from '../api/household';
import { loadCategories } from '../api/categories';
import { generateRecurringReceipts } from '../api/recurring';
import { errorMessage } from '../api/fetchAll';
import { buildCategoryIndex, type CategoryIndex } from '../domain/categories';
import { AppContext, type AppContextValue } from '../lib/appContext';
import { Message } from '../components/Message';
import { ListPage } from './ListPage';
import { ImportPage } from './ImportPage';
import { ManualPage } from './ManualPage';
import { ReceiptPage } from './ReceiptPage';
import { RecurringPage } from './RecurringPage';
import { SettlementPage } from './SettlementPage';
import { SettingsPage } from './SettingsPage';

interface Props {
  info: HouseholdInfo;
  onReloadInfo: () => void;
}

/** ログイン後の画面（世帯に登録済みのユーザー） */
export function MainRoutes({ info, onReloadInfo }: Props) {
  const [categories, setCategories] = useState<CategoryIndex | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recurringNotice, setRecurringNotice] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const reloadCategories = useCallback(async () => {
    const { groups, categories: cats } = await loadCategories();
    setCategories(buildCategoryIndex(groups, cats));
  }, []);

  useEffect(() => {
    reloadCategories().catch((e) => setLoadError(errorMessage(e)));
  }, [reloadCategories]);

  // アプリを開いたときに、定期支出の未作成の月の明細を作る
  useEffect(() => {
    let cancelled = false;
    generateRecurringReceipts()
      .then((n) => {
        if (cancelled) return;
        if (n > 0) {
          setRecurringNotice(`定期支出の明細を${n}件作りました`);
          setDataVersion((v) => v + 1);
        }
      })
      .catch((e) => {
        if (!cancelled) setRecurringNotice(`定期支出の明細を作れませんでした：${errorMessage(e)}`);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<AppContextValue | null>(() => {
    if (!categories) return null;
    const names = new Map(info.members.map((m) => [m.id, m.display_name]));
    return {
      ...info,
      categories,
      reloadCategories,
      reloadInfo: onReloadInfo,
      dataVersion,
      bumpData: () => setDataVersion((v) => v + 1),
      memberName: (id) => (id ? (names.get(id) ?? '（不明）') : ''),
    };
  }, [info, categories, reloadCategories, onReloadInfo, dataVersion]);

  if (loadError) return <Message title="読み込みに失敗しました">{loadError}</Message>;
  if (!value) return <Message title="読み込み中…" />;

  return (
    <AppContext.Provider value={value}>
      <div className="app">
        {recurringNotice && (
          <div className="notice" role="status">
            {recurringNotice}
            <button type="button" className="link" onClick={() => setRecurringNotice(null)}>
              閉じる
            </button>
          </div>
        )}
        <main className="content">
          <Routes>
            <Route path="/" element={<ListPage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/new" element={<ManualPage />} />
            <Route path="/receipts/:id" element={<ReceiptPage />} />
            <Route path="/recurring" element={<RecurringPage />} />
            <Route path="/settlement" element={<SettlementPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Message title="ページが見つかりません" />} />
          </Routes>
        </main>
        <nav className="tabbar" aria-label="メニュー">
          <NavLink to="/" end>一覧</NavLink>
          <NavLink to="/import">読み込む</NavLink>
          <NavLink to="/recurring">定期</NavLink>
          <NavLink to="/settlement">精算</NavLink>
          <NavLink to="/settings">設定</NavLink>
        </nav>
      </div>
    </AppContext.Provider>
  );
}
