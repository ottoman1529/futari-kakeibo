import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../lib/appContext';
import { importDraftStorage } from '../lib/draftStorage';
import { useExistingExpenses } from '../lib/useExistingExpenses';
import { buildPrompt } from '../domain/prompt';
import { visibleCategoryPaths } from '../domain/categories';
import { parseAiOutput } from '../domain/receiptImport';
import { toSavePayload, type DraftReceipt } from '../domain/draft';
import { saveReceipt } from '../api/receipts';
import { DraftEditor } from '../components/DraftEditor';

/** レシート・請求書を読み込む（プロンプトを出力し、AIが返したJSONを取り込む） */
export function ImportPage() {
  const { me, categories, bumpData } = useApp();
  const initial = useMemo(() => importDraftStorage.load(), []);
  const [text, setText] = useState(initial?.text ?? '');
  const [drafts, setDrafts] = useState<DraftReceipt[]>(initial?.drafts ?? []);
  const [warnings, setWarnings] = useState<string[]>(initial?.warnings ?? []);
  const [errors, setErrors] = useState<string[]>([]);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [savedCount, setSavedCount] = useState(0);
  const existing = useExistingExpenses(drafts);

  const prompt = useMemo(() => buildPrompt(visibleCategoryPaths(categories)), [categories]);

  // 貼り付けた内容と下書きを端末に一時保存する（再読み込みされても続きから戻れるように）
  useEffect(() => {
    if (text === '' && drafts.length === 0) importDraftStorage.clear();
    else importDraftStorage.save({ text, drafts, warnings });
  }, [text, drafts, warnings]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      parse(t);
    } catch {
      setErrors(['クリップボードを読めませんでした。下の欄に貼り付けてください']);
    }
  };

  const parse = (input: string = text) => {
    const result = parseAiOutput(input, categories);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setWarnings(result.warnings);
    setSavedCount(0);
    setDrafts(result.receipts.map((r) => ({ ...r, paidBy: me.id })));
  };

  const updateDraft = (d: DraftReceipt) => setDrafts((list) => list.map((x) => (x.key === d.key ? d : x)));
  const removeDraft = (key: string) =>
    setDrafts((list) => {
      const next = list.filter((x) => x.key !== key);
      if (next.length === 0) {
        setText('');
        setWarnings([]);
      }
      return next;
    });

  const onSave = async (d: DraftReceipt) => {
    await saveReceipt(toSavePayload(d, categories));
    setSavedCount((n) => n + 1);
    removeDraft(d.key);
    bumpData();
  };

  const discardAll = () => {
    if (!window.confirm('読み込んだ内容と下書きを消しますか？')) return;
    setDrafts([]);
    setText('');
    setWarnings([]);
    setErrors([]);
  };

  return (
    <div className="page">
      <h1>レシートを読み込む</h1>

      <section className="card caution">
        <h2>使う前に</h2>
        <ul>
          <li>レシート写真は、使っているAIサービス（ChatGPT、Claudeなど）に送られます。このアプリには送られず、保存もされません。</li>
          <li>気になる場合は、各サービスの「会話を学習に使う」設定を確認してください。</li>
          <li>カード番号や会員番号が写っている部分は、隠してから撮影するとよいです。</li>
        </ul>
      </section>

      <section className="card">
        <h2>1. プロンプトをコピー</h2>
        <p className="muted">自分のAIアプリにプロンプトを貼り、レシートや請求書の写真（複数枚可）を添えて送ってください。</p>
        <button type="button" className="primary" onClick={copyPrompt}>
          プロンプトをコピー
        </button>
        {copyState === 'copied' && <p className="ok-text">コピーしました。</p>}
        {copyState === 'failed' && (
          <>
            <p className="warn">コピーできませんでした。下の文章を長押しして、すべて選択してコピーしてください。</p>
            <textarea readOnly value={prompt} rows={8} onFocus={(e) => e.currentTarget.select()} />
          </>
        )}
      </section>

      <section className="card">
        <h2>2. AIの返答を貼り付け</h2>
        <p className="muted">AIが返したJSON（```json で始まる部分）をコピーして、ここに貼り付けてください。</p>
        <button type="button" onClick={pasteFromClipboard}>
          クリップボードから読み込む
        </button>
        <textarea
          aria-label="AIの返答"
          placeholder="ここに貼り付け"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
        />
        <div className="actions">
          {(text || drafts.length > 0) && (
            <button type="button" onClick={discardAll}>
              消す
            </button>
          )}
          <button type="button" className="primary" onClick={() => parse()} disabled={!text.trim()}>
            読み取る
          </button>
        </div>
        {errors.length > 0 && (
          <ul className="errors" role="alert">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
      </section>

      {savedCount > 0 && drafts.length === 0 && (
        <section className="card">
          <p className="ok-text">{savedCount}件を保存しました。</p>
          <Link to="/">一覧を見る</Link>
        </section>
      )}

      {drafts.length > 0 && (
        <>
          <h2>3. 確認して保存（{drafts.length}件）</h2>
          {warnings.length > 0 && (
            <ul className="warn">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {drafts.map((d, i) => (
            <DraftEditor
              key={d.key}
              title={`${i + 1}件目`}
              draft={d}
              onChange={updateDraft}
              onSave={onSave}
              onCancel={() => window.confirm('この下書きを捨てますか？') && removeDraft(d.key)}
              cancelLabel="この下書きを捨てる"
              existing={existing}
            />
          ))}
        </>
      )}

      <p className="muted center">
        レシートが無い支出は <Link to="/new">手入力</Link> で登録できます。
      </p>
    </div>
  );
}
