-- Manual lab review: who can review, what it awards, and what builders can still
-- change afterwards. The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(33);

insert into public.cohorts (id, name) values ('review-a', 'Review A'), ('review-b', 'Review B');
insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('70000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', label || '@example.invalid', '{}',
       json_build_object('name', label)::jsonb, now(), now()
from (values (1, 'mentor'), (2, 'lead-a'), (3, 'admin-reviewer'), (4, 'admin-other'),
             (5, 'builder-a'), (6, 'builder-b'), (7, 'owner')) as people (n, label);

update public.profiles set role = 'mentor', cohort_id = 'review-a' where id = '70000000-0000-0000-0000-000000000001';
update public.profiles set role = 'region_lead' where id = '70000000-0000-0000-0000-000000000002';
update public.profiles set role = 'admin'
where id in ('70000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000004');
update public.profiles set role = 'admin', is_primary_admin = true where id = '70000000-0000-0000-0000-000000000007';
update public.profiles set cohort_id = 'review-a', is_public = false where id = '70000000-0000-0000-0000-000000000005';
update public.profiles set cohort_id = 'review-b' where id = '70000000-0000-0000-0000-000000000006';
update public.cohorts set region_lead_id = '70000000-0000-0000-0000-000000000002' where id = 'review-a';
insert into public.admin_capabilities (admin_id, capability) values ('70000000-0000-0000-0000-000000000003', 'review_labs');

insert into public.lab_submissions (id, user_id, lab_id, stage, submission_url) values
  ('80000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000005', 'lab-00', '00', 'https://example.invalid/a0'),
  ('80000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000005', 'lab-01', '01', 'https://example.invalid/a1'),
  ('80000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000006', 'lab-00', '00', 'https://example.invalid/b0'),
  ('80000000-0000-0000-0000-000000000004', '70000000-0000-0000-0000-000000000001', 'lab-00', '00', 'https://example.invalid/m0');

create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-00000000000' || n, true);
$$;
create function pg_temp.review(n int, decision text, feedback text default null) returns json language sql as $$
  select public.review_lab_submission(('80000000-0000-0000-0000-00000000000' || n)::uuid, decision, feedback);
$$;
create function pg_temp.queue_size(status text default 'waiting', cohort text default null) returns int language sql as $$
  select count(*)::int from public.lab_review_queue(status, cohort) where cohort_id like 'review-%';
$$;

select ok(not has_function_privilege('anon', 'public.review_lab_submission(uuid,text,text)', 'execute'),
  'signed-out visitors cannot review');
select ok(not has_function_privilege('anon', 'public.lab_review_queue(text,text)', 'execute'),
  'signed-out visitors cannot see the queue');

-- ── Who sees what ───────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select is(pg_temp.queue_size(), 3, 'a mentor sees every waiting lab except their own');
select is(pg_temp.queue_size('waiting', 'review-b'), 1, 'the queue can be filtered by cohort');
select is((select builder_name from public.lab_review_queue('waiting', 'review-a') limit 1), 'builder-a',
  'the queue names builders with a private profile');
select is(pg_temp.review(4, 'approved') ->> 'ok', 'false', 'a mentor cannot approve their own lab');

select pg_temp.act_as(2);
select is(pg_temp.queue_size(), 3, 'a region lead sees only labs from their own cohort');
select is(pg_temp.review(3, 'approved') ->> 'ok', 'false', 'a region lead cannot review another cohort');

select pg_temp.act_as(3);
select is(pg_temp.queue_size(), 4, 'an admin with review_labs sees every waiting lab');
select pg_temp.act_as(7);
select is(pg_temp.queue_size(), 4, 'the primary admin sees every waiting lab');
select pg_temp.act_as(4);
select is(pg_temp.queue_size(), 0, 'an admin without review_labs sees no queue');
select is(pg_temp.review(1, 'approved') ->> 'ok', 'false', 'an admin without review_labs cannot review');

select pg_temp.act_as(5);
select is(pg_temp.queue_size(), 0, 'a builder sees no queue');
select is(pg_temp.review(3, 'approved') ->> 'ok', 'false', 'a builder cannot review');
select is(pg_temp.review(1, 'approved') ->> 'ok', 'false', 'a builder cannot approve their own lab');

-- ── Requesting changes ──────────────────────────────────────────────────────
select pg_temp.act_as(2);
select is(pg_temp.review(1, 'revision_requested', '  ') ->> 'ok', 'false', 'requesting changes needs feedback');
select is(pg_temp.review(1, 'graduated', 'x') ->> 'ok', 'false', 'an unknown decision is refused');
select is(pg_temp.review(1, 'revision_requested', 'Add a README') ->> 'ok', 'true', 'a region lead can request changes');

select pg_temp.act_as(5);
select is((select status || ': ' || feedback from public.lab_submissions where id = '80000000-0000-0000-0000-000000000001'),
  'revision_requested: Add a README', 'the builder sees the result and feedback');
select is((select xp from public.profiles where id = auth.uid()), 0, 'requesting changes awards no XP');
select lives_ok(
  $$insert into public.lab_submissions (user_id, lab_id, stage, submission_url, status, submitted_at)
    values (auth.uid(), 'lab-00', '00', 'https://example.invalid/a0-v2', 'submitted', now())
    on conflict (user_id, lab_id) do update set submission_url = excluded.submission_url,
      status = excluded.status, submitted_at = excluded.submitted_at$$,
  'the builder can submit again');
select throws_ok(
  $$update public.lab_submissions set lab_id = 'lab-05' where id = '80000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'a builder cannot turn a submission into another lab');

-- ── Approving ───────────────────────────────────────────────────────────────
select pg_temp.act_as(1);
select is(pg_temp.review(1, 'approved', 'Nice work') ->> 'xp_awarded', '200', 'a mentor can approve, with the catalog XP');
select is(pg_temp.review(1, 'approved') ->> 'ok', 'false', 'an approved lab cannot be approved again');
select is(pg_temp.review(1, 'revision_requested', 'Wait') ->> 'ok', 'false', 'an approved lab cannot be sent back');
update public.lab_submissions set xp_awarded = 9999 where id = '80000000-0000-0000-0000-000000000002';

select pg_temp.act_as(5);
select is((select xp from public.profiles where id = auth.uid()), 200, 'XP is awarded once');
select is((select xp_awarded from public.lab_submissions where id = '80000000-0000-0000-0000-000000000002'), 0,
  'a mentor cannot write XP to a submission directly');
select throws_ok($$update public.profiles set xp = 9999 where id = auth.uid()$$,
  '42501', null, 'XP is locked again after a review');
select throws_ok(
  $$insert into public.lab_submissions (user_id, lab_id, stage, submission_url, status)
    values (auth.uid(), 'lab-00', '00', 'https://example.invalid/swap', 'submitted')
    on conflict (user_id, lab_id) do update set submission_url = excluded.submission_url, status = excluded.status$$,
  '42501', null, 'the builder cannot resubmit an approved lab');

update public.lab_submissions set submission_url = 'https://example.invalid/swap' where id = '80000000-0000-0000-0000-000000000001';
delete from public.lab_submissions where user_id = auth.uid();
select is((select submission_url from public.lab_submissions where id = '80000000-0000-0000-0000-000000000001'),
  'https://example.invalid/a0-v2', 'the builder cannot edit or delete an approved lab');
select is((select count(*)::int from public.lab_submissions where id = '80000000-0000-0000-0000-000000000002'), 0,
  'the builder can delete a lab that is not approved');

select pg_temp.act_as(1);
select is(pg_temp.queue_size('approved'), 1, 'approved labs can be listed');
reset role;
select is((select mentor_id from public.lab_submissions where id = '80000000-0000-0000-0000-000000000001'),
  '70000000-0000-0000-0000-000000000001'::uuid, 'the reviewer is recorded');

select * from finish();
rollback;
