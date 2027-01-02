-- What is in a cohort's program, when it is finished, and the badge for it.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(26);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('c1000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'pl' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 5) as n;
insert into public.cohorts (id, name, program_id) values
  ('pl-sprint', 'Sprint', 'developer-sprint'), ('pl-full', 'Full', 'developer-residency-8w'), ('pl-none', 'None', null);
update public.profiles set cohort_id = 'pl-sprint' where id = 'c1000000-0000-0000-0000-000000000001';
update public.profiles set cohort_id = 'pl-full'   where id = 'c1000000-0000-0000-0000-000000000002';

create function pg_temp.items(c text, k text) returns int language sql as $$
  select count(*)::int from public.cohort_program_lessons(c) where kind = k;
$$;
create function pg_temp.badges(n int) returns text language sql as $$
  select coalesce(string_agg(achievement_id, ' ' order by achievement_id), 'none') from public.achievements
  where user_id = ('c1000000-0000-0000-0000-00000000000' || n)::uuid and achievement_id in ('program_complete', 'graduate');
$$;
-- Completes every lesson of some modules, except the ones named.
create function pg_temp.finish(n int, modules text[], except_ids text[] default '{}') returns void language sql as $$
  insert into public.lesson_progress (user_id, lesson_id, stage, completed, completed_at)
  select ('c1000000-0000-0000-0000-00000000000' || n)::uuid, id, stage, true, now()
  from public.lesson_catalog where module_key = any (modules) and id <> all (except_ids)
  on conflict (user_id, lesson_id) do nothing;
$$;

-- ── The catalog ─────────────────────────────────────────────────────────────
select is((select count(*)::int from public.lesson_catalog where module_key is null), 0, 'every lesson has a module');
select is((select count(*)::int from public.lab_catalog where module_key is null), 0, 'every lab has a module');
select is((select count(distinct module_key)::int from public.lab_catalog), (select count(*)::int from public.lab_catalog),
  'no module has two labs');

-- ── What is in a program ────────────────────────────────────────────────────
select is(pg_temp.items('pl-sprint', 'lesson'),
  (select count(*)::int from public.lesson_catalog where module_key in ('s01-w3', 's02-w5')), 'a sprint has only its own lessons');
select is(pg_temp.items('pl-sprint', 'lab'), 2, 'and its own labs');
select is(pg_temp.items('pl-full', 'lesson'), (select count(*)::int from public.lesson_catalog), 'the 8-week program has every lesson');
select is(pg_temp.items('pl-none', 'lesson'), pg_temp.items('pl-full', 'lesson'), 'a cohort without a program runs the 8-week one');
select is(pg_temp.items('missing', 'lesson'), 0, 'an unknown cohort has nothing');
select is(public.has_finished_program('c1000000-0000-0000-0000-000000000001', 'missing'), false, 'and cannot be finished');

-- ── Admin-written lessons ───────────────────────────────────────────────────
insert into public.custom_lessons (id, stage, week, title, xp, published, module_key) values
  ('c-pl-in', '01', 3, 'In the sprint', 0, true, 's01-w3'),
  ('c-pl-draft', '01', 3, 'Draft', 10, false, 's01-w3'),
  ('c-pl-out', '00', 1, 'Another module', 10, true, 's00-w1'),
  ('c-pl-loose', '01', 3, 'No module', 10, true, null);
select is(
  (select string_agg(item_id, ' ') from public.cohort_program_lessons('pl-sprint') where item_id like 'c-pl-%'),
  'c-pl-in', 'only published lessons in the program''s modules are added');

-- ── Finishing ───────────────────────────────────────────────────────────────
select pg_temp.finish(1, array['s01-w3', 's02-w5']);
select is(public.has_finished_program('c1000000-0000-0000-0000-000000000001', 'pl-sprint'), false,
  'a program is not finished while an added lesson is left');
select is(pg_temp.badges(1), 'none', 'so there is no badge yet');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-000000000001', true);
select is(public.complete_lesson('c-pl-in') ->> 'ok', 'true', 'the learner completes the last lesson, worth no XP');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select is(public.has_finished_program('c1000000-0000-0000-0000-000000000001', 'pl-sprint'), true, 'the program is finished');
select is(pg_temp.badges(1), 'program_complete', 'finishing a sprint earns the program badge, not graduate');

-- ── The full course ─────────────────────────────────────────────────────────
delete from public.custom_lessons where id like 'c-pl-%';
select pg_temp.finish(2, (select array_agg(distinct module_key) from public.lesson_catalog));
select is(public.has_finished_program('c1000000-0000-0000-0000-000000000002', 'pl-full'), true, 'the full course can be finished');
update public.profiles set xp = 1 where id = 'c1000000-0000-0000-0000-000000000002';
select is(pg_temp.badges(2), 'graduate', 'the full course earns graduate, not the program badge');

-- ── Joining, other cohorts and ended enrollments ────────────────────────────
select pg_temp.finish(3, array['s01-w3', 's02-w5']);
select is(pg_temp.badges(3), 'none', 'finishing lessons without joining earns no program badge');
update public.profiles set cohort_id = 'pl-sprint' where id = 'c1000000-0000-0000-0000-000000000003';
select is(pg_temp.badges(3), 'program_complete', 'joining after the lessons are done earns it');

update public.profiles set cohort_id = 'pl-sprint' where id = 'c1000000-0000-0000-0000-000000000004';
update public.profiles set cohort_id = 'pl-full' where id = 'c1000000-0000-0000-0000-000000000004';
select pg_temp.finish(4, array['s01-w3', 's02-w5']);
select is(pg_temp.badges(4), 'program_complete', 'it is earned while viewing another cohort');

update public.profiles set cohort_id = 'pl-sprint' where id = 'c1000000-0000-0000-0000-000000000005';
update public.profiles set cohort_id = null where id = 'c1000000-0000-0000-0000-000000000005';
select pg_temp.finish(5, array['s01-w3', 's02-w5']);
select is(pg_temp.badges(5), 'none', 'it is not earned after the enrollment ended');

-- ── Modules must be real ────────────────────────────────────────────────────
select throws_ok($$update public.program_templates set sessions = '[{"moduleKeys":["s01-w3","s09-w9"]}]', length = 1
  where id = 'developer-sprint'$$, '23514', 'These modules do not exist: s09-w9', 'a program cannot use an unknown module');
select throws_ok($$insert into public.custom_lessons (id, stage, week, title, module_key) values ('c-pl-x', '02', 5, 'X', 's01-w3')$$,
  '23514', null, 'a lesson cannot join a module of another stage');
select lives_ok($$insert into public.custom_lessons (id, stage, week, title, module_key) values ('c-pl-x', '01', 3, 'X', 's01-w3')$$,
  'a lesson can join a module of its own stage');

-- An old program saved before sessions were checked must not stop lessons being completed.
alter table public.program_templates drop constraint program_templates_sessions_check;
update public.program_templates set sessions = '{"bad":1}' where id = 'developer-sprint';
update public.cohorts set program_snapshot = null where id = 'pl-sprint';
select is(pg_temp.items('pl-sprint', 'lesson'), 0, 'a malformed program is treated as empty');

select ok(
  not has_function_privilege('authenticated', 'public.award_finished_programs(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.has_finished_program(uuid,text)', 'execute'),
  'learners cannot call the award functions');

select * from finish();
rollback;
