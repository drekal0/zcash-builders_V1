-- Zcash Builders — Cohort health and extra time
--
-- Shows organizers who is active, at risk, out of time or finished in a cohort,
-- and lets them give a learner more time with a reason. Every extension is kept.
-- Covered by supabase/tests/cohort-health.test.sql.
--
-- Run after 20270102080000_organizer_cohorts.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. The record of extra time ──────────────────────────────────────────────
-- Read and written only through the functions below.
create table if not exists public.access_extensions (
  id             uuid primary key default gen_random_uuid(),
  enrollment_id  uuid not null references public.enrollments(id) on delete cascade,
  extended_by    uuid references public.profiles(id) on delete set null,
  reason         text not null check (char_length(btrim(reason)) between 3 and 500),
  old_end        timestamptz not null,
  new_end        timestamptz not null,
  created_at     timestamptz not null default now(),
  constraint access_extensions_longer check (new_end > old_end)
);

create index if not exists access_extensions_enrollment_idx on public.access_extensions (enrollment_id);

alter table public.access_extensions enable row level security;
revoke all on public.access_extensions from anon, authenticated;

-- ── 2. Extra time is not shortened ───────────────────────────────────────────
-- When a period starting now would end, or the end of any extra time if that is
-- later. Null when the cohort has no limit.
create or replace function public.access_end(p_enrollment_id uuid, p_cohort_id text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case when p.period_end is not null then greatest(
    p.period_end, (select max(new_end) from public.access_extensions where enrollment_id = p_enrollment_id)
  ) end
  from (select public.access_period_end(p_cohort_id) as period_end) p;
$$;

revoke all on function public.access_end(uuid, text) from public, anon, authenticated;

-- Same as before, and keeps extra time when a cohort's period changes.
create or replace function public.apply_progress_window()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.enrollments set access_expires_at = public.access_end(id, cohort_id)
  where cohort_id = new.id and status = 'active'
    and (new.progress_window_days is null or access_expires_at is null or access_expires_at > now());
  return new;
end;
$$;

-- Same as before, and keeps extra time when a lesson is completed.
create or replace function public.complete_lesson(p_lesson_id text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_xp      int;
  v_stage   text;
  v_cohort  text;
  v_first   boolean;
  v_total   int;
begin
  if auth.uid() is null then
    return json_build_object('ok', false, 'message', 'Not signed in');
  end if;

  select xp, stage into v_xp, v_stage
  from public.lesson_catalog where id = p_lesson_id;

  -- Custom lessons are editable, but only published lessons may be completed.
  -- Their XP and stage are read from the trusted database row, never the client.
  if v_xp is null then
    select xp, stage into v_xp, v_stage
    from public.custom_lessons
    where id = p_lesson_id and published;
  end if;

  if v_xp is null then
    return json_build_object('ok', false, 'message', 'Unknown or unpublished lesson');
  end if;

  select cohort_id into v_cohort from public.profiles where id = auth.uid();
  if v_cohort is null then
    return json_build_object('ok', false, 'message', 'Not enrolled');
  end if;
  if not public.has_course_access(auth.uid(), v_cohort) then
    return json_build_object('ok', false, 'message', 'Your access to this cohort has ended');
  end if;

  insert into public.lesson_progress as lp (user_id, lesson_id, stage, completed, completed_at)
  values (auth.uid(), p_lesson_id, v_stage, true, now())
  on conflict (user_id, lesson_id) do update
    set completed = true, completed_at = coalesce(lp.completed_at, now())
    where lp.completed is not true;
  v_first := found;

  if not v_first then
    -- Already completed before: no second award
    select xp into v_total from public.profiles where id = auth.uid();
    return json_build_object('ok', true, 'awarded', 0, 'xp', coalesce(v_total, 0), 'already', true);
  end if;

  update public.enrollments e set
    last_progress_at  = now(),
    access_expires_at = case when e.status = 'active' then public.access_end(e.id, e.cohort_id) end
  where e.user_id = auth.uid()
    and public.has_course_access(e.user_id, e.cohort_id) and e.status <> 'expired'
    and p_lesson_id in (select item_id from public.cohort_program_lessons(e.cohort_id));

  -- First completion: award XP. The guard trigger permits the change only while
  -- this transaction-local flag is set, so the client cannot award XP itself.
  perform set_config('app.award_xp', 'on', true);
  update public.profiles
    set xp = coalesce(xp, 0) + v_xp
  where id = auth.uid()
  returning xp into v_total;
  perform set_config('app.award_xp', '', true);

  return json_build_object('ok', true, 'awarded', v_xp, 'xp', coalesce(v_total, 0), 'already', false);
end;
$$;

-- ── 3. Giving someone more time ──────────────────────────────────────────────
-- Adds days to the end date, or counts from now when access has already ended.
create or replace function public.extend_access(p_enrollment_id uuid, p_days int, p_reason text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_enrollment  public.enrollments%rowtype;
  v_cohort      public.cohorts%rowtype;
  v_taken       int;
  v_new_end     timestamptz;
begin
  if not public.can_manage_cohorts() then
    return json_build_object('ok', false, 'message', 'You need the "Manage cohort" permission to do this');
  end if;
  if p_days is null or p_days not between 1 and 90 then
    return json_build_object('ok', false, 'message', 'Choose between 1 and 90 days');
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 500 then
    return json_build_object('ok', false, 'message', 'Give a reason of 3 to 500 characters');
  end if;

  -- Cohort first, in the same order as accepting someone, so the two cannot block each other.
  select c.* into v_cohort from public.cohorts c
  join public.enrollments e on e.cohort_id = c.id
  where e.id = p_enrollment_id
  for update of c;
  select * into v_enrollment from public.enrollments where id = p_enrollment_id for update;
  if v_enrollment.id is null then
    return json_build_object('ok', false, 'message', 'Learner not found');
  end if;
  if v_enrollment.status = 'expired' then
    return json_build_object('ok', false, 'message', 'This enrollment is closed. The learner can apply again');
  end if;
  if v_enrollment.status = 'completed' or v_enrollment.access_expires_at is null then
    return json_build_object('ok', false, 'message', 'This learner''s access does not end');
  end if;

  -- Someone whose access ended gave up their seat.
  if v_enrollment.access_expires_at <= now() then
    v_taken := public.cohort_seats_taken(v_cohort.id);
    if v_taken >= v_cohort.max_students then
      return json_build_object('ok', false, 'message',
        v_cohort.name || ' is full (' || v_taken || ' of ' || v_cohort.max_students || ' seats). Add seats first.');
    end if;
  end if;

  v_new_end := greatest(now(), v_enrollment.access_expires_at) + make_interval(days => p_days);
  insert into public.access_extensions (enrollment_id, extended_by, reason, old_end, new_end)
  values (p_enrollment_id, auth.uid(), btrim(p_reason), v_enrollment.access_expires_at, v_new_end);
  update public.enrollments set access_expires_at = v_new_end where id = p_enrollment_id;

  return json_build_object('ok', true, 'access_expires_at', v_new_end);
end;
$$;

revoke all on function public.extend_access(uuid, int, text) from public, anon;
grant execute on function public.extend_access(uuid, int, text) to authenticated;

-- ── 4. Cohort health ─────────────────────────────────────────────────────────
-- One row per learner, from their current enrollment or else their latest one.
-- At risk means 3 days or less, when the learner is warned too (WARNING_DAYS in
-- src/lib/curriculum/pace.ts). People who run the cohort are not learners.
create or replace function public.cohort_health(p_cohort_id text)
returns table (
  enrollment_id      uuid,
  name               text,
  health             text,
  lessons_done       int,
  lessons_total      int,
  enrolled_at        timestamptz,
  last_progress_at   timestamptz,
  access_expires_at  timestamptz,
  can_extend         boolean,
  extensions         json
)
language sql stable security definer set search_path = '' as $$
  with lessons as (
    select item_id from public.cohort_program_lessons(p_cohort_id) where kind = 'lesson'
  ), learners as (
    select distinct on (e.user_id) e.*, p.name as learner
    from public.enrollments e
    join public.profiles p on p.id = e.user_id
    join public.cohorts c on c.id = e.cohort_id
    where e.cohort_id = p_cohort_id and public.can_manage_cohorts()
      and coalesce(p.role, '') not in ('mentor', 'admin', 'admin+student')
      and c.region_lead_id is distinct from e.user_id
    order by e.user_id, (e.status <> 'expired') desc, e.enrolled_at desc
  )
  select l.id, l.learner,
    case
      when l.status = 'completed' then 'completed'
      when l.status = 'expired' or l.access_expires_at <= now() then 'expired'
      when l.access_expires_at <= now() + interval '3 days' then 'at_risk'
      else 'active'
    end,
    (select count(*) from public.lesson_progress lp
     where lp.user_id = l.user_id and lp.completed and lp.lesson_id in (select item_id from lessons))::int,
    (select count(*) from lessons)::int,
    l.enrolled_at, l.last_progress_at, l.access_expires_at,
    l.status = 'active' and l.access_expires_at is not null,
    (select coalesce(json_agg(json_build_object(
        'by', b.name, 'reason', x.reason, 'old_end', x.old_end, 'new_end', x.new_end, 'created_at', x.created_at
      ) order by x.created_at desc), '[]')
     from public.access_extensions x
     join public.enrollments xe on xe.id = x.enrollment_id
     left join public.profiles b on b.id = x.extended_by
     where xe.user_id = l.user_id and xe.cohort_id = l.cohort_id)
  from learners l
  order by l.access_expires_at nulls last, l.learner;
$$;

revoke all on function public.cohort_health(text) from public, anon;
grant execute on function public.cohort_health(text) to authenticated;

notify pgrst, 'reload schema';
