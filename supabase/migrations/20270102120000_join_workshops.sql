-- Zcash Builders — Join a workshop
--
-- The host of a regional workshop chooses how people join: with an application,
-- as before, or with an invite link. A link can expire, have a limit on how many
-- people use it, and be switched off. Access to a workshop lasts until the end of
-- its last day, in its own time zone, unless the learner has finished.
-- Covered by supabase/tests/join-workshops.test.sql.
--
-- Run after 20270102110000_run_workshops.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. How people join ───────────────────────────────────────────────────────
alter table public.cohorts add column if not exists join_method text not null default 'application'
  constraint cohorts_join_method_check check (join_method in ('application', 'invite'));

-- Only a hash of the code is kept, so nobody can read a working link from here.
create table if not exists public.cohort_invites (
  id          uuid primary key default gen_random_uuid(),
  cohort_id   text not null references public.cohorts(id) on delete cascade,
  code_hash   text not null unique,
  code_end    text not null,   -- the last 4 characters, to tell links apart
  expires_at  timestamptz,     -- empty: works until the workshop ends
  max_uses    int check (max_uses > 0),
  used_count  int not null default 0,
  revoked_at  timestamptz,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists cohort_invites_cohort_idx on public.cohort_invites (cohort_id);

alter table public.cohort_invites enable row level security;
revoke all on public.cohort_invites from anon, authenticated;
grant select (id, cohort_id, code_end, expires_at, max_uses, used_count, revoked_at, created_at)
  on public.cohort_invites to authenticated;

drop policy if exists "Hosts can read their invite links" on public.cohort_invites;
create policy "Hosts can read their invite links"
  on public.cohort_invites for select to authenticated
  using (public.can_manage_cohorts() or public.is_lead_of(cohort_id));

-- ── 2. Access until the workshop ends ────────────────────────────────────────
-- Midnight after the last day, in the workshop's time zone. Null without an end
-- date. A time zone the database does not know counts as UTC.
create or replace function public.workshop_end(p_end_date date, p_timezone text)
returns timestamptz language plpgsql stable set search_path = '' as $$
begin
  return (p_end_date + 1)::timestamp at time zone coalesce(nullif(p_timezone, ''), 'UTC');
exception when invalid_parameter_value then
  return (p_end_date + 1)::timestamp at time zone 'UTC';
end;
$$;

revoke all on function public.workshop_end(date, text) from public, anon, authenticated;

-- Same as before for other cohorts. A workshop has no progress period.
create or replace function public.access_period_end(p_cohort_id text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case when kind = 'regional' then public.workshop_end(end_date, timezone)
    else greatest(now(), start_date::timestamptz) + make_interval(days => progress_window_days) end
  from public.cohorts where id = p_cohort_id;
$$;

revoke all on function public.access_period_end(text) from public, anon, authenticated;

-- Same as before for other cohorts. When a workshop's end moves, everyone's
-- access moves with it, also for learners whose access had ended.
create or replace function public.apply_progress_window()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.enrollments set access_expires_at = public.access_end(id, cohort_id)
  where cohort_id = new.id and status = 'active'
    and (new.kind = 'regional' or new.progress_window_days is null or access_expires_at is null or access_expires_at > now());
  return new;
end;
$$;

revoke all on function public.apply_progress_window() from public, anon, authenticated;

drop trigger if exists apply_progress_window on public.cohorts;
create trigger apply_progress_window
  after update on public.cohorts
  for each row when (
    new.kind is distinct from old.kind
    or (new.kind <> 'regional' and new.progress_window_days is distinct from old.progress_window_days)
    or (new.kind = 'regional' and (new.end_date is distinct from old.end_date or new.timezone is distinct from old.timezone)))
  execute function public.apply_progress_window();

-- Learners already in a workshop.
update public.enrollments e set access_expires_at = public.access_end(e.id, e.cohort_id)
from public.cohorts c
where c.id = e.cohort_id and c.kind = 'regional' and e.status = 'active'
  and e.access_expires_at is distinct from public.access_end(e.id, e.cohort_id);

-- ── 3. Creating and changing a workshop ──────────────────────────────────────
-- Same as before, with how people join. The old versions have one input fewer.
-- Both together would make calls ambiguous.
drop function if exists public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int,text,jsonb,text,boolean);
drop function if exists public.update_regional_cohort(text,text,text,text,text,text,date,date,int,text,boolean);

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
  p_max_students  int     default 30,
  p_program_id    text    default null,
  p_sessions      jsonb   default null,   -- the chosen courses, if changed from the program
  p_status        text    default 'upcoming',
  p_is_public     boolean default true,
  p_join_method   text    default 'application'
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manager boolean := public.can_manage_cohorts();
  v_copy    jsonb;
begin
  if not (v_manager or (public.is_admin_or_lead() and not public.is_admin())) then
    return json_build_object('ok', false, 'message', 'Only region leads, or admins who manage cohorts, can create cohorts');
  end if;
  if btrim(coalesce(p_name, '')) = '' or btrim(coalesce(p_cohort_id, '')) = '' then
    return json_build_object('ok', false, 'message', 'Give the workshop a name');
  end if;
  if p_status is null or p_status not in ('upcoming', 'open') then
    return json_build_object('ok', false, 'message', 'A new workshop is either upcoming or open');
  end if;
  if p_join_method is null or p_join_method not in ('application', 'invite') then
    return json_build_object('ok', false, 'message', 'People join with an application or an invite link');
  end if;
  if p_end_date < p_start_date then
    return json_build_object('ok', false, 'message', 'The end date is before the start date');
  end if;
  if p_program_id is not null and not exists (
    select 1 from public.program_templates
    where id = p_program_id and (v_manager or is_preset or created_by = auth.uid())
  ) then
    return json_build_object('ok', false, 'message', 'Program not found');
  end if;

  v_copy := public.program_copy(p_program_id);
  if p_sessions is not null then
    if v_copy is null or not public.valid_program_sessions(p_sessions, (v_copy ->> 'length')::int) then
      return json_build_object('ok', false, 'message', 'Choose at least one course, and each course only once');
    end if;
    v_copy := v_copy || jsonb_build_object('sessions', p_sessions);
  end if;

  insert into public.cohorts (
    id, name, region, region_lead_id, language, timezone,
    description, website, start_date, end_date, max_students,
    status, is_public, kind, program_id, program_snapshot, join_method
  ) values (
    p_cohort_id, btrim(p_name), p_region, auth.uid(), p_language, p_timezone,
    p_description, p_website, p_start_date, p_end_date, p_max_students,
    p_status, coalesce(p_is_public, true), 'regional', p_program_id, v_copy, p_join_method
  ) on conflict (id) do nothing;
  if not found then
    return json_build_object('ok', false, 'message', 'This ID is already taken. Try again with another one');
  end if;

  -- tag the lead's own profile with this region
  update public.profiles set region = p_region where id = auth.uid();

  return json_build_object('ok', true, 'cohort_id', p_cohort_id);
end;
$$;

revoke all on function public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int,text,jsonb,text,boolean,text) from public, anon;
grant execute on function public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int,text,jsonb,text,boolean,text) to authenticated;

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
  p_is_public     boolean default null,
  p_join_method   text    default null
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

  if p_join_method not in ('application', 'invite') then
    return json_build_object('ok', false, 'message', 'People join with an application or an invite link');
  end if;
  if p_join_method = 'invite' and not exists (select 1 from public.cohorts where id = p_cohort_id and kind = 'regional') then
    return json_build_object('ok', false, 'message', 'Only regional workshops use invite links');
  end if;

  update public.cohorts set
    name         = coalesce(p_name,         name),
    language     = coalesce(p_language,     language),
    timezone     = coalesce(p_timezone,     timezone),
    description  = coalesce(p_description,  description),
    website      = coalesce(p_website,      website),
    start_date   = coalesce(p_start_date,   start_date),
    end_date     = coalesce(p_end_date,     end_date),
    max_students = nullif(coalesce(p_max_students, max_students), 0),
    status       = coalesce(p_status,       status),
    is_public    = coalesce(p_is_public,    is_public),
    join_method  = coalesce(p_join_method,  join_method)
  where id = p_cohort_id;

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.update_regional_cohort(text,text,text,text,text,text,date,date,int,text,boolean,text) from public, anon;
grant execute on function public.update_regional_cohort(text,text,text,text,text,text,date,date,int,text,boolean,text) to authenticated;

