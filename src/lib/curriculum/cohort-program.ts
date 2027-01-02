// Loads the program a cohort runs, ready to show to a learner.

import type { SupabaseClient } from '@supabase/supabase-js'
import { LESSON_META_MAP, type LessonMeta, type ModuleOutline } from './outline'
import { fetchPublishedCustomLessons, type CustomLessonSummary } from './custom-lessons'
import { addCustomLessons } from './program-lessons'
import {
  type ProgramDefinition, PROGRAM_PRESET_MAP, DEFAULT_PROGRAM_ID,
  programFromRow, programModules,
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
}

/** Without a cohort, or if its program cannot be read, this is the 8-week residency. */
export async function fetchCohortProgram(client: SupabaseClient, cohortId?: string | null): Promise<CohortProgram> {
  const [cohortRes, customRes] = await Promise.all([
    cohortId
      ? client.from('cohorts').select('lab_review_mode, program_id').eq('id', cohortId).maybeSingle()
      : Promise.resolve({ data: null }),
    fetchPublishedCustomLessons(client),
  ])
  const cohort = cohortRes.data as { lab_review_mode?: string; program_id?: string | null } | null

  let program = PROGRAM_PRESET_MAP.get(DEFAULT_PROGRAM_ID)!
  if (cohort?.program_id) {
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
  }
}
