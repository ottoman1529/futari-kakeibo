-- =====================================================================
-- 行レベルセキュリティのテスト：保存・削除・定期支出・費目・精算の関数とルール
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

-- テスト中に作ったIDを覚えておく一時テーブル
create temporary table t_ids (k text primary key, v uuid) on commit drop;
grant all on t_ids to authenticated;

-- 保存・削除・定期支出の関数

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- ---- save_receipt：新規作成 ----
insert into t_ids values ('new', public.save_receipt($${
  "kind": "receipt", "store": "テスト商店", "date": "2025-04-10",
  "paid_by": "20000000-0000-0000-0000-00000000000a", "source": "ai",
  "items": [
    {"name": "牛乳", "amount": 238, "quantity": 1, "category_id": "40000000-0000-0000-0000-000000000001", "scope": "shared"},
    {"name": "本", "amount": 1500, "category_id": "40000000-0000-0000-0000-000000000002", "scope": "private", "owner_member_id": "20000000-0000-0000-0000-00000000000a"}
  ]
}$$::jsonb));
select is((select count(*)::int from public.line_items where receipt_id = (select v from t_ids where k = 'new')), 2, '新規保存で品目が2件できる');
select is((select source from public.receipts where id = (select v from t_ids where k = 'new')), 'ai', '入力元が記録される');
select is((select created_by::text from public.receipts where id = (select v from t_ids where k = 'new')), '20000000-0000-0000-0000-00000000000a', '登録者は呼び出した人');

-- B からは共有の品目だけが見える
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*)::int from public.line_items where receipt_id = (select v from t_ids where k = 'new')), 1, 'B には共有の品目だけ見える');

-- B が共有品目を編集し、品目を1つ足す（後から保存した方が採用される）
select lives_ok(format($$select public.save_receipt('{
  "id": "%s", "kind": "receipt", "store": "テスト商店（B修正）", "date": "2025-04-11",
  "paid_by": "20000000-0000-0000-0000-00000000000a",
  "items": [
    {"id": "%s", "name": "牛乳", "amount": 250, "category_id": "40000000-0000-0000-0000-000000000001", "scope": "shared"},
    {"name": "パン", "amount": 180, "category_id": "40000000-0000-0000-0000-000000000001", "scope": "shared"}
  ]}'::jsonb)$$,
  (select v from t_ids where k = 'new'),
  (select id from public.line_items where receipt_id = (select v from t_ids where k = 'new') and name = '牛乳')
), 'B が共有の品目を編集できる');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select results_eq(
  format('select name, amount from public.line_items where receipt_id = %L order by sort, name', (select v from t_ids where k = 'new')),
  $$values ('牛乳'::text, 250), ('パン'::text, 180), ('本'::text, 1500)$$,
  'B の編集後も、B に見えなかった A の個人品目は残っている'
);
select is((select store from public.receipts where id = (select v from t_ids where k = 'new')), 'テスト商店（B修正）', '店名は後から保存した内容になる');

select throws_ok($$select public.save_receipt('{"date":"2025-04-10","paid_by":"20000000-0000-0000-0000-00000000000a","items":[]}')$$, '22023', '品目が1件もありません', '品目が無いと保存できない');
select throws_ok($$select public.save_receipt('{"paid_by":"20000000-0000-0000-0000-00000000000a","items":[{"name":"x","amount":1,"category_id":"40000000-0000-0000-0000-000000000001"}]}')$$, '22023', '日付を入力してください', '日付が無いと保存できない');
select throws_ok($$select public.save_receipt('{"date":"2025-04-10","paid_by":"20000000-0000-0000-0000-00000000000a","items":[{"name":"x","amount":1}]}')$$, '22023', null, '費目が無いと保存できない');
select throws_ok($$select public.save_receipt('{"date":"2025-04-10","paid_by":"20000000-0000-0000-0000-00000000000a","items":[{"name":"x","amount":200000000,"category_id":"40000000-0000-0000-0000-000000000001"}]}')$$, '23514', null, '±1億円を超える金額は保存できない');

-- ---- 定期支出：作る月・月末の扱い・二重作成の防止・論理削除 ----
select is(public.create_recurring_receipts($$[
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-01-01"},
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-02-01"},
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-03-01"},
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2099-01-01"},
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2024-12-01"}
]$$::jsonb), 3, '開始月から今月までの3か月分だけ作られる（未来の月と開始前の月は作らない）');
select is((select date from public.receipts where recurring_id = '50000000-0000-0000-0000-000000000002' and target_month = '2025-02-01'), '2025-02-28'::date, '31日指定は2月では月末に寄せる');
select is((select date from public.receipts where recurring_id = '50000000-0000-0000-0000-000000000002' and target_month = '2025-01-01'), '2025-01-31'::date, '31日指定は1月では31日');

