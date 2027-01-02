-- Zcash Builders — Program lessons
--
-- Tells the database which module each lesson and lab belongs to, so it can work
-- out what is in a cohort's program and whether a learner has finished it.
-- Lets admin-written lessons join a module, checks that modules exist, and awards a badge for finishing a
-- program that is shorter than the full course. 'graduate' stays for the full
-- course. Covered by supabase/tests/program-lessons.test.sql, and the module keys
-- are checked against outline.ts by src/lib/curriculum/catalog.test.mjs.
--
-- Run after 20270102030000_enrollments.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. The module of each lesson and lab ─────────────────────────────────────
alter table public.lesson_catalog add column if not exists module_key text;
alter table public.lab_catalog    add column if not exists module_key text;

update public.lesson_catalog c set module_key = v.module_key
from (values
  ('l-00-01', 's00-w1'),
  ('l-00-02', 's00-w1'),
  ('l-00-03', 's00-w1'),
  ('l-00-04', 's00-w1'),
  ('l-00-05', 's00-w1'),
  ('l-00-06', 's00-w2'),
  ('l-00-07', 's00-w2'),
  ('l-00-08', 's00-w2'),
  ('l-00-09', 's00-w2'),
  ('l-00-10', 's00-w2'),
  ('l-00-11', 's00-w2'),
  ('l-01-01', 's01-w3'),
  ('l-01-02', 's01-w3'),
  ('l-01-03', 's01-w3'),
  ('l-01-04', 's01-w3'),
  ('l-01-05', 's01-w3'),
  ('l-01-06', 's01-w3'),
  ('l-01-07', 's01-w3'),
  ('l-01-08', 's01-w4'),
  ('l-01-09', 's01-w4'),
  ('l-01-10', 's01-w4'),
  ('l-01-11', 's01-w4'),
  ('l-01-12', 's01-w4'),
  ('l-01-13', 's01-w4'),
  ('l-01-14', 's01-w4'),
  ('l-02-01', 's02-w5'),
  ('l-02-02', 's02-w5'),
  ('l-02-03', 's02-w5'),
  ('l-02-04', 's02-w5'),
  ('l-02-05', 's02-w5'),
  ('l-02-06', 's02-w5'),
  ('l-02-07', 's02-w6a'),
  ('l-02-08', 's02-w6a'),
  ('l-02-09', 's02-w6a'),
  ('l-02-10', 's02-w6a'),
  ('l-02-11', 's02-w6a'),
  ('l-02-12', 's02-w6a'),
  ('l-02-13', 's02-w6a'),
  ('l-02-14', 's02-w6a'),
  ('l-02-15', 's02-w6b'),
  ('l-02-16', 's02-w6b'),
  ('l-02-17', 's02-w6b'),
  ('l-02-18', 's02-w6b'),
  ('l-02-19', 's02-w6b'),
  ('l-03-01', 's03-w7a'),
  ('l-03-02', 's03-w7a'),
  ('l-03-03', 's03-w7a'),
  ('l-03-04', 's03-w7a'),
  ('l-03-05', 's03-w7a'),
  ('l-03-06', 's03-w7a'),
  ('l-03-07', 's03-w7a'),
  ('l-03-15', 's03-w7b'),
  ('l-03-16', 's03-w7b'),
  ('l-03-17', 's03-w7b'),
  ('l-03-18', 's03-w7b'),
  ('l-03-19', 's03-w7b'),
  ('l-03-08', 's03-w8'),
  ('l-03-09', 's03-w8'),
  ('l-03-10', 's03-w8'),
  ('l-03-11', 's03-w8'),
  ('l-03-12', 's03-w8'),
  ('l-03-13', 's03-w8'),
  ('l-03-14', 's03-w8')
) as v (id, module_key)
where c.id = v.id and c.module_key is distinct from v.module_key;

update public.lab_catalog c set module_key = v.module_key
from (values
  ('lab-00', 's00-w1'),
  ('lab-01', 's01-w3'),
  ('lab-06', 's01-w4'),
  ('lab-02', 's02-w5'),
  ('lab-03', 's02-w6a'),
  ('lab-07', 's02-w6b'),
  ('lab-04', 's03-w7a'),
  ('lab-08', 's03-w7b'),
  ('lab-05', 's03-w8')
) as v (id, module_key)
where c.id = v.id and c.module_key is distinct from v.module_key;

