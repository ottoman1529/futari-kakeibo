-- =====================================================================
-- 行レベルセキュリティのテスト：ログインしていない状態では、どのテーブルも読み書きできない
--   実行方法：supabase test db（docs/開発.md 参照）
--   すべてトランザクションの中で行い、最後に rollback する（データは残らない）
-- =====================================================================
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ---------------------------------------------------------------------
-- テスト用の架空データ（トランザクションの最後に rollback で消える）
--   A（太郎）と B（花子）が同じ世帯、C は世帯外。X は別の世帯の人。
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'taro@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'hanako@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'outsider@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'other-home@example.com');

insert into public.households (id, ratio_pct) values
  ('10000000-0000-0000-0000-000000000001', 60),
  ('10000000-0000-0000-0000-000000000002', 50);
insert into public.members (id, household_id, user_id, display_name) values
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '太郎'),
  ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '花子'),
  ('20000000-0000-0000-0000-00000000000d', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000d', '別世帯');
update public.households set
  ratio_member_id = '20000000-0000-0000-0000-00000000000a',
  representative_member_id = '20000000-0000-0000-0000-00000000000a',
  admin_member_id = '20000000-0000-0000-0000-00000000000a'
where id = '10000000-0000-0000-0000-000000000001';
insert into public.export_consents (household_id, member_id, allowed) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000a', false),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000b', false);

insert into public.category_groups (id, household_id, name, sort, is_system) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '食費', 1, false),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'その他', 2, true),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '食費', 1, false);
insert into public.categories (id, household_id, group_id, name, sort, is_system) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '食料品', 1, false),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '未分類', 2, true),
  ('40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003', '食料品', 1, false);

-- 定期支出の定義：D1 = A の個人で A が払う（B から見えない）、D2 = 共有で A が払う
insert into public.recurring_expenses (id, household_id, name, amount, category_id, scope, owner_member_id, paid_by, day, start_month) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Aの保険', 3000,
   '40000000-0000-0000-0000-000000000001', 'private', '20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 27, '2025-01-01'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '家賃', 80000,
   '40000000-0000-0000-0000-000000000001', 'shared', null, '20000000-0000-0000-0000-00000000000a', 31, '2025-01-01');

