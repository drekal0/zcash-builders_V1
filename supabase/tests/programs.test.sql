-- Programs: who can create, change, delete and attach them, and what is checked.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(27);

insert into public.cohorts (id, name) values ('prog-a', 'Program A'), ('prog-b', 'Program B');
insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('a0000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'prog' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 4) as n;
update public.profiles set role = 'region_lead'
where id in ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002');
update public.profiles set role = 'admin' where id = 'a0000000-0000-0000-0000-000000000003';
insert into public.admin_capabilities (admin_id, capability) values ('a0000000-0000-0000-0000-000000000003', 'manage_cohort');
update public.cohorts set region_lead_id = 'a0000000-0000-0000-0000-000000000001' where id = 'prog-a';
update public.cohorts set region_lead_id = 'a0000000-0000-0000-0000-000000000002' where id = 'prog-b';

create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000' || n, true);
$$;
-- Saves a one-session program by default, as the signed-in person.
create function pg_temp.save(p_id text, p_sessions jsonb default '[{"label":"Day 1","moduleKeys":["s01-w3"]}]', p_length int default 1)
returns void language sql as $$
  insert into public.program_templates (id, name, format, unit, length, sessions, created_by)
  values (p_id, p_id, 'custom', 'day', p_length, p_sessions, auth.uid());
$$;

select is((select count(*)::int from public.program_templates where is_preset), 4, 'the four presets exist');
select ok(not has_function_privilege('anon', 'public.attach_program_to_cohort(text,text)', 'execute'),
  'signed-out visitors cannot attach a program');

-- ── Saving ──────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(4);
select throws_ok($$select pg_temp.save('prog-student')$$, '42501', null, 'a learner cannot create a program');

select pg_temp.act_as(1);
select lives_ok($$select pg_temp.save('prog-mine')$$, 'a region lead can create a program');
select throws_ok($$select pg_temp.save('prog-bad', '[{"label":"Day 1","moduleKeys":["s01-w3"]}]', 2)$$,
  '23514', null, 'the length must match the sessions');
select throws_ok($$select pg_temp.save('prog-bad', '[{"moduleKeys":["s01-w3"]},{"moduleKeys":["s01-w3"]}]', 2)$$,
  '23514', null, 'a module cannot appear twice');
select throws_ok($$select pg_temp.save('prog-bad', '[{"moduleKeys":[]}]')$$,
  '23514', null, 'a program needs at least one module');
select throws_ok($$select pg_temp.save('prog-bad', '[{"label":"Day 1"}]')$$,
  '23514', null, 'each session needs a module list');
select throws_ok($$select pg_temp.save('prog-bad', '["s01-w3"]')$$,
  '23514', null, 'sessions must be objects');
select lives_ok(
  $$update public.program_templates set length = 2,
      sessions = '[{"moduleKeys":["s01-w3"]},{"moduleKeys":["s02-w5"]}]' where id = 'prog-mine'$$,
  'a region lead can edit their program');
select throws_ok(
  $$update public.program_templates set created_by = 'a0000000-0000-0000-0000-000000000002' where id = 'prog-mine'$$,
  '42501', null, 'a region lead cannot hand their program to someone else');
update public.program_templates set name = 'Changed' where id = 'developer-sprint';
select is((select name from public.program_templates where id = 'developer-sprint'), 'Developer Sprint',
  'a region lead cannot edit a preset');

-- ── Attaching ───────────────────────────────────────────────────────────────
select is(public.attach_program_to_cohort('prog-a', 'prog-mine') ->> 'ok', 'true',
  'a region lead can attach their program to their cohort');
select is((select program_id from public.cohorts where id = 'prog-a'), 'prog-mine', 'the cohort now runs it');
select is(public.attach_program_to_cohort('prog-b', 'prog-mine') ->> 'ok', 'false',
  'a region lead cannot change another cohort');

select pg_temp.act_as(2);
select is(public.attach_program_to_cohort('prog-b', 'prog-mine') ->> 'ok', 'false',
  'a region lead cannot attach another lead''s program');
select is(public.attach_program_to_cohort('prog-b', 'developer-sprint') ->> 'ok', 'true',
  'a region lead can attach a preset');
select is(public.attach_program_to_cohort('prog-b', 'missing') ->> 'ok', 'false', 'an unknown program is refused');
update public.program_templates set name = 'Changed' where id = 'prog-mine';
delete from public.program_templates where id = 'prog-mine';
select is((select name from public.program_templates where id = 'prog-mine'), 'prog-mine',
  'a region lead cannot edit or delete another lead''s program');

select pg_temp.act_as(4);
select is(public.attach_program_to_cohort('prog-a', 'developer-sprint') ->> 'ok', 'false',
  'a learner cannot attach a program');

select pg_temp.act_as(3);
select is(public.attach_program_to_cohort('prog-b', 'prog-mine') ->> 'ok', 'true',
  'an admin can attach any program to any cohort');
select is(public.attach_program_to_cohort('missing', 'prog-mine') ->> 'ok', 'false', 'an unknown cohort is refused');

-- ── Deleting ────────────────────────────────────────────────────────────────
select pg_temp.act_as(1);
select throws_ok($$delete from public.program_templates where id = 'prog-mine'$$,
  '23503', null, 'a program in use cannot be deleted');
select is((select program_id from public.cohorts where id = 'prog-a'), 'prog-mine', 'the cohort keeps its program');
select lives_ok($$select public.attach_program_to_cohort('prog-a', 'developer-sprint')$$, 'a cohort can switch programs');
select pg_temp.act_as(3);
select public.attach_program_to_cohort('prog-b', 'developer-sprint');
select pg_temp.act_as(1);
delete from public.program_templates where id = 'prog-mine';
select is((select count(*)::int from public.program_templates where id = 'prog-mine'), 0,
  'a program no cohort uses can be deleted');
delete from public.program_templates where id = 'developer-sprint';
select is((select count(*)::int from public.program_templates where is_preset), 4, 'presets cannot be deleted');

select * from finish();
rollback;
