-- Zcash Builders — The 2-week workshop
--
-- Workshops run for 2 days, 1 week, 2 weeks or 6 weeks. Only 2 weeks was missing.
-- The same preset is in src/lib/curriculum/programs.ts, and
-- src/lib/curriculum/programs.test.mjs checks that the two match.
--
-- Run after 20270102090000_cohort_health.sql.
-- Safe to run more than once. No data is deleted.

insert into public.program_templates (id, name, format, unit, length, description, is_preset, sessions) values
  ('developer-workshop-2w', 'Developer Workshop', 'workshop', 'week', 2,
   'A two-week workshop: understand Zcash and ship a first shielded transaction, then build a real-world app and showcase it.',
   true,
   '[{"label":"Week 1","title":"Understand & Start Building","moduleKeys":["s01-w3","s01-w4","s02-w5"]},
     {"label":"Week 2","title":"Real-World Apps & Showcase","moduleKeys":["s02-w6a","s02-w6b","s03-w8"]}]'::jsonb)
on conflict (id) do update set
  name = excluded.name, format = excluded.format, unit = excluded.unit,
  length = excluded.length, description = excluded.description,
  is_preset = excluded.is_preset, sessions = excluded.sessions, updated_at = now();
