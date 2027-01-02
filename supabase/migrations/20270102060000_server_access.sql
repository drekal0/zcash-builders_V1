-- Zcash Builders — Access checked by the database
--
-- One answer to "may this person use the cohort they are viewing?", used for
-- lessons, labs and chat. Someone whose access ended keeps their progress and
-- their submitted labs, but cannot open lessons, send labs or use the chat.
-- Covered by supabase/tests/server-access.test.sql.
--
-- Run after 20270102050000_progress_access.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Who has access ────────────────────────────────────────────────────────
-- Same as before, and people who run a cohort keep access to it. They do not
-- work through the lessons, so a learner's period must not lock them out.
create or replace function public.has_course_access(p_user_id uuid, p_cohort_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments
    where user_id = p_user_id and cohort_id = p_cohort_id
      and (status = 'completed'
        or (status = 'active' and (access_expires_at is null or access_expires_at > now())))
  ) or exists (
    select 1 from public.profiles
    where id = p_user_id and cohort_id = p_cohort_id and role in ('mentor', 'admin', 'admin+student')
  ) or exists (
    select 1 from public.cohorts where id = p_cohort_id and region_lead_id = p_user_id
  );
$$;

revoke all on function public.has_course_access(uuid, text) from public, anon, authenticated;

-- The cohort the signed-in person is viewing, or null if they have no access to it.
create or replace function public.my_open_cohort()
returns text language sql stable security definer set search_path = '' as $$
  select cohort_id from public.profiles
  where id = auth.uid() and public.has_course_access(id, cohort_id);
$$;

revoke all on function public.my_open_cohort() from public, anon;
grant execute on function public.my_open_cohort() to authenticated;

-- ── 2. Chat ──────────────────────────────────────────────────────────────────
drop policy if exists "Cohort members can read chat" on public.chat_messages;
create policy "Cohort members can read chat"
  on public.chat_messages for select to authenticated
  using (cohort_id = (select public.my_open_cohort()));

drop policy if exists "Cohort members can post" on public.chat_messages;
create policy "Cohort members can post"
  on public.chat_messages for insert to authenticated
  with check (
    auth.uid() = user_id
    and channel in ('general', 'stage-00', 'stage-01', 'stage-02', 'stage-03', 'labs', 'help', 'showcase')
    and cohort_id = (select public.my_open_cohort())
  );

-- ── 3. Labs ──────────────────────────────────────────────────────────────────
drop policy if exists "Users can submit their own labs" on public.lab_submissions;
create policy "Users can submit their own labs"
  on public.lab_submissions for insert to authenticated
  with check (auth.uid() = user_id and (select public.my_open_cohort()) is not null);

drop policy if exists "Users can resubmit their own labs" on public.lab_submissions;
create policy "Users can resubmit their own labs"
  on public.lab_submissions for update to authenticated
  using (auth.uid() = user_id and status is distinct from 'approved')
  with check (auth.uid() = user_id and (select public.my_open_cohort()) is not null);

-- ── 4. Admin-written lessons and lesson videos ───────────────────────────────
-- The list of lessons stays public for the course outline. The text does not.
revoke select on public.custom_lessons from anon, authenticated;
grant select (id, stage, week, title, subtitle, type, xp, duration, published, module_key, created_at, updated_at)
  on public.custom_lessons to anon, authenticated;

create or replace function public.custom_lesson_content(p_lesson_id text)
returns text language sql stable security definer set search_path = '' as $$
  select content from public.custom_lessons
  where id = p_lesson_id
    and ((published and public.my_open_cohort() is not null) or public.has_capability('edit_lessons'));
$$;

revoke all on function public.custom_lesson_content(text) from public, anon;
grant execute on function public.custom_lesson_content(text) to authenticated;

drop policy if exists "Lesson videos are publicly readable" on public.lesson_videos;
drop policy if exists "Learners with access can read lesson videos" on public.lesson_videos;
create policy "Learners with access can read lesson videos"
  on public.lesson_videos for select to authenticated
  using ((select public.my_open_cohort()) is not null);

notify pgrst, 'reload schema';
