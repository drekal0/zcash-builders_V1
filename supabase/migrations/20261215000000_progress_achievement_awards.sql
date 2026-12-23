-- Progress-based achievement rules and trusted, idempotent awards.

create or replace function public.award_achievement(p_user_id uuid, p_achievement_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.achievements (user_id, achievement_id)
  values (p_user_id, p_achievement_id)
  on conflict (user_id, achievement_id) do nothing;
$$;

revoke all on function public.award_achievement(uuid, text) from public, anon, authenticated;

create or replace function public.evaluate_progress_achievements(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cohort_id text;
  v_lesson_count integer;
  v_stage text;
  v_streak integer;
begin
  if p_user_id is null then return; end if;

  if exists (select 1 from public.lesson_progress where user_id = p_user_id and completed) then
    perform public.award_achievement(p_user_id, 'first_lesson');
  end if;

  for v_stage in select distinct stage from public.lesson_catalog loop
    select count(*) into v_lesson_count
    from public.lesson_catalog lc
    where lc.stage = v_stage
      and exists (
        select 1 from public.lesson_progress lp
        where lp.user_id = p_user_id and lp.lesson_id = lc.id and lp.completed
      );
    if v_lesson_count = (select count(*) from public.lesson_catalog where stage = v_stage) then
      perform public.award_achievement(p_user_id, 'stage_' || v_stage);
    end if;
  end loop;

  if exists (
    select 1 from public.lab_submissions s
    join public.lab_catalog c on c.id = s.lab_id
    where s.user_id = p_user_id
  ) then
    perform public.award_achievement(p_user_id, 'first_lab');
  end if;
  if (select count(*) from public.lab_catalog) > 0 and (
    select count(distinct s.lab_id)
    from public.lab_submissions s
    join public.lab_catalog c on c.id = s.lab_id
    where s.user_id = p_user_id
  ) = (select count(*) from public.lab_catalog) then
    perform public.award_achievement(p_user_id, 'all_labs');
  end if;

  select count(distinct completed_at::date) into v_streak
  from public.lesson_progress
  where user_id = p_user_id and completed and completed_at::date >= current_date - 6;
  if v_streak = 7 and not exists (
    select 1 from generate_series(0, 6) as days(offset_days)
    where not exists (
      select 1 from public.lesson_progress lp
      where lp.user_id = p_user_id and lp.completed
        and lp.completed_at::date = current_date - days.offset_days
    )
  ) then
    perform public.award_achievement(p_user_id, 'week_streak');
  end if;

  select cohort_id into v_cohort_id from public.profiles where id = p_user_id;
  if v_cohort_id is not null and (
    select count(*) from public.profiles p
    where p.cohort_id = v_cohort_id
      and (p.xp > coalesce((select xp from public.profiles where id = p_user_id), 0)
        or (p.xp = coalesce((select xp from public.profiles where id = p_user_id), 0) and p.id < p_user_id))
  ) < 10 then
    perform public.award_achievement(p_user_id, 'cohort_top10');
  end if;

  if (select count(*) from public.lesson_catalog) > 0 and (
    select count(*) from public.lesson_catalog lc
    where not exists (
      select 1 from public.lesson_progress lp
      where lp.user_id = p_user_id and lp.lesson_id = lc.id and lp.completed
    )
  ) = 0 then
    perform public.award_achievement(p_user_id, 'graduate');
  end if;
end;
$$;

revoke all on function public.evaluate_progress_achievements(uuid) from public, anon, authenticated;

create or replace function public.award_first_login()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.award_achievement(new.id, 'first_login');
  return new;
end;
$$;

create trigger award_first_login_after_profile_insert
after insert on public.profiles
for each row execute function public.award_first_login();

create or replace function public.award_completed_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if nullif(btrim(new.name), '') is not null
    and nullif(btrim(new.country), '') is not null
    and nullif(btrim(new.github), '') is not null then
    perform public.award_achievement(new.id, 'profile_complete');
  end if;
  return new;
end;
$$;

create trigger award_completed_profile_after_profile_change
after insert or update on public.profiles
for each row execute function public.award_completed_profile();

create or replace function public.award_lab_progress_achievements()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.evaluate_progress_achievements(new.user_id);
  return new;
end;
$$;

create trigger evaluate_achievements_after_lab_submission
after insert or update of lab_id on public.lab_submissions
for each row execute function public.award_lab_progress_achievements();

create or replace function public.award_profile_achievement_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.xp is distinct from old.xp or new.cohort_id is distinct from old.cohort_id then
    perform public.evaluate_progress_achievements(new.id);
  end if;
  return new;
end;
$$;

create trigger evaluate_achievements_after_xp_change
after update of xp, cohort_id on public.profiles
for each row execute function public.award_profile_achievement_progress();

-- Existing records are evaluated once; unique(user_id, achievement_id) makes
-- both this backfill and all subsequent trigger calls safe to repeat.
insert into public.achievements (user_id, achievement_id)
select id, 'first_login' from public.profiles
on conflict (user_id, achievement_id) do nothing;

insert into public.achievements (user_id, achievement_id)
select p.id, 'profile_complete'
from public.profiles p
where nullif(btrim(p.name), '') is not null
  and nullif(btrim(p.country), '') is not null
  and nullif(btrim(p.github), '') is not null
on conflict (user_id, achievement_id) do nothing;

select public.evaluate_progress_achievements(id) from public.profiles;
