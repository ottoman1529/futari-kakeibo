import { useEffect, useState } from 'react';
import { loadExistingExpenses } from '../api/receipts';
import type { DraftReceipt, ExistingExpense } from '../domain/draft';
import { isValidDate, monthOf } from '../domain/dates';
import { useApp } from './appContext';

/** 下書きの日付の月について、二重登録の判定に使う「自分に見える支出」を読む */
export function useExistingExpenses(drafts: DraftReceipt[]): ExistingExpense[] {
  const { dataVersion } = useApp();
  const months = [...new Set(drafts.map((d) => d.date).filter((d): d is string => !!d && isValidDate(d)).map(monthOf))].sort();
  const key = months.join(',');
  const [existing, setExisting] = useState<ExistingExpense[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!key) {
      setExisting([]);
      return;
    }
    loadExistingExpenses(key.split(','))
      .then((rows) => !cancelled && setExisting(rows))
      .catch(() => !cancelled && setExisting([]));
    return () => {
      cancelled = true;
    };
  }, [key, dataVersion]);
  return existing;
}