-- Same as before, and a workshop that uses invite links takes no applications.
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
      and ((c.is_public and c.status = 'open' and c.join_method = 'application')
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

-- ── 4. Public workshop pages ─────────────────────────────────────────────────
-- What visitors see about a workshop, with its host's name.
create or replace function public.workshop_card(p_cohort_id text)
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'id', c.id, 'name', c.name, 'region', c.region, 'language', c.language, 'timezone', c.timezone,
    'description', c.description, 'website', c.website, 'start_date', c.start_date, 'end_date', c.end_date,
    'status', case when c.status = 'completed' or public.workshop_end(c.end_date, c.timezone) <= now() then 'completed' else c.status end,
    'join_method', c.join_method, 'program_snapshot', c.program_snapshot, 'host', nullif(btrim(p.name), ''),
    'max_students', c.max_students, 'full', coalesce(public.cohort_seats_taken(c.id) >= c.max_students, false))
  from public.cohorts c left join public.profiles p on p.id = c.region_lead_id
  where c.id = p_cohort_id and c.kind = 'regional';
$$;

revoke all on function public.workshop_card(text) from public, anon, authenticated;

-- Listed workshops that have not ended, the next to start first. With an ID,
-- only that one, also after it has ended.
create or replace function public.public_workshops(p_id text default null)
returns json language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(w.card order by w.start_date nulls last, w.name), '[]')
  from (
    select public.workshop_card(c.id) as card, c.start_date, c.name from public.cohorts c
    where c.kind = 'regional' and c.is_public and (p_id is null or c.id = p_id)
  ) w
  where p_id is not null or w.card ->> 'status' <> 'completed';
