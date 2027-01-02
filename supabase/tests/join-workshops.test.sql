-- Invite links, public workshop pages, and access that follows the workshop's dates.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(74);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('f6000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'jw' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 8) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('f6000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n = 0 then '' else pg_temp.uid(n)::text end, true);
$$;
create temp table codes (name text primary key, code text);
grant all on codes to authenticated, anon;
create function pg_temp.code(p text) returns text language sql as $$ select code from codes where name = p $$;
create function pg_temp.ends(n int, p_cohort text) returns timestamptz language sql as $$
  select access_expires_at from public.enrollments where user_id = pg_temp.uid(n) and cohort_id = p_cohort and status = 'active';
$$;

-- 1 and 2 are region leads, 3 an organizer, 4 to 8 learners.
update public.profiles set role = 'region_lead', name = 'Lead ' || right(id::text, 1) where id in (pg_temp.uid(1), pg_temp.uid(2));
update public.profiles set role = 'admin' where id = pg_temp.uid(3);
insert into public.admin_capabilities (admin_id, capability) values (pg_temp.uid(3), 'manage_cohort');

-- ── How people join ─────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select is(public.create_regional_cohort('jw-i', 'Invite workshop', 'west-africa', p_timezone => 'Africa/Lagos',
  p_start_date => current_date, p_end_date => current_date + 6, p_max_students => 3, p_program_id => 'developer-sprint',
  p_status => 'open', p_is_public => false, p_join_method => 'invite') ->> 'ok', 'true', 'a lead creates a workshop that uses invite links');
select is(public.create_regional_cohort('jw-a', 'Apply workshop', 'europe', p_start_date => current_date + 5,
  p_end_date => current_date + 6, p_status => 'open') ->> 'ok', 'true', 'or one that takes applications');
select is((select string_agg(join_method, ',' order by id) from public.cohorts where id in ('jw-a', 'jw-i')), 'application,invite', 'applications unless they choose otherwise');
select is(public.create_regional_cohort('jw-x', 'X', 'europe', p_join_method => 'magic') ->> 'ok', 'false', 'there is no other way');
select is(public.update_regional_cohort('jw-a', p_join_method => 'magic') ->> 'ok', 'false', 'also when changing it');
select is(public.update_regional_cohort('jw-i', p_name => 'Invite only') ->> 'ok', 'true', 'changing something else');
select is((select join_method from public.cohorts where id = 'jw-i'), 'invite', 'keeps how people join');

-- ── Creating links ──────────────────────────────────────────────────────────
insert into codes select 'a', public.create_invite('jw-i') ->> 'code';
select ok(pg_temp.code('a') ~ '^[0-9a-f]{32}$', 'a lead gets a code that cannot be guessed');
select is(public.create_invite('jw-a') ->> 'ok', 'false', 'not for a workshop that takes applications');
select is(public.create_invite('jw-i', now() - interval '1 hour') ->> 'ok', 'false', 'not one that has expired already');
select is(public.create_invite('jw-i', null, 0) ->> 'ok', 'false', 'or that nobody can use');
select is((select code_end || ' ' || used_count from public.cohort_invites where cohort_id = 'jw-i'), right(pg_temp.code('a'), 4) || ' 0', 'the lead sees the link in their list');
select throws_ok('select code_hash from public.cohort_invites', '42501', null, 'but nobody can read what is stored of the code');
select throws_ok($$insert into public.cohort_invites (cohort_id, code_hash, code_end) values ('jw-i', 'x', 'x')$$, '42501', null, 'or write a link by hand');
select pg_temp.act_as(2);
select is(public.create_invite('jw-i') ->> 'ok', 'false', 'another lead cannot make one');
select is((select count(*)::int from public.cohort_invites), 0, 'or see them');
select pg_temp.act_as(4);
select is(public.create_invite('jw-i') ->> 'ok', 'false', 'nor can a learner');
select is((select count(*)::int from public.cohort_invites), 0, 'who sees none either');
select pg_temp.act_as(3);
select is(public.create_invite('jw-i', now() + interval '1 day', 5) ->> 'ok', 'true', 'an organizer can help');

-- ── Visitors ────────────────────────────────────────────────────────────────
set local role anon;
select pg_temp.act_as(0);
select is(public.invite_details(pg_temp.code('a')) -> 'workshop' ->> 'name', 'Invite only', 'someone with the link sees the workshop, even if it is not listed');
select is(public.invite_details(pg_temp.code('a')) -> 'workshop' ->> 'host', 'Lead 1', 'and who hosts it');
select is(public.invite_details('wrong') ->> 'ok', 'false', 'a wrong code shows nothing');
select is(public.invite_details(null) ->> 'ok', 'false', 'nor does an empty one');
select throws_ok($$select public.join_with_invite('x')$$, '42501', null, 'joining needs an account');
select ok(public.public_workshops()::text like '%"jw-a"%', 'a listed workshop is on the public page');
select ok(public.public_workshops()::text not like '%"jw-i"%', 'an unlisted one is not');
select is(public.public_workshops('jw-i')::text, '[]', 'also when asked for by its ID');
select is(public.public_workshops('jw-a') -> 0 ->> 'host', 'Lead 1', 'the page of one workshop names its host');
select ok(public.public_workshops('jw-a')::text not like '%' || pg_temp.uid(1) || '%', 'and not their account');
select throws_ok($$select public.workshop_card('jw-i')$$, '42501', null, 'visitors cannot ask for any workshop');

-- ── Joining ─────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(4);
select is(public.join_with_invite('wrong') ->> 'ok', 'false', 'a wrong code does not work');
select is(public.join_with_invite(pg_temp.code('a')) ->> 'cohort_id', 'jw-i', 'a learner joins with the link');
select is((select cohort_id || ' ' || role from public.profiles where id = auth.uid()), 'jw-i student', 'and the workshop opens for them');
select is(public.my_open_cohort(), 'jw-i', 'with its lessons, labs and chat');
select is(public.join_with_invite(pg_temp.code('a')) ->> 'already', 'true', 'joining again changes nothing');
select is(public.invite_details(pg_temp.code('a')) ->> 'joined', 'true', 'the link tells them they are in');
select pg_temp.act_as(1);
select is(public.join_with_invite(pg_temp.code('a')) ->> 'already', 'true', 'the host does not join their own workshop');
select is((select used_count from public.cohort_invites where code_end = right(pg_temp.code('a'), 4)), 1, 'only the first time counts as a use');
select is((select count(*)::int from public.enrollments where cohort_id = 'jw-i' and status = 'active'), 1, 'one person is enrolled');

-- A limit, an end, and switching off.
insert into codes select 'one', public.create_invite('jw-i', null, 1) ->> 'code';
insert into codes select 'old', public.create_invite('jw-i', now() + interval '1 hour') ->> 'code';
insert into codes select 'off', public.create_invite('jw-i') ->> 'code';
reset role;
update public.cohort_invites set expires_at = now() - interval '1 second' where code_end = right(pg_temp.code('old'), 4);
set local role authenticated;
select pg_temp.act_as(2);
select is(public.revoke_invite((select id from public.cohort_invites limit 1)) ->> 'ok', 'false', 'another lead cannot switch a link off');
select pg_temp.act_as(1);
select is(public.revoke_invite((select id from public.cohort_invites where code_end = right(pg_temp.code('off'), 4))) ->> 'ok', 'true', 'the host can');
select pg_temp.act_as(5);
select is(public.join_with_invite(pg_temp.code('one')) ->> 'ok', 'true', 'a link for one person lets one person in');
select pg_temp.act_as(6);
select ok(public.join_with_invite(pg_temp.code('one')) ->> 'message' like '%as many people%', 'and not a second');
select ok(public.join_with_invite(pg_temp.code('old')) ->> 'message' like '%expired%', 'an expired link does not work');
select ok(public.join_with_invite(pg_temp.code('off')) ->> 'message' like '%does not work%', 'nor one that is switched off');
select is(public.invite_details(pg_temp.code('off')) ->> 'workshop', null, 'which shows nothing about the workshop');
select is(public.join_with_invite(pg_temp.code('a')) ->> 'ok', 'true', 'another link takes the last seat');
select pg_temp.act_as(7);
select ok(public.join_with_invite(pg_temp.code('a')) ->> 'message' like 'All seats%', 'then the workshop is full');
select pg_temp.act_as(4);
select is(public.my_open_cohort(), 'jw-i', 'people who joined keep their place');

-- Changing to applications stops every link.
select pg_temp.act_as(1);
select is(public.update_regional_cohort('jw-i', p_max_students => 0, p_join_method => 'application') ->> 'ok', 'true', 'the host can change to applications');
select pg_temp.act_as(7);
select is(public.join_with_invite(pg_temp.code('a')) ->> 'ok', 'false', 'then links stop working');
select pg_temp.act_as(1);
select is(public.update_regional_cohort('jw-i', p_join_method => 'invite') ->> 'ok', 'true', 'and change back');

-- ── Applications ────────────────────────────────────────────────────────────
reset role;
update public.cohorts set is_public = true where id = 'jw-i';
select throws_ok($$select public.submit_public_application('Jo Doe', 'jo@example.invalid', null, null, 'rust', null, 'jw-i', '10.9.0.1')$$,
  'P0001', 'cohort_unavailable', 'an invite workshop takes no applications, even when it is listed');
select lives_ok($$select public.submit_public_application('Jo Doe', 'jo@example.invalid', null, null, 'rust', null, 'jw-a', '10.9.0.1')$$,
  'the other one does');
insert into public.cohorts (id, name, kind, status) values ('jw-o', 'Organizer', 'organizer', 'open');
set local role authenticated;
select pg_temp.act_as(3);
select is(public.update_regional_cohort('jw-o', p_join_method => 'invite') ->> 'ok', 'false', 'only regional workshops use links');

-- ── Access follows the dates ────────────────────────────────────────────────
reset role;
select is(pg_temp.ends(4, 'jw-i'), (current_date + 7)::timestamp at time zone 'Africa/Lagos', 'access ends after the last day, in the workshop''s time zone');
set local role authenticated;
select pg_temp.act_as(4);
select is(public.complete_lesson((select min(id) from public.lesson_catalog where module_key = 's01-w3')) ->> 'ok', 'true', 'completing a lesson');
reset role;
select is(pg_temp.ends(4, 'jw-i'), (current_date + 7)::timestamp at time zone 'Africa/Lagos', 'does not move the end');
update public.cohorts set progress_window_days = 2 where id = 'jw-i';
select is(pg_temp.ends(4, 'jw-i'), (current_date + 7)::timestamp at time zone 'Africa/Lagos', 'nor does a progress period');
update public.cohorts set progress_window_days = null where id = 'jw-i';
update public.cohorts set start_date = current_date - 9, end_date = current_date - 3 where id = 'jw-i';
select ok(not public.has_course_access(pg_temp.uid(4), 'jw-i'), 'when the workshop is over, access ends');
select is(public.public_workshops('jw-i') -> 0 ->> 'status', 'completed', 'its page says it has ended');
select ok(public.public_workshops()::text not like '%"jw-i"%', 'and it leaves the list');
set local role authenticated;
select pg_temp.act_as(7);
select is(public.join_with_invite(pg_temp.code('a')) ->> 'message', 'This workshop has ended', 'nobody can join any more');
select pg_temp.act_as(1);
select is(public.create_invite('jw-i') ->> 'ok', 'false', 'or make a link');
select is(public.update_regional_cohort('jw-i', p_end_date => current_date + 1) ->> 'ok', 'true', 'the host can move the end');
reset role;
select ok(public.has_course_access(pg_temp.uid(4), 'jw-i'), 'which opens it again for its learners');

-- Extra time and finishing.
set local role authenticated;
select pg_temp.act_as(3);
select is(public.extend_access((select id from public.enrollments where user_id = pg_temp.uid(4) and cohort_id = 'jw-i'), 10, 'Was ill') ->> 'ok', 'true', 'an organizer gives one learner more time');
reset role;
update public.enrollments set status = 'completed', access_expires_at = null where user_id = pg_temp.uid(5) and cohort_id = 'jw-i';
update public.cohorts set end_date = current_date - 2 where id = 'jw-i';
select ok(public.has_course_access(pg_temp.uid(4), 'jw-i'), 'which they keep when the workshop ends');
select ok(public.has_course_access(pg_temp.uid(5), 'jw-i'), 'someone who finished keeps access');
select ok(not public.has_course_access(pg_temp.uid(6), 'jw-i'), 'someone who did not finish loses it');
update public.cohorts set end_date = null where id = 'jw-i';
select is(pg_temp.ends(6, 'jw-i'), null, 'without an end date, access does not end');
update public.cohorts set timezone = 'Not/AZone', end_date = current_date + 1 where id = 'jw-i';
select is(pg_temp.ends(6, 'jw-i'), (current_date + 2)::timestamp at time zone 'UTC', 'an unknown time zone counts as UTC');

-- Other cohorts still follow their progress period.
update public.cohorts set progress_window_days = 14, end_date = current_date + 2 where id = 'jw-o';
select public.enroll_builder(pg_temp.uid(8), 'jw-o');
select is(pg_temp.ends(8, 'jw-o'), now() + interval '14 days', 'a cohort that is not a workshop keeps its 14 days');
update public.cohorts set end_date = current_date + 30 where id = 'jw-o';
select is(pg_temp.ends(8, 'jw-o'), now() + interval '14 days', 'also when its end date moves');

select * from finish();
rollback;
