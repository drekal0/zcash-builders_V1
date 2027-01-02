// ─────────────────────────────────────────────────────────────────────────────
// Program templates
// -----------------------------------------------------------------------------
// A "program" is a format an organizer runs — a Developer Sprint, a one-week
// workshop, a multi-week residency — expressed as a SELECTION of the existing
// curriculum plus a SCHEDULE (which modules fall on which day or week). It adds
// no lesson content: every session references module keys already defined in
// outline.ts, so one curriculum feeds every format.
//
// Presets below are starting points. Organizers can also build a custom program
// (name it, pick their own modules, set the number of days/weeks); a custom
// program is the same shape, stored in the program_templates table.
// ─────────────────────────────────────────────────────────────────────────────

import { MODULE_MAP, type ModuleOutline } from './outline'

export type ProgramFormat = 'sprint' | 'workshop' | 'residency' | 'custom'
export type ProgramUnit = 'day' | 'week'

export interface ProgramSession {
  label: string        // "Day 1", "Week 1", or an organizer's own label
  title?: string       // optional theme for the session
  moduleKeys: string[] // modules covered in this session (keys from outline.ts)
}

export interface ProgramDefinition {
  id: string
  name: string
  format: ProgramFormat
  unit: ProgramUnit
  length: number       // number of days or weeks
  description: string
  isPreset: boolean
  sessions: ProgramSession[]
}

// ── Preset templates ─────────────────────────────────────────────────────────
export const PROGRAM_PRESETS: ProgramDefinition[] = [
  {
    id: 'developer-sprint',
    name: 'Developer Sprint',
    format: 'sprint',
    unit: 'day',
    length: 2,
    description: 'Two intense days: what Zcash is, then ship a shielded transaction. For developers who already know the blockchain basics.',
    isPreset: true,
    sessions: [
      { label: 'Day 1', title: 'Understand Zcash', moduleKeys: ['s01-w3'] },
      { label: 'Day 2', title: 'Build with Zcash', moduleKeys: ['s02-w5'] },
    ],
  },
  {
    id: 'developer-workshop',
    name: 'Developer Workshop',
    format: 'workshop',
    unit: 'day',
    length: 5,
    description: 'A one-week, build-focused workshop: from Zcash fundamentals to a real-world shielded app, ending in a showcase.',
    isPreset: true,
    sessions: [
      { label: 'Day 1', title: 'Understanding Zcash', moduleKeys: ['s01-w3'] },
      { label: 'Day 2', title: 'Zcash Deep Dive', moduleKeys: ['s01-w4'] },
      { label: 'Day 3', title: 'Build with Zcash', moduleKeys: ['s02-w5'] },
      { label: 'Day 4', title: 'Real-World Apps', moduleKeys: ['s02-w6a'] },
      { label: 'Day 5', title: 'Ship & Showcase', moduleKeys: ['s03-w8'] },
    ],
  },
  {
    id: 'developer-workshop-2w',
    name: 'Developer Workshop',
    format: 'workshop',
    unit: 'week',
    length: 2,
    description: 'A two-week workshop: understand Zcash and ship a first shielded transaction, then build a real-world app and showcase it.',
    isPreset: true,
    sessions: [
      { label: 'Week 1', title: 'Understand & Start Building', moduleKeys: ['s01-w3', 's01-w4', 's02-w5'] },
      { label: 'Week 2', title: 'Real-World Apps & Showcase', moduleKeys: ['s02-w6a', 's02-w6b', 's03-w8'] },
    ],
  },
  {
    id: 'developer-residency-6w',
    name: 'Developer Residency',
    format: 'residency',
    unit: 'week',
    length: 6,
    description: 'A six-week residency: the full build path with fundamentals condensed into the first week.',
    isPreset: true,
    sessions: [
      { label: 'Week 1', title: 'Foundations', moduleKeys: ['s00-w1', 's00-w2'] },
      { label: 'Week 2', title: 'Understanding Zcash', moduleKeys: ['s01-w3'] },
      { label: 'Week 3', title: 'Zcash Deep Dive', moduleKeys: ['s01-w4'] },
      { label: 'Week 4', title: 'Build with Zcash', moduleKeys: ['s02-w5'] },
      { label: 'Week 5', title: 'Real-World & Advanced', moduleKeys: ['s02-w6a', 's02-w6b'] },
      { label: 'Week 6', title: 'Contribute & Ship', moduleKeys: ['s03-w7a', 's03-w8'] },
    ],
  },
  {
    id: 'developer-residency-8w',
    name: 'Developer Residency',
    format: 'residency',
    unit: 'week',
    length: 8,
    description: 'The full eight-week residency: every stage from blockchain fundamentals to contributing to Zcash.',
    isPreset: true,
    sessions: [
      { label: 'Week 1', title: 'Getting Started', moduleKeys: ['s00-w1'] },
      { label: 'Week 2', title: 'Blockchain Fundamentals', moduleKeys: ['s00-w2'] },
      { label: 'Week 3', title: 'Understanding Zcash', moduleKeys: ['s01-w3'] },
      { label: 'Week 4', title: 'Zcash Deep Dive', moduleKeys: ['s01-w4'] },
      { label: 'Week 5', title: 'Build with Zcash', moduleKeys: ['s02-w5'] },
      { label: 'Week 6', title: 'Real-World & Advanced', moduleKeys: ['s02-w6a', 's02-w6b'] },
      { label: 'Week 7', title: 'Contribute & Infrastructure', moduleKeys: ['s03-w7a', 's03-w7b'] },
      { label: 'Week 8', title: 'Ship & Graduate', moduleKeys: ['s03-w8'] },
    ],
  },
]

