-- Zcash Builders — Create and run a workshop
--
-- A regional workshop now keeps its own copy of its program. Editing a program
-- no longer changes a workshop that already uses it; attaching the program again
-- does. Global and organizer-hosted cohorts still follow their program.
-- Region leads choose the program and courses when they create a workshop.
-- Covered by supabase/tests/run-workshops.test.sql.
--
-- Run after 20270102100000_two_week_workshop.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. The copy ──────────────────────────────────────────────────────────────
-- Empty means the cohort follows program_id. program_id still says which program
-- the copy was made from.
alter table public.cohorts add column if not exists program_snapshot jsonb;
alter table public.cohorts drop constraint if exists cohorts_program_snapshot_check;
alter table public.cohorts add constraint cohorts_program_snapshot_check
  check (program_snapshot is null or public.valid_program_sessions(
    program_snapshot -> 'sessions', (program_snapshot ->> 'length')::int));

-- Nothing for a program saved before sessions were checked, if it is not valid.
create or replace function public.program_copy(p_program_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'name', t.name, 'format', t.format, 'unit', t.unit,
    'length', t.length, 'description', t.description, 'sessions', t.sessions)
  from public.program_templates t
  where t.id = coalesce(p_program_id, 'developer-residency-8w')
    and public.valid_program_sessions(t.sessions, t.length);
$$;

revoke all on function public.program_copy(text) from public, anon, authenticated;

create or replace function public.keep_program_copy()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_unknown text;
begin
  if new.kind <> 'regional' then
    new.program_snapshot := null;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.program_snapshot := coalesce(new.program_snapshot, public.program_copy(new.program_id));
  elsif (new.program_id is distinct from old.program_id or new.kind is distinct from old.kind)
    and new.program_snapshot is not distinct from old.program_snapshot then
    new.program_snapshot := public.program_copy(new.program_id);
  end if;

  if tg_op = 'INSERT' or new.program_snapshot is distinct from old.program_snapshot then
    select string_agg(k, ', ') into v_unknown
    from public.program_module_keys(new.program_snapshot -> 'sessions') k
    where not exists (select 1 from public.lesson_catalog l where l.module_key = k);
    if v_unknown is not null then
      raise exception 'These modules do not exist: %', v_unknown using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.keep_program_copy() from public, anon, authenticated;

drop trigger if exists keep_program_copy on public.cohorts;
create trigger keep_program_copy
  before insert or update on public.cohorts
  for each row execute function public.keep_program_copy();

-- Workshops that already exist keep the program they run today.
update public.cohorts set program_snapshot = public.program_copy(program_id)
where kind = 'regional' and program_snapshot is null;

-- ── 2. Lessons that count ────────────────────────────────────────────────────
-- Same as before, from the copy when there is one.
create or replace function public.cohort_program_lessons(p_cohort_id text)
returns table (item_id text, kind text, module_key text)
language sql stable security definer set search_path = '' as $$
  with modules as (
    select k.key
    from public.cohorts c
    join public.program_templates t on t.id = coalesce(c.program_id, 'developer-residency-8w')
    cross join lateral public.program_module_keys(coalesce(c.program_snapshot -> 'sessions', t.sessions)) as k (key)
    where c.id = p_cohort_id
  )
  select l.id, 'lesson', l.module_key from public.lesson_catalog l join modules m on m.key = l.module_key
  union all
  select l.id, 'lesson', l.module_key from public.custom_lessons l join modules m on m.key = l.module_key
  where l.published and not exists (select 1 from public.lesson_catalog b where b.id = l.id)
  union all
  select l.id, 'lab', l.module_key from public.lab_catalog l join modules m on m.key = l.module_key;
$$;

revoke all on function public.cohort_program_lessons(text) from public, anon, authenticated;

-- ── 3. Creating and changing a workshop ──────────────────────────────────────
-- The old version has fewer inputs. Both together would make calls ambiguous.
drop function if exists public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int);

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
  p_is_public     boolean default true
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
    status, is_public, kind, program_id, program_snapshot
  ) values (
    p_cohort_id, btrim(p_name), p_region, auth.uid(), p_language, p_timezone,
    p_description, p_website, p_start_date, p_end_date, p_max_students,
    p_status, coalesce(p_is_public, true), 'regional', p_program_id, v_copy
  ) on conflict (id) do nothing;
  if not found then
    return json_build_object('ok', false, 'message', 'This ID is already taken. Try again with another one');
  end if;

  -- tag the lead's own profile with this region
  update public.profiles set region = p_region where id = auth.uid();

  return json_build_object('ok', true, 'cohort_id', p_cohort_id);
end;
$$;

revoke all on function public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int,text,jsonb,text,boolean) from public, anon;
grant execute on function public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int,text,jsonb,text,boolean) to authenticated;

-- Same as before, and 0 seats means no limit. An empty value still means "keep".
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
    max_students = nullif(coalesce(p_max_students, max_students), 0),
    status       = coalesce(p_status,       status),
    is_public    = coalesce(p_is_public,    is_public)
  where id = p_cohort_id;

  return json_build_object('ok', true);
end;
$$;

-- Same as before. Attaching a program, also the same one again, takes a new copy.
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

  update public.cohorts set program_id = p_program_id, program_snapshot = public.program_copy(p_program_id)
  where id = p_cohort_id;
  if not found then
    return json_build_object('ok', false, 'message', 'Cohort not found');
  end if;

  return json_build_object('ok', true);
end;
$$;

notify pgrst, 'reload schema';
