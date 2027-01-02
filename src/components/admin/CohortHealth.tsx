'use client'

// Who is active, at risk, out of time or finished in a cohort, and a way to give
// someone more time. The database decides all of it and checks the
// "manage_cohort" permission.

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { accessState, plural } from '@/lib/curriculum/pace'
import { type Notify, Chip, Loading, Spinner, clearFocus, fieldStyle, goldFocus, monoLabel, panelStyle } from './shared'

type Health = 'active' | 'at_risk' | 'expired' | 'completed'

type Learner = {
  enrollment_id: string
  name: string | null
  health: Health
  lessons_done: number
  lessons_total: number
  enrolled_at: string
  last_progress_at: string | null
  access_expires_at: string | null
  can_extend: boolean
  extensions: { by: string | null; reason: string; new_end: string; created_at: string }[]
}

const GROUPS: { id: Health; label: string; hint: string; tone: 'success' | 'gold' | 'red' | 'neutral' }[] = [
  { id: 'active',    label: 'Active',    hint: 'Has access',             tone: 'success' },
  { id: 'at_risk',   label: 'At risk',   hint: '3 days or less left',    tone: 'gold' },
  { id: 'expired',   label: 'Expired',   hint: 'Ran out of time',        tone: 'red' },
  { id: 'completed', label: 'Completed', hint: 'Finished the program',   tone: 'neutral' },
]

const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function accessText(l: Learner) {
  if (l.health === 'completed') return 'Access does not end'
  if (!l.access_expires_at) return l.health === 'expired' ? 'Access ended' : 'No time limit'
  if (l.health === 'expired') return `Access ended ${day(l.access_expires_at)}`
  const { daysLeft } = accessState({ status: 'active', access_expires_at: l.access_expires_at }, new Date())
  return `Access ends ${day(l.access_expires_at)} (${plural(daysLeft ?? 0, 'day')} left)`
}

const smallButton: React.CSSProperties = {
  padding: '8px 14px', background: 'transparent', color: 'var(--ink-2)', fontSize: '12px',
  border: '1px solid var(--line-2)', borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: 'pointer',
}

