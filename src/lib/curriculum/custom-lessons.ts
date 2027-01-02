import type { SupabaseClient } from '@supabase/supabase-js'
import type { Lesson } from './lessons'

export interface CustomLessonSummary {
  id: string
  stage: string
  week: number
  title: string
  subtitle: string | null
  type: 'lesson' | 'lab'
  xp: number
  duration: number
  /** The module it belongs to. Without one it is not part of any program. */
  module_key: string | null
}

export interface CustomLessonRecord extends CustomLessonSummary {
  content: string
}

export interface LessonVideo {
  id: string
  lesson_id: string
  title: string
  url: string
  position: number
}

export function toLesson(lesson: CustomLessonRecord): Lesson {
  return {
    ...lesson,
    module: lesson.module_key ?? `custom-${lesson.stage}-${lesson.week}`,
    subtitle: lesson.subtitle ?? undefined,
    prev: undefined,
    next: undefined,
  }
}

export async function fetchPublishedCustomLessons(client: SupabaseClient) {
  const { data, error } = await client
    .from('custom_lessons')
    .select('id, stage, week, title, subtitle, type, xp, duration, module_key')
    .eq('published', true)
    .order('stage', { ascending: true })
    .order('week', { ascending: true })
    .order('title', { ascending: true })

  return { lessons: (data ?? []) as CustomLessonSummary[], error }
}

export async function fetchPublishedCustomLesson(client: SupabaseClient, lessonId: string) {
  const { data, error } = await client
    .from('custom_lessons')
    .select('id, stage, week, title, subtitle, type, xp, duration, module_key, content')
    .eq('id', lessonId)
    .eq('published', true)
    .maybeSingle()

  return { lesson: (data as CustomLessonRecord | null) ?? null, error }
}

export async function fetchLessonVideos(client: SupabaseClient, lessonId: string) {
  const { data, error } = await client
    .from('lesson_videos')
    .select('id, lesson_id, title, url, position')
    .eq('lesson_id', lessonId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })

  return { videos: (data ?? []) as LessonVideo[], error }
}
