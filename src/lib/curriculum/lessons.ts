// Full lesson text, joined to the outline. Server only: about 540 KB, and only
// people with access to a cohort may read it. Anything that runs in the browser
// uses ./outline.ts instead, which has titles, order, XP and labs.

import 'server-only'
import { LESSON_META_MAP, type LessonMeta } from './outline'
import { LESSON_CONTENT } from './content'

export interface Lesson extends LessonMeta {
  subtitle?: string
  content: string // rich HTML
}

/** A built-in lesson, or undefined if the id is not one. */
export function getLesson(id: string): Lesson | undefined {
  const meta = LESSON_META_MAP.get(id)
  if (!meta) return undefined
  const c = LESSON_CONTENT[id]
  return {
    ...meta,
    title: c?.title ?? meta.title,
    subtitle: c?.subtitle,
    content: c?.content ?? '<p>This lesson is coming soon.</p>',
  }
}
