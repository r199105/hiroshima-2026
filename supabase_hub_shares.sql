-- ============================================================================
-- 好康庫（優惠券 ＋ 比價庫 ＋ 實用庫）多人即時共享權限升級 SQL (v18)
--
-- 使用方式：
-- 1. 登入 Supabase Dashboard → 開啟你的專案 → 左側「SQL Editor」
-- 2. 點「New query」→ 全選貼上本檔案內容 → 點「Run」執行一次即可！
-- 3. 回到旅遊手冊 App → 首頁「🏷️ 好康庫」→ 點「👥 共享權限」即可管理共編 Email。
--
-- 安全說明：
-- - 僅針對「全站好康庫」（trip_id IS NULL 且 category 為 '優惠券'、'比價庫' 或 '實用庫'）生效，
--   不影響你原本的旅程、記帳、電子憑證或口袋地點隱私權限。
-- - 支援細部權限控管：角色（editor 可共編 / viewer 僅檢視）與範圍（all 全部 / prices 僅比價庫 / coupons 僅優惠券 / tools 僅實用庫）。
-- ============================================================================

-- 1. 建立好康庫共享權限表
create table if not exists public.travel_hub_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_email text not null default '',
  shared_email text not null,
  role text not null default 'editor' check (role in ('editor', 'viewer')),
  scope text not null default 'all' check (scope in ('all', 'prices', 'coupons', 'tools')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 若舊表已存在則更新 scope 檢查條件以包含 tools（實用庫）
alter table public.travel_hub_shares drop constraint if exists travel_hub_shares_scope_check;
alter table public.travel_hub_shares add constraint travel_hub_shares_scope_check
  check (scope in ('all', 'prices', 'coupons', 'tools'));

-- 以 owner_id + lower(shared_email) 確保不重複授權同一對象
create unique index if not exists idx_travel_hub_shares_owner_email_uniq
  on public.travel_hub_shares (owner_id, lower(shared_email));

create index if not exists idx_travel_hub_shares_shared_email
  on public.travel_hub_shares (lower(shared_email));

alter table public.travel_hub_shares enable row level security;

-- 2. 取得目前登入使用者的小寫 Email
create or replace function public.current_user_email()
returns text
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

-- 3. 檢查目前登入者是否被授權存取某位擁有者的好康庫資料
create or replace function public.can_access_hub_place(
  p_owner_id uuid,
  p_category text,
  p_need_write boolean default false
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.travel_hub_shares s
    where s.owner_id = p_owner_id
      and lower(s.shared_email) = public.current_user_email()
      and (not p_need_write or s.role = 'editor')
      and (
        s.scope = 'all'
        or (s.scope = 'prices' and p_category = '比價庫')
        or (s.scope = 'coupons' and p_category = '優惠券')
        or (s.scope = 'tools' and p_category = '實用庫')
      )
  );
$$;

-- 4. travel_hub_shares 的 RLS 權限規則
drop policy if exists "hub_shares_owner_all" on public.travel_hub_shares;
create policy "hub_shares_owner_all"
  on public.travel_hub_shares
  for all
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "hub_shares_invitee_select" on public.travel_hub_shares;
create policy "hub_shares_invitee_select"
  on public.travel_hub_shares
  for select
  to authenticated
  using (lower(shared_email) = public.current_user_email());

-- 5. 擴充 public.places 的 RLS 規則，讓被授權者可即時讀寫共享的好康庫資料
-- （PostgreSQL 的 permissive policy 以 OR 合併，完全保留你原有的旅程與個人權限規則）
drop policy if exists "places_hub_shared_select" on public.places;
create policy "places_hub_shared_select"
  on public.places
  for select
  to authenticated
  using (
    trip_id is null
    and category in ('優惠券', '比價庫', '實用庫')
    and public.can_access_hub_place(owner_id, category, false)
  );

drop policy if exists "places_hub_shared_insert" on public.places;
create policy "places_hub_shared_insert"
  on public.places
  for insert
  to authenticated
  with check (
    trip_id is null
    and category in ('優惠券', '比價庫', '實用庫')
    and public.can_access_hub_place(owner_id, category, true)
  );

drop policy if exists "places_hub_shared_update" on public.places;
create policy "places_hub_shared_update"
  on public.places
  for update
  to authenticated
  using (
    trip_id is null
    and category in ('優惠券', '比價庫', '實用庫')
    and public.can_access_hub_place(owner_id, category, true)
  )
  with check (
    trip_id is null
    and category in ('優惠券', '比價庫', '實用庫')
    and public.can_access_hub_place(owner_id, category, true)
  );

drop policy if exists "places_hub_shared_delete" on public.places;
create policy "places_hub_shared_delete"
  on public.places
  for delete
  to authenticated
  using (
    trip_id is null
    and category in ('優惠券', '比價庫', '實用庫')
    and public.can_access_hub_place(owner_id, category, true)
  );

-- 6. 開啟 Realtime 即時同步（若已在 publication 中則略過）
do $$
begin
  alter publication supabase_realtime add table public.travel_hub_shares;
exception when duplicate_object then null;
end $$;
