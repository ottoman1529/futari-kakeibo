import { STORAGE_KEYS } from './storageKeys';
import { todayTokyo } from '../domain/dates';

/** 最後に書き出した日を端末に記録する */
export function markExported(): void {
  localStorage.setItem(STORAGE_KEYS.lastExport, todayTokyo());
}

/** 30日以上書き出していなければ true（一度も書き出していない場合も true） */
export function exportOverdue(now: Date = new Date()): boolean {
  const last = localStorage.getItem(STORAGE_KEYS.lastExport);
  if (!last) return true;
  const days = (Date.parse(todayTokyo(now)) - Date.parse(last)) / 86_400_000;
  return days >= 30;
}

export function lastExportDate(): string | null {
  return localStorage.getItem(STORAGE_KEYS.lastExport);
}
