-- Applying again after access ends, and which cohorts are timed.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(51);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('f1000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 're' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 5) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('f1000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;
-- Applies with a new network address each time, so the hourly limit is not reached.
create sequence pg_temp.ip;
create function pg_temp.apply(p_email text, p_cohort text, p_user int default null) returns void language sql as $$
  select public.submit_public_application('Re Builder', p_email, null, null, 'rust', 'again', p_cohort,
    'test-' || nextval('pg_temp.ip'), case when p_user is not null then pg_temp.uid(p_user) end);
$$;
create function pg_temp.newest(p_email text) returns uuid language sql as $$
  select id from public.applications where email = p_email order by created_at desc, (status = 'pending') desc limit 1;
$$;

-- ── Which cohorts are timed ─────────────────────────────────────────────────
insert into public.cohorts (id, name, kind, status) values
  ('re-g', 'Global', 'global', 'open'), ('re-o', 'Organizer', 'organizer', 'open'),
  ('re-r', 'Regional', 'regional', 'open'), ('re-x', 'Other', 'regional', 'open');
select is((select progress_window_days from public.cohorts where id = 're-g'), 14, 'a global cohort has 14 days');
select is((select progress_window_days from public.cohorts where id = 're-o'), 14, 'so does one hosted by an organizer');
select is((select progress_window_days from public.cohorts where id = 're-r'), null, 'a regional workshop is not timed');
update public.cohorts set progress_window_days = null where id = 're-o';
update public.cohorts set kind = 'organizer', name = 'Renamed' where id = 're-o';
select is((select progress_window_days from public.cohorts where id = 're-o'), null, 'a limit that was turned off stays off');
update public.profiles set cohort_id = 're-x' where id = pg_temp.uid(5);
update public.cohorts set kind = 'global' where id = 're-x';
select is((select progress_window_days from public.cohorts where id = 're-x'), 14, 'a cohort that becomes global is timed');
select is((select access_expires_at from public.enrollments where user_id = pg_temp.uid(5)), now() + interval '14 days',
  'and its learners get a full period');
select is((select count(*)::int from public.cohorts where kind <> 'regional' and status <> 'completed'
  and progress_window_days is null and id <> 're-o'), 0, 'existing global cohorts are switched on');

-- 1 learns in re-g, 2 leads it, 3 is an admin, 4 leads re-r.
update public.profiles set role = 'region_lead' where id in (pg_temp.uid(2), pg_temp.uid(4));
update public.profiles set role = 'admin' where id = pg_temp.uid(3);
insert into public.admin_capabilities (admin_id, capability) values (pg_temp.uid(3), 'manage_applications');
update public.cohorts set region_lead_id = pg_temp.uid(2) where id = 're-g';
update public.cohorts set region_lead_id = pg_temp.uid(4) where id = 're-r';

-- ── Applying the first time ─────────────────────────────────────────────────
select lives_ok($$select pg_temp.apply('re1@example.invalid', 're-g')$$, 'someone applies');
select is((select user_id from public.applications where email = 're1@example.invalid'), null,
  'without signing in, the application is not linked to an account');
select throws_ok($$select pg_temp.apply(' RE1@example.invalid', 're-g')$$, 'P0001', 'application_exists', 'not twice while it is open');
select lives_ok($$select pg_temp.apply('re1@example.invalid', 're-r')$$, 'but they can apply to another cohort');
update public.applications set created_at = now() - interval '40 days', status = 'waitlisted' where cohort_id = 're-g' and email = 're1@example.invalid';
select throws_ok($$select pg_temp.apply('re1@example.invalid', 're-g')$$, 'P0001', 'application_exists', 'the waitlist counts as open');

set local role authenticated;
select pg_temp.act_as(3);
select is(public.accept_and_enroll((select id from public.applications where email = 're1@example.invalid' and cohort_id = 're-g'), 're-g') ->> 'ok',
  'true', 'they are accepted');
reset role;
select is((select user_id from public.applications where email = 're1@example.invalid' and cohort_id = 're-g'), pg_temp.uid(1),
  'accepting links the application to their account');
select throws_ok($$select pg_temp.apply('re1@example.invalid', 're-g')$$, 'P0001', 'application_exists', 'someone with access cannot apply');

set local role authenticated;
select pg_temp.act_as(1);
select is(public.complete_lesson('l-00-01') ->> 'already', 'false', 'they complete a lesson');
select is(public.get_my_application() ->> 'cohort_id', 're-r', 'their newest application is shown');
reset role;

-- ── Access ends ─────────────────────────────────────────────────────────────
delete from public.applications where email = 're1@example.invalid' and cohort_id = 're-r';
update public.enrollments set access_expires_at = now() - interval '1 day', enrolled_at = now() - interval '30 days' where user_id = pg_temp.uid(1);
create temp table before on commit drop as select xp from public.profiles where id = pg_temp.uid(1);
grant select on before to authenticated;

set local role authenticated;
select pg_temp.act_as(1);
select is(public.get_my_application() ->> 'access_ended', 'true', 'their status says access ended');
select is(public.get_my_application() ->> 'can_reapply', 'true', 'and that they can apply again');
select is(public.complete_lesson('l-00-02') ->> 'ok', 'false', 'lessons are closed');
select throws_ok($$select public.submit_public_application('Re', 'a@example.invalid', null, null, 'rust', '', 're-g', 'x', null)$$,
  '42501', null, 'nobody can skip the website''s checks');
reset role;

-- ── Applying again ──────────────────────────────────────────────────────────
update public.cohorts set status = 'active' where id = 're-g';
select throws_ok($$select pg_temp.apply('re1@example.invalid', 're-g')$$, 'P0001', 'cohort_unavailable',
  'a cohort that has started takes no newcomers');
select lives_ok($$select pg_temp.apply('someone-else@example.invalid', 're-g', 1)$$, 'but a signed-in learner can return to it');
select is((select email || ' ' || user_id from public.applications where id = pg_temp.newest('re1@example.invalid')),
  're1@example.invalid ' || pg_temp.uid(1), 'their own account and email are used');
select is((select count(*)::int from public.applications where email = 'someone-else@example.invalid'), 0, 'not the email they typed');
select throws_ok($$select pg_temp.apply('re1@example.invalid', 're-g', 1)$$, 'P0001', 'application_exists', 'once');
select throws_ok($$select pg_temp.apply('re5@example.invalid', 're-g', 5)$$, 'P0001', 'cohort_unavailable',
  'being signed in does not open it to others');

-- ── Reviewing ───────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select is(public.get_my_application() ->> 'status', 'pending', 'they see it is being reviewed');
select is(public.applicant_history(pg_temp.newest('re1@example.invalid'))::text, null, 'a learner cannot read the reviewer''s notes');
reset role;
create temp table app on commit drop as select pg_temp.newest('re1@example.invalid') as id;
grant select on app to authenticated;
insert into public.enrollments (user_id, cohort_id) values (pg_temp.uid(1), 're-r');

set local role authenticated;
select pg_temp.act_as(4);
select is(public.applicant_history((select id from app))::text, null, 'nor can another cohort''s lead');
select is(public.accept_and_enroll((select id from app), 're-r') ->> 'ok', 'false', 'who cannot accept it either');
select pg_temp.act_as(2);
select is(json_array_length(public.applicant_history((select id from app)) -> 'enrollments'), 1, 'the lead sees their own cohort only');
select is(public.applicant_history((select id from app)) #>> '{enrollments,0,lessons_done}', '1', 'with the lessons completed');
select isnt(public.applicant_history((select id from app)) #>> '{enrollments,0,ended_at}', null, 'when access ended');
select is(public.applicant_history((select id from app)) #>> '{applications,0,status}', 'accepted', 'and the earlier application');
select throws_ok($$update public.applications set user_id = auth.uid() where id = (select id from app)$$, '42501', null,
  'a lead cannot move the application to another account');
select pg_temp.act_as(3);
select is(json_array_length(public.applicant_history((select id from app)) -> 'enrollments'), 2, 'an admin sees every cohort');

-- ── Returning ───────────────────────────────────────────────────────────────
select pg_temp.act_as(2);
select is(public.accept_and_enroll((select id from app), 're-g') ->> 'ok', 'true', 'the lead accepts them again');
select pg_temp.act_as(1);
select is(public.my_open_cohort(), 're-g', 'their cohort is open again');
select is(public.get_my_application() ->> 'access_ended', 'false', 'their status is accepted');
reset role;
select is((select string_agg(status, ',' order by enrolled_at) from public.enrollments where user_id = pg_temp.uid(1) and cohort_id = 're-g'),
  'expired,active', 'the old enrollment is kept as history');
select is((select access_expires_at from public.enrollments where user_id = pg_temp.uid(1) and cohort_id = 're-g' and status = 'active'),
  now() + interval '14 days', 'and the new one has a full period');
select is((select xp from public.profiles where id = pg_temp.uid(1)), (select xp from before), 'they keep their XP');
select is((select count(*)::int from public.lesson_progress where user_id = pg_temp.uid(1) and completed), 1, 'and their progress');
set local role authenticated;
select is(public.complete_lesson('l-00-01') ->> 'awarded', '0', 'repeating a lesson gives no XP');
select cmp_ok((public.complete_lesson('l-00-02') ->> 'awarded')::int, '>', 0, 'a new lesson does');
reset role;

-- ── Rejected, and accepted before signing up ────────────────────────────────
insert into public.applications (name, email, cohort_id, status, reviewed_at) values
  ('New', 're9@example.invalid', 're-r', 'rejected', now()), ('New', 're9@example.invalid', 're-o', 'accepted', now() - interval '1 day');
select throws_ok($$select pg_temp.apply('re9@example.invalid', 're-o')$$, 'P0001', 'application_exists',
  'someone accepted but not signed in yet cannot apply again');
select lives_ok($$select pg_temp.apply('re9@example.invalid', 're-r')$$, 'someone rejected can');
update public.applications set status = 'accepted', reviewed_at = now() where email = 're9@example.invalid' and status = 'pending';
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (pg_temp.uid(9), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 're9@example.invalid', '{}', '{}', now(), now());
select is((select cohort_id from public.profiles where id = pg_temp.uid(9)), 're-r', 'on first sign-in they see the latest cohort');
select is((select count(*)::int from public.enrollments where user_id = pg_temp.uid(9) and status = 'active'), 2, 'and join every cohort that accepted them');
select is((select count(*)::int from public.enrollments where user_id = pg_temp.uid(9) and application_id is null), 0, 'each linked to its application');

select * from finish();
rollback;
