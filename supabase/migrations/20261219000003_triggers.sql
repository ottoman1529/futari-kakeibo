-- =====================================================================
-- トリガー
--   ・更新日時の自動設定
--   ・登録者の自動設定
--   ・変えてはいけない列（世帯・レシート・定期支出のIDなど）の保護
--   ・見える範囲を壊す書き換えの禁止（3.6）
--       1) 支払った人を変えられるのは、今の支払った人だけ
--       2) 個人品目の持ち主を変えられるのは、今の持ち主だけ
--       3) 相手が持ち主かつ相手が支払った人の個人品目は、自分では作れない
--          （支払った人の変更によってそうなる場合も含む）
--   ・システム用の費目の保護
--
-- auth.uid() が null のとき（SQL Editor から管理者が実行したとき）は、
-- 見える範囲のチェックを行わない。anon にはテーブルの権限が無いので、ここを通ることはない。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 更新日時
-- ---------------------------------------------------------------------
create function public.tg_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger households_updated_at before update on public.households
  for each row execute function public.tg_set_updated_at();
create trigger category_groups_updated_at before update on public.category_groups
  for each row execute function public.tg_set_updated_at();
create trigger categories_updated_at before update on public.categories
  for each row execute function public.tg_set_updated_at();
create trigger recurring_updated_at before update on public.recurring_expenses
  for each row execute function public.tg_set_updated_at();
create trigger receipts_updated_at before update on public.receipts
  for each row execute function public.tg_set_updated_at();
create trigger line_items_updated_at before update on public.line_items
  for each row execute function public.tg_set_updated_at();
create trigger export_consents_updated_at before update on public.export_consents
  for each row execute function public.tg_set_updated_at();

-- ---------------------------------------------------------------------
-- 登録者・記録者を呼び出した人に固定する
-- ---------------------------------------------------------------------
create function public.tg_set_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_table_name = 'settlements' then
      new.recorded_by := public.my_member_id();
    else
      new.created_by := public.my_member_id();
    end if;
  end if;
  return new;
end;
$$;

create trigger receipts_set_creator before insert on public.receipts
  for each row execute function public.tg_set_creator();
create trigger recurring_set_creator before insert on public.recurring_expenses
  for each row execute function public.tg_set_creator();
create trigger settlements_set_creator before insert on public.settlements
  for each row execute function public.tg_set_creator();

-- ---------------------------------------------------------------------
-- receipts：変えてはいけない列と、支払った人の変更ルール
-- ---------------------------------------------------------------------
create function public.tg_receipts_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
begin
  if auth.uid() is null then
    return new;
  end if;

  if new.household_id is distinct from old.household_id
     or new.created_by is distinct from old.created_by
     or new.source is distinct from old.source
     or new.target_month is distinct from old.target_month then
    raise exception '変更できない項目が含まれています' using errcode = '42501';
  end if;
  -- 定期支出のIDは、定義が削除されたとき（外部キーの on delete set null）だけ null になってよい
  if new.recurring_id is distinct from old.recurring_id
     and not (new.recurring_id is null
              and not exists (select 1 from public.recurring_expenses re where re.id = old.recurring_id)) then
    raise exception '変更できない項目が含まれています' using errcode = '42501';
  end if;

  -- 1) 支払った人を変えられるのは、今の支払った人だけ
  if new.paid_by is distinct from old.paid_by and old.paid_by is distinct from v_me then
    raise exception '支払った人を変えられるのは、今の支払った人だけです' using errcode = '42501';
  end if;

  -- 論理削除を取り消すことはできない（同じ月が二重にならないよう、行は残したままにする）
  if old.deleted_at is not null and new.deleted_at is null then
    raise exception '削除した明細は元に戻せません' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger receipts_guard before update on public.receipts
  for each row execute function public.tg_receipts_guard();

-- 3) 支払った人の変更で「相手が持ち主かつ相手が支払った人」の品目ができないこと。
--    品目の入れ替えと同じトランザクションで行われることがあるため、確定時（commit時）に確かめる。
create function public.tg_receipts_payer_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
begin
  if auth.uid() is null then
    return null;
  end if;
  if exists (
    select 1 from public.receipts r
    join public.line_items li on li.receipt_id = r.id
    where r.id = new.id
      and li.scope = 'private'
      and li.owner_member_id = r.paid_by
      and li.owner_member_id is distinct from v_me
  ) then
    raise exception '相手の個人の品目を、相手が支払った扱いにすることはできません' using errcode = '42501';
  end if;
  return null;
end;
$$;

create constraint trigger receipts_payer_check
  after update of paid_by on public.receipts
  deferrable initially deferred
  for each row
  when (old.paid_by is distinct from new.paid_by)
  execute function public.tg_receipts_payer_check();

