-- =====================================================================
-- これから作る関数の既定の実行権限
--   実行方法：supabase test db（docs/開発.md 参照）
--
-- マイグレーションを流したロールで新しい関数を作り、REVOKE を書かなくても
-- PUBLIC と anon が実行できないことを確かめる（最後に rollback するので関数は残らない）。
-- =====================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

create function public.zz_default_privileges_probe() returns int language sql as 'select 1';

select is_empty(
  $$ select p.privilege_type
       from pg_proc f
       cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) p
      where f.oid = 'public.zz_default_privileges_probe()'::regprocedure
        and p.grantee = 0 $$,
  '新しく作った関数に PUBLIC の実行権限が付かない'
);

select ok(
  not has_function_privilege('anon', 'public.zz_default_privileges_probe()', 'execute'),
  '新しく作った関数を anon は実行できない'
);

select ok(
  has_function_privilege('authenticated', 'public.zz_default_privileges_probe()', 'execute'),
  '新しく作った関数を authenticated は実行できる（Supabase のスキーマ単位の既定はそのまま）'
);

select * from finish();
rollback;
