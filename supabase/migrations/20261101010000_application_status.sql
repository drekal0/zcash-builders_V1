-- Zcash Builders — private applicant status lookup
-- The initial schema migration creates the applications table used below.
-- The RPC returns only the latest status for the authenticated user's email.
-- Applicants cannot read application rows or their personal/admin-review data.

create or replace function public.get_my_application_status()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.status
  from public.applications as a
  where auth.uid() is not null
    and lower(a.email) = lower((
      select u.email
      from auth.users as u
      where u.id = auth.uid()
    ))
  order by a.created_at desc
  limit 1;
$$;

revoke all on function public.get_my_application_status() from public, anon;
grant execute on function public.get_my_application_status() to authenticated;



