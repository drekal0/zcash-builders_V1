-- Who can create cohorts, accept applications and change enrollment.
-- The transaction rolls back its fixtures.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(28);

-- ── Fixtures ────────────────────────────────────────────────────────────────
insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('30000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', label || '@example.invalid', '{}', '{}', now(), now()
from (values (1, 'lead-a'), (2, 'lead-b'), (3, 'admin'), (4, 'applicant'), (5, 'member-b'), (6, 'student'))
  as people (n, label);

update public.profiles set role = 'region_lead'
where id in ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002');
update public.profiles set role = 'admin' where id = '30000000-0000-0000-0000-000000000003';
insert into public.admin_capabilities (admin_id, capability) values ('30000000-0000-0000-0000-000000000003', 'manage_applications'), ('30000000-0000-0000-0000-000000000003', 'manage_cohort');

insert into public.cohorts (id, name, region_lead_id) values
  ('enroll-a', 'Enroll A', '30000000-0000-0000-0000-000000000001'),
  ('enroll-b', 'Enroll B', '30000000-0000-0000-0000-000000000002');
update public.profiles set cohort_id = 'enroll-b' where id = '30000000-0000-0000-0000-000000000005';

insert into public.applications (id, name, email, cohort_id) values
  ('40000000-0000-0000-0000-000000000001', 'Ada Applicant', 'applicant@example.invalid', 'enroll-a'),
  ('40000000-0000-0000-0000-000000000002', 'Ben Member', 'member-b@example.invalid', 'enroll-a'),
  ('40000000-0000-0000-0000-000000000003', 'Cy Other', 'other@example.invalid', 'enroll-b'),
  ('40000000-0000-0000-0000-000000000004', 'Di Nowhere', 'nowhere@example.invalid', null),
  ('40000000-0000-0000-0000-000000000005', 'Eve Later', 'later@example.invalid', 'enroll-a');

-- ── Creating a cohort ───────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);

select lives_ok(
  $$select public.create_regional_cohort('enroll-new', 'Enroll new', 'west-africa')$$,
  'a region lead can create a cohort'
);
select is((select status from public.cohorts where id = 'enroll-new'), 'upcoming', 'a new cohort starts as upcoming');
select is(
  (select region_lead_id from public.cohorts where id = 'enroll-new'),
  '30000000-0000-0000-0000-000000000001'::uuid,
  'the creator leads the new cohort'
);

select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000006', true);
select is(
  public.create_regional_cohort('enroll-student', 'No', 'west-africa') ->> 'ok',
  'false', 'a student cannot create a cohort'
);
select set_config('request.jwt.claim.sub', '', true);
select is(
  (select public.create_regional_cohort('enroll-nobody', 'No', 'west-africa') ->> 'ok'),
  'false', 'someone without a profile cannot create a cohort'
);
reset role;
select ok(
  not has_function_privilege('anon', 'public.create_regional_cohort(text,text,text,text,text,text,text,date,date,int,text,jsonb,text,boolean,text)', 'execute'),
  'signed-out visitors cannot call create_regional_cohort'
);
select ok(
  not has_function_privilege('anon', 'public.accept_and_enroll(uuid,text,text)', 'execute'),
  'signed-out visitors cannot call accept_and_enroll'
);

-- ── A region lead accepting applications ────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);

select lives_ok(
  $$select public.accept_and_enroll('40000000-0000-0000-0000-000000000001', 'enroll-a')$$,
  'a region lead can accept an applicant who already has an account'
);
select is(
  (select cohort_id from public.profiles where id = '30000000-0000-0000-0000-000000000004'),
  'enroll-a', 'the applicant is enrolled in the cohort'
);
select is(
  (select name from public.profiles where id = '30000000-0000-0000-0000-000000000004'),
  'Ada Applicant', 'an empty profile name is filled from the application'
);

select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000003', 'enroll-a') ->> 'ok',
  'false', 'a lead cannot accept an application made to another cohort'
);
select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000003', 'enroll-b') ->> 'ok',
  'false', 'a lead cannot accept into a cohort they do not lead'
);
select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000004', 'enroll-a') ->> 'ok',
  'false', 'a lead cannot accept an application without a cohort'
);
select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000002', 'enroll-a') ->> 'ok',
  'true', 'a lead can accept a builder who is in another lead''s cohort'
);
select throws_ok(
  $$update public.applications set email = 'student@example.invalid'
    where id = '40000000-0000-0000-0000-000000000005'$$,
  '42501', null, 'a lead cannot change who an application belongs to'
);
select lives_ok(
  $$update public.applications set status = 'waitlisted'
    where id = '40000000-0000-0000-0000-000000000005'$$,
  'a lead can still change the status of their own applications'
);

reset role;
select set_config('request.jwt.claim.sub', '', true);
select is(
  (select status || ' ' || cohort_id from public.applications where id = '40000000-0000-0000-0000-000000000003'),
  'pending enroll-b', 'a refused application is unchanged'
);
select is(
  (select cohort_id from public.profiles where id = '30000000-0000-0000-0000-000000000005'),
  'enroll-b', 'but that builder is not taken out of the other cohort'
);

-- ── An admin accepting applications ─────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000003', true);
select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000004', 'enroll-a') ->> 'ok',
  'true', 'an admin can place any application in a cohort'
);
select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000002', 'enroll-a') ->> 'ok',
  'true', 'an admin can move a builder between cohorts'
);
select throws_ok(
  $$update public.profiles set is_primary_admin = true where id = auth.uid()$$,
  '42501', null, 'an admin cannot make themselves the primary admin'
);

-- ── First sign-in after being accepted ──────────────────────────────────────
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into auth.users (
  id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '30000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'nowhere@example.invalid', '{}', '{}', now(), now()
);
select is(
  (select cohort_id || ' ' || name from public.profiles where id = '30000000-0000-0000-0000-000000000007'),
  'enroll-a Di Nowhere', 'an accepted applicant is enrolled when they first sign in'
);

-- ── A learner changing their own profile ────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000006', true);
select throws_ok(
  $$update public.profiles set cohort_id = 'enroll-a' where id = auth.uid()$$,
  '42501', null, 'a learner cannot enroll themselves'
);
select throws_ok(
  $$update public.profiles set role = 'admin' where id = auth.uid()$$,
  '42501', null, 'a learner cannot change their role'
);
select throws_ok(
  $$update public.profiles set xp = 9999 where id = auth.uid()$$,
  '42501', null, 'a learner cannot change their XP'
);
select throws_ok(
  $$update public.profiles set is_primary_admin = true where id = auth.uid()$$,
  '42501', null, 'a learner cannot make themselves the primary admin'
);
select lives_ok(
  $$update public.profiles set bio = 'Hello' where id = auth.uid()$$,
  'a learner can still edit the rest of their profile'
);
select is(
  public.accept_and_enroll('40000000-0000-0000-0000-000000000005', 'enroll-a') ->> 'ok',
  'false', 'a learner cannot accept applications'
);

select * from finish();
rollback;