-- 支出：R1 共有 / R2 A の個人（A が払う。B から見えない）/ R3 立て替え（B の個人を A が払う）
--       R4 共有と A の個人が混在（B には共有の品目だけ見える）/ R9 別の世帯
insert into public.receipts (id, household_id, kind, store, date, paid_by, source) values
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'receipt', '共有スーパー', '2025-03-01', '20000000-0000-0000-0000-00000000000a', 'manual'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'receipt', 'Aの秘密の店', '2025-03-02', '20000000-0000-0000-0000-00000000000a', 'manual'),
  ('60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'receipt', '立替の店', '2025-03-03', '20000000-0000-0000-0000-00000000000a', 'manual'),
  ('60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 'receipt', '混在の店', '2025-03-04', '20000000-0000-0000-0000-00000000000a', 'manual'),
  ('60000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000002', 'receipt', '別世帯の店', '2025-03-05', '20000000-0000-0000-0000-00000000000d', 'manual');
insert into public.line_items (id, receipt_id, household_id, name, amount, category_id, scope, owner_member_id) values
  ('70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '共有の品', 1000, '40000000-0000-0000-0000-000000000001', 'shared', null),
  ('70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Aの秘密の品', 500, '40000000-0000-0000-0000-000000000001', 'private', '20000000-0000-0000-0000-00000000000a'),
  ('70000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Bの立替の品', 300, '40000000-0000-0000-0000-000000000001', 'private', '20000000-0000-0000-0000-00000000000b'),
  ('70000000-0000-0000-0000-000000000041', '60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '混在の共有品', 200, '40000000-0000-0000-0000-000000000001', 'shared', null),
  ('70000000-0000-0000-0000-000000000042', '60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '混在のA個人品', 700, '40000000-0000-0000-0000-000000000001', 'private', '20000000-0000-0000-0000-00000000000a'),
  ('70000000-0000-0000-0000-000000000009', '60000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000002', '別世帯の品', 999, '40000000-0000-0000-0000-000000000003', 'shared', null);

insert into public.settlements (household_id, month, ratio_member_id, ratio_pct, amount, from_member_id, to_member_id) values
  ('10000000-0000-0000-0000-000000000001', '2025-02-01', '20000000-0000-0000-0000-00000000000a', 60, 100,
   '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000a');
insert into public.export_logs (household_id, member_id) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000a');
-- ---------------------------------------------------------------------

-- ログインしていない状態（anon ロール）
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

-- 読み取り：どのテーブルも読めない（権限が無いので、0件どころか問い合わせ自体が拒否される）
select throws_ok('select count(*) from public.households', '42501', null, 'anon: households を読めない');
select throws_ok('select count(*) from public.members', '42501', null, 'anon: members を読めない');
select throws_ok('select count(*) from public.category_groups', '42501', null, 'anon: category_groups を読めない');
select throws_ok('select count(*) from public.categories', '42501', null, 'anon: categories を読めない');
select throws_ok('select count(*) from public.recurring_expenses', '42501', null, 'anon: recurring_expenses を読めない');
select throws_ok('select count(*) from public.receipts', '42501', null, 'anon: receipts を読めない');
select throws_ok('select count(*) from public.line_items', '42501', null, 'anon: line_items を読めない');
select throws_ok('select count(*) from public.settlements', '42501', null, 'anon: settlements を読めない');
select throws_ok('select count(*) from public.export_consents', '42501', null, 'anon: export_consents を読めない');
select throws_ok('select count(*) from public.export_logs', '42501', null, 'anon: export_logs を読めない');

-- 書き込み
select throws_ok($$insert into public.households (ratio_pct) values (50)$$, '42501', null, 'anon: households に書けない');
select throws_ok($$update public.households set ratio_pct = 10$$, '42501', null, 'anon: households を更新できない');
select throws_ok($$insert into public.category_groups (household_id, name) values ('10000000-0000-0000-0000-000000000001', 'x')$$, '42501', null, 'anon: category_groups に書けない');
select throws_ok($$insert into public.receipts (household_id, date, paid_by, source) values ('10000000-0000-0000-0000-000000000001', '2025-01-01', '20000000-0000-0000-0000-00000000000a', 'manual')$$, '42501', null, 'anon: receipts に書けない');
select throws_ok($$delete from public.line_items$$, '42501', null, 'anon: line_items を消せない');
select throws_ok($$insert into public.settlements (household_id, month, ratio_member_id, ratio_pct, amount) values ('10000000-0000-0000-0000-000000000001', '2025-01-01', '20000000-0000-0000-0000-00000000000a', 50, 0)$$, '42501', null, 'anon: settlements に書けない');
select throws_ok($$update public.export_consents set allowed = true$$, '42501', null, 'anon: export_consents を更新できない');
select throws_ok($$insert into public.export_logs (household_id, member_id) values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-00000000000a')$$, '42501', null, 'anon: export_logs に書けない');

-- 関数
select throws_ok($$select public.save_receipt('{"date":"2025-01-01","paid_by":"20000000-0000-0000-0000-00000000000a","items":[{"name":"x","amount":1,"category_id":"40000000-0000-0000-0000-000000000001"}]}')$$, '42501', null, 'anon: save_receipt を呼べない');
select throws_ok($$select public.delete_receipt('60000000-0000-0000-0000-000000000001')$$, '42501', null, 'anon: delete_receipt を呼べない');
select throws_ok($$select public.create_recurring_receipts('[]')$$, '42501', null, 'anon: create_recurring_receipts を呼べない');
select throws_ok($$select public.export_household(null)$$, '42501', null, 'anon: export_household を呼べない');
select throws_ok($$select public.can_see_receipt('60000000-0000-0000-0000-000000000001')$$, '42501', null, 'anon: 判定関数を呼べない');
select throws_ok($$select public.admin_register_household('a','a','b','b','a','a',50)$$, '42501', null, 'anon: 管理用の関数を呼べない');

reset role;
-- 何も変わっていないこと
select is((select ratio_pct from public.households where id = '10000000-0000-0000-0000-000000000001'), 60, 'anon の操作で比率は変わっていない');
select is((select count(*)::int from public.line_items), 6, 'anon の操作で品目は消えていない');

select * from finish();
rollback;
