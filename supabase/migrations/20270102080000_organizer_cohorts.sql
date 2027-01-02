-- Zcash Builders — Cohorts hosted by an organizer
--
-- An organizer is an admin with two permissions from the Team page: "Manage
-- cohort" (create and change cohorts) and "Manage applications" (see and decide
-- on applications). Until now any admin could do both. The primary admin has
-- every permission, and region leads keep what they can do in their own cohort.
--
-- Accepting people now respects the cohort's seats and end date.
-- Covered by supabase/tests/organizer-cohorts.test.sql.
--
-- Run after 20270102070000_reapply.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Permissions ───────────────────────────────────────────────────────────
create or replace function public.can_manage_cohorts()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() and public.has_capability('manage_cohort');
$$;

create or replace function public.can_manage_applications()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() and public.has_capability('manage_applications');
$$;

revoke all on function public.can_manage_cohorts() from public, anon;
revoke all on function public.can_manage_applications() from public, anon;
grant execute on function public.can_manage_cohorts() to authenticated;
grant execute on function public.can_manage_applications() to authenticated;

drop policy if exists "Admins can manage cohorts" on public.cohorts;
create policy "Admins can manage cohorts"
  on public.cohorts for all to authenticated
  using (public.can_manage_cohorts()) with check (public.can_manage_cohorts());

drop policy if exists "Admins can read all applications" on public.applications;
create policy "Admins can read all applications"
  on public.applications for select to authenticated using (public.can_manage_applications());

drop policy if exists "Admins can update applications" on public.applications;
create policy "Admins can update applications"
  on public.applications for update to authenticated using (public.can_manage_applications());

-- ── 2. Cohorts ───────────────────────────────────────────────────────────────
-- "Not valid" leaves existing rows alone and checks every change from now on.
alter table public.cohorts add column if not exists organizer_id uuid references public.profiles(id) on delete set null;

alter table public.cohorts drop constraint if exists cohorts_dates_check;
alter table public.cohorts add constraint cohorts_dates_check check (end_date >= start_date) not valid;
alter table public.cohorts drop constraint if exists cohorts_seats_check;
alter table public.cohorts add constraint cohorts_seats_check check (max_students > 0) not valid;

-- Learners with access, and people accepted who have not signed in yet. Someone
-- whose access ended frees their seat.
create or replace function public.cohort_seats_taken(p_cohort_id text)
returns int language sql stable security definer set search_path = '' as $$
  select (
    (select count(distinct e.user_id) from public.enrollments e
     where e.cohort_id = p_cohort_id
       and (e.status = 'completed' or (e.status = 'active' and (e.access_expires_at is null or e.access_expires_at > now()))))
    + (select count(distinct lower(btrim(a.email))) from public.applications a
       where a.cohort_id = p_cohort_id and a.status = 'accepted' and a.user_id is null
         and not exists (select 1 from auth.users u where lower(u.email) = lower(btrim(a.email))))
  )::int;
$$;

revoke all on function public.cohort_seats_taken(text) from public, anon, authenticated;

-- For the application form: which open cohorts have no seats left. It gives no
-- numbers, so visitors cannot count learners.
create or replace function public.full_cohorts()
returns setof text language sql stable security definer set search_path = '' as $$
  select id from public.cohorts
  where is_public and status = 'open' and max_students <= public.cohort_seats_taken(id);
$$;

revoke all on function public.full_cohorts() from public;
grant execute on function public.full_cohorts() to anon, authenticated;

-- For people who run cohorts or accept applicants: seats taken in each cohort.
create or replace function public.cohort_seats()
returns table (cohort_id text, taken int) language sql stable security definer set search_path = '' as $$
  select id, public.cohort_seats_taken(id) from public.cohorts
  where public.can_manage_cohorts() or public.can_manage_applications();
$$;

revoke all on function public.cohort_seats() from public, anon;
grant execute on function public.cohort_seats() to authenticated;

-- ── 3. Creating and changing cohorts ─────────────────────────────────────────
-- Same as before, with the permission above instead of any admin.
create or replace function public.create_regional_cohort(
  p_cohort_id     text,
  p_name          text,
  p_region        text,
  p_language      text    default 'en',
  p_timezone      text    default 'UTC',
  p_description   text    default null,
  p_website       text    default null,
  p_start_date    date    default null,
  p_end_date      date    default null,
  p_max_students  int     default 30
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.can_manage_cohorts() or (public.is_admin_or_lead() and not public.is_admin())) then
    return json_build_object('ok', false, 'message', 'Only region leads, or admins who manage cohorts, can create cohorts');
  end if;

  insert into public.cohorts (
    id, name, region, region_lead_id, language, timezone,
    description, website, start_date, end_date, max_students,
    status, is_public
  ) values (
    p_cohort_id, p_name, p_region, auth.uid(), p_language, p_timezone,
    p_description, p_website, p_start_date, p_end_date, p_max_students,
    'upcoming', true
  );

  -- tag the lead's own profile with this region
  update public.profiles set region = p_region where id = auth.uid();

  return json_build_object('ok', true, 'cohort_id', p_cohort_id);
