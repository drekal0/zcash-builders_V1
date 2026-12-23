import { notFound } from 'next/navigation'
import { LESSON_MAP } from '@/lib/curriculum/lessons'
import { createClient } from '@/lib/supabase/server'
import LessonClient from './LessonClient'

export default async function LessonRoute({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params

  if (!LESSON_MAP.has(lessonId)) {
    const client = await createClient()
    if (!client) notFound()

    const { data, error } = await client
      .from('custom_lessons')
      .select('id')
      .eq('id', lessonId)
      .eq('published', true)
      .maybeSingle()

    if (!error && !data) notFound()
  }

  return <LessonClient lessonId={lessonId} />
}
