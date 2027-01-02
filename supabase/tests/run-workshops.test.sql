-- Creating a workshop, its own copy of the program, and what counts as finished.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(37);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('f5000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'rw' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 4) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('f5000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;
create function pg_temp.modules(p_cohort text) returns text language sql as $$
  select string_agg(k, ',' order by k) from public.cohorts c,
    public.program_module_keys(c.program_snapshot -> 'sessions') k where c.id = p_cohort;
$$;

-- 1 and 2 are region leads, 3 an organizer, 4 a learner.
update public.profiles set role = 'region_lead' where id in (pg_temp.uid(1), pg_temp.uid(2));
update public.profiles set role = 'admin' where id = pg_temp.uid(3);
insert into public.admin_capabilities (admin_id, capability) values (pg_temp.uid(3), 'manage_cohort');
insert into public.program_templates (id, name, format, unit, length, sessions, created_by) values
  ('rw-mine', 'Mine', 'custom', 'day', 1, '[{"label":"Day 1","moduleKeys":["s01-w3"]}]', pg_temp.uid(1)),
  ('rw-other', 'Other', 'custom', 'day', 1, '[{"label":"Day 1","moduleKeys":["s01-w4"]}]', pg_temp.uid(2));

-- ── Creating ────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select is(public.create_regional_cohort('rw-a', ' Lagos Sprint ', 'west-africa', p_timezone => 'Africa/Lagos',
  p_start_date => '2027-03-01', p_end_date => '2027-03-02', p_program_id => 'developer-sprint', p_status => 'open') ->> 'ok',
  'true', 'a region lead creates a workshop');
select is((select name || ' ' || status || ' ' || kind || ' ' || program_id from public.cohorts where id = 'rw-a'),
  'Lagos Sprint open regional developer-sprint', 'with its program, open for applications');
select is((select program_snapshot ->> 'length' from public.cohorts where id = 'rw-a'), '2', 'it keeps a copy of the program');
select is((select progress_window_days from public.cohorts where id = 'rw-a'), null, 'and has no 14-day limit');
select is(public.create_regional_cohort('rw-b', 'Second', 'west-africa', p_program_id => 'developer-sprint',
  p_sessions => '[{"label":"Day 1","moduleKeys":["s01-w3","s01-w4"]},{"label":"Day 2","moduleKeys":["s03-w8"]}]') ->> 'ok',
  'true', 'they can run another one, with other courses');
select is((select status from public.cohorts where id = 'rw-b'), 'upcoming', 'not open yet unless they say so');
select is((select count(*)::int from public.cohorts where region_lead_id = auth.uid()), 2, 'both are theirs');
select is(public.create_regional_cohort('rw-c', 'Own program', 'west-africa', p_program_id => 'rw-mine') ->> 'ok', 'true', 'or use a program they made');
select is(public.create_regional_cohort('rw-old', 'Old call', 'europe') ->> 'ok', 'true', 'a call without a program still works');

select is(public.create_regional_cohort('rw-x', 'X', 'europe', p_program_id => 'rw-other') ->> 'message', 'Program not found', 'not someone else''s program');
select is(public.create_regional_cohort('rw-x', '  ', 'europe') ->> 'ok', 'false', 'a name is needed');
select is(public.create_regional_cohort('rw-a', 'Again', 'europe') ->> 'ok', 'false', 'an ID is used once');
select is((select name from public.cohorts where id = 'rw-a'), 'Lagos Sprint', 'and the first workshop is not changed');
select is(public.create_regional_cohort('rw-x', 'X', 'europe', p_status => 'completed') ->> 'ok', 'false', 'it cannot start out completed');
select is(public.create_regional_cohort('rw-x', 'X', 'europe', p_start_date => '2027-03-02', p_end_date => '2027-03-01') ->> 'ok', 'false', 'or end before it starts');
select is(public.create_regional_cohort('rw-x', 'X', 'europe', p_program_id => 'developer-sprint',
  p_sessions => '[{"label":"Day 1","moduleKeys":[]},{"label":"Day 2","moduleKeys":[]}]') ->> 'ok', 'false', 'it needs a course');
select is(public.create_regional_cohort('rw-x', 'X', 'europe', p_program_id => 'developer-sprint',
  p_sessions => '[{"label":"Day 1","moduleKeys":["s01-w3"]}]') ->> 'ok', 'false', 'and a session for each day');
select throws_ok($$select public.create_regional_cohort('rw-x', 'X', 'europe', p_program_id => 'developer-sprint',
  p_sessions => '[{"moduleKeys":["s09-w9"]},{"moduleKeys":[]}]')$$, '23514', null, 'with courses that exist');
select pg_temp.act_as(4);
select is(public.create_regional_cohort('rw-x', 'X', 'europe') ->> 'ok', 'false', 'a learner cannot create one');
reset role;
set local role anon;
select throws_ok($$select public.create_regional_cohort('rw-x', 'X', 'europe')$$, '42501', null, 'or a visitor');
reset role;
select is(pg_temp.modules('rw-a'), 's01-w3,s02-w5', 'the copy has the program''s courses');
select is(pg_temp.modules('rw-b'), 's01-w3,s01-w4,s03-w8', 'or the ones the host chose');

-- ── Editing a program ───────────────────────────────────────────────────────
insert into public.cohorts (id, name, kind, program_id) values ('rw-org', 'Organizer', 'organizer', 'rw-mine');
select is((select program_snapshot from public.cohorts where id = 'rw-org'), null, 'an organizer cohort follows its program');
set local role authenticated;
select pg_temp.act_as(1);
update public.program_templates set sessions = '[{"label":"Day 1","moduleKeys":["s03-w8"]}]' where id = 'rw-mine';
reset role;
select is((select string_agg(distinct module_key, ',') from public.cohort_program_lessons('rw-c')), 's01-w3', 'a running workshop does not change with its program');
select is((select string_agg(distinct module_key, ',') from public.cohort_program_lessons('rw-org')), 's03-w8', 'an organizer cohort does');
set local role authenticated;
select is(public.update_regional_cohort('rw-c', p_name => 'Renamed', p_max_students => 12) ->> 'ok', 'true', 'changing the details');
reset role;
select is(pg_temp.modules('rw-c'), 's01-w3', 'leaves the copy alone');
set local role authenticated;
select is(public.update_regional_cohort('rw-c', p_max_students => 0) ->> 'ok', 'true', 'seats can be set to no limit');
select is((select max_students from public.cohorts where id = 'rw-c'), null, 'again');
select is(public.attach_program_to_cohort('rw-c', 'rw-mine') ->> 'ok', 'true', 'attaching the program again');
reset role;
select is(pg_temp.modules('rw-c'), 's03-w8', 'takes a new copy');
update public.cohorts set program_id = 'developer-sprint' where id = 'rw-c';
select is(pg_temp.modules('rw-c'), 's01-w3,s02-w5', 'so does choosing another program in the admin area');
update public.cohorts set kind = 'organizer' where id = 'rw-c';
select is((select program_snapshot from public.cohorts where id = 'rw-c'), null, 'a cohort that is no longer regional follows its program again');

-- ── Finishing ───────────────────────────────────────────────────────────────
insert into public.enrollments (user_id, cohort_id) values (pg_temp.uid(4), 'rw-b');
insert into public.lesson_progress (user_id, lesson_id, stage, completed)
  select pg_temp.uid(4), id, stage, true from public.lesson_catalog where module_key in ('s01-w3', 's02-w5');
select is(public.has_finished_program(pg_temp.uid(4), 'rw-b'), false, 'the program''s own courses do not finish a workshop that runs others');
insert into public.lesson_progress (user_id, lesson_id, stage, completed)
  select pg_temp.uid(4), id, stage, true from public.lesson_catalog where module_key in ('s01-w4', 's03-w8');
select is(public.has_finished_program(pg_temp.uid(4), 'rw-b'), true, 'the chosen courses do');
select is((select count(*)::int from public.achievements where user_id = pg_temp.uid(4) and achievement_id = 'program_complete'), 1, 'and earn the badge');
select is((select count(*)::int from public.cohorts where kind = 'regional' and program_snapshot is null), 0, 'every workshop has a copy');

select * from finish();
rollback;
