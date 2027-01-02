-- Zcash Builders — Progress-based access
--
-- A learner keeps access by completing new lessons. Each one restarts their
-- period; repeating a lesson does not. Finishing the program ends the countdown.
--
-- It is OFF for every cohort: progress_window_days is empty. Keep it that way
-- until learners are warned and can reapply. The agreed period is 14 days.
-- Covered by supabase/tests/progress-access.test.sql.
--
-- Run after 20270102040000_program_lessons.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Columns ───────────────────────────────────────────────────────────────
alter table public.cohorts add column if not exists progress_window_days int
  constraint cohorts_progress_window_check check (progress_window_days between 1 and 365);
comment on column public.cohorts.progress_window_days is
  'Days a learner has to complete a new lesson before access ends. Empty means access does not end.';

alter table public.lesson_progress add column if not exists started_at timestamptz;

-- ── 2. Periods ───────────────────────────────────────────────────────────────
-- When a period starting now would end, or null when the cohort has no limit.
-- Nobody's period runs before their cohort has started.
create or replace function public.access_period_end(p_cohort_id text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest(now(), start_date::timestamptz) + make_interval(days => progress_window_days)
  from public.cohorts where id = p_cohort_id;
$$;

revoke all on function public.access_period_end(text) from public, anon, authenticated;

-- Checked from the date each time, so it does not depend on a scheduled job.
create or replace function public.has_course_access(p_user_id uuid, p_cohort_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments
    where user_id = p_user_id and cohort_id = p_cohort_id
      and (status = 'completed'
        or (status = 'active' and (access_expires_at is null or access_expires_at > now())))
  );
$$;

revoke all on function public.has_course_access(uuid, text) from public, anon, authenticated;

-- Setting or changing a cohort's period gives every learner who still has access
-- a full period from today. Clearing it means access does not end, including for
-- learners whose period had run out.
create or replace function public.apply_progress_window()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.enrollments set access_expires_at = public.access_period_end(new.id)
  where cohort_id = new.id and status = 'active'
    and (new.progress_window_days is null or access_expires_at is null or access_expires_at > now());
  return new;
end;
$$;

revoke all on function public.apply_progress_window() from public, anon, authenticated;

drop trigger if exists apply_progress_window on public.cohorts;
create trigger apply_progress_window
  after update of progress_window_days on public.cohorts
  for each row when (new.progress_window_days is distinct from old.progress_window_days)
  execute function public.apply_progress_window();

-- Same as before, and starts the first period. Someone whose period ran out
-- starts a new enrollment, and the old one is kept as history.
create or replace function public.enroll_builder(p_user_id uuid, p_cohort_id text, p_application_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.enrollments
    where user_id = p_user_id and cohort_id = p_cohort_id and status = 'completed'
  ) then
    return;
  end if;
  update public.enrollments set status = 'expired'
  where user_id = p_user_id and cohort_id = p_cohort_id
    and status = 'active' and access_expires_at <= now();
  insert into public.enrollments as e (user_id, cohort_id, application_id, access_expires_at)
  values (p_user_id, p_cohort_id, p_application_id, public.access_period_end(p_cohort_id))
  on conflict (user_id, cohort_id) where status = 'active'
    do update set application_id = coalesce(e.application_id, excluded.application_id);
end;
$$;

revoke all on function public.enroll_builder(uuid, text, uuid) from public, anon, authenticated;

-- ── 3. Finishing a program ───────────────────────────────────────────────────
-- Same badge as before, and marks the finished enrollments as completed, so
-- their access does not end. Runs after a lesson is completed or someone joins.
create or replace function public.award_finished_programs(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.enrollments set status = 'completed', access_expires_at = null
  where user_id = p_user_id and status = 'active'
    and (access_expires_at is null or access_expires_at > now())
    and public.has_finished_program(user_id, cohort_id);

  if exists (
    select 1 from public.enrollments e
    where e.user_id = p_user_id and e.status = 'completed'
      -- The full course has its own badge, 'graduate'.
      and exists (
        select 1 from public.lesson_catalog l
        where l.id not in (select item_id from public.cohort_program_lessons(e.cohort_id))
      )
  ) then
    perform public.award_achievement(p_user_id, 'program_complete');
  end if;
end;
$$;

revoke all on function public.award_finished_programs(uuid) from public, anon, authenticated;

-- ── 4. Starting and completing a lesson ──────────────────────────────────────
-- Records when a lesson was first opened. It does not restart the period.
create or replace function public.start_lesson(p_lesson_id text)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_stage text;
begin
  select stage into v_stage from public.lesson_catalog where id = p_lesson_id;
  if not found then
    select stage into v_stage from public.custom_lessons where id = p_lesson_id and published;
  end if;
  if v_stage is null then
    return json_build_object('ok', false, 'message', 'Unknown or unpublished lesson');
  end if;
  if not exists (
    select 1 from public.profiles where id = auth.uid() and public.has_course_access(id, cohort_id)
  ) then
    return json_build_object('ok', false, 'message', 'No access');
  end if;

  insert into public.lesson_progress as lp (user_id, lesson_id, stage, started_at)
  values (auth.uid(), p_lesson_id, v_stage, now())
  on conflict (user_id, lesson_id) do update set started_at = now()
    where lp.started_at is null and lp.completed is not true;
  return json_build_object('ok', true);
end;
$$;

revoke all on function public.start_lesson(text) from public, anon;
grant execute on function public.start_lesson(text) to authenticated;

-- Same as before, and needs access to the cohort being viewed. A first completion
-- restarts the period in each of the learner's cohorts whose program has the
-- lesson. Two requests at the same moment can no longer both award XP.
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
    access_expires_at = case when e.status = 'active' then public.access_period_end(e.cohort_id) end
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

revoke all on function public.complete_lesson(text) from public, anon;
grant execute on function public.complete_lesson(text) to authenticated;

-- ── 5. Learners read their progress but do not write it ──────────────────────
-- Otherwise they could restart their own period.
drop policy if exists "Users can manage their own progress" on public.lesson_progress;
drop policy if exists "Users can read their own progress" on public.lesson_progress;
create policy "Users can read their own progress"
  on public.lesson_progress for select to authenticated using (auth.uid() = user_id);

revoke all on public.lesson_progress from anon, authenticated;
grant select on public.lesson_progress to authenticated;

-- ── 6. Learners already here ─────────────────────────────────────────────────
update public.enrollments e set last_progress_at = (
  select max(lp.completed_at) from public.lesson_progress lp
  where lp.user_id = e.user_id and lp.completed
    and lp.lesson_id in (select item_id from public.cohort_program_lessons(e.cohort_id))
)
where e.last_progress_at is null;

do $$
begin
  perform public.award_finished_programs(p.id) from public.profiles p;
end;
$$;

notify pgrst, 'reload schema';
