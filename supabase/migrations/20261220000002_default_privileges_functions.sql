-- =====================================================================
-- これから作る関数に、PUBLIC（= anon を含む全ロール）の実行権限が自動で付かないようにする
--
-- …0002_helpers_rls.sql の
--   alter default privileges in schema public revoke execute on functions from public, anon;
-- は、PUBLIC については効いていなかった。PostgreSQL の「関数は PUBLIC が実行できる」という既定は
-- スキーマに依らない全体の既定で、IN SCHEMA を付けた取り消しはスキーマ単位の既定にしか効かないため。
-- 全体の既定は IN SCHEMA を付けずに取り消す。FOR ROLE を省くと、このマイグレーションを流すロール
-- （Supabase では postgres）が今後作る関数が対象になる。
--
-- 既にある関数は、それぞれ個別に revoke 済みなので変わらない。
-- authenticated に付く実行権限（Supabase がスキーマ単位で付けている既定）はそのまま残す。
-- 付け忘れは supabase/tests/00_invariants.test.sql と 05_default_privileges.test.sql が検出する。
-- =====================================================================

alter default privileges revoke execute on functions from public;