-- ---------------------------------------------------------------------
-- line_items：変えてはいけない列と、持ち主の変更ルール
-- ---------------------------------------------------------------------
create function public.tg_line_items_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id
       or new.receipt_id is distinct from old.receipt_id then
      raise exception '変更できない項目が含まれています' using errcode = '42501';
    end if;
    -- 2) 個人品目の持ち主を変えられるのは、今の持ち主だけ（共有への変更も含む）
    if old.scope = 'private'
       and new.owner_member_id is distinct from old.owner_member_id
       and old.owner_member_id is distinct from v_me then
      raise exception '個人の品目の持ち主を変えられるのは、今の持ち主だけです' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

create trigger line_items_guard before insert or update on public.line_items
  for each row execute function public.tg_line_items_guard();

-- 3) 確定時に、自分が書いた品目が「相手が持ち主かつ相手が支払った人」になっていないこと
create function public.tg_line_items_visibility_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
  v_paid_by uuid;
begin
  if auth.uid() is null then
    return null;
  end if;
  -- 確定時には行が消えている（同じトランザクションで削除された）こともある
  select r.paid_by into v_paid_by
  from public.line_items li join public.receipts r on r.id = li.receipt_id
  where li.id = new.id and li.scope = 'private';
  if not found then
    return null;
  end if;
  if exists (
    select 1 from public.line_items li
    where li.id = new.id
      and li.owner_member_id = v_paid_by
      and li.owner_member_id is distinct from v_me
  ) then
    raise exception '相手が支払った相手の個人の品目は、自分では登録できません' using errcode = '42501';
  end if;
  return null;
end;
$$;

create constraint trigger line_items_visibility_check
  after insert or update on public.line_items
  deferrable initially deferred
  for each row
  execute function public.tg_line_items_visibility_check();

-- ---------------------------------------------------------------------
-- recurring_expenses：同じルール（定義が持ち主と支払った人を持つ）
-- ---------------------------------------------------------------------
create function public.tg_recurring_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.my_member_id();
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id
       or new.created_by is distinct from old.created_by then
      raise exception '変更できない項目が含まれています' using errcode = '42501';
    end if;
    if new.paid_by is distinct from old.paid_by and old.paid_by is distinct from v_me then
      raise exception '支払った人を変えられるのは、今の支払った人だけです' using errcode = '42501';
    end if;
    if old.scope = 'private'
       and new.owner_member_id is distinct from old.owner_member_id
       and old.owner_member_id is distinct from v_me then
      raise exception '個人の定期支出の持ち主を変えられるのは、今の持ち主だけです' using errcode = '42501';
    end if;
  end if;

  if new.scope = 'private'
     and new.owner_member_id = new.paid_by
     and new.owner_member_id is distinct from v_me then
    raise exception '相手が支払う相手の個人の定期支出は、自分では登録できません' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger recurring_guard before insert or update on public.recurring_expenses
  for each row execute function public.tg_recurring_guard();

-- ---------------------------------------------------------------------
-- 費目：システム用の費目の保護
-- ---------------------------------------------------------------------
create function public.tg_category_groups_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.is_system then
      raise exception 'システム用の費目は削除できません' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.household_id is distinct from old.household_id then
      raise exception '変更できない項目が含まれています' using errcode = '42501';
    end if;
    if old.is_system and (new.name is distinct from old.name or new.hidden) then
      raise exception 'システム用の費目は名前の変更や非表示ができません' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger category_groups_guard before update or delete on public.category_groups
  for each row execute function public.tg_category_groups_guard();

create function public.tg_categories_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.is_system then
      raise exception 'システム用の費目は削除できません' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.household_id is distinct from old.household_id
     or new.group_id is distinct from old.group_id then
    raise exception '変更できない項目が含まれています' using errcode = '42501';
  end if;
  if old.is_system and (new.name is distinct from old.name or new.hidden) then
    raise exception 'システム用の費目は名前の変更や非表示ができません' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger categories_guard before update or delete on public.categories
  for each row execute function public.tg_categories_guard();

-- ---------------------------------------------------------------------
-- 書き出しの許可：世帯・メンバーは変えられない
-- ---------------------------------------------------------------------
create function public.tg_export_consents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.household_id is distinct from old.household_id
     or new.member_id is distinct from old.member_id then
    raise exception '変更できない項目が含まれています' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger export_consents_guard before update on public.export_consents
  for each row execute function public.tg_export_consents_guard();

-- トリガー関数はクライアントから直接呼べないようにする
revoke execute on function public.tg_set_updated_at() from public, anon, authenticated;
revoke execute on function public.tg_set_creator() from public, anon, authenticated;
revoke execute on function public.tg_receipts_guard() from public, anon, authenticated;
revoke execute on function public.tg_receipts_payer_check() from public, anon, authenticated;
revoke execute on function public.tg_line_items_guard() from public, anon, authenticated;
revoke execute on function public.tg_line_items_visibility_check() from public, anon, authenticated;
revoke execute on function public.tg_recurring_guard() from public, anon, authenticated;
revoke execute on function public.tg_category_groups_guard() from public, anon, authenticated;
revoke execute on function public.tg_categories_guard() from public, anon, authenticated;
revoke execute on function public.tg_export_consents_guard() from public, anon, authenticated;
