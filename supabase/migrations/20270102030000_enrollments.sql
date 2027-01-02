-- Zcash Builders — Enrollments
--
-- Records every time a builder joins a cohort, so one person can be in a global
-- cohort and a regional workshop together and past enrollments are kept.
-- profiles.cohort_id stays as the cohort the builder is currently viewing.
-- Covered by supabase/tests/enrollments.test.sql.
--
-- Run after 20270102020000_program_builder.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Kinds of cohort ───────────────────────────────────────────────────────
-- Existing cohorts are sorted once, when the column is first added.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'cohorts' and column_name = 'kind'
  ) then
    alter table public.cohorts add column kind text not null default 'regional'
      constraint cohorts_kind_check check (kind in ('global', 'organizer', 'regional'));
    update public.cohorts set kind = 'global'
    where region = 'global' or (region is null and region_lead_id is null);
  end if;
end;
$$;

-- ── 2. Enrollments ───────────────────────────────────────────────────────────
-- last_progress_at and access_expires_at are not used yet. An empty
-- access_expires_at means access does not end.
create table if not exists public.enrollments (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles(id) on delete cascade,
  cohort_id          text not null references public.cohorts(id),
  application_id     uuid references public.applications(id) on delete set null,
  status             text not null default 'active' check (status in ('active', 'expired', 'completed')),
  enrolled_at        timestamptz not null default now(),
  last_progress_at   timestamptz,
  access_expires_at  timestamptz
);

create unique index if not exists enrollments_one_active
  on public.enrollments (user_id, cohort_id) where status = 'active';
create index if not exists enrollments_cohort_idx on public.enrollments (cohort_id);
create index if not exists enrollments_application_idx on public.enrollments (application_id);

alter table public.enrollments enable row level security;
revoke all on public.enrollments from anon, authenticated;
grant select on public.enrollments to authenticated;

drop policy if exists "Builders and their organizers can read enrollments" on public.enrollments;
create policy "Builders and their organizers can read enrollments"
  on public.enrollments for select to authenticated
  using (user_id = auth.uid() or public.is_admin() or public.is_lead_of(cohort_id));

-- Everyone who already has a cohort gets one enrollment in it.
insert into public.enrollments (user_id, cohort_id, application_id, enrolled_at)
select p.id, p.cohort_id,
       (select a.id from public.applications a
        where lower(btrim(a.email)) = lower(u.email)
          and a.cohort_id = p.cohort_id and a.status = 'accepted'
        order by a.reviewed_at desc nulls last limit 1),
       coalesce(p.enrolled_at, p.created_at, now())
from public.profiles p
join auth.users u on u.id = p.id
where p.cohort_id is not null
  and not exists (
    select 1 from public.enrollments e where e.user_id = p.id and e.cohort_id = p.cohort_id
  );

-- ── 3. Recording an enrollment ───────────────────────────────────────────────
-- Someone already active in the cohort, or who completed it, is not enrolled twice.
create or replace function public.enroll_builder(p_user_id uuid, p_cohort_id text, p_application_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.enrollments
    where user_id = p_user_id and cohort_id = p_cohort_id and status = 'completed'
  ) then
    return;
  end if;
  insert into public.enrollments as e (user_id, cohort_id, application_id)
  values (p_user_id, p_cohort_id, p_application_id)
  on conflict (user_id, cohort_id) where status = 'active'
    do update set application_id = coalesce(e.application_id, excluded.application_id);
end;
$$;

revoke all on function public.enroll_builder(uuid, text, uuid) from public, anon, authenticated;

-- Covers every way a cohort can be set: accepting, first sign-in, or an edit in
-- Supabase. Clearing someone's cohort ends their enrollment in it. Saving a
-- profile without changing the cohort does nothing.
create or replace function public.record_enrollment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.cohort_id is not distinct from old.cohort_id then
      return new;
    end if;
    if new.cohort_id is null then
      update public.enrollments set status = 'expired', access_expires_at = now()
      where user_id = new.id and cohort_id = old.cohort_id and status = 'active';
    end if;
  end if;
  if new.cohort_id is not null then
    perform public.enroll_builder(new.id, new.cohort_id);
  end if;
  return new;
