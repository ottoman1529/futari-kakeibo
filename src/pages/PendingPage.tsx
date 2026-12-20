import { signOut } from '../lib/auth';

/** 世帯に登録されていないユーザーには、これだけを表示する */
export function PendingPage() {
  return (
    <main className="center-page">
      <h1 className="center-title">世帯への登録待ちです</h1>
      <button type="button" className="link" onClick={() => signOut()}>
        ログアウト
      </button>
    </main>
  );
}
