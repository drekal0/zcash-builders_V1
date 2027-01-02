// Dates, time zones and languages for workshops.
//
// Only types are imported, so the tests can load this file.

import type { ProgramDefinition } from './curriculum/programs'

const DAY = 86_400_000

export const LANGUAGES: Record<string, string> = {
  en: 'English', es: 'Spanish', fr: 'French', pt: 'Portuguese', ar: 'Arabic',
  sw: 'Swahili', yo: 'Yoruba', ha: 'Hausa', ig: 'Igbo',
}

export const TIMEZONES: Record<string, string> = {
  'UTC': 'UTC',
  'Africa/Lagos': 'Africa/Lagos (WAT)',
  'Africa/Nairobi': 'Africa/Nairobi (EAT)',
  'Africa/Accra': 'Africa/Accra (GMT)',
  'Africa/Johannesburg': 'Africa/Johannesburg (SAST)',
  'America/Sao_Paulo': 'America/São Paulo (BRT)',
  'America/Mexico_City': 'America/Mexico City (CST)',
  'America/Bogota': 'America/Bogotá (COT)',
  'Asia/Singapore': 'Asia/Singapore (SGT)',
  'Europe/London': 'Europe/London (GMT/BST)',
  'Europe/Berlin': 'Europe/Berlin (CET)',
}

/** The listed time zones, plus one that is already in use or set on this device. */
export const timezoneOptions = (extra?: string | null): [string, string][] =>
  Object.entries(!extra || extra in TIMEZONES ? TIMEZONES : { ...TIMEZONES, [extra]: extra.replaceAll('_', ' ') })

/** Today's date in a time zone, such as "2027-03-01". */
export function todayIn(timeZone: string | null | undefined, now = new Date()) {
  const parts = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  try { return parts(timeZone || 'UTC') } catch { return parts('UTC') }
}

const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)
const daysEach = (unit: ProgramDefinition['unit']) => (unit === 'week' ? 7 : 1)

export interface SessionDates { start: string; end: string }

/** The first and last date of each session. Sessions follow each other without a break. */
export function sessionDates(program: Pick<ProgramDefinition, 'unit' | 'sessions'>, startDate: string): SessionDates[] {
  const size = daysEach(program.unit)
  return program.sessions.map((_, i) => ({ start: addDays(startDate, i * size), end: addDays(startDate, (i + 1) * size - 1) }))
}

/** The last day of a program that starts on this date. */
export const lastDay = (program: Pick<ProgramDefinition, 'unit' | 'length'>, startDate: string) =>
  addDays(startDate, program.length * daysEach(program.unit) - 1)

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(date))

/** "Mon 1 Mar" for one day, "1 Mar – 7 Mar" for more. */
export const formatDates = ({ start, end }: SessionDates) => start === end
  ? format(start, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
  : `${format(start, { day: 'numeric', month: 'short' })} – ${format(end, { day: 'numeric', month: 'short' })}`

export const isNow = ({ start, end }: SessionDates, today: string) => start <= today && today <= end

/** A readable ID that is not used yet, such as "lagos-zcash-sprint-3f9a1c". */
export function newCohortId(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'cohort'
  return `${slug}-${crypto.randomUUID().slice(0, 6)}`
}

// ── Public workshop pages ────────────────────────────────────────────────────

/** A workshop as visitors see it, from public_workshops() and invite_details(). */
export interface PublicWorkshop {
  id: string
  name: string
  region: string | null
  language: string | null
  timezone: string | null
  description: string | null
  website: string | null
  start_date: string | null
  end_date: string | null
  status: string
  join_method: 'application' | 'invite'
  program_snapshot: unknown
  host: string | null
  max_students: number | null
  full: boolean
}

export const WHEN = { '': 'Any date', now: 'Running now', soon: 'In the next 30 days', later: 'Later' } as const
export interface WorkshopFilters { region: string; language: string; when: string }

/** The workshops that match every chosen filter. An empty filter matches all. */
export const filterWorkshops = <T extends Pick<PublicWorkshop, 'region' | 'language' | 'timezone' | 'start_date' | 'end_date'>>(
  workshops: T[], { region, language, when }: WorkshopFilters, now = new Date(),
) => workshops.filter(w => {
  if (region && w.region !== region) return false
  if (language && w.language !== language) return false
  if (!when) return true
  if (!w.start_date) return false
  const today = todayIn(w.timezone, now)
  const soon = addDays(today, 30)
  if (when === 'now') return w.start_date <= today && (!w.end_date || today <= w.end_date)
  return when === 'soon' ? w.start_date > today && w.start_date <= soon : w.start_date > soon
})

/** Whether and how someone can join, in a few words. */
export function joinLabel(w: Pick<PublicWorkshop, 'status' | 'join_method' | 'full'>) {
  if (w.status === 'completed') return 'Ended'
  if (w.join_method === 'invite') return 'Invite only'
  if (w.status === 'open') return w.full ? 'Full, with a waitlist' : 'Taking applications'
  return w.status === 'upcoming' ? 'Applications not open yet' : 'Applications closed'
}

/** Only web addresses become links. Anyone who runs a workshop can type one. */
export const webLink = (url?: string | null) => (url && /^https?:\/\//i.test(url) ? url : null)

/** What a host sees about one of their invite links. */
export function inviteState(
  invite: { revoked_at: string | null; expires_at: string | null; max_uses: number | null; used_count: number }, now = new Date(),
) {
  if (invite.revoked_at) return 'Switched off'
  if (invite.expires_at && Date.parse(invite.expires_at) <= now.getTime()) return 'Expired'
  if (invite.max_uses !== null && invite.used_count >= invite.max_uses) return 'Used up'
  return 'Active'
}