end;
$$;

revoke all on function public.record_enrollment() from public, anon, authenticated;

drop trigger if exists record_enrollment on public.profiles;
create trigger record_enrollment
  after insert or update of cohort_id on public.profiles
  for each row execute function public.record_enrollment();

-- ── 4. First sign-in ─────────────────────────────────────────────────────────
-- Same as before, and links the enrollment to the accepted application.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications%rowtype;
begin
  select * into v_app
  from public.applications
  where lower(btrim(email)) = lower(new.email)
    and status = 'accepted'
  order by reviewed_at desc nulls last
  limit 1;

  insert into public.profiles (id, name, cohort_id, enrolled_at)
  values (
    new.id,
    -- Prefer the name supplied at sign-up; otherwise use the application's name.
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), v_app.name),
    v_app.cohort_id,
    case when v_app.cohort_id is not null then now() end
  );

  if v_app.cohort_id is not null then
    perform public.enroll_builder(new.id, v_app.cohort_id, v_app.id);
  end if;

  return new;
end;
$$;

-- ── 5. Accept and enroll ─────────────────────────────────────────────────────
-- Accepting opens the new cohort for the builder, and keeps the enrollment they
-- had. The one exception: when a region lead accepts someone who is viewing a
-- cohort led by someone else, the cohort is added and their view stays the same.
create or replace function public.accept_and_enroll(
  p_application_id  uuid,
  p_cohort_id       text,
  p_admin_notes     text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_admin        boolean := public.is_admin();
  v_app             public.applications%rowtype;
  v_profile_id      uuid;
  v_current_cohort  text;
  v_keep_view       boolean;
begin
  if not (v_is_admin or public.is_lead_of(p_cohort_id)) then
    return json_build_object('ok', false, 'message', 'Unauthorized');
  end if;

  select * into v_app
  from public.applications
  where id = p_application_id
  for update;

  -- A lead gets the same answer for a missing application and someone else's.
  if not found or (not v_is_admin and v_app.cohort_id is distinct from p_cohort_id) then
    return json_build_object('ok', false, 'message', 'Application not found');
  end if;

  select p.id, p.cohort_id into v_profile_id, v_current_cohort
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(u.email) = lower(btrim(v_app.email))
  limit 1;

  update public.applications set
    status      = 'accepted',
    cohort_id   = p_cohort_id,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    admin_notes = coalesce(p_admin_notes, admin_notes)
  where id = p_application_id;

  if v_profile_id is null then
    return json_build_object('ok', true, 'profile_enrolled', false,
      'message', 'Accepted — will be enrolled on first sign-in');
  end if;

  v_keep_view := not v_is_admin
    and v_current_cohort is not null
    and v_current_cohort <> p_cohort_id
    and not public.is_lead_of(v_current_cohort);

  perform public.enroll_builder(v_profile_id, p_cohort_id, p_application_id);

  perform set_config('app.enroll', 'on', true);
  update public.profiles set
    -- Keep a name the builder already set; otherwise use the application's.
    name        = coalesce(nullif(btrim(name), ''), v_app.name),
    cohort_id   = case when v_keep_view then cohort_id else p_cohort_id end,
    enrolled_at = case when v_keep_view then enrolled_at else now() end,
    role        = coalesce(role, 'student')
  where id = v_profile_id;
  perform set_config('app.enroll', '', true);

  return json_build_object('ok', true, 'profile_enrolled', true,
    'message', case when v_keep_view
      then 'Accepted and added to ' || p_cohort_id || '. They can switch to it from their sidebar.'
      else 'Accepted and enrolled in ' || p_cohort_id
    end);
end;
$$;

revoke all on function public.accept_and_enroll(uuid, text, text) from public, anon;
grant execute on function public.accept_and_enroll(uuid, text, text) to authenticated;

-- ── 6. Switching between cohorts ─────────────────────────────────────────────
create or replace function public.set_active_cohort(p_cohort_id text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_enrolled_at timestamptz;
begin
  select enrolled_at into v_enrolled_at
  from public.enrollments
  where user_id = auth.uid() and cohort_id = p_cohort_id and status <> 'expired'
    and (status = 'completed' or access_expires_at is null or access_expires_at > now())
  order by enrolled_at desc
  limit 1;

  if not found then
    return json_build_object('ok', false, 'message', 'You are not enrolled in this cohort');
  end if;

  perform set_config('app.enroll', 'on', true);
  update public.profiles set cohort_id = p_cohort_id, enrolled_at = v_enrolled_at where id = auth.uid();
  perform set_config('app.enroll', '', true);

  return json_build_object('ok', true, 'cohort_id', p_cohort_id);
end;
$$;

revoke all on function public.set_active_cohort(text) from public, anon;
grant execute on function public.set_active_cohort(text) to authenticated;

-- ── 7. Region leads follow enrollments, not the current view ─────────────────
-- Otherwise a lead would lose a builder who switches to their other cohort.
create or replace function public.leads_builder(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e
    where e.user_id = p_user_id and e.status <> 'expired' and public.is_lead_of(e.cohort_id)
  );
$$;

revoke all on function public.leads_builder(uuid) from public, anon;
grant execute on function public.leads_builder(uuid) to authenticated;

drop policy if exists "Region leads can read their cohort profiles" on public.profiles;
create policy "Region leads can read their cohort profiles"
  on public.profiles for select to authenticated using (public.leads_builder(id));

drop policy if exists "Region leads can read their cohort lesson progress" on public.lesson_progress;
create policy "Region leads can read their cohort lesson progress"
  on public.lesson_progress for select to authenticated using (public.leads_builder(user_id));

drop policy if exists "Region leads can read their cohort lab submissions" on public.lab_submissions;
create policy "Region leads can read their cohort lab submissions"
  on public.lab_submissions for select to authenticated using (public.leads_builder(user_id));

create or replace function public.can_review_labs_of(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and p_user_id is distinct from auth.uid()
    and (
      exists (select 1 from public.profiles where id = auth.uid() and role = 'mentor')
      or public.is_primary_admin()
      or (public.is_admin() and public.has_capability('review_labs'))
      or public.leads_builder(p_user_id)
    );
$$;

revoke all on function public.can_review_labs_of(uuid) from public, anon, authenticated;

-- Same as before, except that a builder in two cohorts is found under both. The
-- cohort shown is the one asked for, then one the reviewer leads, then the
-- builder's current cohort.
create or replace function public.lab_review_queue(
  p_status     text default 'waiting',
  p_cohort_id  text default null
)
returns table (
  id uuid, lab_id text, stage text, submission_url text, submission_notes text,
  status text, feedback text, submitted_at timestamptz, reviewed_at timestamptz,
  xp_awarded int, builder_name text, cohort_id text, cohort_name text
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.lab_id, s.stage, s.submission_url, s.submission_notes,
         s.status, s.feedback, s.submitted_at, s.reviewed_at,
         s.xp_awarded, p.name, c.id, c.name
  from public.lab_submissions s
  join public.profiles p on p.id = s.user_id
  left join lateral (
    select co.id, co.name
    from public.enrollments e
    join public.cohorts co on co.id = e.cohort_id
    where e.user_id = s.user_id and e.status <> 'expired'
      and (p_cohort_id is null or e.cohort_id = p_cohort_id)
    order by public.is_lead_of(co.id) desc, (co.id is not distinct from p.cohort_id) desc, e.enrolled_at desc
    limit 1
  ) c on true
  where (p_status is null
         or s.status = p_status
         or (p_status = 'waiting' and s.status in ('submitted', 'under_review')))
    and (p_cohort_id is null or c.id is not null)
    and public.can_review_labs_of(s.user_id)
  order by
    case when s.status in ('submitted', 'under_review') then 0 else 1 end,
    case when s.status in ('submitted', 'under_review') then s.submitted_at end asc,
    s.reviewed_at desc nulls last
  limit 200;
$$;

revoke all on function public.lab_review_queue(text, text) from public, anon;
grant execute on function public.lab_review_queue(text, text) to authenticated;

notify pgrst, 'reload schema';
