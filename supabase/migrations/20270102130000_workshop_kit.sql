-- Zcash Builders — Workshop kit
--
-- The materials a host needs to run a regional hackathon after their workshop.
-- Admins who edit lessons add files and links. A host can open the published ones
-- once a regional workshop they lead has ended.
-- Covered by supabase/tests/workshop-kit.test.sql.
--
-- Run after 20270102120000_join_workshops.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Who can edit and open the kit ─────────────────────────────────────────
create or replace function public.can_edit_kit()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() and public.has_capability('edit_lessons');
$$;

revoke all on function public.can_edit_kit() from public, anon;
grant execute on function public.can_edit_kit() to authenticated;

-- Checked from the workshop's last day each time, in its own time zone.
create or replace function public.has_kit_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cohorts
    where region_lead_id = auth.uid() and kind = 'regional'
      and public.workshop_end(end_date, timezone) <= now()
  );
$$;

revoke all on function public.has_kit_access() from public, anon;
grant execute on function public.has_kit_access() to authenticated;

-- ── 2. The materials ─────────────────────────────────────────────────────────
create table if not exists public.kit_items (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 3 and 120),
  description  text check (char_length(description) <= 500),
  link_url     text check (link_url ~* '^https://'),
  file_path    text unique,   -- in the private bucket below
  file_name    text,
  published    boolean not null default false,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint kit_items_file_or_link check (num_nonnulls(link_url, file_path) = 1 and (file_path is null) = (file_name is null))
);

alter table public.kit_items enable row level security;
revoke all on public.kit_items from anon, authenticated;
grant select, insert, update, delete on public.kit_items to authenticated;

drop policy if exists "Admins can edit the kit" on public.kit_items;
create policy "Admins can edit the kit"
  on public.kit_items for all to authenticated
  using ((select public.can_edit_kit())) with check ((select public.can_edit_kit()));

drop policy if exists "Hosts can read the kit after their workshop" on public.kit_items;
create policy "Hosts can read the kit after their workshop"
  on public.kit_items for select to authenticated
  using (published and (select public.has_kit_access()));

-- ── 3. The files ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('workshop-kit', 'workshop-kit', false, 20971520)   -- 20 MB
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "Admins can edit kit files" on storage.objects;
create policy "Admins can edit kit files"
  on storage.objects for all to authenticated
  using (bucket_id = 'workshop-kit' and (select public.can_edit_kit()))
  with check (bucket_id = 'workshop-kit' and (select public.can_edit_kit()));

-- Only files of materials the host can read, so not those of a draft.
drop policy if exists "Hosts can read kit files after their workshop" on storage.objects;
create policy "Hosts can read kit files after their workshop"
  on storage.objects for select to authenticated
  using (bucket_id = 'workshop-kit' and name in (select file_path from public.kit_items));

notify pgrst, 'reload schema';
