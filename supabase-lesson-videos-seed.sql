-- Seed supporting videos for built-in curriculum lessons into public.lesson_videos.
-- =============================================================================
-- Sources and per-lesson fit come from the Dec 2026 ecosystem-video research;
-- titles, durations and dates were verified live against YouTube (all links were
-- reachable on 2026-12-09). Duration/recency notes live in the research write-up,
-- not in this table (lesson_videos has no such columns) — a learner just sees the
-- title and link, ordered best/most-current first.
--
-- Idempotent: each row inserts only if the same (lesson_id, url) isn't already
-- present, so re-running is safe and admin-added videos are left untouched.
-- Apply after: supabase-admin-roles.sql (which defines lesson_videos).
--
-- Not seeded on purpose: a 33-second "Zancas' background" clip (l-01-12) that is
-- background-only, and the two speculative "price/pump" videos. Several entries
-- below are short or pre-2026; they are the best available and the team plans to
-- replace the dated ones with its own recordings (see the research gaps list).
-- -----------------------------------------------------------------------------

insert into public.lesson_videos (lesson_id, title, url, position)
select v.lesson_id, v.title, v.url, v.position
from (values
  -- Stage 0 — Fundamentals
  ('l-00-01', 'But how does bitcoin actually work?',                                 'https://youtu.be/bBC-nXj3Ng4', 0),
  ('l-00-01', 'Blockchain 101 - A Visual Demo',                                      'https://youtu.be/_160oMzblY8', 1),
  ('l-00-03', 'SHA: Secure Hashing Algorithm (Computerphile)',                       'https://youtu.be/DMtFhACPnTY', 0),
  ('l-00-04', 'Blockchain 101 Part 2 - Public / Private Keys and Signing',           'https://youtu.be/xIDL_akeras', 0),
  ('l-00-06', 'Bitcoin - Proof of Work (Khan Academy)',                              'https://youtu.be/9V1bipPkCTU', 0),
  -- Stage 1 — Zcash Foundations
  ('l-01-01', 'The Essentials of Practical Privacy - Naomi Brockwell (Zcon4)',       'https://youtu.be/eero6i2WTxo', 0),
  ('l-01-01', 'Getting to Gilead: From Surveillance to Control - Michelle Lai (Zcon4)', 'https://youtu.be/hdd5X2z7O3o', 1),
  ('l-01-02', 'Zcash Ceremony',                                                      'https://youtu.be/D6dY-3x3teM', 0),
  ('l-01-02', 'Why Snowden Helped Launch Zcash (Zcash Media)',                       'https://youtu.be/8qSA29vWWds', 1),
  ('l-01-03', 'Visualizing Zcash Addresses (ZecHub)',                                'https://youtu.be/xeiaRc_QLKk', 0),
  ('l-01-04', 'An Intro to Zcash and zkSNARKs - Ariel Gabizon (Zk0x02)',             'https://youtu.be/Kx4cIkCY2EA', 0),
  ('l-01-04', 'Basics of Zcash and zk-SNARKs - Ariel Gabizon (ZK-TLV 0x04)',         'https://youtu.be/8Psl--lSctE', 1),
  ('l-01-06', 'Zcash Ironwood Upgrade: Explained in 60 Seconds (Keystone)',          'https://youtu.be/6b11P3m_xE4', 0),
  ('l-01-07', 'Zcash Unified Addresses Explainer',                                   'https://youtu.be/Iin9hgJ34v0', 0),
  ('l-01-08', 'Zcash Arborist Call 12-11-2025 (ZIP & upgrade process in practice)',  'https://youtu.be/tT9H-XQuvfM', 0),
  ('l-01-09', 'The State of Zcash in 2025 - Jack Gavigan (ZconVI)',                  'https://youtu.be/El59GnEA1FY', 0),
  ('l-01-11', 'Zcash Developer Workshop #3 - Zcash Architecture',                    'https://youtu.be/L1Qh13xip2g', 0),
  ('l-01-11', 'Zebra Update - Pili Guerra & Arya Solhi (Zcon4)',                     'https://youtu.be/g20gtpNcIgE', 1),
  ('l-01-14', 'ZecHub: An Education Hub for the Shielded Ecosystem (ZconVI)',        'https://youtu.be/65GdSSlDG3A', 0),
  -- Stage 2 — Building on Zcash
  ('l-02-01', 'Zcash Developer Workshop #4 - Zcash RPC Usage',                       'https://youtu.be/OQ274eMSw34', 0),
  ('l-02-02', 'DevOps demo: Using Zebra with Docker and CI/CD',                      'https://youtu.be/oPZqvRCC-Pg', 0),
  ('l-02-02', 'Como Instalar O Zebra Full Node da Zcash - Tutorial Completo (PT)',   'https://youtu.be/KP2XbpnEoFA', 1),
  ('l-02-04', 'Getting Zcash Supply Info with Zebra (tutorial)',                     'https://youtu.be/Ok9Wa8FNbMA', 0),
  ('l-02-07', 'ZGo: Year One - Rene Vergara (Zcon4)',                                'https://youtu.be/jOxQOsPXMBU', 0),
  ('l-02-08', 'Zcash Developer Workshop - Builder Series: Nozy Wallet',             'https://youtu.be/eanY3M64pbU', 0),
  ('l-02-15', 'FROST Basics (Zcash Foundation)',                                     'https://youtu.be/UXI1qEQGnLc', 0),
  ('l-02-15', 'FROST Implementation Update - Natalie & Conrado (ZconV 2024)',        'https://youtu.be/LYisNtBul18', 1),
  ('l-02-16', 'How to use FROST (incl. Demo) - Conrado Gouvea & Deirdre Connolly (Zcon4)', 'https://youtu.be/wjj94SYVzxs', 0),
  ('l-02-17', 'How to use FROST (incl. Demo) - signing rounds walkthrough (Zcon4)',  'https://youtu.be/wjj94SYVzxs', 0),
  ('l-02-18', 'FROST Demo (Zcon4)',                                                  'https://youtu.be/xvzESdDtczo', 0),
  -- Stage 3 — Contributing & Infrastructure
  ('l-03-01', 'Zcash Developer Workshop - Builder Series: Open Source Contribution', 'https://youtu.be/56m_-dPETjo', 0),
  ('l-03-02', 'Zebra Update - Teor (Zcon3)',                                         'https://youtu.be/eLb9ZAKi_4g', 0),
  ('l-03-03', 'First Zebra Block! (milestone)',                                      'https://youtu.be/zzRH_R8bha0', 0),
  ('l-03-08', 'How to Submit a ZCG Grant Proposal',                                  'https://youtu.be/ItEwc1lzvzc', 0),
  ('l-03-09', 'ZGo: Year One - a grantee on milestones and delivery (Zcon4)',        'https://youtu.be/jOxQOsPXMBU', 0),
  ('l-03-10', 'ZecAuth Demo (ZecHub Hackathon)',                                     'https://youtu.be/bh9cmXgkWqI', 0),
  ('l-03-10', 'ZecHub Hackathon 2025 entry (zec-bounties)',                          'https://youtu.be/BfuUkFXy0mQ', 1),
  ('l-03-10', 'Banana Betting - ZecHub Hackathon 2025',                             'https://youtu.be/l68Z8qfsAsc', 2)
) as v(lesson_id, title, url, position)
where not exists (
  select 1 from public.lesson_videos e
  where e.lesson_id = v.lesson_id and e.url = v.url
);