end;
$$;

create or replace function public.update_regional_cohort(
  p_cohort_id     text,
  p_name          text    default null,
  p_language      text    default null,
  p_timezone      text    default null,
  p_description   text    default null,
  p_website       text    default null,
  p_start_date    date    default null,
  p_end_date      date    default null,
  p_max_students  int     default null,
  p_status        text    default null,
  p_is_public     boolean default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (public.can_manage_cohorts() or public.is_lead_of(p_cohort_id)) then
    return json_build_object('ok', false, 'message', 'Unauthorized');
  end if;

  update public.cohorts set
    name         = coalesce(p_name,         name),
    language     = coalesce(p_language,     language),
    timezone     = coalesce(p_timezone,     timezone),
    description  = coalesce(p_description,  description),
    website      = coalesce(p_website,      website),
    start_date   = coalesce(p_start_date,   start_date),
    end_date     = coalesce(p_end_date,     end_date),
    max_students = coalesce(p_max_students, max_students),
    status       = coalesce(p_status,       status),
    is_public    = coalesce(p_is_public,    is_public)
  where id = p_cohort_id;

  return json_build_object('ok', true);
end;
$$;

create or replace function public.attach_program_to_cohort(
  p_cohort_id   text,
  p_program_id  text
)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_is_admin boolean := public.can_manage_cohorts();
begin
  if not (v_is_admin or public.is_lead_of(p_cohort_id)) then
    return json_build_object('ok', false, 'message', 'You can only change the program of a cohort you lead');
  end if;

  if not exists (
    select 1 from public.program_templates
    where id = p_program_id and (v_is_admin or is_preset or created_by = auth.uid())
  ) then
    return json_build_object('ok', false, 'message', 'Program not found');
  end if;

  update public.cohorts set program_id = p_program_id where id = p_cohort_id;
  if not found then
    return json_build_object('ok', false, 'message', 'Cohort not found');
  end if;

  return json_build_object('ok', true);
end;
$$;

-- ── 4. Applications ──────────────────────────────────────────────────────────
-- Same as before, with the permission above instead of any admin.
create or replace function public.guard_application_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.can_manage_applications()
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

create or replace function public.applicant_history(p_application_id uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  v_app    public.applications%rowtype;
  v_owner  uuid;
begin
  select * into v_app from public.applications where id = p_application_id;
  if not found or not (public.can_manage_applications() or public.is_lead_of(v_app.cohort_id)) then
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
        and (public.can_manage_applications() or public.is_lead_of(a.cohort_id))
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
      where e.user_id = v_owner and (public.can_manage_applications() or public.is_lead_of(e.cohort_id))
    ), '[]'::json)
  );
end;
$$;

-- Same as before, and a cohort whose end date has passed takes no applications.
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
      and (c.end_date is null or c.end_date >= current_date)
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

create or replace function public.get_my_application()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'status', a.status,
    'cohort_id', a.cohort_id,
    'cohort_name', c.name,
    'progress_window_days', c.progress_window_days,
    'access_ended', s.ended,
    'can_reapply', coalesce((c.end_date is null or c.end_date >= current_date)
      and ((s.ended and c.status <> 'completed')
        or (a.status = 'rejected' and c.is_public and c.status = 'open')), false)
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

-- Same as before, and refuses when the cohort has ended or has no seats left.
-- Someone who already has a seat can always be accepted again.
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
  v_is_admin        boolean := public.can_manage_applications();
  v_app             public.applications%rowtype;
  v_profile_id      uuid;
  v_current_cohort  text;
  v_keep_view       boolean;
  v_cohort          public.cohorts%rowtype;
  v_taken           int;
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

  -- Locked, so two people accepting at once cannot both take the last seat.
  select * into v_cohort from public.cohorts where id = p_cohort_id for update;
  if not found then
    return json_build_object('ok', false, 'message', 'Cohort not found');
  end if;
  if v_cohort.status = 'completed' or v_cohort.end_date < current_date then
    return json_build_object('ok', false, 'message', v_cohort.name || ' has ended');
  end if;
  v_taken := public.cohort_seats_taken(p_cohort_id);
  if v_taken >= v_cohort.max_students
     and not (v_app.status = 'accepted' and v_app.cohort_id = p_cohort_id and v_profile_id is null)
     and not exists (
       select 1 from public.enrollments e
       where e.user_id = v_profile_id and e.cohort_id = p_cohort_id
         and (e.status = 'completed' or (e.status = 'active' and (e.access_expires_at is null or e.access_expires_at > now())))
     ) then
    return json_build_object('ok', false, 'message',
      v_cohort.name || ' is full (' || v_taken || ' of ' || v_cohort.max_students || ' seats). Add seats or waitlist this person.');
  end if;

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

notify pgrst, 'reload schema';