$$;

revoke all on function public.public_workshops(text) from public;
grant execute on function public.public_workshops(text) to anon, authenticated;

-- ── 5. Invite links ──────────────────────────────────────────────────────────
-- Returns the code once. It cannot be read again later.
create or replace function public.create_invite(p_cohort_id text, p_expires_at timestamptz default null, p_max_uses int default null)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_cohort  public.cohorts%rowtype;
  v_code    text := replace(gen_random_uuid()::text, '-', '');
begin
  if not (public.can_manage_cohorts() or public.is_lead_of(p_cohort_id)) then
    return json_build_object('ok', false, 'message', 'You can only invite people to a workshop you run');
  end if;
  select * into v_cohort from public.cohorts where id = p_cohort_id;
  if v_cohort.kind is distinct from 'regional' or v_cohort.join_method <> 'invite' then
    return json_build_object('ok', false, 'message', 'This workshop does not use invite links');
  end if;
  if v_cohort.status = 'completed' or public.workshop_end(v_cohort.end_date, v_cohort.timezone) <= now() then
    return json_build_object('ok', false, 'message', 'This workshop has ended');
  end if;
  if p_expires_at <= now() then
    return json_build_object('ok', false, 'message', 'Choose an end in the future');
  end if;
  if p_max_uses not between 1 and 10000 then
    return json_build_object('ok', false, 'message', 'Choose between 1 and 10000 people');
  end if;

  insert into public.cohort_invites (cohort_id, code_hash, code_end, expires_at, max_uses, created_by)
  values (p_cohort_id, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), right(v_code, 4), p_expires_at, p_max_uses, auth.uid());
  return json_build_object('ok', true, 'code', v_code);
end;
$$;

revoke all on function public.create_invite(text, timestamptz, int) from public, anon;
grant execute on function public.create_invite(text, timestamptz, int) to authenticated;

-- People who already joined keep their place.
create or replace function public.revoke_invite(p_invite_id uuid)
returns json language plpgsql security definer set search_path = '' as $$
begin
  update public.cohort_invites set revoked_at = coalesce(revoked_at, now())
  where id = p_invite_id and (public.can_manage_cohorts() or public.is_lead_of(cohort_id));
  if not found then
    return json_build_object('ok', false, 'message', 'Link not found');
  end if;
  return json_build_object('ok', true);
