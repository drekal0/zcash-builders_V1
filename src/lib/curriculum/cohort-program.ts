// Loads the program a cohort runs, ready to show to a learner.

import type { SupabaseClient } from '@supabase/supabase-js'
import { LESSON_META_MAP, type LessonMeta, type ModuleOutline } from './outline'
import { fetchPublishedCustomLessons, type CustomLessonSummary } from './custom-lessons'
import { accessState, type Access } from './pace'
import { addCustomLessons } from './program-lessons'
import {
  type ProgramDefinition, PROGRAM_PRESET_MAP, DEFAULT_PROGRAM_ID,
  keptProgram, programFromRow, programModules,
} from './programs'

export interface CohortProgram {
  program: ProgramDefinition
  /** The program's modules in order, with admin-written lessons added. */
  modules: ModuleOutline[]
  lessons: LessonMeta[]
  /** Each module's day or week in this program, such as "Day 1". */
  sessionOf: Map<string, string>
  /** Admin-written lessons that belong to no module, so to no program. */
  extraLessons: CustomLessonSummary[]
  autoReview: boolean
  cohortId: string | null
  startDate: string | null
  timeZone: string | null
  /** 'global', 'organizer' or 'regional'. */
  kind: string | null
  /** The region lead who runs the cohort, if any. */
  leadId: string | null
}

/** Without a cohort, or if its program cannot be read, this is the 8-week residency. */
export async function fetchCohortProgram(client: SupabaseClient, cohortId?: string | null): Promise<CohortProgram> {
  const [cohortRes, customRes] = await Promise.all([
    cohortId
      // Everything, so this still works if the database is one release behind.
      ? client.from('cohorts').select('*').eq('id', cohortId).maybeSingle()
      : Promise.resolve({ data: null }),
    fetchPublishedCustomLessons(client),
  ])
  const cohort = cohortRes.data as { lab_review_mode?: string; program_id?: string | null; start_date?: string | null; region_lead_id?: string | null; timezone?: string | null; kind?: string | null; program_snapshot?: unknown } | null

  const kept = keptProgram(cohort)
  let program = kept ?? PROGRAM_PRESET_MAP.get(DEFAULT_PROGRAM_ID)!
  if (!kept && cohort?.program_id) {
    const { data } = await client.from('program_templates').select('*').eq('id', cohort.program_id).maybeSingle()
    if (data) program = programFromRow(data as Parameters<typeof programFromRow>[0])
  }

  const custom = customRes.lessons.filter(l => !LESSON_META_MAP.has(l.id))
  const modules = addCustomLessons(programModules(program), custom)
  return {
    program,
    modules,
    lessons: modules.flatMap(m => m.lessons),
    sessionOf: new Map(program.sessions.flatMap(s => s.moduleKeys.map(key => [key, s.label] as const))),
    extraLessons: custom.filter(l => !l.module_key),
    autoReview: cohort?.lab_review_mode === 'auto',
    cohortId: cohortId ?? null,
    startDate: cohort?.start_date ?? null,
    timeZone: cohort?.timezone ?? null,
    kind: cohort?.kind ?? null,
    leadId: cohort?.region_lead_id ?? null,
  }
}

type Person = { id: string; role?: string | null; cohort_id?: string | null }

/** People who run a cohort are not timed or compared with its schedule. */
export const runsCohort = (person: Person, leadId: string | null) =>
  ['mentor', 'admin', 'admin+student'].includes(person.role ?? '') || leadId === person.id

/**
 * How long someone's access to the cohort they are viewing lasts, for display.
 * It follows the same rules as has_course_access() in the database, which is
 * what actually opens and closes the cohort.
 */
export async function fetchAccess(client: SupabaseClient, person: Person, leadId: string | null): Promise<Access> {
  const open = accessState(null, new Date())
  if (!person.cohort_id || runsCohort(person, leadId)) return open
  const { data, error } = await client
    .from('enrollments')
    .select('status, access_expires_at')
    .eq('user_id', person.id)
    .eq('cohort_id', person.cohort_id)
    .neq('status', 'expired')
  if (error) return open
  const states = data.map(e => accessState(e, new Date()))
  return states.find(s => !s.ended) ?? { ended: true, daysLeft: 0, warning: false }
}
