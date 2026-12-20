-- =====================================================================
-- 世帯とメンバーの登録（管理者が SupabaseのSQL Editor で1回だけ実行する）
--
-- 手順
--   1. 2人がそれぞれアプリを開き、Googleで一度ログインする（「世帯への登録待ちです」と出ればOK）
--   2. 下の値を書き換える
--        ・2人のGoogleアカウントのメールアドレスと表示名
--        ・代表者：負担比率が同じ（50:50など）ときに、端数（1円）を負担する人
--        ・管理者：Supabaseの管理画面を使える人（設定画面に「〇〇は相手の個人の明細も見られます」と表示される）
--        ・1人目の負担比率（%）。2人目は 100 − この値（あとから設定画面で変えられる）
--   3. SQL Editor に貼り付けて「Run」を押す
--   4. 2人ともアプリを再読み込みすると、使えるようになる
--   5. 最後に、Supabaseの設定で新規登録をオフにする（docs/構築手順.md の手順11）
--
-- 何度も実行しないこと（2回目は「世帯はすでに登録されています」というエラーで止まる）。
-- このファイルは雛形です。実際のメールアドレスを書き込んだ版をコミットしないでください。
-- =====================================================================

select public.admin_register_household(
  p_member1_email        => 'person1@example.com',  -- 1人目のGoogleアカウント
  p_member1_name         => '太郎',                 -- 1人目の表示名
  p_member2_email        => 'person2@example.com',  -- 2人目のGoogleアカウント
  p_member2_name         => '花子',                 -- 2人目の表示名
  p_representative_email => 'person1@example.com',  -- 代表者（比率が同じときに端数を負担する人）
  p_admin_email          => 'person1@example.com',  -- Supabaseの管理者
  p_member1_ratio        => 50                      -- 1人目の負担比率（%）
);

-- 登録できたかの確認
select m.display_name, u.email,
       (h.ratio_member_id = m.id) as 比率の基準,
       (h.representative_member_id = m.id) as 代表者,
       (h.admin_member_id = m.id) as 管理者,
       h.ratio_pct
from public.members m
join auth.users u on u.id = m.user_id
join public.households h on h.id = m.household_id;
