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
