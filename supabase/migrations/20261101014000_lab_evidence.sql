-- Zcash Builders — per-lab evidence requirements for automatic review
-- =============================================================================
-- Supersedes the "reachable URL = pass" behaviour of the lab-auto-review Edge
-- Function. Reachability proves a link resolves, not that the lab was done, so a
-- reachable but unrelated (or empty, or forked) repository used to earn full XP.
--
-- This migration adds a per-lab evidence spec the Edge Function reads before it
-- decides. A lab is auto-approved only when its own checks pass; anything with no
-- spec, an unsupported host, or an inconclusive check stays in the mentor queue
-- (submission status 'submitted'). The auto path never auto-rejects — a failed
-- heuristic routes to a mentor, it does not penalise the student.
--
-- Follows the lab auto-review migration.
-- Deploy with:  supabase db execute (or paste in the SQL editor)
-- -----------------------------------------------------------------------------

create table if not exists public.lab_evidence (
  lab_id       text primary key references public.lab_catalog(id) on delete cascade,
  -- How the submission is verified:
  --   'github_repo' — submission_url is a GitHub repo; check metadata + files
  --   'manual_only' — no reliable automatic signal; always route to a mentor
  kind         text not null check (kind in ('github_repo', 'manual_only')),
  -- Machine-readable checks for this lab. WebGhost can tune these without a code
  -- change. Recognised keys for kind='github_repo':
  --   required_paths   text[]  every path must exist (file or directory)
  --   require_any_of   text[]  at least one path must exist (evidence of code)
  --   forbid_fork      bool    the repo must not be a fork
  --   forbid_archived  bool    the repo must not be archived
  --   fresh_after_start bool   repo pushed/created after the cohort start_date,
  --                            when the cohort has one set (anti-fork / anti-reuse)
  requirements jsonb not null default '{}'::jsonb
);

alter table public.lab_evidence enable row level security;
drop policy if exists "Lab evidence is publicly readable" on public.lab_evidence;
create policy "Lab evidence is publicly readable"
  on public.lab_evidence for select using (true);

-- ── Seed: what each lab must show ─────────────────────────────────────────────
-- Repo-based labs share a baseline: a README (the write-up students are asked
-- for), at least one real code artefact, not a fork, not archived, and — when the
-- cohort start_date is set — freshly pushed. Labs that need human judgement
-- (running a node, an upstream open-source contribution) are manual_only: the
-- function surfaces what it saw, a mentor decides.
insert into public.lab_evidence (lab_id, kind, requirements) values
  ('lab-00', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["index.html","src","package.json","main.py","index.js"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  ('lab-01', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["src","package.json","index.html","index.js","Cargo.toml"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  ('lab-06', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["src","package.json","index.html","index.js","Cargo.toml"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  ('lab-02', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["src","package.json","Cargo.toml","main.py","requirements.txt"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  ('lab-03', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["src","package.json","Cargo.toml","main.py","requirements.txt"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  -- lab-07 FROST multisig, lab-08 Zaino explorer: repo-checkable baseline.
  ('lab-07', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["src","package.json","Cargo.toml","main.py","requirements.txt"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  ('lab-08', 'github_repo', '{"required_paths":["README.md"],"require_any_of":["src","package.json","Cargo.toml","main.py","requirements.txt","docker-compose.yml"],"forbid_fork":true,"forbid_archived":true,"fresh_after_start":true}'),
  -- lab-04 deploys and syncs a Zebra node; proof is a running node + write-up a
  -- mentor confirms. lab-05 is an upstream open-source contribution (a PR to
  -- someone else's repo), which needs human judgement. Both route to a mentor.
  ('lab-04', 'manual_only', '{}'),
  ('lab-05', 'manual_only', '{}')
on conflict (lab_id) do update
  set kind = excluded.kind, requirements = excluded.requirements;



