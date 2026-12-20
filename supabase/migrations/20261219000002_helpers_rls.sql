-- =====================================================================
-- 共通関数と行レベルセキュリティ
--
-- 見える範囲のルール（3.6）
--   ・共有の品目は世帯の2人とも見られる
--   ・個人の品目で、持ち主＝支払った人 のものは持ち主だけが見られる
--   ・個人の品目で、持ち主≠支払った人（立て替え）のものは2人とも見られる
--   ・レシートは、その品目を1件以上見られる人だけが見られる
--
-- security definer の関数は search_path を空に固定し、すべて完全修飾名で書く。
-- テーブルの所有者（postgres）として動くため、関数の中では行レベルセキュリティを通らない。
-- そのため、関数の中で必ず auth.uid() を使って呼び出した人を確かめる。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 呼び出した人のメンバーID（世帯外・未ログインなら null）
-- ---------------------------------------------------------------------
create function public.my_member_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id from public.members m where m.user_id = auth.uid()
$$;

-- 呼び出した人の世帯ID（世帯外・未ログインなら null）
create function public.my_household_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.household_id from public.members m where m.user_id = auth.uid()
$$;

-- ログイン済みで、かつ指定した世帯のメンバーか
create function public.is_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.members m
       where m.household_id = p_household_id and m.user_id = auth.uid()
     )
$$;

-- 品目の見える範囲の判定（支払った人を引数で受け取る純粋な判定）
create function public.item_visible_to_me(p_scope text, p_owner uuid, p_paid_by uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select p_scope = 'shared'
      or p_owner = public.my_member_id()
      or p_owner is distinct from p_paid_by
$$;

-- レシートを見られるか：自分の世帯のレシートで、見える品目が1件以上ある
create function public.can_see_receipt(p_receipt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.receipts r
    join public.line_items li on li.receipt_id = r.id
    where r.id = p_receipt_id
      and public.is_member(r.household_id)
      and public.item_visible_to_me(li.scope, li.owner_member_id, r.paid_by)
  )
$$;

-- 品目を付けてよいレシートか：
--   自分の世帯のもので、見えているか、まだ品目が1件も無い（作成中）もの。
--   見えない相手のレシートに品目を足して、店名や日付をのぞけないようにする。
create function public.can_attach_to_receipt(p_receipt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.receipts r
    where r.id = p_receipt_id
      and public.is_member(r.household_id)
      and (
        public.can_see_receipt(r.id)
        or not exists (select 1 from public.line_items li where li.receipt_id = r.id)
      )
  )
$$;

-- 関数の実行権限：public と anon から外し、authenticated にだけ付ける
revoke execute on function public.my_member_id() from public, anon;
revoke execute on function public.my_household_id() from public, anon;
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.item_visible_to_me(text, uuid, uuid) from public, anon;
revoke execute on function public.can_see_receipt(uuid) from public, anon;
revoke execute on function public.can_attach_to_receipt(uuid) from public, anon;
grant execute on function public.my_member_id() to authenticated;
grant execute on function public.my_household_id() to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.item_visible_to_me(text, uuid, uuid) to authenticated;
grant execute on function public.can_see_receipt(uuid) to authenticated;
grant execute on function public.can_attach_to_receipt(uuid) to authenticated;

-- =====================================================================
-- 権限（GRANT）：anon には何も許可しない。authenticated には必要な操作だけ
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.households to authenticated;
grant update (ratio_pct) on public.households to authenticated;  -- 負担比率だけ変更できる

grant select on public.members to authenticated;

grant select, delete on public.category_groups to authenticated;
grant insert (household_id, name, sort, hidden, is_special, is_medical) on public.category_groups to authenticated;
grant update (name, sort, hidden, is_special, is_medical) on public.category_groups to authenticated;

grant select, delete on public.categories to authenticated;
grant insert (household_id, group_id, name, sort, hidden) on public.categories to authenticated;
grant update (name, sort, hidden) on public.categories to authenticated;

grant select, delete on public.recurring_expenses to authenticated;
grant insert (household_id, name, amount, category_id, scope, owner_member_id, paid_by, day, start_month, end_month)
  on public.recurring_expenses to authenticated;
grant update (name, amount, category_id, scope, owner_member_id, paid_by, day, start_month, end_month)
  on public.recurring_expenses to authenticated;

-- receipts の削除はクライアントに許可しない（delete_receipt 関数で行う）
grant select on public.receipts to authenticated;
grant insert (id, household_id, kind, store, date, period_from, period_to, paid_by, source, recurring_id, target_month)
  on public.receipts to authenticated;
grant update (kind, store, date, period_from, period_to, paid_by, deleted_at) on public.receipts to authenticated;

grant select, delete on public.line_items to authenticated;
grant insert (id, receipt_id, household_id, name, quantity, amount, category_id, scope, owner_member_id,
              patient_member_id, patient_name, provider_name, sort)
  on public.line_items to authenticated;
grant update (name, quantity, amount, category_id, scope, owner_member_id,
              patient_member_id, patient_name, provider_name, sort)
  on public.line_items to authenticated;

grant select, delete on public.settlements to authenticated;
grant insert (household_id, month, ratio_member_id, ratio_pct, amount, from_member_id, to_member_id, is_adjustment)
  on public.settlements to authenticated;

grant select on public.export_consents to authenticated;
grant insert (household_id, member_id, allowed) on public.export_consents to authenticated;
grant update (allowed) on public.export_consents to authenticated;

-- export_logs はクライアントから一切触れない（書き出し関数の中だけで書き込む）

-- =====================================================================
-- 行レベルセキュリティ：すべてのテーブルで有効にする
-- =====================================================================
alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.category_groups enable row level security;
alter table public.categories enable row level security;
alter table public.recurring_expenses enable row level security;
alter table public.receipts enable row level security;
alter table public.line_items enable row level security;
alter table public.settlements enable row level security;
alter table public.export_consents enable row level security;
alter table public.export_logs enable row level security;

-- ---- households ----
create policy households_select on public.households
  for select to authenticated using (public.is_member(id));
create policy households_update on public.households
  for update to authenticated using (public.is_member(id)) with check (public.is_member(id));

-- ---- members ----
create policy members_select on public.members
  for select to authenticated using (public.is_member(household_id));

-- ---- category_groups ----
create policy category_groups_select on public.category_groups
  for select to authenticated using (public.is_member(household_id));
create policy category_groups_insert on public.category_groups
  for insert to authenticated with check (public.is_member(household_id));
create policy category_groups_update on public.category_groups
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy category_groups_delete on public.category_groups
  for delete to authenticated using (public.is_member(household_id));

-- ---- categories ----
create policy categories_select on public.categories
  for select to authenticated using (public.is_member(household_id));
create policy categories_insert on public.categories
  for insert to authenticated with check (public.is_member(household_id));
create policy categories_update on public.categories
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));
create policy categories_delete on public.categories
  for delete to authenticated using (public.is_member(household_id));

