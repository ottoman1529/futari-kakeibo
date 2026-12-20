-- =====================================================================
-- スキーマ全体の不変条件（テーブルや関数を足したときの付け忘れを検出する）
--   実行方法：supabase test db（docs/開発.md 参照）
--
-- CLAUDE.md や docs/アーキテクチャ.md のチェックリストに書いていた決まりのうち、
-- 機械で確かめられるものをここに集めている。新しいテーブル・関数を足すと自動で対象になる。
--   1. public のすべてのテーブルで行レベルセキュリティが有効
--   2. anon は public のテーブル・シーケンス・関数に何の権限も持たない
--   3. public の security definer の関数は search_path を固定している
--   4. 管理用の関数（admin_*）とトリガー関数（tg_*）は authenticated から実行できない
--   5. authenticated が持つ書き込み権限は、ポリシーのあるテーブルだけ（GRANT とポリシーの付け忘れの組み合わせを検出）
-- =====================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

-- 1. RLS が無効なテーブル
select is_empty(
  $$ select c.relname::text
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'public のすべてのテーブルで行レベルセキュリティが有効'
);

-- 2. anon の権限（テーブル・シーケンス・関数）
select is_empty(
  $$ select c.relname::text || ':' || p.privilege_type
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) p
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S')
        and p.grantee = 'anon'::regrole $$,
  'anon は public のテーブル・ビュー・シーケンスに権限を持たない'
);

select is_empty(
  $$ select p.oid::regprocedure::text
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') $$,
  'anon は public のどの関数も実行できない'
);

-- 3. security definer で search_path が固定されていない関数
select is_empty(
  $$ select p.oid::regprocedure::text
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%') $$,
  'public の security definer の関数はすべて search_path を固定している'
);

-- 4. authenticated から実行できてはいけない関数
select is_empty(
  $$ select p.oid::regprocedure::text
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and (p.proname like 'admin\_%' or p.proname like 'tg\_%')
        and has_function_privilege('authenticated', p.oid, 'execute') $$,
  '管理用（admin_*）とトリガー（tg_*）の関数は authenticated から実行できない'
);

-- 5. 書き込み権限があるのに、その操作のポリシーが無いテーブル
--    （RLS が有効でポリシーが無い操作は常に0件になるので、GRANT かポリシーの付け忘れの疑いがある）
select is_empty(
  $$ select c.relname::text || ':' || g.op
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join lateral (values ('INSERT'), ('UPDATE'), ('DELETE')) g(op)
      where n.nspname = 'public' and c.relkind = 'r'
        and (has_table_privilege('authenticated', c.oid, g.op)
             or (g.op in ('INSERT', 'UPDATE') and has_any_column_privilege('authenticated', c.oid, g.op)))
        and not exists (
          select 1 from pg_policy pol
           where pol.polrelid = c.oid
             and pol.polcmd in ('*', case g.op when 'INSERT' then 'a' when 'UPDATE' then 'w' else 'd' end)
        ) $$,
  'authenticated に書き込み権限があるテーブルには、その操作のポリシーがある'
);

select * from finish();
rollback;
