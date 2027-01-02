-- Cohort health, and giving learners extra time. The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(43);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('f4000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'ch' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 9) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('f4000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;

-- 1 organizer, 2 admin without the permission, 3 region lead of another cohort,
-- 4 active, 5 at risk, 6 out of time, 7 finished, 8 a mentor, 9 returned.
insert into public.cohorts (id, name, kind, program_id, max_students) values
  ('ch-a', 'Health', 'organizer', 'developer-sprint', 10), ('ch-r', 'Regional', 'regional', 'developer-sprint', null);
update public.cohorts set region_lead_id = pg_temp.uid(3) where id = 'ch-r';
update public.profiles set name = 'P' || right(id::text, 1) where id::text like 'f4000000%';
update public.profiles set cohort_id = 'ch-a' where id in (select pg_temp.uid(n) from generate_series(4, 9) n);
update public.profiles set cohort_id = 'ch-r' where id = pg_temp.uid(2);
update public.profiles set role = 'admin' where id in (pg_temp.uid(1), pg_temp.uid(2));
update public.profiles set role = 'region_lead' where id = pg_temp.uid(3);
update public.profiles set role = 'mentor' where id = pg_temp.uid(8);
insert into public.admin_capabilities (admin_id, capability) values (pg_temp.uid(1), 'manage_cohort');
create function pg_temp.enr(n int) returns uuid language sql security definer as $$
  select id from public.enrollments where user_id = ('f4000000-0000-0000-0000-00000000000' || n)::uuid and status <> 'expired';
$$;
create function pg_temp.ends(n int) returns timestamptz language sql security definer as $$
  select access_expires_at from public.enrollments where user_id = ('f4000000-0000-0000-0000-00000000000' || n)::uuid and status <> 'expired';
$$;
create function pg_temp.health(n int) returns text language sql as $$
  select health from public.cohort_health('ch-a') where name = 'P' || n;
$$;
update public.enrollments set access_expires_at = now() + interval '2 days' where user_id = pg_temp.uid(5);
update public.enrollments set access_expires_at = now() - interval '1 day' where user_id in (pg_temp.uid(6), pg_temp.uid(9));
update public.enrollments set status = 'completed', access_expires_at = null where user_id = pg_temp.uid(7);
select public.enroll_builder(pg_temp.uid(9), 'ch-a');

-- ── Health ──────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select is(pg_temp.health(4), 'active', 'someone with time left is active');
select is(pg_temp.health(5), 'at_risk', 'someone with 3 days or less is at risk');
select is(pg_temp.health(6), 'expired', 'someone out of time is shown as expired');
select is(pg_temp.health(7), 'completed', 'someone who finished is completed');
select is(pg_temp.health(8), null, 'a mentor is not a learner');
select is(pg_temp.health(9), 'active', 'someone who returned is shown as they are now');
select is((select count(*)::int from public.cohort_health('ch-a')), 5, 'each learner is listed once');
select is((select lessons_done from public.cohort_health('ch-a') where name = 'P4'), 0, 'nobody starts with lessons done');
select ok((select lessons_total > 0 from public.cohort_health('ch-a') where name = 'P4'), 'the program''s lessons are counted');
select is((select string_agg(name, ',' order by name) from public.cohort_health('ch-a') where can_extend), 'P4,P5,P6,P9', 'a finished learner needs no extra time');
select pg_temp.act_as(2);
select is((select count(*)::int from public.cohort_health('ch-a')), 0, 'an admin without the permission sees nobody');
select pg_temp.act_as(3);
select is((select count(*)::int from public.cohort_health('ch-a')), 0, 'nor does a region lead');
select pg_temp.act_as(4);
select is((select count(*)::int from public.cohort_health('ch-a')), 0, 'nor a learner');
reset role;
set local role anon;
select throws_ok($$select * from public.cohort_health('ch-a')$$, '42501', null, 'visitors cannot ask');
select throws_ok($$select public.extend_access(gen_random_uuid(), 7, 'please')$$, '42501', null, 'or extend');
reset role;

-- ── Who can give extra time ─────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(2);
select is(public.extend_access(pg_temp.enr(4), 7, 'Was ill') ->> 'ok', 'false', 'an admin without the permission cannot');
select pg_temp.act_as(3);
select is(public.extend_access(pg_temp.enr(4), 7, 'Was ill') ->> 'ok', 'false', 'a region lead cannot');
select pg_temp.act_as(4);
select is(public.extend_access(pg_temp.enr(4), 7, 'Was ill') ->> 'ok', 'false', 'a learner cannot help themselves');
select throws_ok($$insert into public.access_extensions (enrollment_id, reason, old_end, new_end) values (pg_temp.enr(4), 'mine', now(), now() + interval '1 day')$$, '42501', null, 'or write a record');
select throws_ok($$select * from public.access_extensions$$, '42501', null, 'or read the records');
select pg_temp.act_as(1);
select is(public.extend_access(pg_temp.enr(4), 0, 'Was ill') ->> 'ok', 'false', 'at least one day');
select is(public.extend_access(pg_temp.enr(4), 91, 'Was ill') ->> 'ok', 'false', 'at most 90');
select is(public.extend_access(pg_temp.enr(4), 7, '  ') ->> 'ok', 'false', 'a reason is needed');
select is(public.extend_access(gen_random_uuid(), 7, 'Was ill') ->> 'message', 'Learner not found', 'the learner must exist');
select is(public.extend_access(pg_temp.enr(7), 7, 'Was ill') ->> 'ok', 'false', 'a finished learner is refused');

-- ── Extra time ──────────────────────────────────────────────────────────────
select is(public.extend_access(pg_temp.enr(5), 30, ' Was ill ') ->> 'ok', 'true', 'the organizer gives time');
select is(pg_temp.ends(5), now() + interval '32 days', 'it is added to the days left');
select is(pg_temp.health(5), 'active', 'and they are no longer at risk');
select is((select extensions -> 0 ->> 'reason' from public.cohort_health('ch-a') where name = 'P5'), 'Was ill', 'the reason is kept');
select is((select extensions -> 0 ->> 'by' from public.cohort_health('ch-a') where name = 'P5'), 'P1', 'with who gave it');
reset role;
select is((select old_end from public.access_extensions where enrollment_id = pg_temp.enr(5)), now() + interval '2 days', 'and the old date');

set local role authenticated;
select pg_temp.act_as(5);
select is(public.complete_lesson((select id from public.lesson_catalog where module_key = 's01-w3' order by id limit 1)) ->> 'ok', 'true', 'they complete a lesson');
select is(pg_temp.ends(5), now() + interval '32 days', 'which does not shorten their extra time');
select pg_temp.act_as(4);
select is(public.complete_lesson((select id from public.lesson_catalog where module_key = 's01-w3' order by id limit 1)) ->> 'ok', 'true', 'someone without extra time completes one');
select is(pg_temp.ends(4), now() + interval '14 days', 'and gets a normal period');
reset role;
update public.cohorts set progress_window_days = 7 where id = 'ch-a';
select is(pg_temp.ends(5), now() + interval '32 days', 'a shorter period keeps the extra time');
select is(pg_temp.ends(4), now() + interval '7 days', 'and applies to everyone else');

-- ── Access that has ended ───────────────────────────────────────────────────
select is(public.has_course_access(pg_temp.uid(6), 'ch-a'), false, 'someone is out of time');
update public.cohorts set max_students = public.cohort_seats_taken('ch-a') where id = 'ch-a';
set local role authenticated;
select pg_temp.act_as(1);
select ok(public.extend_access(pg_temp.enr(6), 7, 'Back from leave') ->> 'message' like 'Health is full%', 'a full cohort has no seat for them');
reset role;
update public.cohorts set max_students = max_students + 1 where id = 'ch-a';
set local role authenticated;
select is(public.extend_access(pg_temp.enr(6), 7, 'Back from leave') ->> 'ok', 'true', 'with a free seat they return');
select is(pg_temp.ends(6), now() + interval '7 days', 'counted from today');
reset role;
select is(public.has_course_access(pg_temp.uid(6), 'ch-a'), true, 'and they can continue');
update public.cohorts set progress_window_days = null where id = 'ch-a';
select is(pg_temp.ends(5), null, 'without a limit nobody''s access ends');

select * from finish();
rollback;
