-- Who can edit the workshop kit, and when hosts can open it and its files.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(32);

insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('f7000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'wk' || n || '@example.invalid', '{}', '{}', now(), now()
from generate_series(1, 5) as n;
create function pg_temp.uid(n int) returns uuid language sql as $$
  select ('f7000000-0000-0000-0000-00000000000' || n)::uuid;
$$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.uid(n)::text, true);
$$;
create function pg_temp.titles() returns text language sql as $$
  select string_agg(title, ',' order by title) from public.kit_items where title like 'WK %';
$$;
create function pg_temp.files() returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'workshop-kit' and name like 'wk-%';
$$;

-- 1 edits lessons, 2 is an admin who does not, 3 and 4 are region leads, 5 a learner.
update public.profiles set role = 'admin' where id in (pg_temp.uid(1), pg_temp.uid(2));
insert into public.admin_capabilities (admin_id, capability) values (pg_temp.uid(1), 'edit_lessons'), (pg_temp.uid(2), 'manage_cohort');
update public.profiles set role = 'region_lead' where id in (pg_temp.uid(3), pg_temp.uid(4));
insert into public.cohorts (id, name, kind, status, region_lead_id, timezone, start_date, end_date) values
  ('wk-a', 'Running', 'regional', 'open', pg_temp.uid(3), 'Africa/Lagos', current_date - 1, current_date + 1),
  ('wk-b', 'Other', 'regional', 'open', pg_temp.uid(4), 'UTC', null, null);
insert into public.enrollments (user_id, cohort_id) values (pg_temp.uid(5), 'wk-a');

select is((select public from storage.buckets where id = 'workshop-kit'), false, 'the files are not public');

-- ── Admins ──────────────────────────────────────────────────────────────────
set local role authenticated;
select pg_temp.act_as(1);
select lives_ok($$insert into storage.objects (bucket_id, name) values ('workshop-kit', 'wk-1/run.pdf'), ('workshop-kit', 'wk-2/draft.pdf')$$,
  'an admin who edits lessons uploads files');
select lives_ok($$insert into public.kit_items (title, file_path, file_name, published) values ('WK Run sheet', 'wk-1/run.pdf', 'Run sheet.pdf', true)$$, 'and adds one to the kit');
select lives_ok($$insert into public.kit_items (title, link_url, published) values ('WK Steps', 'https://example.org', true)$$, 'or a link');
select lives_ok($$insert into public.kit_items (title, file_path, file_name) values ('WK Draft', 'wk-2/draft.pdf', 'Draft.pdf')$$, 'a new one');
select is((select published from public.kit_items where title = 'WK Draft'), false, 'is a draft until they publish it');
select is((select created_by from public.kit_items where title = 'WK Draft'), pg_temp.uid(1), 'and says who added it');
select throws_ok($$insert into public.kit_items (title) values ('WK Nothing')$$, '23514', null, 'it needs a file or a link');
select throws_ok($$insert into public.kit_items (title, link_url, file_path, file_name) values ('WK Both', 'https://example.org', 'x', 'x')$$, '23514', null, 'not both');
select throws_ok($$insert into public.kit_items (title, link_url) values ('WK Bad', 'javascript:alert(1)')$$, '23514', null, 'and only a web address');

select pg_temp.act_as(2);
select is(pg_temp.titles(), null, 'an admin without the permission sees nothing');
select throws_ok($$insert into public.kit_items (title, link_url) values ('WK No', 'https://example.org')$$, '42501', null, 'and adds nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('workshop-kit', 'wk-3/x.pdf')$$, '42501', null, 'nor uploads');

-- ── While the workshop runs ─────────────────────────────────────────────────
select pg_temp.act_as(3);
select is(public.has_kit_access(), false, 'the kit is closed while the workshop runs');
select is(pg_temp.titles(), null, 'its host sees no materials');
select is(pg_temp.files(), 0, 'or files');
reset role;
update public.cohorts set status = 'completed' where id = 'wk-a';
set local role authenticated;
select is(public.has_kit_access(), false, 'marking it completed early does not open the kit');

-- ── After its last day ──────────────────────────────────────────────────────
reset role;
update public.cohorts set start_date = current_date - 4, end_date = current_date - 2 where id = 'wk-a';
set local role authenticated;
select is(public.has_kit_access(), true, 'after the last day it opens');
select is(pg_temp.titles(), 'WK Run sheet,WK Steps', 'with everything that is published');
select is(pg_temp.files(), 1, 'and the files of those, not of a draft');
select throws_ok($$insert into public.kit_items (title, link_url) values ('WK No', 'https://example.org')$$, '42501', null, 'the host cannot add to it');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('workshop-kit', 'wk-3/x.pdf')$$, '42501', null, 'or upload');
update public.kit_items set title = 'WK Changed';
select is(pg_temp.titles(), 'WK Run sheet,WK Steps', 'or change it');

select pg_temp.act_as(4);
select is(public.has_kit_access(), false, 'a host whose workshop has no end date waits');
select is(pg_temp.titles(), null, 'and sees nothing');
select is(pg_temp.files(), 0, 'also no files');
select pg_temp.act_as(5);
select is(pg_temp.titles(), null, 'a learner of the workshop never sees the kit');
select is(pg_temp.files(), 0, 'or its files');

-- The last day counts in full, in the workshop's time zone.
reset role;
update public.cohorts set timezone = 'UTC', end_date = (now() at time zone 'UTC')::date where id = 'wk-a';
set local role authenticated;
select pg_temp.act_as(3);
select is(public.has_kit_access(), false, 'on the last day it is still closed');

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select throws_ok('select title from public.kit_items', '42501', null, 'visitors cannot read the kit');
select throws_ok('select public.has_kit_access()', '42501', null, 'or ask about it');
select is(pg_temp.files(), 0, 'or list its files');

select * from finish();
rollback;
