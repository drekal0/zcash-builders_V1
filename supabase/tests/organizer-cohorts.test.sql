-- Who may host cohorts and decide on applications, seats, and closed cohorts.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(45);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('f2000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'oc' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 8) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('f2000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;

-- 1 is the organizer, 2 an admin without permissions, 3 manages applications
-- only, 4 a region lead, 5 to 8 apply.
update public.profiles set role = 'admin' where id in (pg_temp.uid(1), pg_temp.uid(2), pg_temp.uid(3));
update public.profiles set role = 'region_lead' where id = pg_temp.uid(4);
insert into public.admin_capabilities (admin_id, capability) values
  (pg_temp.uid(1), 'manage_cohort'), (pg_temp.uid(1), 'manage_applications'), (pg_temp.uid(3), 'manage_applications');
insert into public.cohorts (id, name, region_lead_id, status) values ('oc-r', 'Regional', pg_temp.uid(4), 'open');

-- ── Creating a cohort ───────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select lives_ok($$insert into public.cohorts (id, name, kind, organizer_id, status, max_students, program_id)
  values ('oc-o', 'Organizer', 'organizer', auth.uid(), 'open', 2, 'developer-sprint')$$, 'an organizer creates a cohort');
select is((select progress_window_days from public.cohorts where id = 'oc-o'), 14, 'it follows the progress rules');
select lives_ok($$update public.cohorts set name = 'Organizer cohort', progress_window_days = 10 where id = 'oc-o'$$, 'they can change it');
select is((select name || progress_window_days from public.cohorts where id = 'oc-o'), 'Organizer cohort10', 'and the change is saved');
select throws_ok($$update public.cohorts set start_date = '2027-05-02', end_date = '2027-05-01' where id = 'oc-o'$$, '23514', null, 'it cannot end before it starts');
select throws_ok($$update public.cohorts set max_students = 0 where id = 'oc-o'$$, '23514', null, 'or have no seats');
select is(public.attach_program_to_cohort('oc-o', 'developer-workshop') ->> 'ok', 'true', 'they choose its program');
select is(public.update_regional_cohort('oc-r', p_name => 'Renamed') ->> 'ok', 'true', 'they can help with a regional cohort');

select pg_temp.act_as(2);
select throws_ok($$insert into public.cohorts (id, name) values ('oc-x', 'X')$$, '42501', null, 'an admin without the permission cannot create one');
update public.cohorts set name = 'Hacked' where id = 'oc-o';
select is((select name from public.cohorts where id = 'oc-o'), 'Organizer cohort', 'or change one');
select is(public.update_regional_cohort('oc-o', p_name => 'Hacked') ->> 'ok', 'false', 'in any way');
select is(public.create_regional_cohort('oc-x', 'X', 'europe') ->> 'ok', 'false', 'or create a regional one');
select is(public.attach_program_to_cohort('oc-o', 'developer-sprint') ->> 'ok', 'false', 'or change its program');
select is((select count(*)::int from public.cohort_seats()), 0, 'or see seats');

select pg_temp.act_as(4);
select is(public.update_regional_cohort('oc-r', p_name => 'Mine') ->> 'ok', 'true', 'a region lead still runs their own cohort');
select is(public.update_regional_cohort('oc-o', p_name => 'Mine') ->> 'ok', 'false', 'and no other');
select is(public.create_regional_cohort('oc-r2', 'Second', 'europe') ->> 'ok', 'true', 'and can create one');
select throws_ok($$insert into public.cohorts (id, name, kind) values ('oc-y', 'Y', 'organizer')$$, '42501', null, 'but not an organizer cohort');
reset role;

-- ── Applications ────────────────────────────────────────────────────────────
insert into public.applications (id, name, email, cohort_id) values
  ('f3000000-0000-0000-0000-000000000005', 'Five', 'oc5@example.invalid', 'oc-o'),
  ('f3000000-0000-0000-0000-000000000006', 'Six', 'oc6@example.invalid', 'oc-o'),
  ('f3000000-0000-0000-0000-000000000007', 'Seven', 'oc7@example.invalid', 'oc-o'),
  ('f3000000-0000-0000-0000-000000000009', 'Nine', 'oc9@example.invalid', 'oc-o');
create function pg_temp.accept(n int, p_cohort text default 'oc-o') returns json language sql as $$
  select public.accept_and_enroll(('f3000000-0000-0000-0000-00000000000' || n)::uuid, p_cohort);
$$;

set local role authenticated;
select pg_temp.act_as(2);
select is((select count(*)::int from public.applications), 0, 'an admin without the permission sees no applications');
select is(pg_temp.accept(5) ->> 'ok', 'false', 'and cannot accept one');
select is(public.applicant_history('f3000000-0000-0000-0000-000000000005')::text, null, 'or read an applicant''s history');
select pg_temp.act_as(3);
select is((select count(*)::int from public.applications where cohort_id = 'oc-o'), 4, 'with the permission they see them');
select throws_ok($$insert into public.cohorts (id, name) values ('oc-z', 'Z')$$, '42501', null, 'which does not let them create cohorts');
select lives_ok($$update public.applications set status = 'waitlisted' where id = 'f3000000-0000-0000-0000-000000000007'$$, 'they can waitlist someone');
select pg_temp.act_as(4);
select is((select count(*)::int from public.applications where cohort_id = 'oc-o'), 0, 'a region lead does not see another cohort''s applications');

-- ── Seats ───────────────────────────────────────────────────────────────────
select pg_temp.act_as(1);
select is(pg_temp.accept(5) ->> 'ok', 'true', 'the first of two seats is filled');
select is(pg_temp.accept(9) ->> 'ok', 'true', 'the second by someone who has not signed in yet');
select is((select taken from public.cohort_seats() where cohort_id = 'oc-o'), 2, 'both count');
select is(pg_temp.accept(6) ->> 'message', 'Organizer cohort is full (2 of 2 seats). Add seats or waitlist this person.', 'a third is refused');
select is((select status from public.applications where id = 'f3000000-0000-0000-0000-000000000006'), 'pending', 'and their application is unchanged');
select is(pg_temp.accept(5) ->> 'ok', 'true', 'someone with a seat can be accepted again');
select is(pg_temp.accept(9) ->> 'ok', 'true', 'also before they sign in');
reset role;
set local role anon;
select is((select string_agg(c, ',') from public.full_cohorts() c where c like 'oc-%'), 'oc-o', 'visitors see that it is full');
select throws_ok($$select * from public.cohort_seats()$$, '42501', null, 'but not the numbers');
reset role;
update public.enrollments set access_expires_at = now() - interval '1 day' where user_id = pg_temp.uid(5) and cohort_id = 'oc-o';
set local role authenticated;
select is(pg_temp.accept(6) ->> 'ok', 'true', 'a seat is free again when someone''s access ends');
select is((select taken from public.cohort_seats() where cohort_id = 'oc-o'), 2, 'and is taken again');
update public.cohorts set max_students = null where id = 'oc-o';
select is(pg_temp.accept(7) ->> 'ok', 'true', 'without a limit there is always room, also from the waitlist');
reset role;
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (pg_temp.uid(9), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oc9@example.invalid', '{}', '{}', now(), now());
select is(public.cohort_seats_taken('oc-o'), 3, 'signing in does not take a second seat');

-- ── Closed cohorts ──────────────────────────────────────────────────────────
create function pg_temp.apply(p_user int default null) returns void language sql as $$
  select public.submit_public_application('Eight', 'oc' || coalesce(p_user, 8) || '@example.invalid', null, null, 'rust', '', 'oc-o',
    'oc-ip-' || coalesce(p_user, 8), case when p_user is not null then pg_temp.uid(p_user) end);
$$;
update public.cohorts set end_date = current_date where id = 'oc-o';
select lives_ok($$select pg_temp.apply()$$, 'applications are taken up to the end date');
update public.cohorts set end_date = current_date - 1 where id = 'oc-o';
delete from public.applications where email = 'oc8@example.invalid';
select throws_ok($$select pg_temp.apply()$$, 'P0001', 'cohort_unavailable', 'and not after it');
select throws_ok($$select pg_temp.apply(5)$$, 'P0001', 'cohort_unavailable', 'also for a returning learner');
set local role authenticated;
select pg_temp.act_as(5);
select is(public.get_my_application() ->> 'can_reapply', 'false', 'who is not offered it');
select pg_temp.act_as(1);
select is(pg_temp.accept(6) ->> 'message', 'Organizer cohort has ended', 'nobody is accepted into it');
update public.cohorts set end_date = null, status = 'completed' where id = 'oc-o';
select is(pg_temp.accept(6) ->> 'ok', 'false', 'or into a completed one');
reset role;
select is((select count(*)::int from public.cohorts where id like 'oc-%' and organizer_id = pg_temp.uid(1)), 1, 'the cohort keeps who hosts it');

select * from finish();
rollback;
