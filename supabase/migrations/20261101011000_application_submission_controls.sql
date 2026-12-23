-- Public application submission controls; follows initial application schema.
-- Existing duplicate emails must be reviewed and resolved before creating the
-- unique index; this migration intentionally does not delete application data.

do $$
begin
  if exists (
    select 1
    from public.applications
    group by lower(btrim(email))
    having count(*) > 1
  ) then
    raise exception 'Resolve duplicate application emails before applying this migration.';
  end if;
end;
$$;

create unique index applications_email_normalized_unique
  on public.applications (lower(btrim(email)));

create table public.application_submission_limits (
  ip_address text primary key,
  window_started_at timestamptz not null,
  submission_count integer not null check (submission_count > 0)
);

alter table public.application_submission_limits enable row level security;
revoke all on public.application_submission_limits from anon, authenticated, public;

drop policy if exists "Anyone can apply" on public.applications;

create or replace function public.submit_public_application(
  p_name text,
  p_email text,
  p_github text,
  p_country text,
  p_background text,
  p_motivation text,
  p_cohort_id text,
  p_ip text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_limit public.application_submission_limits%rowtype;
begin
  if length(btrim(p_name)) not between 2 and 100
    or length(btrim(p_email)) > 254
    or btrim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or length(coalesce(p_github, '')) > 100
    or length(coalesce(p_country, '')) > 100
    or p_background not in ('rust', 'typescript', 'python', 'mobile', 'go', 'other')
    or length(btrim(coalesce(p_motivation, ''))) > 2000
  then
    raise exception 'invalid_application';
  end if;

  if not exists (
    select 1 from public.cohorts
    where id = p_cohort_id and is_public = true and status = 'open'
  ) then
    raise exception 'cohort_unavailable';
  end if;

  insert into public.application_submission_limits as limits
    (ip_address, window_started_at, submission_count)
  values (coalesce(nullif(p_ip, ''), 'unknown'), v_now, 1)
  on conflict (ip_address) do update
    set window_started_at = case
          when limits.window_started_at < v_now - interval '1 hour' then v_now
          else limits.window_started_at
        end,
        submission_count = case
          when limits.window_started_at < v_now - interval '1 hour' then 1
          else limits.submission_count + 1
        end
  returning * into v_limit;

  if v_limit.submission_count > 5 then
    raise exception 'rate_limited';
  end if;

  insert into public.applications
    (name, email, github, country, background, motivation, cohort_id, status)
  values
    (btrim(p_name), lower(btrim(p_email)), nullif(btrim(p_github), ''),
     nullif(btrim(p_country), ''), p_background, btrim(coalesce(p_motivation, '')),
     p_cohort_id, 'pending');
exception
  when unique_violation then
    raise exception 'application_exists';
end;
$$;

revoke all on function public.submit_public_application(text, text, text, text, text, text, text, text) from public;
grant execute on function public.submit_public_application(text, text, text, text, text, text, text, text) to service_role;



