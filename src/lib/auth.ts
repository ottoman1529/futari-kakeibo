import { supabase } from './supabase';
import { KEYS_CLEARED_ON_LOGOUT } from './storageKeys';

/** Googleでログインする（Googleの画面へ移動し、終わるとアプリのトップへ戻る） */
export async function signInWithGoogle(): Promise<void> {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/`,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
}

/**
 * ログアウトする。
 * セッションに加えて、端末に残っている下書きと、アプリのデータに関わるキャッシュを消す。
 * （静的ファイルの事前キャッシュ＝workbox-precache は、オフライン表示のために残す）
 */
export async function signOut(): Promise<void> {
  for (const key of KEYS_CLEARED_ON_LOGOUT) {
    localStorage.removeItem(key);
  }
  if ('caches' in window) {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => !n.startsWith('workbox-precache')).map((n) => caches.delete(n)));
  }
  await supabase.auth.signOut({ scope: 'local' });
  // Supabase の保存領域が残っていれば消す
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('sb-')) localStorage.removeItem(key);
  }
  // 画面に残っているデータも消すため、トップから読み直す
  window.location.replace('/');
}

/** ホーム画面に追加したアプリとして動いているか（iPhoneの確認用） */
export function isStandalone(): boolean {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}
