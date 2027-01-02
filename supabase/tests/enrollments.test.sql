-- Enrollment records: how they are made, who can see them, and switching cohorts.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(41);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('a1000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', label || '@example.invalid', '{}',
       json_build_object('name', label)::jsonb, now(), now()
from (values (1, 'en-lead-a'), (2, 'en-lead-b'), (3, 'en-admin'), (4, 'en-both'), (5, 'en-other'))
  as people (n, label);
update public.profiles set role = 'region_lead'
where id in ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002');
update public.profiles set role = 'admin' where id = 'a1000000-0000-0000-0000-000000000003';
insert into public.admin_capabilities (admin_id, capability) values ('a1000000-0000-0000-0000-000000000003', 'manage_applications');
insert into public.cohorts (id, name, region_lead_id, kind) values
  ('en-a', 'En A', 'a1000000-0000-0000-0000-000000000001', 'regional'),
  ('en-b', 'En B', 'a1000000-0000-0000-0000-000000000002', 'regional'),
  ('en-c', 'En C', null, 'global');
insert into public.applications (id, name, email, cohort_id, status, reviewed_at) values
  ('a2000000-0000-0000-0000-000000000001', 'Both', 'en-both@example.invalid', 'en-a', 'pending', null),
  ('a2000000-0000-0000-0000-000000000002', 'Late', 'en-late@example.invalid', 'en-a', 'accepted', now());

create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-00000000000' || n, true);
$$;
create function pg_temp.enrollments_of(n int) returns text language sql as $$
  select coalesce(string_agg(cohort_id || ':' || status, ' ' order by cohort_id, enrolled_at, status), 'none')
  from public.enrollments where user_id = ('a1000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.viewing(n int) returns text language sql as $$
  select cohort_id from public.profiles where id = ('a1000000-0000-0000-0000-00000000000' || n)::uuid;
$$;

select throws_ok($$insert into public.cohorts (id, name, kind) values ('en-x', 'X', 'other')$$, '23514', null,
  'only the three kinds of cohort are allowed');

-- ── Recording ───────────────────────────────────────────────────────────────
update public.profiles set cohort_id = 'en-b' where id = 'a1000000-0000-0000-0000-000000000004';
select is(pg_temp.enrollments_of(4), 'en-b:active', 'setting a cohort records an enrollment');
select is(pg_temp.enrollments_of(5), 'none', 'someone without a cohort has no enrollment');
insert into public.lab_submissions (user_id, lab_id, stage, submission_url)
values ('a1000000-0000-0000-0000-000000000004', 'lab-00', '00', 'https://example.invalid/x');

-- ── A lead adds someone who is in another cohort ────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select is((select count(*)::int from public.lab_review_queue('waiting', null)), 0,
  'a lead does not see labs of a builder in another cohort');
select is(public.accept_and_enroll('a2000000-0000-0000-0000-000000000001', 'en-a') ->> 'ok', 'true',
  'a lead can add a builder who is in another cohort');
select is((select count(*)::int from public.enrollments), 1, 'a lead only sees enrollments in their own cohort');
select is((select cohort_id from public.lab_review_queue('waiting', null)), 'en-a',
  'the lead now sees that builder''s lab, under their own cohort');
select is((select count(*)::int from public.lab_review_queue('waiting', 'en-a')), 1, 'and with the cohort filter on');

select pg_temp.act_as(2);
select is((select cohort_id from public.lab_review_queue('waiting', null)), 'en-b', 'the other lead still sees the lab under theirs');

reset role;
select is(pg_temp.enrollments_of(4), 'en-a:active en-b:active', 'one person can be in two cohorts together');
select is(pg_temp.viewing(4), 'en-b', 'the cohort they were viewing does not change');
select is(
  (select application_id from public.enrollments where user_id = 'a1000000-0000-0000-0000-000000000004' and cohort_id = 'en-a'),
  'a2000000-0000-0000-0000-000000000001'::uuid, 'the enrollment is linked to its application');

-- ── Switching ───────────────────────────────────────────────────────────────
update public.profiles set is_public = false where id = 'a1000000-0000-0000-0000-000000000004';
set local role authenticated;
select pg_temp.act_as(4);
select is((select count(*)::int from public.enrollments), 2, 'a builder sees their own enrollments');
select is(public.set_active_cohort('en-a') ->> 'ok', 'true', 'a builder can switch to a cohort they are in');
select is(pg_temp.viewing(4), 'en-a', 'the switch changes the cohort they are viewing');
select is(public.set_active_cohort('en-c') ->> 'ok', 'false', 'a builder cannot switch to a cohort they are not in');
select is(public.set_active_cohort(null) ->> 'ok', 'false', 'a builder cannot switch to nothing');
select throws_ok($$update public.profiles set cohort_id = 'en-c' where id = auth.uid()$$, '42501', null,
  'switching does not let a builder set any cohort directly');
select throws_ok(
  $$insert into public.enrollments (user_id, cohort_id) values (auth.uid(), 'en-c')$$, '42501', null,
  'a builder cannot enroll themselves');
select throws_ok($$update public.enrollments set access_expires_at = null$$, '42501', null,
  'a builder cannot change their access');
select throws_ok($$delete from public.enrollments$$, '42501', null, 'a builder cannot delete their history');
select throws_ok($$select public.enroll_builder(auth.uid(), 'en-c')$$, '42501', null,
  'a builder cannot call the enrollment helper');

select pg_temp.act_as(2);
select is((select count(*)::int from public.profiles where id = 'a1000000-0000-0000-0000-000000000004'), 1,
  'a lead keeps a builder who switched to another cohort');
select is((select count(*)::int from public.lab_submissions where user_id = 'a1000000-0000-0000-0000-000000000004'), 1,
  'and can still see their labs');
select pg_temp.act_as(5);
select is((select count(*)::int from public.enrollments), 0, 'other builders see none of it');
select pg_temp.act_as(3);
select is((select count(*)::int from public.enrollments where cohort_id like 'en-%'), 2, 'an admin sees all enrollments');
reset role;
select is(pg_temp.enrollments_of(4), 'en-a:active en-b:active', 'switching does not add enrollments');

-- ── An admin accepting, and expired or completed enrollments ────────────────
set local role authenticated;
select pg_temp.act_as(3);
select is(public.accept_and_enroll('a2000000-0000-0000-0000-000000000001', 'en-c') ->> 'ok', 'true', 'an admin can add a third cohort');
reset role;
select is(pg_temp.viewing(4), 'en-c', 'an admin accepting opens the new cohort');
select is(pg_temp.enrollments_of(4), 'en-a:active en-b:active en-c:active', 'and keeps the earlier ones');

update public.enrollments set status = 'expired' where user_id = 'a1000000-0000-0000-0000-000000000004' and cohort_id = 'en-b';
update public.enrollments set access_expires_at = now() - interval '1 day' where user_id = 'a1000000-0000-0000-0000-000000000004' and cohort_id = 'en-a';
set local role authenticated;
select pg_temp.act_as(4);
select is(public.set_active_cohort('en-b') ->> 'ok', 'false', 'a builder cannot switch to an expired enrollment');
select is(public.set_active_cohort('en-a') ->> 'ok', 'false', 'or to one whose access has ended');
select pg_temp.act_as(2);
select is((select count(*)::int from public.profiles where id = 'a1000000-0000-0000-0000-000000000004'), 0,
  'a lead no longer sees a private profile after the enrollment ends');
reset role;

update public.enrollments set status = 'expired' where user_id = 'a1000000-0000-0000-0000-000000000004' and cohort_id = 'en-c';
set local role authenticated;
select pg_temp.act_as(4);
update public.profiles set bio = 'Hi', cohort_id = cohort_id where id = auth.uid();
reset role;
select is(pg_temp.enrollments_of(4), 'en-a:active en-b:expired en-c:expired', 'saving a profile does not restart an expired enrollment');

set local role authenticated;
select pg_temp.act_as(3);
select public.accept_and_enroll('a2000000-0000-0000-0000-000000000001', 'en-c');
reset role;
select is(pg_temp.enrollments_of(4), 'en-a:active en-b:expired en-c:active en-c:expired', 'accepting again starts a new enrollment and keeps the old one');

update public.enrollments set status = 'completed' where user_id = 'a1000000-0000-0000-0000-000000000004' and cohort_id = 'en-a';
set local role authenticated;
select pg_temp.act_as(4);
select is(public.set_active_cohort('en-a') ->> 'ok', 'true', 'a builder can go back to a cohort they completed');
reset role;
select is(pg_temp.enrollments_of(4), 'en-a:completed en-b:expired en-c:active en-c:expired', 'and it stays completed');

select pg_temp.act_as(3);
update public.profiles set cohort_id = 'en-c' where id = 'a1000000-0000-0000-0000-000000000004';
update public.profiles set cohort_id = null where id = 'a1000000-0000-0000-0000-000000000004';
select is(pg_temp.enrollments_of(4), 'en-a:completed en-b:expired en-c:expired en-c:expired', 'removing someone from a cohort ends that enrollment');

-- ── First sign-in ───────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '', true);
insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values ('a1000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'en-late@example.invalid', '{}', '{}', now(), now());
select is(
  (select cohort_id || ' ' || status || ' ' || application_id from public.enrollments where user_id = 'a1000000-0000-0000-0000-000000000006'),
  'en-a active a2000000-0000-0000-0000-000000000002', 'an accepted applicant gets one linked enrollment on first sign-in');

select ok(not has_function_privilege('anon', 'public.set_active_cohort(text)', 'execute'), 'signed-out visitors cannot switch cohorts');
select ok(not has_table_privilege('anon', 'public.enrollments', 'select'), 'signed-out visitors cannot read enrollments');

select * from finish();
rollback;
