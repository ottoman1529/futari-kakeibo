-- =====================================================================
-- 夫婦共有家計簿：テーブル定義
--   金額はすべて円の整数。極端な値（±1億円超）はCHECK制約で拒否する。
--   文字列には長さの上限を付ける。
--   同じ世帯のデータどうしだけを結べるよう、(household_id, id) の複合外部キーを使う。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 世帯
-- ---------------------------------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  -- 負担比率：ratio_member_id のメンバーが ratio_pct %、もう1人が 100 - ratio_pct %
  ratio_member_id uuid,
  ratio_pct integer not null default 50 check (ratio_pct between 0 and 100),
  -- 比率が同じときに端数を負担する代表者
  representative_member_id uuid,
  -- Supabaseの管理者（設定画面で名前を明記するため）
  admin_member_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- メンバー（1ユーザーは1世帯だけ）
-- ---------------------------------------------------------------------
create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 30),
  created_at timestamptz not null default now(),
  unique (household_id, id)
);

alter table public.households
  add constraint households_ratio_member_fk
    foreign key (id, ratio_member_id) references public.members (household_id, id),
  add constraint households_representative_fk
    foreign key (id, representative_member_id) references public.members (household_id, id),
  add constraint households_admin_fk
    foreign key (id, admin_member_id) references public.members (household_id, id);

-- ---------------------------------------------------------------------
-- 費目：大カテゴリー
-- ---------------------------------------------------------------------
create table public.category_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30 and position('/' in name) = 0),
  sort integer not null default 0,
  hidden boolean not null default false,
  is_special boolean not null default false,  -- 「特別な支出」の印
  is_medical boolean not null default false,  -- 「医療費」の印（医療の記録欄を出す）
  is_system boolean not null default false,   -- システム用（「その他」）
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, name),
  unique (household_id, id)
);

-- ---------------------------------------------------------------------
-- 費目：小カテゴリー（明細にはこちらを付ける）
-- ---------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  group_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 30 and position('/' in name) = 0),
  sort integer not null default 0,
  hidden boolean not null default false,
  is_system boolean not null default false,   -- システム用（「その他/未分類」）
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, name),
  unique (household_id, id),
  foreign key (household_id, group_id) references public.category_groups (household_id, id) on delete restrict,
  foreign key (household_id) references public.households (id) on delete cascade
);

-- ---------------------------------------------------------------------
-- 定期支出の定義
-- ---------------------------------------------------------------------
create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  amount integer not null check (amount between -100000000 and 100000000),
  category_id uuid not null,
  scope text not null check (scope in ('shared', 'private')),
  owner_member_id uuid,
  paid_by uuid not null,
  day integer not null check (day between 1 and 31),
  start_month date not null check (extract(day from start_month) = 1),
  end_month date check (end_month is null or extract(day from end_month) = 1),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, id),
  check ((scope = 'shared') = (owner_member_id is null)),
  check (end_month is null or end_month >= start_month),
  foreign key (household_id, category_id) references public.categories (household_id, id) on delete restrict,
  foreign key (household_id, owner_member_id) references public.members (household_id, id),
  foreign key (household_id, paid_by) references public.members (household_id, id),
  foreign key (household_id, created_by) references public.members (household_id, id)
);

-- ---------------------------------------------------------------------
-- 支出（レシート・請求書）。合計欄は持たない（隠れた品目の金額が逆算できてしまうため）
-- ---------------------------------------------------------------------
create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null default 'receipt' check (kind in ('receipt', 'bill')),
  store text check (char_length(store) <= 200),
  date date not null,
  period_from date,
  period_to date,
  paid_by uuid not null,
  created_by uuid,
  source text not null check (source in ('ai', 'manual', 'recurring')),
  recurring_id uuid,
  target_month date check (target_month is null or extract(day from target_month) = 1),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, id),
  -- 同じ定期支出の同じ月は1件だけ（論理削除した行も残るので作り直されない）
  constraint receipts_recurring_month_key unique (recurring_id, target_month),
  check (period_from is null or period_to is null or period_from <= period_to),
  check ((source = 'recurring') = (target_month is not null)),
  check (recurring_id is null or source = 'recurring'),
  check (deleted_at is null or source = 'recurring'),
  foreign key (household_id, paid_by) references public.members (household_id, id),
  foreign key (household_id, created_by) references public.members (household_id, id),
  -- 定義を消しても明細は残す（recurring_id だけ null にする）
  foreign key (household_id, recurring_id) references public.recurring_expenses (household_id, id)
    on delete set null (recurring_id)
);

create index receipts_household_date_idx on public.receipts (household_id, date);

-- ---------------------------------------------------------------------
-- 品目
-- ---------------------------------------------------------------------
create table public.line_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null,
  household_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  quantity numeric(10, 3) check (quantity is null or (quantity > 0 and quantity <= 100000)),
  amount integer not null check (amount between -100000000 and 100000000),
  category_id uuid not null,
  scope text not null default 'shared' check (scope in ('shared', 'private')),
  owner_member_id uuid,
  -- 医療の記録（医療費控除のため。任意）
  patient_member_id uuid,
  patient_name text check (char_length(patient_name) <= 50),
  provider_name text check (char_length(provider_name) <= 200),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((scope = 'shared') = (owner_member_id is null)),
  check (patient_member_id is null or patient_name is null),
  foreign key (household_id, receipt_id) references public.receipts (household_id, id) on delete cascade,
  foreign key (household_id, category_id) references public.categories (household_id, id) on delete restrict,
  foreign key (household_id, owner_member_id) references public.members (household_id, id),
  foreign key (household_id, patient_member_id) references public.members (household_id, id)
);

create index line_items_receipt_idx on public.line_items (receipt_id);
create index line_items_category_idx on public.line_items (household_id, category_id);

-- ---------------------------------------------------------------------
-- 精算の記録（支出ではない。支出の合計には含めない）
-- ---------------------------------------------------------------------
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  -- そのとき使った比率（ratio_member_id が ratio_pct %）
  ratio_member_id uuid not null,
  ratio_pct integer not null check (ratio_pct between 0 and 100),
  amount integer not null check (amount between 0 and 100000000),
  from_member_id uuid,
  to_member_id uuid,
  is_adjustment boolean not null default false,  -- 追加（差額）の精算か
  check ((amount = 0) or (from_member_id is not null and to_member_id is not null and from_member_id <> to_member_id)),
  foreign key (household_id, recorded_by) references public.members (household_id, id),
  foreign key (household_id, ratio_member_id) references public.members (household_id, id),
  foreign key (household_id, from_member_id) references public.members (household_id, id),
  foreign key (household_id, to_member_id) references public.members (household_id, id)
);

create index settlements_household_month_idx on public.settlements (household_id, month);

-- ---------------------------------------------------------------------
-- 世帯まとめての書き出しの許可（メンバーごと）
-- ---------------------------------------------------------------------
create table public.export_consents (
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null,
  allowed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (household_id, member_id),
  foreign key (household_id, member_id) references public.members (household_id, id) on delete cascade
);

-- ---------------------------------------------------------------------
-- 世帯まとめての書き出しの記録（クライアントからは読み書きできない）
-- ---------------------------------------------------------------------
create table public.export_logs (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null,
  exported_at timestamptz not null default now(),
  foreign key (household_id, member_id) references public.members (household_id, id) on delete cascade
);
