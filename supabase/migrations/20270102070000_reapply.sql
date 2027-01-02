-- Zcash Builders — Applying again, and the 14-day limit switched on
--
-- Someone whose access ended can apply again to the same cohort. When accepted
-- they get a new enrollment and continue with their progress and XP. The old
-- enrollment and application are kept as history.
-- Covered by supabase/tests/reapply.test.sql.
--
-- Run after 20270102060000_server_access.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Applications ──────────────────────────────────────────────────────────
-- Set when the applicant was signed in, or when they are accepted. Empty means
-- the email has not been confirmed as theirs.
alter table public.applications add column if not exists user_id uuid references public.profiles(id) on delete set null;
create index if not exists applications_user_idx on public.applications (user_id);

-- One open application per email and cohort, instead of one per email for ever.
create unique index if not exists applications_one_open
  on public.applications (lower(btrim(email)), cohort_id) where status in ('pending', 'waitlisted');
drop index if exists public.applications_email_normalized_unique;

-- Same as before, and a region lead cannot change which account it belongs to.
create or replace function public.guard_application_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_admin()
     or coalesce(current_setting('app.enroll', true), '') = 'on' then
    return new;
  end if;
  if new.email is distinct from old.email or new.cohort_id is distinct from old.cohort_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Not authorized to change the applicant or cohort' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── 2. Applying ──────────────────────────────────────────────────────────────
