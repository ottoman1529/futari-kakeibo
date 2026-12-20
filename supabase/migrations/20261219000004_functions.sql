-- =====================================================================
-- アプリから呼ぶPostgresの関数
--   save_receipt / delete_receipt / create_recurring_receipts は security invoker
--   （呼び出した人の権限で動き、行レベルセキュリティがそのまま効く）。
--   export_household だけは security definer（世帯の全データを返すため）。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 支出（レシート・請求書）と品目を1トランザクションで保存する
--   p_receipt = {
--     id?: uuid（無ければ新規作成）, kind, store, date, period_from, period_to,
--     paid_by, source（新規のときだけ: 'ai' | 'manual'）,
--     items: [{ id?, name, quantity, amount, category_id, scope, owner_member_id,
--               patient_member_id, patient_name, provider_name }]
--   }
--   2人が同時に編集した場合は、後から保存した方が採用される。
--   品目の削除は、自分に見える品目だけが対象になる（相手の隠れた品目は残る）。
-- ---------------------------------------------------------------------
create function public.save_receipt(p_receipt jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
  v_hh uuid := public.my_household_id();
  v_id uuid;
  v_item jsonb;
  v_item_id uuid;
  v_keep uuid[] := '{}';
  v_sort integer := 0;
  v_source text;
  v_scope text;
begin
  if v_me is null then
    raise exception '世帯に登録されていません' using errcode = '42501';
  end if;
  if jsonb_typeof(p_receipt -> 'items') is distinct from 'array'
     or jsonb_array_length(p_receipt -> 'items') = 0 then
    raise exception '品目が1件もありません' using errcode = '22023';
  end if;
  if jsonb_array_length(p_receipt -> 'items') > 300 then
    raise exception '品目が多すぎます（300件まで）' using errcode = '22023';
  end if;
  if nullif(p_receipt ->> 'date', '') is null then
    raise exception '日付を入力してください' using errcode = '22023';
  end if;
  if nullif(p_receipt ->> 'paid_by', '') is null then
    raise exception '支払った人を選んでください' using errcode = '22023';
  end if;

  v_id := nullif(p_receipt ->> 'id', '')::uuid;

  if v_id is null then
    v_id := gen_random_uuid();
    v_source := coalesce(nullif(p_receipt ->> 'source', ''), 'manual');
    if v_source not in ('ai', 'manual') then
      raise exception '入力元が正しくありません' using errcode = '22023';
    end if;
    -- 作った直後のレシートは品目が無く自分にも見えないため、RETURNING は使わない
    insert into public.receipts (id, household_id, kind, store, date, period_from, period_to, paid_by, source)
    values (
      v_id, v_hh,
      coalesce(nullif(p_receipt ->> 'kind', ''), 'receipt'),
      nullif(btrim(p_receipt ->> 'store'), ''),
      (p_receipt ->> 'date')::date,
      nullif(p_receipt ->> 'period_from', '')::date,
      nullif(p_receipt ->> 'period_to', '')::date,
      (p_receipt ->> 'paid_by')::uuid,
      v_source
    );
  else
    update public.receipts set
      kind = coalesce(nullif(p_receipt ->> 'kind', ''), 'receipt'),
      store = nullif(btrim(p_receipt ->> 'store'), ''),
      date = (p_receipt ->> 'date')::date,
      period_from = nullif(p_receipt ->> 'period_from', '')::date,
      period_to = nullif(p_receipt ->> 'period_to', '')::date,
      paid_by = (p_receipt ->> 'paid_by')::uuid
    where id = v_id and deleted_at is null;
    if not found then
      raise exception '明細が見つからないか、編集する権限がありません' using errcode = '42501';
    end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_receipt -> 'items') loop
    if nullif(v_item ->> 'category_id', '') is null then
      raise exception '品目「%」の費目を選んでください', coalesce(v_item ->> 'name', '') using errcode = '22023';
    end if;
    v_scope := coalesce(nullif(v_item ->> 'scope', ''), 'shared');
    v_item_id := nullif(v_item ->> 'id', '')::uuid;

    if v_item_id is not null then
      update public.line_items set
        name = btrim(v_item ->> 'name'),
        quantity = nullif(v_item ->> 'quantity', '')::numeric,
        amount = (v_item ->> 'amount')::integer,
        category_id = (v_item ->> 'category_id')::uuid,
        scope = v_scope,
        owner_member_id = case when v_scope = 'private' then nullif(v_item ->> 'owner_member_id', '')::uuid end,
        patient_member_id = nullif(v_item ->> 'patient_member_id', '')::uuid,
        patient_name = nullif(btrim(v_item ->> 'patient_name'), ''),
        provider_name = nullif(btrim(v_item ->> 'provider_name'), ''),
        sort = v_sort
      where id = v_item_id and receipt_id = v_id;
      if not found then
        -- 相手が先に消していた場合などは、新しい品目として追加する（後から保存した方を採用）
        v_item_id := null;
      end if;
    end if;

    if v_item_id is null then
      v_item_id := gen_random_uuid();
      insert into public.line_items (
        id, receipt_id, household_id, name, quantity, amount, category_id, scope, owner_member_id,
        patient_member_id, patient_name, provider_name, sort
      ) values (
        v_item_id, v_id, v_hh,
        btrim(v_item ->> 'name'),
        nullif(v_item ->> 'quantity', '')::numeric,
        (v_item ->> 'amount')::integer,
        (v_item ->> 'category_id')::uuid,
        v_scope,
        case when v_scope = 'private' then nullif(v_item ->> 'owner_member_id', '')::uuid end,
        nullif(v_item ->> 'patient_member_id', '')::uuid,
        nullif(btrim(v_item ->> 'patient_name'), ''),
        nullif(btrim(v_item ->> 'provider_name'), ''),
        v_sort
      );
    end if;

    v_keep := v_keep || v_item_id;
    v_sort := v_sort + 1;
  end loop;

  -- 一覧から外された品目を削除する（行レベルセキュリティにより、自分に見える品目だけが対象）
  delete from public.line_items where receipt_id = v_id and not (id = any (v_keep));

  -- 見える範囲のチェック（確定時のトリガー）をここで実行し、エラーを関数の中で返す
  set constraints all immediate;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 品目が1件も無くなったレシートを消す（delete_receipt から呼ぶ）
