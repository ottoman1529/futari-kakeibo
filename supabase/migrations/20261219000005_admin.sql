-- =====================================================================
-- 管理者用の関数（SupabaseのSQL Editorから実行する）
--   アプリ（authenticated）からは実行できないよう、実行権限を外す。
--   使い方は sql/register_household.sql と README を参照。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 初期の費目（OsidOriの費目に合わせる）
-- ---------------------------------------------------------------------
create function public.admin_seed_categories(p_household_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_groups jsonb := '[
    {"name": "食費",         "subs": ["食料品", "外食", "朝ご飯", "夜ご飯", "カフェ", "その他食費", "食費"]},
    {"name": "日用品",       "subs": ["日用品", "生活雑貨"]},
    {"name": "住宅",         "subs": ["家賃"]},
    {"name": "水道・光熱費", "subs": ["電気代", "ガス・灯油代", "水道代"]},
    {"name": "通信費",       "subs": ["インターネット"]},
    {"name": "健康・医療",   "subs": ["病院", "薬代"], "medical": true},
    {"name": "趣味・娯楽",   "subs": ["映画・動画", "レジャー・スポーツ", "イベント", "本"]},
    {"name": "交際費",       "subs": ["飲み会"]},
    {"name": "交通費",       "subs": ["タクシー"]},
    {"name": "保険",         "subs": ["保険"]},
    {"name": "特別な支出",   "subs": ["家具・家電", "結婚", "特別な支出"], "special": true},
    {"name": "その他",       "subs": ["雑費", "未分類"], "system": true}
  ]'::jsonb;
  v_group jsonb;
  v_group_id uuid;
  v_gi integer := 0;
  v_si integer;
  v_sub text;
begin
  for v_group in select value from jsonb_array_elements(v_groups) loop
    v_gi := v_gi + 1;
    insert into public.category_groups (household_id, name, sort, is_special, is_medical, is_system)
    values (
      p_household_id,
      v_group ->> 'name',
      v_gi * 10,
      coalesce((v_group ->> 'special')::boolean, false),
      coalesce((v_group ->> 'medical')::boolean, false),
      coalesce((v_group ->> 'system')::boolean, false)
    )
    returning id into v_group_id;

    v_si := 0;
    for v_sub in select value from jsonb_array_elements_text(v_group -> 'subs') loop
      v_si := v_si + 1;
      insert into public.categories (household_id, group_id, name, sort, is_system)
      values (
        p_household_id, v_group_id, v_sub, v_si * 10,
        -- 「その他/未分類」だけがシステム用
        (v_group ->> 'name') = 'その他' and v_sub = '未分類'
      );
    end loop;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- 世帯とメンバーの登録（2人がそれぞれ一度ログインした後に、1回だけ実行する）
-- ---------------------------------------------------------------------
create function public.admin_register_household(
  p_member1_email text,
  p_member1_name text,
  p_member2_email text,
  p_member2_name text,
  p_representative_email text,   -- 比率が同じときに端数を負担する代表者
  p_admin_email text,            -- Supabaseの管理者（設定画面に名前を明記する）
  p_member1_ratio integer default 50  -- 1人目の負担比率（%）。2人目は 100 - この値
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user1 uuid;
  v_user2 uuid;
  v_household uuid;
  v_member1 uuid;
  v_member2 uuid;
begin
  select u.id into v_user1 from auth.users u where lower(u.email) = lower(btrim(p_member1_email));
  if v_user1 is null then
    raise exception '% のユーザーが見つかりません。先にアプリでGoogleログインしてください', p_member1_email;
  end if;
  select u.id into v_user2 from auth.users u where lower(u.email) = lower(btrim(p_member2_email));
  if v_user2 is null then
    raise exception '% のユーザーが見つかりません。先にアプリでGoogleログインしてください', p_member2_email;
  end if;
  if v_user1 = v_user2 then
    raise exception '2人に同じメールアドレスが指定されています';
  end if;
  if exists (select 1 from public.households) then
    raise exception '世帯はすでに登録されています（このアプリは1世帯だけを扱います）';
  end if;
  if lower(btrim(p_representative_email)) not in (lower(btrim(p_member1_email)), lower(btrim(p_member2_email))) then
    raise exception '代表者は2人のどちらかのメールアドレスにしてください';
  end if;
  if lower(btrim(p_admin_email)) not in (lower(btrim(p_member1_email)), lower(btrim(p_member2_email))) then
    raise exception '管理者は2人のどちらかのメールアドレスにしてください';
  end if;
  if p_member1_ratio is null or p_member1_ratio < 0 or p_member1_ratio > 100 then
    raise exception '負担比率は0〜100の整数にしてください';
  end if;

  insert into public.households (ratio_pct) values (p_member1_ratio) returning id into v_household;

  insert into public.members (household_id, user_id, display_name)
  values (v_household, v_user1, btrim(p_member1_name)) returning id into v_member1;
  insert into public.members (household_id, user_id, display_name)
  values (v_household, v_user2, btrim(p_member2_name)) returning id into v_member2;

  update public.households set
    ratio_member_id = v_member1,
    representative_member_id = case
      when lower(btrim(p_representative_email)) = lower(btrim(p_member1_email)) then v_member1 else v_member2 end,
    admin_member_id = case
      when lower(btrim(p_admin_email)) = lower(btrim(p_member1_email)) then v_member1 else v_member2 end
  where id = v_household;

  insert into public.export_consents (household_id, member_id, allowed)
  values (v_household, v_member1, false), (v_household, v_member2, false);

  perform public.admin_seed_categories(v_household);

  return v_household;
end;
$$;

revoke execute on function public.admin_seed_categories(uuid) from public, anon, authenticated;
revoke execute on function public.admin_register_household(text, text, text, text, text, text, integer)
  from public, anon, authenticated;
