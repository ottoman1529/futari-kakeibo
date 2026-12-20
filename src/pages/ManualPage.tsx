import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../lib/appContext';
import { editDraftStorage } from '../lib/draftStorage';
import { useExistingExpenses } from '../lib/useExistingExpenses';
import { emptyReceipt, toSavePayload, type DraftReceipt } from '../domain/draft';
import { todayTokyo } from '../domain/dates';
import { saveReceipt } from '../api/receipts';
import { DraftEditor } from '../components/DraftEditor';

/** レシートが無い支出を一から入力する */
export function ManualPage() {
  const { me, categories, bumpData } = useApp();
  const navigate = useNavigate();
  const initial = useMemo(
    () => editDraftStorage.load('new') ?? emptyReceipt({ date: todayTokyo(), paidBy: me.id, source: 'manual' }),
    [me.id],
  );
  const [draft, setDraft] = useState<DraftReceipt>(initial);
  const existing = useExistingExpenses([draft]);

  useEffect(() => editDraftStorage.save('new', draft), [draft]);

  const onSave = async (d: DraftReceipt) => {
    await saveReceipt(toSavePayload(d, categories));
    editDraftStorage.clear();
    bumpData();
    navigate('/');
  };

  return (
    <div className="page">
      <h1>手入力</h1>
      <DraftEditor
        draft={draft}
        onChange={setDraft}
        onSave={onSave}
        onCancel={() => {
          editDraftStorage.clear();
          navigate(-1);
        }}
        existing={existing}
      />
    </div>
  );
}
