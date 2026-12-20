// 下書きの一時保存（iPhoneではAIアプリとの行き来で再読み込みされることがあるため）
// 保存したら消す。ログアウト時にも消す。

import type { DraftReceipt } from '../domain/draft';
import { STORAGE_KEYS } from './storageKeys';

export interface ImportDraftState {
  text: string;
  drafts: DraftReceipt[];
  warnings: string[];
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 容量オーバーなどで保存できなくても、画面の操作は続けられるようにする
  }
}

export const importDraftStorage = {
  load: () => read<ImportDraftState>(STORAGE_KEYS.importDraft),
  save: (s: ImportDraftState) => write(STORAGE_KEYS.importDraft, s),
  clear: () => localStorage.removeItem(STORAGE_KEYS.importDraft),
};

/** 手入力・編集の下書き（どの支出の編集か＝id を一緒に持つ。新規は 'new'） */
export interface EditDraftState {
  target: string;
  draft: DraftReceipt;
}

export const editDraftStorage = {
  load: (target: string) => {
    const s = read<EditDraftState>(STORAGE_KEYS.editDraft);
    return s && s.target === target ? s.draft : null;
  },
  save: (target: string, draft: DraftReceipt) => write(STORAGE_KEYS.editDraft, { target, draft }),
  clear: () => localStorage.removeItem(STORAGE_KEYS.editDraft),
};