-- Optional. An admin-written lesson without a module is not part of any program.
alter table public.custom_lessons add column if not exists module_key text;

-- The modules in a program's sessions. Anything malformed is treated as empty.
create or replace function public.program_module_keys(p_sessions jsonb)
returns setof text language sql immutable set search_path = '' as $$
  select distinct k.key
  from jsonb_array_elements(
    case when jsonb_typeof(p_sessions) = 'array' then p_sessions else '[]'::jsonb end) s
  cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(s -> 'moduleKeys') = 'array' then s -> 'moduleKeys' else '[]'::jsonb end) as k (key);
$$;

revoke all on function public.program_module_keys(jsonb) from public, anon, authenticated;

-- Checked when a program or lesson is saved. Rows that already exist are left alone.
create or replace function public.check_program_modules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_unknown text;
begin
  select string_agg(k, ', ') into v_unknown from public.program_module_keys(new.sessions) k
  where not exists (select 1 from public.lesson_catalog l where l.module_key = k);
  if v_unknown is not null then
    raise exception 'These modules do not exist: %', v_unknown using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.check_program_modules() from public, anon, authenticated;

drop trigger if exists check_program_modules on public.program_templates;
create trigger check_program_modules
  after insert or update of sessions on public.program_templates
  for each row execute function public.check_program_modules();

create or replace function public.check_custom_lesson_module()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.lesson_catalog l where l.module_key = new.module_key and l.stage = new.stage
  ) then
    raise exception 'Module % is not in stage %', new.module_key, new.stage using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.check_custom_lesson_module() from public, anon, authenticated;

drop trigger if exists check_custom_lesson_module on public.custom_lessons;
create trigger check_custom_lesson_module
  after insert or update of module_key, stage on public.custom_lessons
  for each row when (new.module_key is not null) execute function public.check_custom_lesson_module();

-- ── 2. What is in a cohort's program ─────────────────────────────────────────
-- A cohort without a program runs the 8-week residency, the same as in the app
-- (DEFAULT_PROGRAM_ID in src/lib/curriculum/programs.ts). Admin-written labs are
-- completed like lessons, so they count as lessons here.
create or replace function public.cohort_program_lessons(p_cohort_id text)
returns table (item_id text, kind text, module_key text)
language sql stable security definer set search_path = '' as $$
  with modules as (
    select k.key
    from public.cohorts c
    join public.program_templates t on t.id = coalesce(c.program_id, 'developer-residency-8w')
    cross join lateral public.program_module_keys(t.sessions) as k (key)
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

-- ── 3. Finishing a program ───────────────────────────────────────────────────
-- Finished means every lesson in the program is complete, the rule 'graduate'
-- already uses. Labs are not required.
create or replace function public.has_finished_program(p_user_id uuid, p_cohort_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) > 0 and bool_and(exists (
    select 1 from public.lesson_progress lp
    where lp.user_id = p_user_id and lp.lesson_id = i.item_id and lp.completed
  ))
  from public.cohort_program_lessons(p_cohort_id) i
  where i.kind = 'lesson';
$$;

revoke all on function public.has_finished_program(uuid, text) from public, anon, authenticated;

-- Looks at every cohort the learner is in, not only the one they are viewing.
create or replace function public.award_finished_programs(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.enrollments e
    where e.user_id = p_user_id and e.status <> 'expired'
      and public.has_finished_program(e.user_id, e.cohort_id)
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

create or replace function public.award_finished_programs_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.award_finished_programs(new.user_id);
  return new;
end;
$$;

revoke all on function public.award_finished_programs_trigger() from public, anon, authenticated;

drop trigger if exists award_finished_programs_after_lesson on public.lesson_progress;
create trigger award_finished_programs_after_lesson
  after insert or update of completed on public.lesson_progress
  for each row when (new.completed) execute function public.award_finished_programs_trigger();

-- Someone may join a workshop after already completing all of its lessons.
drop trigger if exists award_finished_programs_after_enrollment on public.enrollments;
create trigger award_finished_programs_after_enrollment
  after insert on public.enrollments
  for each row execute function public.award_finished_programs_trigger();

-- Anyone who has already finished their program gets the badge now.
do $$
begin
  perform public.award_finished_programs(p.id) from public.profiles p;
end;
$$;

notify pgrst, 'reload schema';
