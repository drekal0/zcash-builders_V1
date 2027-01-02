-- Zcash Builders — Programs
--
-- Lets organizers run the curriculum in different formats (Developer Sprint,
-- Workshop, Residency) or design a custom program, instead of being locked to
-- the 8-week structure. A program is a named selection of modules plus a
-- day/week schedule; it adds no lesson content. A cohort runs one program.
--
-- This replaces supabase-program-templates.sql, which was run by hand and so was
-- missing from new databases. On a database that already has the table, it adds:
--   * region leads can attach a program to a cohort they lead
--   * a program that a cohort uses cannot be deleted
--   * a program's sessions are checked when it is saved
-- Covered by supabase/tests/programs.test.sql.
--
-- Safe to run more than once. No data is deleted.

-- ── 1. Table and access rules ────────────────────────────────────────────────
create table if not exists public.program_templates (
  id          text primary key,
  name        text not null,
  format      text not null check (format in ('sprint','workshop','residency','custom')),
  unit        text not null check (unit in ('day','week')),
  length      int  not null check (length > 0),
  description text default '',
  is_preset   boolean not null default false,
  sessions    jsonb not null default '[]'::jsonb,   -- [{label,title,moduleKeys[]}]
  created_by  uuid references public.profiles(id) on delete set null,
  chapter_id  text,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

alter table public.program_templates enable row level security;

-- Read: any signed-in user (a learner reads their cohort's program).
drop policy if exists "programs readable" on public.program_templates;
create policy "programs readable" on public.program_templates
  for select using (auth.uid() is not null);

-- Insert: admins or region leads, as themselves, custom (non-preset) only.
drop policy if exists "programs insert by organizers" on public.program_templates;
create policy "programs insert by organizers" on public.program_templates
  for insert with check (
    public.is_admin_or_lead() and is_preset = false and created_by = auth.uid()
  );

-- Update and delete: an admin, or the region lead who created it. Never a preset,
-- and a lead cannot hand a program to someone else.
drop policy if exists "programs update by organizers" on public.program_templates;
create policy "programs update by organizers" on public.program_templates
  for update using (
    is_preset = false
    and (public.is_admin() or (created_by = auth.uid() and public.is_admin_or_lead()))
  ) with check (
    is_preset = false
    and (public.is_admin() or (created_by = auth.uid() and public.is_admin_or_lead()))
  );

drop policy if exists "programs delete by organizers" on public.program_templates;
create policy "programs delete by organizers" on public.program_templates
  for delete using (
    is_preset = false
    and (public.is_admin() or (created_by = auth.uid() and public.is_admin_or_lead()))
  );

-- ── 2. The cohort's program ──────────────────────────────────────────────────
-- Null falls back to the 8-week residency in the app. Deleting a program in use
-- used to clear this, which silently moved the cohort to the 8-week program.
alter table public.cohorts add column if not exists program_id text;
alter table public.cohorts drop constraint if exists cohorts_program_id_fkey;
alter table public.cohorts add constraint cohorts_program_id_fkey
  foreign key (program_id) references public.program_templates(id) on delete restrict;

-- Admins can attach any program to any cohort. Region leads can attach a preset or
-- their own program, to a cohort they lead.
create or replace function public.attach_program_to_cohort(
  p_cohort_id   text,
  p_program_id  text
)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_is_admin boolean := public.is_admin();
begin
  if not (v_is_admin or public.is_lead_of(p_cohort_id)) then
    return json_build_object('ok', false, 'message', 'You can only change the program of a cohort you lead');
  end if;

  if not exists (
    select 1 from public.program_templates
    where id = p_program_id and (v_is_admin or is_preset or created_by = auth.uid())
  ) then
    return json_build_object('ok', false, 'message', 'Program not found');
  end if;

  update public.cohorts set program_id = p_program_id where id = p_cohort_id;
  if not found then
    return json_build_object('ok', false, 'message', 'Cohort not found');
  end if;

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.attach_program_to_cohort(text, text) from public, anon;
grant execute on function public.attach_program_to_cohort(text, text) to authenticated;

-- ── 3. Check a program's sessions ────────────────────────────────────────────
-- One session per day or week, at least one module, and no module twice. Whether
-- a module exists is not checked yet, because the database has no module list.
create or replace function public.valid_program_sessions(p_sessions jsonb, p_length int)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_session  jsonb;
  v_key      jsonb;
  v_seen     text[] := '{}';
begin
  if p_sessions is null or jsonb_typeof(p_sessions) <> 'array'
     or jsonb_array_length(p_sessions) is distinct from p_length then
    return false;
  end if;
  for v_session in select value from jsonb_array_elements(p_sessions) loop
    if jsonb_typeof(v_session) <> 'object'
       or jsonb_typeof(v_session -> 'moduleKeys') is distinct from 'array' then
      return false;
    end if;
    for v_key in select value from jsonb_array_elements(v_session -> 'moduleKeys') loop
      if jsonb_typeof(v_key) <> 'string' or (v_key #>> '{}') = any (v_seen) then
        return false;
      end if;
      v_seen := v_seen || (v_key #>> '{}');
    end loop;
  end loop;
  return cardinality(v_seen) > 0;
end;
$$;

-- "not valid" checks new and changed programs without rejecting old ones.
alter table public.program_templates drop constraint if exists program_templates_sessions_check;
alter table public.program_templates add constraint program_templates_sessions_check
  check (public.valid_program_sessions(sessions, length)) not valid;

-- ── 4. The four presets (mirrors src/lib/curriculum/programs.ts) ─────────────
insert into public.program_templates (id, name, format, unit, length, description, is_preset, sessions) values
  ('developer-sprint', 'Developer Sprint', 'sprint', 'day', 2,
   'Two intense days: what Zcash is, then ship a shielded transaction. For developers who already know the blockchain basics.',
   true,
   '[{"label":"Day 1","title":"Understand Zcash","moduleKeys":["s01-w3"]},
     {"label":"Day 2","title":"Build with Zcash","moduleKeys":["s02-w5"]}]'::jsonb),

  ('developer-workshop', 'Developer Workshop', 'workshop', 'day', 5,
   'A one-week, build-focused workshop: from Zcash fundamentals to a real-world shielded app, ending in a showcase.',
   true,
   '[{"label":"Day 1","title":"Understanding Zcash","moduleKeys":["s01-w3"]},
     {"label":"Day 2","title":"Zcash Deep Dive","moduleKeys":["s01-w4"]},
     {"label":"Day 3","title":"Build with Zcash","moduleKeys":["s02-w5"]},
     {"label":"Day 4","title":"Real-World Apps","moduleKeys":["s02-w6a"]},
     {"label":"Day 5","title":"Ship & Showcase","moduleKeys":["s03-w8"]}]'::jsonb),

  ('developer-residency-6w', 'Developer Residency', 'residency', 'week', 6,
   'A six-week residency: the full build path with fundamentals condensed into the first week.',
   true,
   '[{"label":"Week 1","title":"Foundations","moduleKeys":["s00-w1","s00-w2"]},
     {"label":"Week 2","title":"Understanding Zcash","moduleKeys":["s01-w3"]},
     {"label":"Week 3","title":"Zcash Deep Dive","moduleKeys":["s01-w4"]},
     {"label":"Week 4","title":"Build with Zcash","moduleKeys":["s02-w5"]},
     {"label":"Week 5","title":"Real-World & Advanced","moduleKeys":["s02-w6a","s02-w6b"]},
     {"label":"Week 6","title":"Contribute & Ship","moduleKeys":["s03-w7a","s03-w8"]}]'::jsonb),

  ('developer-residency-8w', 'Developer Residency', 'residency', 'week', 8,
   'The full eight-week residency: every stage from blockchain fundamentals to contributing to Zcash.',
   true,
   '[{"label":"Week 1","title":"Getting Started","moduleKeys":["s00-w1"]},
     {"label":"Week 2","title":"Blockchain Fundamentals","moduleKeys":["s00-w2"]},
     {"label":"Week 3","title":"Understanding Zcash","moduleKeys":["s01-w3"]},
     {"label":"Week 4","title":"Zcash Deep Dive","moduleKeys":["s01-w4"]},
     {"label":"Week 5","title":"Build with Zcash","moduleKeys":["s02-w5"]},
     {"label":"Week 6","title":"Real-World & Advanced","moduleKeys":["s02-w6a","s02-w6b"]},
     {"label":"Week 7","title":"Contribute & Infrastructure","moduleKeys":["s03-w7a","s03-w7b"]},
     {"label":"Week 8","title":"Ship & Graduate","moduleKeys":["s03-w8"]}]'::jsonb)
on conflict (id) do update set
  name = excluded.name, format = excluded.format, unit = excluded.unit,
  length = excluded.length, description = excluded.description,
  is_preset = excluded.is_preset, sessions = excluded.sessions, updated_at = now();

notify pgrst, 'reload schema';
