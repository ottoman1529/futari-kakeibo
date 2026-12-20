/** 端末（localStorage）に保存するキー。ログアウト時に消すものをここで一元管理する */
export const STORAGE_KEYS = {
  /** 読み込み中の下書き（AIの出力の貼り付け内容と、確認中の明細） */
  importDraft: 'kakeibo:import-draft',
  /** 手入力・編集中の下書き */
  editDraft: 'kakeibo:edit-draft',
  /** 最後に書き出した日（30日以上たったら促す） */
  lastExport: 'kakeibo:last-export',
} as const;

/** ログアウト時に消すキー（Supabaseのセッションは signOut で消える） */
export const KEYS_CLEARED_ON_LOGOUT = [STORAGE_KEYS.importDraft, STORAGE_KEYS.editDraft];
