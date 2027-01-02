-- Progress-based access: periods, restarts, finishing, and who can write progress.
-- The transaction rolls back its fixtures. now() is fixed inside a transaction,
-- so dates are moved instead of waiting.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(39);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('d1000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'pa' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 5) as n;
insert into public.cohorts (id, name, program_id, start_date) values
  ('pa-sprint', 'Sprint', 'developer-sprint', null),
  ('pa-full', 'Full', 'developer-residency-8w', null),
  ('pa-later', 'Later', 'developer-sprint', current_date + 30);
-- Not workshops, whose access follows their dates instead.
update public.cohorts set kind = 'organizer' where id like 'pa-%';
update public.cohorts set progress_window_days = null where id like 'pa-%';

create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('d1000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;
-- Days left in someone's latest enrollment; null when access does not end.
create function pg_temp.days_left(n int, c text) returns numeric language sql as $$
  select round(extract(epoch from access_expires_at - now()) / 86400, 1) from public.enrollments
  where user_id = pg_temp.uid(n) and cohort_id = c and status <> 'expired';
$$;
create function pg_temp.set_left(n int, c text, left_over interval) returns void language sql as $$
  update public.enrollments set access_expires_at = now() + left_over
  where user_id = pg_temp.uid(n) and cohort_id = c and status = 'active';
$$;
create function pg_temp.complete(n int, l text) returns json language plpgsql as $$
declare r json;
begin
  perform pg_temp.act_as(n);
  set local role authenticated;
  r := public.complete_lesson(l);
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  return r;
end;
$$;

update public.profiles set cohort_id = 'pa-sprint' where id in (pg_temp.uid(1), pg_temp.uid(2), pg_temp.uid(4));
update public.profiles set cohort_id = 'pa-full' where id = pg_temp.uid(3);

-- ── Not timed ───────────────────────────────────────────────────────────────
select is((select count(*)::int from public.cohorts where kind = 'regional' and progress_window_days is not null), 0, 'regional workshops have no period');
select is(pg_temp.days_left(1, 'pa-sprint'), null, 'so access does not end');
select is(pg_temp.complete(1, 'l-01-01') ->> 'ok', 'true', 'a learner can complete a lesson');
select is(pg_temp.days_left(1, 'pa-sprint'), null, 'and access still does not end');
select is((select last_progress_at from public.enrollments where user_id = pg_temp.uid(1)), now(), 'their last progress is recorded');

-- ── Switched on ─────────────────────────────────────────────────────────────
select throws_ok($$update public.cohorts set progress_window_days = 0 where id = 'pa-sprint'$$, '23514', null, 'a period needs at least a day');
update public.cohorts set progress_window_days = 14 where id = 'pa-sprint';
select is(pg_temp.days_left(1, 'pa-sprint'), 14.0, 'switching it on gives existing learners a full period');
select is(pg_temp.days_left(3, 'pa-full'), null, 'other cohorts are not affected');
update public.cohorts set name = 'Renamed' where id = 'pa-sprint';
select pg_temp.set_left(1, 'pa-sprint', '5 days');
update public.cohorts set progress_window_days = 14, name = 'Sprint' where id = 'pa-sprint';
select is(pg_temp.days_left(1, 'pa-sprint'), 5.0, 'saving a cohort without changing the period restarts nothing');

-- ── Starting is not enough ──────────────────────────────────────────────────
select pg_temp.act_as(1);
set local role authenticated;
select is(public.start_lesson('l-01-02') ->> 'ok', 'true', 'a learner can start a lesson');
select is(public.start_lesson('missing') ->> 'ok', 'false', 'but not an unknown one');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select is((select started_at from public.lesson_progress where user_id = pg_temp.uid(1) and lesson_id = 'l-01-02'), now(), 'the start is recorded');
select is((select completed from public.lesson_progress where user_id = pg_temp.uid(1) and lesson_id = 'l-01-02'), false, 'as not completed');
select is(pg_temp.days_left(1, 'pa-sprint'), 5.0, 'starting does not restart the period');

-- ── Completing ──────────────────────────────────────────────────────────────
select is(pg_temp.complete(1, 'l-01-01') ->> 'already', 'true', 'repeating a lesson is allowed');
select is(pg_temp.days_left(1, 'pa-sprint'), 5.0, 'but does not restart the period');
select is((pg_temp.complete(1, 'l-00-01') ->> 'awarded')::int, 50, 'a lesson outside the program earns XP');
select is(pg_temp.days_left(1, 'pa-sprint'), 5.0, 'but does not restart the period');
select pg_temp.set_left(1, 'pa-sprint', '1 second');
select is((pg_temp.complete(1, 'l-01-02') ->> 'awarded')::int,
  (select xp from public.lesson_catalog where id = 'l-01-02'), 'just before the end, a started lesson can be completed');
select is(pg_temp.days_left(1, 'pa-sprint'), 14.0, 'and a new lesson restarts the period');

-- ── Access ended ────────────────────────────────────────────────────────────
select pg_temp.set_left(1, 'pa-sprint', '0 seconds');
select is(pg_temp.complete(1, 'l-01-03') ->> 'message', 'Your access to this cohort has ended', 'after the end, lessons cannot be completed');
select is((select count(*)::int from public.lesson_progress where user_id = pg_temp.uid(1) and lesson_id = 'l-01-03'), 0, 'and nothing is saved');
select pg_temp.act_as(1);
set local role authenticated;
select is(public.start_lesson('l-01-03') ->> 'ok', 'false', 'or started');
reset role;
select set_config('request.jwt.claim.sub', '', true);
update public.cohorts set progress_window_days = 21 where id = 'pa-sprint';
select is(pg_temp.days_left(1, 'pa-sprint'), 0.0, 'changing the period does not bring back ended access');
select is(pg_temp.days_left(2, 'pa-sprint'), 21.0, 'but gives everyone else the new period');

-- ── Coming back ─────────────────────────────────────────────────────────────
select public.enroll_builder(pg_temp.uid(1), 'pa-sprint');
select is((select string_agg(status, ' ' order by status) from public.enrollments where user_id = pg_temp.uid(1)),
  'active expired', 'enrolling again starts a new enrollment and keeps the old one');
select is(pg_temp.days_left(1, 'pa-sprint'), 21.0, 'with a full period');

-- ── Two cohorts ─────────────────────────────────────────────────────────────
update public.cohorts set progress_window_days = 14 where id = 'pa-full';
update public.profiles set cohort_id = 'pa-full' where id = pg_temp.uid(2);
select pg_temp.set_left(2, 'pa-sprint', '2 days'), pg_temp.set_left(2, 'pa-full', '2 days');
select pg_temp.complete(2, 'l-01-01');
select is(pg_temp.days_left(2, 'pa-sprint') || ' ' || pg_temp.days_left(2, 'pa-full'), '21.0 14.0',
  'a shared lesson restarts both periods');
select pg_temp.set_left(2, 'pa-sprint', '0 seconds');
select pg_temp.complete(2, 'l-01-02');
select is(pg_temp.days_left(2, 'pa-sprint'), 0.0, 'but never one that has ended');

-- ── A cohort that has not started ───────────────────────────────────────────
update public.cohorts set progress_window_days = 14 where id = 'pa-later';
update public.profiles set cohort_id = 'pa-later' where id = pg_temp.uid(5);
select ok(pg_temp.days_left(5, 'pa-later') > 42, 'the period starts with the cohort, not before it');

-- ── Finishing ───────────────────────────────────────────────────────────────
insert into public.lesson_progress (user_id, lesson_id, stage, completed, completed_at)
select pg_temp.uid(4), id, stage, true, now() from public.lesson_catalog
where module_key in ('s01-w3', 's02-w5') and id <> 'l-01-01';
select is(pg_temp.complete(4, 'l-01-01') ->> 'ok', 'true', 'the last lesson is completed');
select is((select status from public.enrollments where user_id = pg_temp.uid(4)), 'completed', 'the enrollment is completed');
select is(pg_temp.days_left(4, 'pa-sprint'), null, 'and access no longer ends');
update public.cohorts set progress_window_days = 7 where id = 'pa-sprint';
select is(pg_temp.days_left(4, 'pa-sprint'), null, 'even when the period changes');

-- ── Switching off ───────────────────────────────────────────────────────────
update public.cohorts set progress_window_days = null where id = 'pa-sprint';
select is((select count(*)::int from public.enrollments where cohort_id = 'pa-sprint' and status = 'active' and access_expires_at is not null), 0,
  'clearing the period means access does not end');

-- ── Direct writes ───────────────────────────────────────────────────────────
select pg_temp.act_as(3);
set local role authenticated;
select throws_ok($$insert into public.lesson_progress (user_id, lesson_id, stage, completed) values (auth.uid(), 'l-01-01', '01', true)$$,
  '42501', null, 'a learner cannot write progress directly');
select throws_ok($$delete from public.lesson_progress where user_id = auth.uid()$$, '42501', null, 'or delete it');
select pg_temp.act_as(1);
select ok((select count(*) from public.lesson_progress where user_id = auth.uid()) > 0, 'but can read their own');
update public.cohorts set progress_window_days = null where id = 'pa-full';
select is((select progress_window_days from public.cohorts where id = 'pa-full'), 14, 'and cannot change a cohort''s period');
reset role;
select set_config('request.jwt.claim.sub', '', true);

select * from finish();
rollback;
