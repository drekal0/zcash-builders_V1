// What a learner sees: their cohort's program, with admin-written lessons added
// to the module they belong to. The dashboard, curriculum, lesson tree, lesson
// page and portal all use this, so their lessons and totals always match.
//
// Only types are imported at the top level, so the tests can load this file.

import type { LessonMeta, ModuleOutline } from './outline'
import type { CustomLessonSummary } from './custom-lessons'

/** An admin-written lesson in the same shape as a built-in one. */
export function asLessonMeta(lesson: CustomLessonSummary, module: string): LessonMeta {
  return {
    id: lesson.id, stage: lesson.stage, week: lesson.week, module,
    title: lesson.title, type: lesson.type, xp: lesson.xp, duration: lesson.duration,
  }
}

/** Adds each admin-written lesson to the end of its module. */
export function addCustomLessons(modules: ModuleOutline[], custom: CustomLessonSummary[]): ModuleOutline[] {
  return modules.map(m => {
    const added = custom.filter(l => l.module_key === m.key)
    return added.length ? { ...m, lessons: [...m.lessons, ...added.map(l => asLessonMeta(l, m.key))] } : m
  })
}

/** The lessons before and after one, in the program's own order. */
export function neighbours(ids: string[], id: string): { prev?: string; next?: string } {
  const i = ids.indexOf(id)
  return i < 0 ? {} : { prev: ids[i - 1], next: ids[i + 1] }
}
