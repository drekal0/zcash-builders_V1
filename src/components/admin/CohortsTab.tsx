'use client'

// Cohorts tab — create and edit cohorts and see how their learners are doing
// ('manage_cohort'), and set each cohort's lab review mode ('review_labs'). The
// primary admin can do both.

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { plural } from '@/lib/curriculum/pace'
import { PROGRAM_PRESETS } from '@/lib/curriculum/programs'
import { cohortHasEnded, cohortKindLabel } from '@/lib/cohorts'
import CohortHealth from './CohortHealth'
import CohortForm, { type CohortRow } from './CohortForm'
import { type Notify, Chip, Loading, Spinner, monoLabel, panelStyle } from './shared'

type ProgramRow = { id: string; name: string; length: number; unit: string }
// Two presets share a name, so show how long each one is.
const programOption = (p: ProgramRow) => ({ id: p.id, name: `${p.name} (${plural(p.length, p.unit)})` })
const PRESETS = PROGRAM_PRESETS.map(programOption)

type Props = { notify: Notify; userId: string | null; canManage: boolean; canReview: boolean; onChanged: () => void }

const MODES: { id: 'manual' | 'auto'; label: string }[] = [
  { id: 'manual', label: 'Manual' },
  { id: 'auto',   label: 'Auto (evidence checks)' },
]

