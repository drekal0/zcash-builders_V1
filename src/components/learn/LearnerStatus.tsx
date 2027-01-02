import Link from 'next/link'
import { cohortPace, plural, type Access, type Pace } from '@/lib/curriculum/pace'
import { todayIn } from '@/lib/workshops'
import type { CohortProgram } from '@/lib/curriculum/cohort-program'

function paceText(pace: Pace): { now: string; you: string; behind: boolean } {
  if (pace.state === 'upcoming') {
    return { now: `Your cohort starts in ${plural(pace.daysToStart, 'day')}`, you: 'You can start early', behind: false }
  }
  const you = pace.behind ? `You are ${plural(pace.behind, 'lesson')} behind` : 'You are on track'
  return pace.state === 'over'
    ? { now: 'Your cohort has reached the end of its schedule', you, behind: pace.behind > 0 }
    : { now: `Your cohort is on ${pace.session} (${pace.number} of ${pace.of})`, you, behind: pace.behind > 0 }
}

// The learner's place in their cohort: its pace, the days they have left, and
// what to do when access has ended. Shown on the dashboard and the portal.
export default function LearnerStatus({ course, access, completedIds, showNext = false }: {
  course: CohortProgram
  access: Access
  completedIds: Set<string>
  /** The portal links to the next lesson; the dashboard already has its own card. */
  showNext?: boolean
}) {
  const done = course.lessons.filter(l => completedIds.has(l.id)).length
  const next = course.lessons.find(l => !completedIds.has(l.id))
  const box: React.CSSProperties = { borderRadius: '12px', padding: '18px 20px', marginBottom: '20px', background: 'var(--bg-1)', border: '1px solid var(--line)' }
  const title: React.CSSProperties = { fontSize: '15px', fontWeight: 600, color: 'var(--ink)', marginBottom: '4px' }
  const text: React.CSSProperties = { fontSize: '13px', lineHeight: 1.6, color: 'var(--ink-3)' }

  const workshop = course.kind === 'regional'

  if (access.ended && workshop) {
    return (
      <section aria-label="Your access" style={box}>
        <div style={title}>This workshop has ended</div>
        <div style={text}>Its lessons, labs and chat are closed. Your {plural(done, 'completed lesson')} and your XP are saved.</div>
        <Link href="/workshops" className="btn btn-primary" style={{ marginTop: '14px' }}>Find another workshop</Link>
      </section>
    )
  }
  if (access.ended) {
    return (
      <section aria-label="Your access" style={{ ...box, border: '1px solid var(--red-dim)' }}>
        <div style={title}>Your access to this cohort has ended</div>
        <div style={text}>
          You did not complete a new lesson in time. Your {plural(done, 'completed lesson')} and your XP are saved. To continue, apply again.
        </div>
        <Link href={`/apply?cohort=${encodeURIComponent(course.cohortId ?? '')}`} className="btn btn-primary" style={{ marginTop: '14px' }}>Apply again</Link>
      </section>
    )
  }

  // Someone who has finished has nothing left to keep up with.
  const pace = next && cohortPace(
    course.program, course.startDate,
    key => course.modules.find(m => m.key === key)?.lessons.length ?? 0,
    done, todayIn(course.timeZone),
  )
  const timed = next && access.daysLeft !== null
  if (!pace && !timed && !(showNext && next)) return null
  const p = pace ? paceText(pace) : null

  return (
    <section aria-label="Where you stand" style={{ ...box, ...(access.warning && !workshop && { border: '1px solid var(--ember)' }) }}>
      {timed && workshop && (
        <div style={{ marginBottom: p || showNext ? '14px' : 0 }}>
          <div style={title}>{access.daysLeft === 1 ? 'Last day of your access' : `${plural(access.daysLeft!, 'day')} of access left`}</div>
          <div style={text}>Lessons, labs and chat close when the workshop ends. Complete every lesson before then to keep them open.</div>
        </div>
      )}
      {timed && !workshop && (
        <div role={access.warning ? 'alert' : undefined} style={{ marginBottom: p || showNext ? '14px' : 0 }}>
          <div style={{ ...title, ...(access.warning && { color: 'var(--ember)' }) }}>
            {access.warning ? `Your access ends in ${plural(access.daysLeft!, 'day')}` : `${plural(access.daysLeft!, 'day')} left to complete your next lesson`}
          </div>
          <div style={text}>
            {access.warning
              ? 'Complete a new lesson before then to keep your access. Opening or repeating a lesson does not count.'
              : 'Completing a new lesson restarts the count.'}
          </div>
        </div>
      )}
      {p && (
        <div style={{ ...text, display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
          <span>{p.now}</span>
          <span style={{ color: p.behind ? 'var(--ember)' : 'var(--success)' }}>{p.you}</span>
        </div>
      )}
      {showNext && next && (
        <Link href={`/learn/${next.id}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginTop: p ? '14px' : 0, textDecoration: 'none' }}>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: '4px' }}>
              Next lesson · {course.sessionOf.get(next.module)}
            </span>
            <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', color: 'var(--ink)' }}>{next.title}</span>
          </span>
          <span className="btn btn-primary" style={{ flexShrink: 0 }}>{done === 0 ? 'Start' : 'Resume'} →</span>
        </Link>
      )}
    </section>
  )
}
