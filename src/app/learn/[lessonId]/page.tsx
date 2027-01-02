import { notFound, redirect } from 'next/navigation'
import { getLesson } from '@/lib/curriculum/lessons'
import { fetchCustomLessonContent, fetchPublishedCustomLesson, toLesson } from '@/lib/curriculum/custom-lessons'
import { createClient } from '@/lib/supabase/server'
import AccessEnded from '@/components/learn/AccessEnded'
import LessonClient from './LessonClient'

// Access is checked here, before any lesson text is sent to the browser.
export default async function LessonRoute({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params
  const client = await createClient()

  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/learn/${lessonId}`)}`)

  const builtIn = getLesson(lessonId)
  const [profile, openCohort, custom] = await Promise.all([
    client.from('profiles').select('id, name, role, cohort_id, xp').eq('id', user.id).maybeSingle(),
    client.rpc('my_open_cohort'),
    builtIn ? null : fetchPublishedCustomLesson(client, lessonId),
  ])
  if (profile.error || openCohort.error || custom?.error) throw new Error('Could not check access to the lesson')
  if (!builtIn && !custom?.lesson) notFound()
  if (!profile.data?.cohort_id) redirect('/portal')
  if (!openCohort.data) return <AccessEnded client={client} profile={profile.data} />

  const lesson = builtIn ?? toLesson(custom!.lesson!, await fetchCustomLessonContent(client, lessonId))
  return <LessonClient key={lesson.id} lesson={lesson} />
}
