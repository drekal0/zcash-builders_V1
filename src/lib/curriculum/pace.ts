// Where a learner stands: how long their access lasts, and whether they are
// keeping up with their cohort. Only the dates are worked out here; the database
// decides who has access.
//
// Only types are imported, so the tests can load this file.

import type { ProgramDefinition } from './programs'

const DAY = 86_400_000

/** Learners are warned this many days before their access ends. */
export const WARNING_DAYS = 3

export interface Access {
  ended: boolean
  /** Whole days left, rounded up. Null when access does not end. */
  daysLeft: number | null
  warning: boolean
}

export function accessState(
  enrollment: { status: string; access_expires_at: string | null } | null,
  now: Date,
): Access {
  if (!enrollment?.access_expires_at || enrollment.status === 'completed') {
    return { ended: false, daysLeft: null, warning: false }
  }
  const left = Date.parse(enrollment.access_expires_at) - now.getTime()
  if (left <= 0) return { ended: true, daysLeft: 0, warning: false }
  return { ended: false, daysLeft: Math.ceil(left / DAY), warning: left <= WARNING_DAYS * DAY }
}

/** The rule as learners read it, or null when the cohort has no time limit. */
export const accessRule = (days: number | null | undefined) =>
  days ? `Complete a new lesson at least every ${plural(days, 'day')} to keep your access to lessons, labs and chat.` : null

export type Pace =
  | { state: 'upcoming'; daysToStart: number }
  | { state: 'running'; session: string; number: number; of: number; behind: number }
  | { state: 'over'; behind: number }

/**
 * Compares a learner with the cohort's schedule. They are behind when they have
 * completed fewer lessons than the sessions before the current one contain.
 * Null when the cohort has no start date.
 * `today` is the date in the cohort's time zone, from todayIn().
 */
export function cohortPace(
  program: Pick<ProgramDefinition, 'unit' | 'sessions'>,
  startDate: string | null,
  lessonsIn: (moduleKey: string) => number,
  completed: number,
  today: string,
): Pace | null {
  if (!startDate || program.sessions.length === 0) return null
  const sinceStart = (Date.parse(today) - Date.parse(startDate)) / DAY
  if (Number.isNaN(sinceStart)) return null
  if (sinceStart < 0) return { state: 'upcoming', daysToStart: -sinceStart }

  const index = Math.floor(sinceStart / (program.unit === 'week' ? 7 : 1))
  const expected = program.sessions.slice(0, index)
    .flatMap(s => s.moduleKeys)
    .reduce((total, key) => total + lessonsIn(key), 0)
  const behind = Math.max(0, expected - completed)
  const current = program.sessions[index]
  if (!current) return { state: 'over', behind }
  return { state: 'running', session: current.label, number: index + 1, of: program.sessions.length, behind }
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