-- ---- recurring_expenses（品目と同じ見える範囲のルール）----
create policy recurring_select on public.recurring_expenses
  for select to authenticated
  using (public.is_member(household_id) and public.item_visible_to_me(scope, owner_member_id, paid_by));
create policy recurring_insert on public.recurring_expenses
  for insert to authenticated
  with check (public.is_member(household_id));
create policy recurring_update on public.recurring_expenses
  for update to authenticated
  using (public.is_member(household_id) and public.item_visible_to_me(scope, owner_member_id, paid_by))
  with check (public.is_member(household_id));
create policy recurring_delete on public.recurring_expenses
  for delete to authenticated
  using (public.is_member(household_id) and public.item_visible_to_me(scope, owner_member_id, paid_by));

-- ---- receipts ----
create policy receipts_select on public.receipts
  for select to authenticated
  using (public.is_member(household_id) and public.can_see_receipt(id));
create policy receipts_insert on public.receipts
  for insert to authenticated
  with check (
    public.is_member(household_id)
    -- 定期支出のIDを付けられるのは、自分に見える定義だけ
    and (recurring_id is null or exists (
      select 1 from public.recurring_expenses re where re.id = recurring_id
    ))
  );
create policy receipts_update on public.receipts
  for update to authenticated
  using (public.is_member(household_id) and public.can_see_receipt(id))
  with check (public.is_member(household_id));
-- DELETE のポリシーは作らない（= クライアントからは削除できない）

-- ---- line_items ----
create policy line_items_select on public.line_items
  for select to authenticated
  using (
    public.is_member(household_id)
    and (
      scope = 'shared'
      or owner_member_id = public.my_member_id()
      -- 立て替え：支払った人が持ち主と違う。レシートは行レベルセキュリティを通して参照する
      or exists (
        select 1 from public.receipts r
        where r.id = receipt_id and r.paid_by is distinct from owner_member_id
      )
    )
  );
create policy line_items_insert on public.line_items
  for insert to authenticated
  with check (public.is_member(household_id) and public.can_attach_to_receipt(receipt_id));
create policy line_items_update on public.line_items
  for update to authenticated
  using (
    public.is_member(household_id)
    and (
      scope = 'shared'
      or owner_member_id = public.my_member_id()
      or exists (
        select 1 from public.receipts r
        where r.id = receipt_id and r.paid_by is distinct from owner_member_id
      )
    )
  )
  with check (public.is_member(household_id));
create policy line_items_delete on public.line_items
  for delete to authenticated
  using (
    public.is_member(household_id)
    and (
      scope = 'shared'
      or owner_member_id = public.my_member_id()
      or exists (
        select 1 from public.receipts r
        where r.id = receipt_id and r.paid_by is distinct from owner_member_id
      )
    )
  );

-- ---- settlements ----
create policy settlements_select on public.settlements
  for select to authenticated using (public.is_member(household_id));
create policy settlements_insert on public.settlements
  for insert to authenticated with check (public.is_member(household_id));
create policy settlements_delete on public.settlements
  for delete to authenticated using (public.is_member(household_id));

-- ---- export_consents（自分の分しか変えられない）----
create policy export_consents_select on public.export_consents
  for select to authenticated using (public.is_member(household_id));
create policy export_consents_insert on public.export_consents
  for insert to authenticated
  with check (
    public.is_member(household_id)
    and exists (select 1 from public.members m where m.id = member_id and m.user_id = auth.uid())
  );
create policy export_consents_update on public.export_consents
  for update to authenticated
  using (exists (select 1 from public.members m where m.id = member_id and m.user_id = auth.uid()))
  with check (
    public.is_member(household_id)
    and exists (select 1 from public.members m where m.id = member_id and m.user_id = auth.uid())
  );

-- ---- export_logs：ポリシーなし（= クライアントからは読み書きできない）----

-- =====================================================================
-- これから作るテーブル・関数にも、anon へ自動で権限が付かないようにする
-- （Supabaseの既定では anon / authenticated に権限が付くため）
-- 新しいテーブルを足すときは、必ず行レベルセキュリティを有効にすること。
-- =====================================================================
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;