export default function CohortsTab({ notify, userId, canManage, canReview, onChanged }: Props) {
  const [loading, setLoading] = useState(true)
  const [cohorts, setCohorts] = useState<CohortRow[]>([])
  const [seats, setSeats]     = useState<Record<string, number>>({})
  const [programs, setPrograms] = useState(PRESETS)
  const [editing, setEditing] = useState<CohortRow | 'new' | null>(null)
  const [viewing, setViewing] = useState<CohortRow | null>(null)
  const [busy, setBusy]       = useState<string | null>(null)

  const fetchCohorts = useCallback(async () => {
    const client = createClient()
    if (!client) return // null only during SSR/build; tab mounts with a valid client
    const [cohortRes, seatRes, programRes] = await Promise.all([
      client.from('cohorts').select('*').order('id', { ascending: true }),
      client.rpc('cohort_seats'),
      client.from('program_templates').select('id, name, length, unit').eq('is_preset', false),
    ])
    if (cohortRes.error) notify(cohortRes.error.message, true)
    setCohorts((cohortRes.data as CohortRow[] | null) ?? [])
    setSeats(Object.fromEntries(((seatRes.data ?? []) as { cohort_id: string; taken: number }[]).map(r => [r.cohort_id, r.taken])))
    setPrograms([...PRESETS, ...((programRes.data ?? []) as ProgramRow[]).map(programOption)])
    setLoading(false)
  }, [notify])

  useEffect(() => { void Promise.resolve().then(fetchCohorts) }, [fetchCohorts])

  async function setMode(c: CohortRow, mode: 'manual' | 'auto') {
    if (c.lab_review_mode === mode) return
    const client = createClient()
    if (!client) return
    setBusy(c.id)
    const { data, error } = await client.rpc('set_cohort_lab_review_mode', { p_cohort_id: c.id, p_mode: mode })
    if (error || !(data as { ok?: boolean })?.ok) {
      notify(error?.message || (data as { message?: string })?.message || 'Could not set review mode', true)
    } else {
      notify((data as { message?: string }).message || `${c.name}: lab review set to ${mode}`)
      setCohorts(prev => prev.map(x => x.id === c.id ? { ...x, lab_review_mode: mode } : x))
    }
    setBusy(null)
  }

  if (loading) return <Loading />

  if (viewing) return <CohortHealth cohort={viewing} notify={notify} onBack={() => { setViewing(null); void fetchCohorts() }} />

  if (editing) {
    return (
      <CohortForm
        cohort={editing === 'new' ? null : editing}
        organizerId={userId}
        programs={programs}
        notify={notify}
        onCancel={() => setEditing(null)}
        onSaved={() => { setEditing(null); void fetchCohorts(); onChanged() }}
      />
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Explainer note */}
      {canReview && <div style={{
        display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px 14px',
        background: 'var(--gold-faint)', border: '1px solid var(--gold-dim)', borderRadius: '8px',
      }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth={1.8} strokeLinecap="round" style={{ flexShrink: 0, marginTop: '1px' }}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
        <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.6 }}>
          <strong style={{ color: 'var(--ink-2)' }}>Manual</strong> sends every lab submission to a mentor for review.
          <strong style={{ color: 'var(--ink-2)' }}> Auto</strong> runs the configured evidence checks when a learner submits a lab.
          Passing checks approve the submission and award its catalog XP. Failed, unsupported, or inconclusive checks stay in the mentor review queue.
        </div>
      </div>}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ ...monoLabel }}>Cohorts ({cohorts.length})</div>
        {canManage && (
          <button type="button" onClick={() => setEditing('new')} style={{ padding: '9px 16px', background: 'var(--gold)', color: '#000', fontWeight: 700, fontSize: '13px', border: 'none', borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: 'pointer' }}>
            New cohort
          </button>
        )}
      </div>

      <div style={{ ...panelStyle, display: 'flex', flexDirection: 'column' }}>
        {cohorts.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: '12px' }}>No cohorts yet.</div>
        ) : cohorts.map((c, i) => (
          <div key={c.id} style={{
            display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap',
            padding: '16px 18px', borderBottom: i < cohorts.length - 1 ? '1px solid var(--line)' : 'none',
          }}>
            <div style={{ flex: 1, minWidth: '160px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '14px', fontWeight: 600, color: 'var(--ink-2)' }}>
                {c.name}
                {cohortKindLabel(c.kind) && <Chip label={cohortKindLabel(c.kind)} tone={c.kind === 'organizer' ? 'gold' : 'neutral'} />}
                <Chip label={cohortHasEnded(c) ? 'ended' : c.status} tone={c.status === 'open' && !cohortHasEnded(c) ? 'success' : 'neutral'} />
              </div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-4)', marginTop: '3px' }}>
                {c.id}{c.region ? ` · ${c.region}` : ''}
                {c.id in seats && ` · seats taken: ${seats[c.id]}${c.max_students ? ` of ${c.max_students}` : ''}`}
              </div>
            </div>

            {canManage && (
              <button type="button" aria-label={`Learners in ${c.name}`} onClick={() => setViewing(c)} style={{ padding: '8px 14px', background: 'transparent', color: 'var(--ink-2)', fontSize: '12px', border: '1px solid var(--line-2)', borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: 'pointer' }}>
                Learners
              </button>
            )}
            {canManage && (
              <button type="button" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)} style={{ padding: '8px 14px', background: 'transparent', color: 'var(--ink-2)', fontSize: '12px', border: '1px solid var(--line-2)', borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: 'pointer' }}>
                Edit
              </button>
            )}

            {/* Segmented mode control */}
            {canReview && <div
              role="group"
              aria-label={`Lab review mode for ${c.name}`}
              style={{ display: 'inline-flex', background: 'var(--bg-3)', border: '1px solid var(--line-2)', borderRadius: '8px', padding: '3px', gap: '3px' }}
            >
              {MODES.map(m => {
                const active = c.lab_review_mode === m.id
                const thisBusy = busy === c.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    disabled={thisBusy}
                    onClick={() => setMode(c, m.id)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '7px 12px', borderRadius: '6px', border: 'none',
                      fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.04em', textTransform: 'uppercase',
                      cursor: thisBusy ? 'wait' : 'pointer', minHeight: '34px',
                      background: active ? (m.id === 'auto' ? 'var(--bg-4)' : 'var(--gold)') : 'transparent',
                      color: active ? (m.id === 'auto' ? 'var(--ink-3)' : '#000') : 'var(--ink-4)',
                      fontWeight: active ? 700 : 500,
                    }}
                  >
                    {thisBusy && active ? <Spinner size={11} /> : null}
                    {m.label}
                  </button>
                )
              })}
            </div>}
          </div>
        ))}
      </div>
    </div>
  )
}