-- 同じ月をもう一度作っても増えない（B が同時に開いた場合を想定）
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is(public.create_recurring_receipts($$[
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-01-01"},
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-02-01"}
]$$::jsonb), 0, 'すでにある月は作り直さない');
-- B からは A の個人の定期支出は作れない（定義が見えない）
select is(public.create_recurring_receipts($$[{"recurring_id": "50000000-0000-0000-0000-000000000001", "month": "2025-01-01"}]$$::jsonb), 0, '見えない定義からは作れない');

-- 1か月分を論理削除すると、作り直されない
select lives_ok(format('select public.delete_receipt(%L)', (select id from public.receipts where recurring_id = '50000000-0000-0000-0000-000000000002' and target_month = '2025-02-01')), '定期の明細を削除できる');
select ok((select deleted_at is not null from public.receipts where recurring_id = '50000000-0000-0000-0000-000000000002' and target_month = '2025-02-01'), '定期の明細は論理削除になる');
select is(public.create_recurring_receipts($$[{"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-02-01"}]$$::jsonb), 0, '論理削除した月は作り直さない');
select throws_ok(
  format($$update public.receipts set deleted_at = null where id = %L$$, (select id from public.receipts where recurring_id = '50000000-0000-0000-0000-000000000002' and target_month = '2025-02-01')),
  '42501', null, '論理削除は取り消せない');

-- 定義の金額を変えても、作成済みの月は変わらない
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}';
update public.recurring_expenses set amount = 85000, end_month = '2025-04-01' where id = '50000000-0000-0000-0000-000000000002';
select is((select li.amount from public.line_items li join public.receipts r on r.id = li.receipt_id where r.recurring_id = '50000000-0000-0000-0000-000000000002' and r.target_month = '2025-01-01'), 80000, '作成済みの月の金額は変わらない');
select is(public.create_recurring_receipts($$[
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-04-01"},
  {"recurring_id": "50000000-0000-0000-0000-000000000002", "month": "2025-05-01"}
]$$::jsonb), 1, '終了月より後は作らない');
select is((select li.amount from public.line_items li join public.receipts r on r.id = li.receipt_id where r.recurring_id = '50000000-0000-0000-0000-000000000002' and r.target_month = '2025-04-01'), 85000, 'これから作る月には新しい金額が使われる');

-- A は自分の個人の定期支出を作れる
select is(public.create_recurring_receipts($$[{"recurring_id": "50000000-0000-0000-0000-000000000001", "month": "2025-01-01"}]$$::jsonb), 1, '自分の個人の定期支出は作れる');

-- 定義を削除しても作成済みの明細は残る
delete from public.recurring_expenses where id = '50000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.receipts where store = '家賃'), 4, '定義を削除しても明細は残る');

-- ---- 費目のルール ----
select throws_ok($$update public.categories set name = '名前変更' where id = '40000000-0000-0000-0000-000000000002'$$, '42501', null, 'システム用の費目は名前を変えられない');
select throws_ok($$update public.categories set hidden = true where id = '40000000-0000-0000-0000-000000000002'$$, '42501', null, 'システム用の費目は非表示にできない');
select throws_ok($$delete from public.categories where id = '40000000-0000-0000-0000-000000000002'$$, '42501', null, 'システム用の費目は削除できない');
select throws_ok($$delete from public.categories where id = '40000000-0000-0000-0000-000000000001'$$, '23503', null, '使われている費目は削除できない');
select throws_ok($$insert into public.categories (household_id, group_id, name) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '肉/魚')$$, '23514', null, '費目名に「/」は使えない');
select lives_ok($$insert into public.categories (household_id, group_id, name) values ('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '食費')$$, '大と小が同じ名前の費目を作れる');
select lives_ok($$update public.categories set hidden = true where id = '40000000-0000-0000-0000-000000000001'$$, '使われている費目も非表示にはできる');

-- ---- 比率の変更 ----
select lives_ok($$update public.households set ratio_pct = 55$$, '負担比率は変えられる');
select throws_ok($$update public.households set ratio_pct = 101$$, '23514', null, '負担比率は0〜100');

-- ---- 精算の記録 ----
select lives_ok($$insert into public.settlements (household_id, month, ratio_member_id, ratio_pct, amount, from_member_id, to_member_id) values ('10000000-0000-0000-0000-000000000001', '2025-03-01', '20000000-0000-0000-0000-00000000000a', 60, 1234, '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000a')$$, '精算を記録できる');
select is((select recorded_by::text from public.settlements where month = '2025-03-01'), '20000000-0000-0000-0000-00000000000a', '記録した人は呼び出した人');

select * from finish();
rollback;
