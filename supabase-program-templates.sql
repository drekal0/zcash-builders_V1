-- Zcash Builders — Program templates
-- -----------------------------------------------------------------------------
-- Lets organizers run the curriculum in different formats (Developer Sprint,
-- Workshop, Residency) or design a custom program, instead of being locked to
-- the 8-week structure. A program is a named selection of modules plus a
-- day/week schedule; it adds no lesson content. Presets are seeded here; custom
-- programs are created by admins and region leads. A cohort runs one program.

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

-- Organizers = admins and region leads. (Defined here in case the regional
-- migration that also defines it has not been applied.)
create or replace function public.is_admin_or_lead()
returns boolean language sql security definer stable set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin','admin+student','region_lead')
  );
$$;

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

-- Update: the creator or an admin; presets stay read-only and can't be flipped.
drop policy if exists "programs update by organizers" on public.program_templates;
create policy "programs update by organizers" on public.program_templates
  for update using (
    is_preset = false and (public.is_admin() or created_by = auth.uid())
  ) with check (is_preset = false);

-- Delete: the creator or an admin; never a preset.
drop policy if exists "programs delete by organizers" on public.program_templates;
create policy "programs delete by organizers" on public.program_templates
  for delete using (
    is_preset = false and (public.is_admin() or created_by = auth.uid())
  );

-- A cohort runs one program; null falls back to the 8-week residency in the app.
alter table public.cohorts
  add column if not exists program_id text
  references public.program_templates(id) on delete set null;

-- ── Seed the four presets (mirrors src/lib/curriculum/programs.ts) ────────────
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
