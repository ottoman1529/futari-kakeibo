-- =====================================================================
-- Supabaseが作る public.rls_auto_enable() の実行権限を外す
--
-- プロジェクト作成時に「Enable RLS on new tables automatically」をオンにすると、
-- Supabaseが public.rls_auto_enable()（SECURITY DEFINER）を作る。
-- 既定では anon / authenticated から /rest/v1/rpc/rls_auto_enable で呼べてしまい、
-- Security Advisor で警告が出るため、APIからは呼べないようにする。
-- （本番では 2026-12-20 に SQL Editor で同じ revoke を実行済み。再実行しても問題ない）
--
-- この関数はリポジトリのマイグレーションでは作っていないため、
-- ローカルやテスト用のデータベースなど、関数が無い環境では何もしない。
-- 新しいテーブルに自動でRLSを付ける働き（イベントトリガー）には影響しない想定。
-- =====================================================================

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;
