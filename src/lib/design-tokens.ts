// Design tokens — single source of truth for colours, spacing, fonts
// Keep in sync with globals.css custom properties

export const tokens = {
  gold: '#f4b728',
  goldDim: 'rgba(244,183,40,0.3)',
  goldFaint: 'rgba(244,183,40,0.06)',
  blue: '#63b4ff',
  purple: '#c084fc',
  success: '#4ade80',
  danger: '#f87171',
  bg: '#0a0a0a',
  ink: '#f0ede8',
}

// Achievements definition — used on portal and admin pages
export const achievements = [
  { id: 'first_login',      emoji: '👋', label: 'Welcome, Builder',    desc: 'Logged in for the first time' },
  { id: 'profile_complete', emoji: '🪪', label: 'Identity Confirmed',   desc: 'Add your name, country, and GitHub profile.' },
  { id: 'first_lesson',     emoji: '📖', label: 'First Lesson',         desc: 'Complete any lesson in the learning portal.' },
  { id: 'stage_00',         emoji: '🧱', label: 'Blockchain Basics',    desc: 'Complete every published lesson in Stage 00.' },
  { id: 'stage_01',         emoji: '🛡️', label: 'Zcash Understood',     desc: 'Complete every published lesson in Stage 01.' },
  { id: 'stage_02',         emoji: '⚡', label: 'Builder',              desc: 'Complete every published lesson in Stage 02.' },
  { id: 'stage_03',         emoji: '🌍', label: 'Contributor',          desc: 'Complete every published lesson in Stage 03.' },
  { id: 'first_lab',        emoji: '🧪', label: 'First Lab',            desc: 'Submit your first lab.' },
  { id: 'all_labs',         emoji: '🏗️', label: 'Lab Legend',           desc: 'Submit all eight distinct labs.' },
  { id: 'peer_review',      emoji: '🤝', label: 'Peer Reviewer',        desc: 'Unavailable until peer lab reviews are supported.' },
  { id: 'first_tx',         emoji: '🔐', label: 'First Shielded TX',    desc: 'Ask an admin to verify your shielded transaction; automatic verification is not connected yet.' },
  { id: 'zebra_runner',     emoji: '🦓', label: 'Zebra Runner',         desc: 'Ask an admin to verify your Zebra deployment; automatic verification is not connected yet.' },
  { id: 'oss_contrib',      emoji: '🌟', label: 'Open Source',          desc: 'Ask an admin to verify your merged Zcash pull request; automatic verification is not connected yet.' },
  { id: 'week_streak',      emoji: '🔥', label: '7-Day Streak',         desc: 'Complete at least one lesson on seven consecutive days.' },
  { id: 'cohort_top10',     emoji: '🏆', label: 'Top 10',              desc: 'Reach the top ten by XP in your cohort.' },
  { id: 'graduate',         emoji: '🎓', label: 'Zcash Graduate',       desc: 'Complete every lesson in the published eight-week curriculum.' },
]

export const STAGE_META = [
  { id: '00', color: 'var(--ink-3)', border: 'var(--line-2)', label: 'Stage 00', name: 'Blockchain Fundamentals', lessons: 20, weeks: '1–2' },
  { id: '01', color: 'var(--gold)',  border: 'var(--gold-dim)', label: 'Stage 01', name: 'Understand Zcash',       lessons: 14, weeks: '3–4' },
  { id: '02', color: 'var(--blue)',  border: 'rgba(99,180,255,0.3)', label: 'Stage 02', name: 'Build with Zcash',  lessons: 18, weeks: '5–6' },
  { id: '03', color: 'var(--purple)',border: 'rgba(192,132,252,0.3)', label: 'Stage 03', name: 'Contribute to Zcash', lessons: 14, weeks: '7–8' },
]
