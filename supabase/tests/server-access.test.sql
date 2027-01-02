-- Lessons, labs and chat are closed to someone whose access ended.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(33);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('e1000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'sa' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 7) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('e1000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;

-- 1 has access, 2's ended, 3 is a mentor and 4 the lead (both periods ended),
-- 5 has no cohort, 6 finished, 7 has ended here but not in another cohort.
insert into public.cohorts (id, name, progress_window_days) values ('sa-a', 'A', 14), ('sa-b', 'B', 14);
update public.profiles set cohort_id = 'sa-b' where id = pg_temp.uid(7);
update public.profiles set cohort_id = 'sa-a' where id in (select pg_temp.uid(n) from unnest(array[1, 2, 3, 4, 6, 7]) n);
update public.profiles set role = 'mentor' where id = pg_temp.uid(3);
update public.profiles set role = 'region_lead' where id = pg_temp.uid(4);
update public.cohorts set region_lead_id = pg_temp.uid(4) where id = 'sa-a';
insert into public.lab_submissions (user_id, lab_id, stage, submission_url) values (pg_temp.uid(2), 'lab-00', '00', 'https://example.invalid/old');
insert into public.chat_messages (user_id, cohort_id, channel, content) values (pg_temp.uid(1), 'sa-a', 'general', 'hello');
insert into public.custom_lessons (id, stage, week, title, content, published) values
  ('c-sa-1', '00', 1, 'Published', '<p>text</p>', true), ('c-sa-2', '00', 1, 'Draft', '<p>draft</p>', false);
insert into public.lesson_videos (lesson_id, title, url) values ('l-00-01', 'Video', 'https://example.invalid/v');
update public.enrollments set access_expires_at = now() - interval '1 minute'
where cohort_id = 'sa-a' and user_id in (select pg_temp.uid(n) from unnest(array[2, 3, 4, 7]) n);
update public.enrollments set status = 'completed', access_expires_at = null where user_id = pg_temp.uid(6);

set local role authenticated;

-- ── With access ─────────────────────────────────────────────────────────────
select pg_temp.act_as(1);
select is(public.my_open_cohort(), 'sa-a', 'a learner with access has an open cohort');
select is((select count(*)::int from public.chat_messages), 1, 'they read the chat');
select lives_ok($$insert into public.chat_messages (user_id, cohort_id, channel, content) values (auth.uid(), 'sa-a', 'general', 'hi')$$, 'and post');
select lives_ok($$insert into public.lab_submissions (user_id, lab_id, stage, submission_url) values (auth.uid(), 'lab-00', '00', 'https://example.invalid/1')$$, 'they submit a lab');
select lives_ok($$insert into public.lab_submissions (user_id, lab_id, stage, submission_url) values (auth.uid(), 'lab-00', '00', 'https://example.invalid/2')
  on conflict (user_id, lab_id) do update set submission_url = excluded.submission_url$$, 'and submit it again');
select is(public.custom_lesson_content('c-sa-1'), '<p>text</p>', 'they read an admin-written lesson');
select is(public.custom_lesson_content('c-sa-2'), null, 'but not a draft');
select is((select count(*)::int from public.lesson_videos where lesson_id = 'l-00-01' and title = 'Video'), 1, 'they see lesson videos');
select throws_ok($$select content from public.custom_lessons$$, '42501', null, 'lesson text cannot be read from the table');

-- ── Access ended ────────────────────────────────────────────────────────────
select pg_temp.act_as(2);
select is(public.my_open_cohort(), null, 'after access ends there is no open cohort');
select is((select count(*)::int from public.chat_messages), 0, 'the chat cannot be read');
select throws_ok($$insert into public.chat_messages (user_id, cohort_id, channel, content) values (auth.uid(), 'sa-a', 'general', 'hi')$$, '42501', null, 'or posted to');
select throws_ok($$insert into public.lab_submissions (user_id, lab_id, stage, submission_url) values (auth.uid(), 'lab-01', '01', 'https://example.invalid/3')$$, '42501', null, 'a lab cannot be submitted');
select throws_ok($$update public.lab_submissions set submission_url = 'https://example.invalid/4' where user_id = auth.uid()$$, '42501', null, 'or sent again');
select is((select submission_url from public.lab_submissions where user_id = auth.uid()), 'https://example.invalid/old', 'but earlier labs are still shown');
select is(public.custom_lesson_content('c-sa-1'), null, 'admin-written lessons cannot be read');
select is((select count(*)::int from public.lesson_videos), 0, 'or lesson videos');
select is((select count(*)::int from public.custom_lessons where id = 'c-sa-1'), 1, 'the course outline can');
select is(public.complete_lesson('l-00-01') ->> 'ok', 'false', 'lessons cannot be completed');

-- ── People who run the cohort ───────────────────────────────────────────────
select pg_temp.act_as(3);
select is(public.my_open_cohort(), 'sa-a', 'a mentor keeps access');
select ok((select count(*) from public.chat_messages) > 0, 'and the chat');
select pg_temp.act_as(4);
select is(public.my_open_cohort(), 'sa-a', 'the region lead keeps access');
select lives_ok($$insert into public.chat_messages (user_id, cohort_id, channel, content) values (auth.uid(), 'sa-a', 'general', 'hi')$$, 'and can post');

-- ── Everyone else ───────────────────────────────────────────────────────────
select pg_temp.act_as(5);
select is(public.my_open_cohort(), null, 'someone without a cohort has none open');
select throws_ok($$insert into public.lab_submissions (user_id, lab_id, stage, submission_url) values (auth.uid(), 'lab-00', '00', 'https://example.invalid/5')$$, '42501', null, 'and cannot submit a lab');
select pg_temp.act_as(6);
select is(public.my_open_cohort(), 'sa-a', 'someone who finished keeps access');
select pg_temp.act_as(7);
select is(public.my_open_cohort(), null, 'access in another cohort does not open this one');
select is(public.set_active_cohort('sa-b') ->> 'ok', 'true', 'but they can switch to the other cohort');
select is(public.my_open_cohort(), 'sa-b', 'which is open');
select is((select count(*)::int from public.chat_messages), 0, 'and does not show the first cohort''s chat');

reset role;
set local role anon;
select is((select count(*)::int from public.custom_lessons where id = 'c-sa-1'), 1, 'a signed-out visitor sees the outline');
select throws_ok($$select content from public.custom_lessons$$, '42501', null, 'but not the text');
select is((select count(*)::int from public.chat_messages), 0, 'or the chat');
reset role;

select * from finish();
rollback;