end;
$$;

revoke all on function public.revoke_invite(uuid) from public, anon;
grant execute on function public.revoke_invite(uuid) to authenticated;

-- Why a link cannot be used, or null when it can. Seats are checked when joining.
create or replace function public.invite_problem(p_invite public.cohort_invites, p_cohort public.cohorts)
returns text language sql stable set search_path = '' as $$
  select case
    when p_cohort.status = 'completed' or public.workshop_end(p_cohort.end_date, p_cohort.timezone) <= now() then 'This workshop has ended'
    when p_invite.id is null or p_invite.revoked_at is not null or p_cohort.join_method <> 'invite' or p_cohort.kind <> 'regional'
      then 'This invite link does not work. Ask the host for a new one'
    when p_invite.expires_at <= now() then 'This invite link has expired. Ask the host for a new one'
    when p_invite.used_count >= p_invite.max_uses then 'This invite link has been used by as many people as it allows. Ask the host for a new one'
  end;
$$;

revoke all on function public.invite_problem(public.cohort_invites, public.cohorts) from public, anon, authenticated;

-- The workshop behind a link, for someone who has the link. Also shows workshops
-- that are not listed. A link that does not work says why and shows nothing else.
create or replace function public.invite_details(p_code text)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  v_invite   public.cohort_invites%rowtype;
  v_cohort   public.cohorts%rowtype;
  v_problem  text;
  v_joined   boolean;
begin
  select * into v_invite from public.cohort_invites where code_hash = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex');
  select * into v_cohort from public.cohorts where id = v_invite.cohort_id;
  v_joined := v_cohort.id is not null and auth.uid() is not null and public.has_course_access(auth.uid(), v_cohort.id);
  v_problem := public.invite_problem(v_invite, v_cohort);
  if v_problem is not null and not v_joined then
    return json_build_object('ok', false, 'message', v_problem);
  end if;
  return json_build_object('ok', true, 'joined', v_joined, 'workshop', public.workshop_card(v_cohort.id));
end;
$$;

revoke all on function public.invite_details(text) from public;
grant execute on function public.invite_details(text) to anon, authenticated;

-- Joining again changes nothing and does not use up the link.
create or replace function public.join_with_invite(p_code text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_hash     text := encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex');
  v_invite   public.cohort_invites%rowtype;
  v_cohort   public.cohorts%rowtype;
  v_problem  text;
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'message', 'Sign in first');
  end if;

  -- Cohort first, in the same order as accepting someone. Both are locked, so two
  -- people joining at once cannot both take the last seat or the last use.
  select c.* into v_cohort from public.cohorts c
  join public.cohort_invites i on i.cohort_id = c.id
  where i.code_hash = v_hash
  for update of c;
  select * into v_invite from public.cohort_invites where code_hash = v_hash for update;

  if v_cohort.id is not null and public.has_course_access(auth.uid(), v_cohort.id) then
    return json_build_object('ok', true, 'cohort_id', v_cohort.id, 'already', true);
  end if;
  v_problem := public.invite_problem(v_invite, v_cohort);
  if v_problem is not null then
    return json_build_object('ok', false, 'message', v_problem);
  end if;
  if public.cohort_seats_taken(v_cohort.id) >= v_cohort.max_students then
    return json_build_object('ok', false, 'message', 'All seats are taken. Ask the host if more are coming');
  end if;

  update public.cohort_invites set used_count = used_count + 1 where id = v_invite.id;
  perform public.enroll_builder(auth.uid(), v_cohort.id);
  -- They asked to join, so this workshop opens first. They can switch back.
  perform set_config('app.enroll', 'on', true);
  update public.profiles set cohort_id = v_cohort.id, enrolled_at = now(), role = coalesce(role, 'student')
  where id = auth.uid();
  perform set_config('app.enroll', '', true);

  return json_build_object('ok', true, 'cohort_id', v_cohort.id);
end;
$$;

revoke all on function public.join_with_invite(text) from public, anon;
grant execute on function public.join_with_invite(text) to authenticated;

notify pgrst, 'reload schema';