--   呼び出した人の世帯のもので、品目が残っていない場合だけ消す。何も返さない。
-- ---------------------------------------------------------------------
create function public.delete_receipt_if_empty(p_receipt_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.receipts r
  where r.id = p_receipt_id
    and public.is_member(r.household_id)
    and r.source <> 'recurring'
    and not exists (select 1 from public.line_items li where li.receipt_id = r.id)
$$;

-- ---------------------------------------------------------------------
-- 支出の削除
--   定期支出で作った明細：論理削除（行を残し、同じ月が作り直されないようにする）
--   それ以外：自分に見える品目を消し、品目が無くなればレシートも消す。
--             相手の隠れた品目が残っている場合は、レシートは相手の分として残る。
-- ---------------------------------------------------------------------
create function public.delete_receipt(p_receipt_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_source text;
begin
  if public.my_member_id() is null then
    raise exception '世帯に登録されていません' using errcode = '42501';
  end if;
  select r.source into v_source from public.receipts r where r.id = p_receipt_id;
  if not found then
    raise exception '明細が見つからないか、削除する権限がありません' using errcode = '42501';
  end if;
  if v_source = 'recurring' then
    update public.receipts set deleted_at = now() where id = p_receipt_id and deleted_at is null;
  else
    delete from public.line_items where receipt_id = p_receipt_id;
    perform public.delete_receipt_if_empty(p_receipt_id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 定期支出から、指定した月の明細を作る
--   p_items = [{ recurring_id, month: 'YYYY-MM-01' }]（どの月を作るかはアプリ側の純粋関数で決める）
--   定義はその時点の内容で読み込み、明細として確定させる。
--   (recurring_id, target_month) の一意制約と on conflict do nothing により、
--   2人が同時にアプリを開いても二重に作られない。論理削除した月も作り直されない。
--   戻り値：作った件数
-- ---------------------------------------------------------------------
create function public.create_recurring_receipts(p_items jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item jsonb;
  v_def public.recurring_expenses;
  v_month date;
  v_date date;
  v_rid uuid;
  v_n integer;
  v_created integer := 0;
  v_this_month date := date_trunc('month', (now() at time zone 'Asia/Tokyo'))::date;
begin
  if public.my_member_id() is null then
    raise exception '世帯に登録されていません' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception '引数が正しくありません' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 2000 then
    raise exception '一度に作れる件数を超えています' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    -- 行レベルセキュリティにより、自分に見える定義だけが読める
    select * into v_def from public.recurring_expenses
    where id = nullif(v_item ->> 'recurring_id', '')::uuid;
    if not found then
      continue;
    end if;

    v_month := date_trunc('month', (v_item ->> 'month')::date)::date;
    if v_month < v_def.start_month
       or (v_def.end_month is not null and v_month > v_def.end_month)
       or v_month > v_this_month then
      continue;
    end if;

    -- 計上日：その月に無い日は月末に寄せる
    v_date := least(v_month + (v_def.day - 1), (v_month + interval '1 month' - interval '1 day')::date);

    v_rid := gen_random_uuid();
    insert into public.receipts (id, household_id, kind, store, date, paid_by, source, recurring_id, target_month)
    values (v_rid, v_def.household_id, 'receipt', v_def.name, v_date, v_def.paid_by, 'recurring', v_def.id, v_month)
    -- 競合の対象（列）を書くと、まだ品目の無い新しい行に SELECT のポリシーがかかって失敗するため、
    -- 対象を書かない形にする。新しいIDは毎回作るので、競合するのは (recurring_id, target_month) だけ。
    on conflict do nothing;
    get diagnostics v_n = row_count;

    if v_n = 1 then
      insert into public.line_items (receipt_id, household_id, name, quantity, amount, category_id, scope, owner_member_id, sort)
      values (v_rid, v_def.household_id, v_def.name, 1, v_def.amount, v_def.category_id, v_def.scope, v_def.owner_member_id, 0);
      v_created := v_created + 1;
    end if;
  end loop;

  set constraints all immediate;
  return v_created;
end;
$$;

-- ---------------------------------------------------------------------
-- 世帯まとめての書き出し（security definer）
--   呼び出した人が世帯のメンバーで、かつ世帯の全員が許可している場合だけ、
--   相手の個人の明細を含む世帯の全データを返す。書き出した記録を1行残す。
--   p_year が null なら全期間。
--   形式は「自分の分」の書き出し（アプリ側で作る）と同じ kakeibo-backup/v1。
-- ---------------------------------------------------------------------
create function public.export_household(p_year integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
  v_hh uuid := public.my_household_id();
  v_members integer;
  v_allowed integer;
  v_result jsonb;
begin
  if auth.uid() is null or v_me is null then
    raise exception '世帯に登録されていません' using errcode = '42501';
  end if;
  if p_year is not null and (p_year < 2000 or p_year > 2100) then
    raise exception '年が正しくありません' using errcode = '22023';
  end if;

  select count(*) into v_members from public.members m where m.household_id = v_hh;
  select count(*) into v_allowed
  from public.export_consents c
  join public.members m on m.id = c.member_id and m.household_id = c.household_id
  where c.household_id = v_hh and c.allowed;
  if v_members < 1 or v_allowed <> v_members then
    raise exception '世帯まとめての書き出しは、2人とも許可している場合だけ使えます' using errcode = '42501';
  end if;

  insert into public.export_logs (household_id, member_id) values (v_hh, v_me);

  select jsonb_build_object(
    'schema', 'kakeibo-backup/v1',
    'exported_at', now(),
    'scope', 'household',
    'year', p_year,
    'household', (
      select to_jsonb(h) - 'created_at' - 'updated_at' from public.households h where h.id = v_hh
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name) order by m.created_at, m.id)
      from public.members m where m.household_id = v_hh
    ), '[]'::jsonb),
    'category_groups', coalesce((
      select jsonb_agg(to_jsonb(g) - 'household_id' order by g.sort, g.name)
      from public.category_groups g where g.household_id = v_hh
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(to_jsonb(c) - 'household_id' order by c.sort, c.name)
      from public.categories c where c.household_id = v_hh
    ), '[]'::jsonb),
    'recurring_expenses', coalesce((
      select jsonb_agg(to_jsonb(re) - 'household_id' order by re.created_at, re.id)
      from public.recurring_expenses re where re.household_id = v_hh
    ), '[]'::jsonb),
    'receipts', coalesce((
      select jsonb_agg(
        (to_jsonb(r) - 'household_id') || jsonb_build_object('items', coalesce((
          select jsonb_agg(to_jsonb(li) - 'household_id' - 'receipt_id' order by li.sort, li.id)
          from public.line_items li where li.receipt_id = r.id
        ), '[]'::jsonb))
        order by r.date, r.created_at, r.id)
      from public.receipts r
      where r.household_id = v_hh
        and (p_year is null or extract(year from r.date) = p_year)
    ), '[]'::jsonb),
    'settlements', coalesce((
      select jsonb_agg(to_jsonb(s) - 'household_id' order by s.month, s.recorded_at)
      from public.settlements s
      where s.household_id = v_hh
        and (p_year is null or extract(year from s.month) = p_year)
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- 実行権限：public と anon から外し、authenticated にだけ付ける
revoke execute on function public.save_receipt(jsonb) from public, anon;
revoke execute on function public.delete_receipt_if_empty(uuid) from public, anon;
revoke execute on function public.delete_receipt(uuid) from public, anon;
revoke execute on function public.create_recurring_receipts(jsonb) from public, anon;
revoke execute on function public.export_household(integer) from public, anon;
grant execute on function public.save_receipt(jsonb) to authenticated;
grant execute on function public.delete_receipt_if_empty(uuid) to authenticated;
grant execute on function public.delete_receipt(uuid) to authenticated;
grant execute on function public.create_recurring_receipts(jsonb) to authenticated;
grant execute on function public.export_household(integer) to authenticated;
