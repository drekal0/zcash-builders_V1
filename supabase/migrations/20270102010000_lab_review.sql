-- Zcash Builders — Manual lab review
--
-- Adds the two functions behind the lab review page, and makes them the only way
-- for a person to review a lab. Covered by supabase/tests/lab-review.test.sql.
--
-- Run after 20270102000000_enrollment_and_lab_approval_fixes.sql.
-- Safe to run more than once. No data is deleted.

-- ── 1. Who can review whose labs ─────────────────────────────────────────────
-- Mentors, admins with the 'review_labs' capability (the primary admin always
-- has it), and region leads for builders in a cohort they lead. Never your own.
create or replace function public.can_review_labs_of(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and p_user_id is distinct from auth.uid()
    and (
      exists (select 1 from public.profiles where id = auth.uid() and role = 'mentor')
      or public.is_primary_admin()
      or (public.is_admin() and public.has_capability('review_labs'))
      or exists (
        select 1 from public.profiles p
        where p.id = p_user_id and public.is_lead_of(p.cohort_id)
      )
    );
$$;

revoke all on function public.can_review_labs_of(uuid) from public, anon, authenticated;

-- ── 2. The review queue ──────────────────────────────────────────────────────
-- p_status: 'waiting' (submitted or under review), 'revision_requested',
-- 'approved', or null for all. Returns the builder's name even when their
-- profile is private, but nothing else from the profile. Oldest waiting first.
create or replace function public.lab_review_queue(
  p_status     text default 'waiting',
  p_cohort_id  text default null
)
returns table (
  id uuid, lab_id text, stage text, submission_url text, submission_notes text,
  status text, feedback text, submitted_at timestamptz, reviewed_at timestamptz,
  xp_awarded int, builder_name text, cohort_id text, cohort_name text
)
language sql stable security definer set search_path = '' as $$
  select s.id, s.lab_id, s.stage, s.submission_url, s.submission_notes,
         s.status, s.feedback, s.submitted_at, s.reviewed_at,
         s.xp_awarded, p.name, p.cohort_id, c.name
  from public.lab_submissions s
  join public.profiles p on p.id = s.user_id
  left join public.cohorts c on c.id = p.cohort_id
  where (p_status is null
         or s.status = p_status
         or (p_status = 'waiting' and s.status in ('submitted', 'under_review')))
    and (p_cohort_id is null or p.cohort_id = p_cohort_id)
    and public.can_review_labs_of(s.user_id)
  order by
    case when s.status in ('submitted', 'under_review') then 0 else 1 end,
    case when s.status in ('submitted', 'under_review') then s.submitted_at end asc,
    s.reviewed_at desc nulls last
  limit 200;
$$;

revoke all on function public.lab_review_queue(text, text) from public, anon;
grant execute on function public.lab_review_queue(text, text) to authenticated;

-- ── 3. Review a lab ──────────────────────────────────────────────────────────
-- Approving awards the lab's catalog XP once and is final. Requesting changes
-- needs feedback, and lets the builder submit again.
create or replace function public.review_lab_submission(
  p_submission_id uuid,
  p_decision      text,
  p_feedback      text default null
)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_sub       public.lab_submissions%rowtype;
  v_feedback  text := nullif(btrim(p_feedback), '');
  v_xp        int;
begin
  if p_decision is null or p_decision not in ('approved', 'revision_requested') then
    return json_build_object('ok', false, 'message', 'Choose approve or request changes');
  end if;
  if p_decision = 'revision_requested' and v_feedback is null then
    return json_build_object('ok', false, 'message', 'Write feedback so the builder knows what to change');
  end if;

  select * into v_sub from public.lab_submissions where id = p_submission_id for update;

  -- Same answer for a missing lab and one this person may not review.
  if not found or not public.can_review_labs_of(v_sub.user_id) then
    return json_build_object('ok', false, 'message', 'Submission not found');
  end if;
  if v_sub.status not in ('submitted', 'under_review') then
    return json_build_object('ok', false, 'message', 'This lab has already been reviewed');
  end if;

  v_xp := case when p_decision = 'approved'
            then coalesce((select xp from public.lab_catalog where id = v_sub.lab_id), 0)
            else coalesce(v_sub.xp_awarded, 0)
          end;

  perform set_config('app.lab_review', 'on', true);
  update public.lab_submissions
    set status = p_decision, feedback = v_feedback, mentor_id = auth.uid(),
        reviewed_at = now(), xp_awarded = v_xp
  where id = p_submission_id;
  perform set_config('app.lab_review', '', true);

  if v_xp > coalesce(v_sub.xp_awarded, 0) then
    perform set_config('app.award_xp', 'on', true);
    update public.profiles
      set xp = coalesce(xp, 0) + (v_xp - coalesce(v_sub.xp_awarded, 0))
    where id = v_sub.user_id;
    perform set_config('app.award_xp', '', true);
  end if;

  return json_build_object('ok', true, 'status', p_decision, 'xp_awarded', v_xp);
end;
$$;

revoke all on function public.review_lab_submission(uuid, text, text) from public, anon;
grant execute on function public.review_lab_submission(uuid, text, text) to authenticated;

-- ── 4. Lab submissions guard ─────────────────────────────────────────────────
-- Review fields now only change through review_lab_submission (app.lab_review) or
-- apply_lab_auto_review (app.auto_review). Mentors used to be able to write any
-- XP amount to a submission directly. An approved lab can no longer be edited.
create or replace function public.guard_lab_submission_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.lab_review', true), '') = 'on'
     or coalesce(current_setting('app.auto_review', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if coalesce(new.status, 'submitted') <> 'submitted' then
      raise exception 'Not authorized to set submission status' using errcode = '42501';
    end if;
    if coalesce(new.xp_awarded, 0) <> 0
       or new.mentor_id is not null
       or new.feedback is not null
       or new.reviewed_at is not null then
      raise exception 'Not authorized to set review fields' using errcode = '42501';
    end if;
    return new;
  end if;

  -- The SQL Editor and the service role have no signed-in user. They can correct
  -- a review made by mistake.
  if auth.uid() is null then
    return new;
  end if;

  if old.status = 'approved' then
    raise exception 'An approved lab cannot be changed' using errcode = '42501';
  end if;
  if new.lab_id is distinct from old.lab_id or new.user_id is distinct from old.user_id then
    raise exception 'Not authorized to change which lab this is' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and new.status is distinct from 'submitted' then
    raise exception 'Not authorized to change submission status' using errcode = '42501';
  end if;
  if new.xp_awarded is distinct from old.xp_awarded
     or new.mentor_id is distinct from old.mentor_id
     or new.feedback  is distinct from old.feedback
     or new.reviewed_at is distinct from old.reviewed_at then
    raise exception 'Not authorized to change review fields' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ── 5. Access rules ──────────────────────────────────────────────────────────
-- Reviewers no longer update the table directly.
drop policy if exists "Mentors and admins can update lab submissions" on public.lab_submissions;
drop policy if exists "Region leads can update their cohort lab submissions" on public.lab_submissions;

-- Builders still see, submit and resubmit their own labs, but cannot delete or
-- change one after approval.
drop policy if exists "Users can manage their own lab submissions" on public.lab_submissions;
drop policy if exists "Users can read their own lab submissions" on public.lab_submissions;
drop policy if exists "Users can submit their own labs" on public.lab_submissions;
drop policy if exists "Users can resubmit their own labs" on public.lab_submissions;
drop policy if exists "Users can delete their own unapproved labs" on public.lab_submissions;

create policy "Users can read their own lab submissions"
  on public.lab_submissions for select using (auth.uid() = user_id);
create policy "Users can submit their own labs"
  on public.lab_submissions for insert with check (auth.uid() = user_id);
create policy "Users can resubmit their own labs"
  on public.lab_submissions for update
  using (auth.uid() = user_id and status is distinct from 'approved')
  with check (auth.uid() = user_id);
create policy "Users can delete their own unapproved labs"
  on public.lab_submissions for delete
  using (auth.uid() = user_id and status is distinct from 'approved');

notify pgrst, 'reload schema';