function MoreTimeForm({ learner, onDone, onCancel }: { learner: Learner; onDone: (newEnd: string) => void; onCancel: () => void }) {
  const [days, setDays] = useState('7')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    const client = createClient()
    if (!client) return
    setSaving(true)
    setError('')
    const { data, error: failed } = await client.rpc('extend_access', {
      p_enrollment_id: learner.enrollment_id, p_days: Number(days), p_reason: reason.trim(),
    })
    setSaving(false)
    const result = data as { ok?: boolean; message?: string; access_expires_at?: string } | null
    if (failed || !result?.ok || !result.access_expires_at) {
      return setError(failed?.message || result?.message || 'Could not give more time. Please try again.')
    }
    onDone(result.access_expires_at)
  }

  return (
    <form onSubmit={save} aria-label={`Give ${learner.name || 'this learner'} more time`} style={{ marginTop: '14px', padding: '14px', background: 'var(--bg-2)', border: '1px solid var(--line-2)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ width: '120px' }}>
          <label htmlFor="extend-days" style={{ ...monoLabel, display: 'block', marginBottom: '6px' }}>Extra days</label>
          <input id="extend-days" type="number" min={1} max={90} step={1} required value={days} onChange={e => setDays(e.target.value)} onFocus={goldFocus} onBlur={clearFocus} style={fieldStyle} />
        </div>
        <div style={{ flex: 1, minWidth: '220px' }}>
          <label htmlFor="extend-reason" style={{ ...monoLabel, display: 'block', marginBottom: '6px' }}>Reason (only organizers see it)</label>
          <input id="extend-reason" type="text" minLength={3} maxLength={500} required value={reason} onChange={e => setReason(e.target.value)} onFocus={goldFocus} onBlur={clearFocus} style={fieldStyle} />
        </div>
      </div>
      <div style={{ fontSize: '12px', color: 'var(--ink-4)' }}>
        {learner.health === 'expired' ? 'Counted from today. They can continue straight away.' : 'Added to the days they have left.'}
      </div>
      {error && <div role="alert" style={{ fontSize: '13px', color: 'var(--red)' }}>{error}</div>}
      <div style={{ display: 'flex', gap: '10px' }}>
        <button type="submit" disabled={saving} style={{ ...smallButton, display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'var(--gold)', border: 'none', color: '#000', fontWeight: 700, cursor: saving ? 'wait' : 'pointer' }}>
          {saving && <Spinner size={12} />}Give more time
        </button>
        <button type="button" onClick={onCancel} disabled={saving} style={smallButton}>Cancel</button>
      </div>
    </form>
  )
}

export default function CohortHealth({ cohort, notify, onBack }: { cohort: { id: string; name: string }; notify: Notify; onBack: () => void }) {
  const [learners, setLearners] = useState<Learner[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<Health | null>(null)
  const [extending, setExtending] = useState<string | null>(null)

  const load = useCallback(async () => {
    const client = createClient()
    if (!client) return
    const { data, error } = await client.rpc('cohort_health', { p_cohort_id: cohort.id })
    setFailed(!!error)
    if (!error) setLearners((data ?? []) as Learner[])
  }, [cohort.id])

  useEffect(() => { void Promise.resolve().then(load) }, [load])

  const shown = (learners ?? []).filter(l => !filter || l.health === filter)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        <button type="button" onClick={onBack} style={smallButton}>← All cohorts</button>
        <h2 style={{ fontFamily: 'var(--serif)', fontSize: '20px', fontWeight: 400, margin: 0 }}>Learners in {cohort.name}</h2>
      </div>

      {failed ? (
        <div role="alert" style={{ fontSize: '13px', color: 'var(--red)' }}>
          Could not load the learners. <button type="button" onClick={load} style={{ ...smallButton, marginLeft: '8px' }}>Try again</button>
        </div>
      ) : !learners ? <Loading /> : (
        <>
          <div role="group" aria-label="Filter learners" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            {GROUPS.map(g => {
              const on = filter === g.id
              return (
                <button key={g.id} type="button" aria-pressed={on} onClick={() => setFilter(on ? null : g.id)}
                  style={{ textAlign: 'left', padding: '14px 16px', background: on ? 'var(--bg-3)' : 'var(--bg-1)', border: `1px solid ${on ? 'var(--gold)' : 'var(--line)'}`, borderRadius: '10px', cursor: 'pointer', color: 'var(--ink-2)' }}>
                  <div style={{ fontFamily: 'var(--serif)', fontSize: '28px', lineHeight: 1.1 }}>{learners.filter(l => l.health === g.id).length}</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, marginTop: '4px' }}>{g.label}</div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-4)' }}>{g.hint}</div>
                </button>
              )
            })}
          </div>

          <div style={panelStyle}>
            {shown.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: 'var(--ink-4)', fontSize: '13px' }}>
                {learners.length === 0 ? 'No learners in this cohort yet.' : 'No learners in this group.'}
              </div>
            ) : shown.map((l, i) => {
              const group = GROUPS.find(g => g.id === l.health)!
              return (
                <div key={l.enrollment_id} style={{ padding: '16px 18px', borderBottom: i < shown.length - 1 ? '1px solid var(--line)' : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '14px', fontWeight: 600, color: 'var(--ink-2)' }}>
                        {l.name || 'Unnamed'} <Chip label={group.label} tone={group.tone} />
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginTop: '5px', lineHeight: 1.6 }}>
                        {l.lessons_done} of {plural(l.lessons_total, 'lesson')} · {l.last_progress_at ? `last completed ${day(l.last_progress_at)}` : `joined ${day(l.enrolled_at)}`}
                        <br />{accessText(l)}
                      </div>
                    </div>
                    {l.can_extend && extending !== l.enrollment_id && (
                      <button type="button" aria-label={`Give ${l.name || 'this learner'} more time`} onClick={() => setExtending(l.enrollment_id)} style={smallButton}>Give more time</button>
                    )}
                  </div>
                  {extending === l.enrollment_id && (
                    <MoreTimeForm
                      learner={l}
                      onCancel={() => setExtending(null)}
                      onDone={newEnd => { setExtending(null); notify(`${l.name || 'Learner'} now has access until ${day(newEnd)}`); void load() }}
                    />
                  )}
                  {l.extensions.length > 0 && (
                    <ul aria-label="Extra time given" style={{ margin: '10px 0 0', paddingLeft: '18px', fontSize: '12px', color: 'var(--ink-4)', lineHeight: 1.7 }}>
                      {l.extensions.map(x => (
                        <li key={x.created_at}>{day(x.created_at)}: more time until {day(x.new_end)}, by {x.by || 'an admin'}. “{x.reason}”</li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