export const PROGRAM_PRESET_MAP = new Map(PROGRAM_PRESETS.map(p => [p.id, p]))

// The 8-week residency is the default when a cohort names no program.
export const DEFAULT_PROGRAM_ID = 'developer-residency-8w'

/** Regional workshops run from 2 days to 6 weeks. The 8-week residency is the Global Cohort's. */
export const offeredTo = (programId: string, cohortKind?: string | null) =>
  cohortKind !== 'regional' || programId !== DEFAULT_PROGRAM_ID

// ── Derived helpers (everything resolves back to the single-source outline) ────

/** Modules a program covers, in schedule order, de-duplicated. */
export function programModules(p: ProgramDefinition): ModuleOutline[] {
  const seen = new Set<string>()
  const mods: ModuleOutline[] = []
  for (const s of p.sessions) {
    for (const key of s.moduleKeys) {
      if (seen.has(key)) continue
      const m = MODULE_MAP.get(key)
      if (m) { mods.push(m); seen.add(key) }
    }
  }
  return mods
}

export function programLessonIds(p: ProgramDefinition): string[] {
  return programModules(p).flatMap(m => m.lessons.map(l => l.id))
}

export function programLabIds(p: ProgramDefinition): string[] {
  return programModules(p).map(m => m.lab?.id).filter((id): id is string => !!id)
}

export interface ProgramTotals {
  sessions: number
  modules: number
  lessons: number
  labs: number
  minutes: number
  hours: number
  xp: number
}

/** Totals computed from the selected modules — lessons, labs, time and XP. */
export function programTotals(p: ProgramDefinition): ProgramTotals {
  const mods = programModules(p)
  let lessons = 0, labs = 0, minutes = 0, xp = 0
  for (const m of mods) {
    lessons += m.lessons.length
    minutes += m.lessons.reduce((sum, l) => sum + l.duration, 0)
    xp += m.lessons.reduce((sum, l) => sum + l.xp, 0)
    if (m.lab) { labs += 1; xp += m.lab.xp }
  }
  return {
    sessions: p.sessions.length,
    modules: mods.length,
    lessons,
    labs,
    minutes,
    hours: Math.round((minutes / 60) * 10) / 10,
    xp,
  }
}

/** A session resolved to its modules, for rendering a schedule. */
export interface ResolvedSession {
  label: string
  title?: string
  modules: ModuleOutline[]
}

export function resolveSchedule(p: ProgramDefinition): ResolvedSession[] {
  return p.sessions.map(s => ({
    label: s.label,
    title: s.title,
    modules: s.moduleKeys.map(k => MODULE_MAP.get(k)).filter((m): m is ModuleOutline => !!m),
  }))
}

/** The copy a workshop keeps of its program, or null when it follows the program itself. */
export const keptProgram = (cohort?: { program_snapshot?: unknown } | null) =>
  cohort?.program_snapshot ? programFromRow(cohort.program_snapshot as Parameters<typeof programFromRow>[0]) : null

/** Build a ProgramDefinition from a program_templates DB row (preset or custom). */
export function programFromRow(row: {
  id: string; name: string; format: string; unit: string; length: number
  description?: string | null; is_preset?: boolean; sessions?: unknown
}): ProgramDefinition {
  const sessions = Array.isArray(row.sessions) ? (row.sessions as ProgramSession[]) : []
  return {
    id: row.id,
    name: row.name,
    format: (row.format as ProgramFormat) ?? 'custom',
    unit: (row.unit as ProgramUnit) ?? 'week',
    length: row.length ?? sessions.length,
    description: row.description ?? '',
    isPreset: !!row.is_preset,
    sessions,
  }
}

/**
 * Build a custom program from an organizer's choices. `sessions` is their
 * day/week plan; anything stored in the program_templates table is validated
 * into this same shape so presets and custom programs render identically.
 */
export function makeCustomProgram(input: {
  id: string
  name: string
  unit: ProgramUnit
  sessions: ProgramSession[]
  description?: string
}): ProgramDefinition {
  return {
    id: input.id,
    name: input.name,
    format: 'custom',
    unit: input.unit,
    length: input.sessions.length,
    description: input.description ?? '',
    isPreset: false,
    sessions: input.sessions,
  }
}
