import Link from 'next/link'
import type { SupabaseClient } from '@supabase/supabase-js'
import Sidebar from '@/components/nav/Sidebar'
import { fetchCohortProgram } from '@/lib/curriculum/cohort-program'
import type { Profile } from '@/types'

// Shown in place of a lesson. The sidebar stays, so someone in two cohorts can
// switch to the one that is still open.
export default async function AccessEnded({ client, profile }: {
  client: SupabaseClient
  profile: Pick<Profile, 'id' | 'name' | 'role' | 'cohort_id' | 'xp'>
}) {
  const [course, progress, cohort] = await Promise.all([
    fetchCohortProgram(client, profile.cohort_id),
    client.from('lesson_progress').select('lesson_id').eq('user_id', profile.id).eq('completed', true),
    client.from('cohorts').select('name, progress_window_days, kind').eq('id', profile.cohort_id!).maybeSingle(),
  ])
  const done = new Set((progress.data ?? []).map(r => r.lesson_id as string))
  const days = cohort.data?.progress_window_days as number | null | undefined
  const workshop = cohort.data?.kind === 'regional'
  const saved = [
    { label: 'Lessons saved', value: `${course.lessons.filter(l => done.has(l.id)).length} / ${course.lessons.length}` },
    { label: 'XP saved', value: String(profile.xp ?? 0) },
  ]

  return (
    <>
      <Sidebar role={profile.role ?? 'student'} userName={profile.name} userInitial={profile.name?.[0]} cohort={profile.cohort_id ?? undefined} />
      <main className="page-with-nav" style={{ display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
        <section style={{ width: 'min(100% - 48px, 480px)', padding: '32px', border: '1px solid var(--line-2)', borderRadius: '16px', background: 'var(--bg-1)', textAlign: 'center' }}>
          <h1 style={{ margin: '0 0 12px', fontFamily: 'var(--serif)', fontSize: '30px', fontWeight: 400, color: 'var(--ink)' }}>{workshop ? 'This workshop has ended' : 'Your access has ended'}</h1>
          <p style={{ margin: 0, color: 'var(--ink-3)', fontSize: '14px', lineHeight: 1.6 }}>
            {workshop ? 'Its lessons, labs and chat are closed. Your progress and XP are saved.' : <>{days
              ? `${cohort.data?.name ?? 'This cohort'} asks learners to complete a new lesson at least every ${days} days.`
              : 'You did not complete a new lesson in time.'}{' '}
            Its lessons, labs and chat are closed to you until you are accepted again.</>}
          </p>
          <dl style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', margin: '24px 0' }}>
            {saved.map(s => (
              <div key={s.label} style={{ padding: '14px', border: '1px solid var(--line)', borderRadius: '10px' }}>
                <dt style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-4)' }}>{s.label}</dt>
                <dd style={{ margin: '6px 0 0', fontFamily: 'var(--serif)', fontSize: '22px', color: 'var(--ink)' }}>{s.value}</dd>
              </div>
            ))}
          </dl>
          <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '12px' }}>
            {workshop
              ? <Link href="/workshops" className="btn btn-primary">Find another workshop</Link>
              : <Link href={`/apply?cohort=${encodeURIComponent(profile.cohort_id ?? '')}`} className="btn btn-primary">Apply again</Link>}
            <Link href="/quick-starts" className="btn btn-ghost">Quick Starts</Link>
          </div>
        </section>
      </main>
    </>
  )
}