-- p_user_id is the signed-in account, checked by the website's server. Their own
-- email is used, and they may return to a cohort that no longer takes newcomers.
drop function if exists public.submit_public_application(text, text, text, text, text, text, text, text);
create or replace function public.submit_public_application(
  p_name text,
  p_email text,
  p_github text,
  p_country text,
  p_background text,
  p_motivation text,
  p_cohort_id text,
  p_ip text,
  p_user_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now    timestamptz := now();
  v_limit  public.application_submission_limits%rowtype;
  v_email  text := lower(btrim(coalesce((select u.email from auth.users u where u.id = p_user_id), p_email)));
  v_owner  uuid := coalesce(p_user_id, (select u.id from auth.users u where lower(u.email) = v_email limit 1));
begin
  if length(btrim(p_name)) not between 2 and 100
    or length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or length(coalesce(p_github, '')) > 100
    or length(coalesce(p_country, '')) > 100
    or p_background not in ('rust', 'typescript', 'python', 'mobile', 'go', 'other')
    or length(btrim(coalesce(p_motivation, ''))) > 2000
  then
    raise exception 'invalid_application';
  end if;

  if not exists (
    select 1 from public.cohorts c
    where c.id = p_cohort_id
      and ((c.is_public and c.status = 'open')
        or (c.status <> 'completed' and exists (
          select 1 from public.enrollments e where e.user_id = p_user_id and e.cohort_id = c.id)))
  ) then
    raise exception 'cohort_unavailable';
  end if;

  insert into public.application_submission_limits as limits
    (ip_address, window_started_at, submission_count)
  values (coalesce(nullif(p_ip, ''), 'unknown'), v_now, 1)
  on conflict (ip_address) do update
    set window_started_at = case
          when limits.window_started_at < v_now - interval '1 hour' then v_now
          else limits.window_started_at
        end,
        submission_count = case
          when limits.window_started_at < v_now - interval '1 hour' then 1
          else limits.submission_count + 1
        end
  returning * into v_limit;

  if v_limit.submission_count > 5 then
    raise exception 'rate_limited';
  end if;

  -- Already being reviewed, already in the cohort, or accepted and not signed in
  -- yet. One answer for all three, so it does not tell a stranger which.
  if public.has_course_access(v_owner, p_cohort_id) or exists (
    select 1 from public.applications a
    where a.cohort_id = p_cohort_id
      and (lower(btrim(a.email)) = v_email or a.user_id = v_owner)
      and (a.status in ('pending', 'waitlisted') or (a.status = 'accepted' and v_owner is null))
  ) then
    raise exception 'application_exists';
  end if;

  insert into public.applications
    (name, email, github, country, background, motivation, cohort_id, status, user_id)
  values
    (btrim(p_name), v_email, nullif(btrim(p_github), ''),
     nullif(btrim(p_country), ''), p_background, btrim(coalesce(p_motivation, '')),
     p_cohort_id, 'pending', p_user_id);
exception
  when unique_violation then
    raise exception 'application_exists';
end;
$$;

revoke all on function public.submit_public_application(text, text, text, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.submit_public_application(text, text, text, text, text, text, text, text, uuid) to service_role;

-- ── 3. An applicant's own status ─────────────────────────────────────────────
drop function if exists public.get_my_application_status();
create or replace function public.get_my_application()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'status', a.status,
    'cohort_id', a.cohort_id,
    'cohort_name', c.name,
    'progress_window_days', c.progress_window_days,
    'access_ended', s.ended,
    'can_reapply', coalesce((s.ended and c.status <> 'completed')
      or (a.status = 'rejected' and c.is_public and c.status = 'open'), false)
  )
  from public.applications a
  left join public.cohorts c on c.id = a.cohort_id
  cross join lateral (
    select a.status = 'accepted' and not public.has_course_access(auth.uid(), a.cohort_id)
      and exists (select 1 from public.enrollments e where e.user_id = auth.uid() and e.cohort_id = a.cohort_id) as ended
  ) s
  where a.user_id = auth.uid()
    or (a.user_id is null and lower(btrim(a.email)) = lower((select u.email from auth.users u where u.id = auth.uid())))
  order by a.created_at desc
  limit 1;
$$;

revoke all on function public.get_my_application() from public, anon;
grant execute on function public.get_my_application() to authenticated;

-- ── 4. What reviewers see about a returning applicant ────────────────────────
-- Admins see every cohort. A region lead sees only the cohorts they lead.
create or replace function public.applicant_history(p_application_id uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  v_app    public.applications%rowtype;
  v_owner  uuid;
begin
  select * into v_app from public.applications where id = p_application_id;
  if not found or not (public.is_admin() or public.is_lead_of(v_app.cohort_id)) then
    return null;
  end if;
  v_owner := coalesce(v_app.user_id,
    (select u.id from auth.users u where lower(u.email) = lower(btrim(v_app.email)) limit 1));

  return json_build_object(
    'xp', (select p.xp from public.profiles p where p.id = v_owner),
    'applications', coalesce((
      select json_agg(json_build_object(
        'id', a.id, 'cohort_name', c.name, 'status', a.status, 'created_at', a.created_at, 'notes', a.admin_notes
      ) order by a.created_at desc)
      from public.applications a left join public.cohorts c on c.id = a.cohort_id
      where a.id <> v_app.id and a.created_at <= v_app.created_at
        and (a.user_id = v_owner or lower(btrim(a.email)) = lower(btrim(v_app.email)))
        and (public.is_admin() or public.is_lead_of(a.cohort_id))
    ), '[]'::json),
    'enrollments', coalesce((
      select json_agg(json_build_object(
        'id', e.id, 'cohort_name', c.name, 'enrolled_at', e.enrolled_at, 'last_progress_at', e.last_progress_at,
        'completed', e.status = 'completed',
        'ended_at', case when e.status = 'expired' or (e.status = 'active' and e.access_expires_at <= now())
          then e.access_expires_at end,
        'lessons_done', (select count(*) from public.cohort_program_lessons(e.cohort_id) i
          join public.lesson_progress lp on lp.lesson_id = i.item_id and lp.user_id = e.user_id and lp.completed
          where i.kind = 'lesson'),
        'lessons_total', (select count(*) from public.cohort_program_lessons(e.cohort_id) i where i.kind = 'lesson')
      ) order by e.enrolled_at desc)
      from public.enrollments e join public.cohorts c on c.id = e.cohort_id
      where e.user_id = v_owner and (public.is_admin() or public.is_lead_of(e.cohort_id))
    ), '[]'::json)
  );
end;
$$;

revoke all on function public.applicant_history(uuid) from public, anon;
grant execute on function public.applicant_history(uuid) to authenticated;

-- ── 5. Accepting ─────────────────────────────────────────────────────────────
-- Same as before, except that the account linked to the application is used
-- first, and the email only when there is none.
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
  where p.id = v_app.user_id
    or (v_app.user_id is null and lower(u.email) = lower(btrim(v_app.email)))
  limit 1;

  perform set_config('app.enroll', 'on', true);
  update public.applications set
    status      = 'accepted',
    cohort_id   = p_cohort_id,
    user_id     = v_profile_id,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    admin_notes = coalesce(p_admin_notes, admin_notes)
  where id = p_application_id;
  perform set_config('app.enroll', '', true);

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

-- One email can now be accepted in several cohorts before its first sign-in, so
-- it joins all of them. The most recent is the one they see first.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_app    public.applications%rowtype;
  v_other  record;
begin
  select * into v_app
  from public.applications
  where lower(btrim(email)) = lower(new.email)
    and status = 'accepted' and user_id is null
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

  for v_other in
    select id, cohort_id from public.applications
    where lower(btrim(email)) = lower(new.email)
      and status = 'accepted' and user_id is null and cohort_id is not null
    order by reviewed_at desc nulls last
  loop
    perform public.enroll_builder(new.id, v_other.cohort_id, v_other.id);
  end loop;

  return new;
end;
$$;

-- ── 6. The 14-day limit ──────────────────────────────────────────────────────
-- For the Global Cohort and cohorts hosted by an organizer. Regional workshops
-- are not timed. A cohort gets the limit when it is created or becomes one of
-- these kinds; clearing progress_window_days afterwards turns it off.
create or replace function public.default_progress_window()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind in ('global', 'organizer') and (tg_op = 'INSERT' or new.kind is distinct from old.kind) then
    new.progress_window_days := coalesce(new.progress_window_days, 14);
  end if;
  return new;
end;
$$;

revoke all on function public.default_progress_window() from public, anon, authenticated;

-- Also runs when the trigger above sets the limit, which "update of" would miss.
drop trigger if exists apply_progress_window on public.cohorts;
create trigger apply_progress_window
  after update on public.cohorts
  for each row when (new.progress_window_days is distinct from old.progress_window_days)
  execute function public.apply_progress_window();

-- Existing cohorts are switched on the first time this runs, so running it again
-- does not undo a later change. apply_progress_window() then gives every learner
-- who still has access a full period from now.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'default_progress_window') then
    update public.cohorts set progress_window_days = 14
    where kind in ('global', 'organizer') and status <> 'completed' and progress_window_days is null;
  end if;
end;
$$;

drop trigger if exists default_progress_window on public.cohorts;
create trigger default_progress_window
  before insert or update of kind on public.cohorts
  for each row execute function public.default_progress_window();

notify pgrst, 'reload schema';
