'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

interface History {
  xp: number | null
  applications: { id: string; cohort_name: string | null; status: string; created_at: string; notes: string | null }[]
  enrollments: {
    id: string; cohort_name: string; enrolled_at: string; last_progress_at: string | null
    completed: boolean; ended_at: string | null; lessons_done: number; lessons_total: number
  }[]
}

const date = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// What a reviewer should know about someone applying again. Give it the
// application's id as its key, so it starts fresh for each one.
export default function ApplicantHistory({ applicationId }: { applicationId: string }) {
  const [history, setHistory] = useState<History | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    void createClient()?.rpc('applicant_history', { p_application_id: applicationId }).then(({ data, error }) => {
      if (!active) return
      if (error || !data) setFailed(true)
      else setHistory(data as History)
    })
    return () => { active = false }
  }, [applicationId])

  const isNew = history && history.applications.length === 0 && history.enrollments.length === 0
  const line: React.CSSProperties = { fontSize: '13px', lineHeight: 1.6, color: 'var(--ink-2)' }
  const small: React.CSSProperties = { fontSize: '12px', color: 'var(--ink-4)' }

  return (
    <section aria-label="Earlier history" style={{ marginBottom: '4px' }}>
      <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--ink-4)', marginBottom: '8px' }}>Earlier history</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', background: 'var(--bg-3)', padding: '14px', borderRadius: '8px', border: '1px solid var(--line-2)' }}>
        {failed ? <div role="alert" style={{ ...line, color: 'var(--red)' }}>The history could not be loaded.</div>
          : !history ? <div role="status" style={small}>Loading…</div>
          : isNew ? <div style={line}>First application.</div>
          : <>
            {history.enrollments.map(e => (
              <div key={e.id} style={line}>
                <strong>{e.cohort_name}</strong>: {e.completed ? 'completed the program' : e.ended_at ? `access ended ${date(e.ended_at)}` : 'has access now'}
                <div style={small}>
                  Joined {date(e.enrolled_at)} · {e.lessons_done} / {e.lessons_total} lessons · {e.last_progress_at ? `last new lesson ${date(e.last_progress_at)}` : 'no new lesson completed'}
                </div>
              </div>
            ))}
            {history.applications.map(a => (
              <div key={a.id} style={line}>
                Applied to {a.cohort_name ?? 'no cohort'} on {date(a.created_at)}: {a.status}
                {a.notes && <div style={small}>Notes: {a.notes}</div>}
              </div>
            ))}
            {history.xp !== null && <div style={small}>{history.xp} XP in total</div>}
          </>}
      </div>
    </section>
  )
}
