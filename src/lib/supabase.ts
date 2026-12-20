import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** 環境変数が設定されているか（未設定なら画面に案内を出す） */
export const supabaseConfigured = Boolean(url && anonKey);

/**
 * Supabaseのクライアント。
 * 公開用のキー（anon）だけを使う。秘密キー（service_role）はアプリに含めない。
 * ログインはPKCE方式（Googleから戻ったときに ?code=... を受け取り、セッションに交換する）。
 */
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
