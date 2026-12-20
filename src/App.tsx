import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from './lib/supabase';
import { useOnline } from './lib/useOnline';
import { loadHouseholdInfo, type HouseholdInfo } from './api/household';
import { LoginPage } from './pages/LoginPage';
import { PendingPage } from './pages/PendingPage';
import { MainRoutes } from './pages/MainRoutes';
import { Message } from './components/Message';

type State =
  | { kind: 'loading' }
  | { kind: 'signedOut' }
  | { kind: 'pending'; session: Session }
  | { kind: 'ready'; session: Session; info: HouseholdInfo }
  | { kind: 'error'; message: string };

export default function App() {
  const online = useOnline();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);

  // セッションの監視（Googleから戻ったときの ?code=... の交換も supabase-js が行う）
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // 世帯情報の読み込み
  const userId = session?.user.id;
  useEffect(() => {
    if (session === undefined) return;
    if (!session || !userId) {
      setState({ kind: 'signedOut' });
      return;
    }
    if (!online) return;
    let cancelled = false;
    setState({ kind: 'loading' });
    loadHouseholdInfo(userId)
      .then((info) => {
        if (cancelled) return;
        setState(info ? { kind: 'ready', session, info } : { kind: 'pending', session });
      })
      .catch((e: unknown) => {
        if (!cancelled) setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
    // session オブジェクトはトークン更新のたびに変わるので、ユーザーIDで判断する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, online, reloadKey, session === null]);

  if (!supabaseConfigured) {
    return <Message title="設定が必要です">環境変数 VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を設定してください（README参照）。</Message>;
  }
  // オフラインのときは、閲覧も書き込みもしない
  if (!online) {
    return <Message title="オフラインです">ネットにつながると、自動で表示されます。</Message>;
  }

  switch (state.kind) {
    case 'loading':
      return <Message title="読み込み中…" />;
    case 'signedOut':
      return <LoginPage />;
    case 'pending':
      return <PendingPage />;
    case 'error':
      return (
        <Message title="読み込みに失敗しました">
          <p>{state.message}</p>
          <button type="button" onClick={() => setReloadKey((k) => k + 1)}>
            もう一度読み込む
          </button>
        </Message>
      );
    case 'ready':
      return <MainRoutes info={state.info} onReloadInfo={() => setReloadKey((k) => k + 1)} />;
  }
}
