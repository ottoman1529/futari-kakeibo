import { useState } from 'react';
import { signInWithGoogle } from '../lib/auth';

export function LoginPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onClick = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <main className="center-page">
      <h1 className="center-title">ふたりの家計簿</h1>
      <p className="muted">Googleアカウントでログインしてください。</p>
      <button type="button" className="primary big" onClick={onClick} disabled={busy}>
        {busy ? 'Googleへ移動しています…' : 'Googleでログイン'}
      </button>
      {error && <p className="error">ログインできませんでした：{error}</p>}
    </main>
  );
}
