'use client'

export const dynamic = 'force-dynamic'

// Lab review queue for mentors, admins with the review_labs capability, and
// region leads (their own cohorts). The database decides what each person can
// see and review (lab_review_queue, review_lab_submission); checks here only
// decide what to show.

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import Sidebar from '@/components/nav/Sidebar'
import { Chip, Loading, fieldStyle, initials, monoLabel, panelStyle, type AdminProfile } from '@/components/admin/shared'
import { ALL_LABS } from '@/lib/curriculum/outline'
import type { LabReviewItem, LabStatus } from '@/types'

type StatusFilter = 'waiting' | 'revision_requested' | 'approved'
type Decision = 'approved' | 'revision_requested'
type CohortOption = { id: string; name: string }

const FILTERS: { id: StatusFilter; label: string; empty: string }[] = [
  { id: 'waiting',            label: 'Waiting',           empty: 'No labs are waiting for review.' },
  { id: 'revision_requested', label: 'Changes requested', empty: 'No labs are waiting for changes.' },
  { id: 'approved',           label: 'Approved',          empty: 'No labs have been approved yet.' },
]

const STATUS_CHIP: Record<LabStatus, { label: string; tone: 'neutral' | 'gold' | 'success' | 'red' }> = {
  submitted:          { label: 'Submitted',         tone: 'gold' },
  under_review:       { label: 'Under review',      tone: 'gold' },
  revision_requested: { label: 'Changes requested', tone: 'red' },
  approved:           { label: 'Approved',          tone: 'success' },
}

const LAB_MAP = new Map(ALL_LABS.map(l => [l.id, l]))

const buttonStyle: React.CSSProperties = {
  padding: '9px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 600,
  minHeight: 'var(--touch-min)', fontFamily: 'var(--sans)',
}

/** Builders type this link, so only open ordinary web addresses. */
function webLink(url: string | null) {
  return url && /^https?:\/\//i.test(url) ? url : null
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
}

export default function LabReviewPage() {
  const router = useRouter()
  const [client] = useState(createClient)

  const [me, setMe]               = useState<AdminProfile | null>(null)
  const [allowed, setAllowed]     = useState(false)
  const [loading, setLoading]     = useState(true)
  const [cohorts, setCohorts]     = useState<CohortOption[]>([])
  const [status, setStatus]       = useState<StatusFilter>('waiting')
  const [cohortId, setCohortId]   = useState('')
  const [items, setItems]         = useState<LabReviewItem[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [message, setMessage]     = useState('')
  const [reload, setReload]       = useState(0)

  useEffect(() => {
    if (!client) { router.push('/login'); return }
    const supabase = client
    let cancelled = false
    async function load() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/login?next=/review'); return }
      const [profileRes, capsRes, cohortsRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
        supabase.from('admin_capabilities').select('capability').eq('admin_id', session.user.id).eq('capability', 'review_labs'),
        supabase.from('cohorts').select('id, name, region_lead_id').order('name'),
      ])
      if (cancelled) return
      const profile = profileRes.data as AdminProfile | null
      const all = (cohortsRes.data ?? []) as (CohortOption & { region_lead_id: string | null })[]
      const isAdmin = profile?.role === 'admin' || profile?.role === 'admin+student'
      const reviewsAll = !!profile && (
        profile.role === 'mentor' || !!profile.is_primary_admin || (isAdmin && !!capsRes.data?.length)
      )
      const led = all.filter(c => c.region_lead_id === session.user.id)
      setMe(profile)
      setAllowed(reviewsAll || led.length > 0)
      setCohorts(reviewsAll ? all : led)
      setLoading(false)
    }
    void load()
    return () => { cancelled = true }
  }, [client, router])

  useEffect(() => {
    if (!client || !allowed) return
    let cancelled = false
    client.rpc('lab_review_queue', { p_status: status, p_cohort_id: cohortId || null }).then(({ data, error }) => {
      if (cancelled) return
      setLoadError(!!error)
      setItems(error ? [] : (data ?? []) as LabReviewItem[])
    })
    return () => { cancelled = true }
  }, [client, allowed, status, cohortId, reload])

  // Clear the list first, so labs from the previous filter never show under the new one.
  function changeFilter(apply: () => void) {
    setItems(null)
    setMessage('')
    apply()
  }

  const review = useCallback(async (item: LabReviewItem, decision: Decision, feedback: string): Promise<string | null> => {
    if (!client) return 'Could not connect. Try again.'
    const { data, error } = await client.rpc('review_lab_submission', {
      p_submission_id: item.id, p_decision: decision, p_feedback: feedback,
    })
    if (error) return 'Could not save your review. Try again.'
    if (!data?.ok) return data?.message ?? 'Could not save your review. Try again.'
    const who = item.builder_name || 'The builder'
    setItems(prev => prev?.filter(i => i.id !== item.id) ?? null)
    setMessage(decision === 'approved'
      ? `Lab approved. ${who} earned ${data.xp_awarded} XP.`
      : `Changes requested. ${who} can now submit again.`)
    return null
  }, [client])

  const filter = FILTERS.find(f => f.id === status)!

  return (
    <>
      <Sidebar
        role={me?.role ?? 'student'}
        userName={me?.name || 'Builder'}
        userInitial={initials(me?.name || 'ZB')}
        cohort={me?.cohort_id || 'No cohort'}
      />

      <div className="page-with-nav">
        <main className="page-content" style={{ maxWidth: '860px' }}>
          <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 400, fontSize: 'clamp(28px,4vw,40px)', letterSpacing: '-0.025em', margin: '48px 0 6px' }}>
            Lab reviews
          </h1>

          {loading ? <Loading /> : !allowed ? (
            <p style={{ color: 'var(--ink-3)', fontSize: '14px', lineHeight: 1.6 }}>
              You can&apos;t review labs with this account. Ask an admin if you should have access.
            </p>
          ) : (
            <>
              <p style={{ color: 'var(--ink-3)', fontSize: '14px', lineHeight: 1.6, margin: '0 0 24px' }}>
                Check each lab against its criteria, then approve it or ask for changes.
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                <div role="group" aria-label="Filter by status" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {FILTERS.map(f => (
                    <button key={f.id} type="button" aria-pressed={status === f.id}
                      onClick={() => { if (f.id !== status) changeFilter(() => setStatus(f.id)) }}
                      style={{
                        ...buttonStyle, padding: '8px 14px', cursor: 'pointer',
                        color: status === f.id ? 'var(--gold)' : 'var(--ink-3)',
                        background: status === f.id ? 'var(--gold-faint)' : 'transparent',
                        border: `1px solid ${status === f.id ? 'var(--gold-dim)' : 'var(--line-2)'}`,
                      }}>
                      {f.label}
                    </button>
                  ))}
                </div>
                {cohorts.length > 1 && (
                  <select aria-label="Filter by cohort" value={cohortId}
                    onChange={e => { const id = e.target.value; changeFilter(() => setCohortId(id)) }}
                    style={{ ...fieldStyle, width: 'auto', maxWidth: '100%', minHeight: 'var(--touch-min)' }}>
                    <option value="">All cohorts</option>
                    {cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
              </div>

              <div role="status" style={{ color: 'var(--success)', fontSize: '13px', marginBottom: message ? '16px' : 0 }}>
                {message}
              </div>

              {items === null ? <Loading label="Loading labs…" /> : loadError ? (
                <div role="alert" style={{ ...panelStyle, padding: '24px', fontSize: '13px', color: 'var(--ink-3)' }}>
                  <p style={{ margin: '0 0 12px' }}>Could not load the labs.</p>
                  <button type="button" onClick={() => changeFilter(() => setReload(n => n + 1))}
                    style={{ ...buttonStyle, cursor: 'pointer', color: 'var(--ink-2)', background: 'var(--bg-3)', border: '1px solid var(--line-2)' }}>
                    Try again
                  </button>
                </div>
              ) : items.length === 0 ? (
                <div style={{ ...panelStyle, padding: '40px 24px', textAlign: 'center', fontSize: '13px', color: 'var(--ink-3)' }}>{filter.empty}</div>
              ) : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {items.map(item => <ReviewCard key={item.id} item={item} onReview={review} />)}
                </ul>
              )}
            </>
          )}
        </main>
      </div>
    </>
  )
}

function ReviewCard({ item, onReview }: {
  item: LabReviewItem
  onReview: (item: LabReviewItem, decision: Decision, feedback: string) => Promise<string | null>
}) {
  const [feedback, setFeedback] = useState('')
  const [saving, setSaving]     = useState<Decision | null>(null)
  const [error, setError]       = useState<string | null>(null)

  const lab     = LAB_MAP.get(item.lab_id)
  const title   = lab?.title ?? item.lab_id
  const builder = item.builder_name || 'Unnamed builder'
  const link    = webLink(item.submission_url)
  const chip    = STATUS_CHIP[item.status]
  const waiting = item.status === 'submitted' || item.status === 'under_review'

  async function submit(decision: Decision) {
    if (decision === 'revision_requested' && !feedback.trim()) {
      setError('Write feedback so the builder knows what to change.')
      return
    }
    setSaving(decision)
    setError(null)
    const problem = await onReview(item, decision, feedback.trim())
    // On success the card leaves the list, so there is nothing left to update.
    if (problem) { setError(problem); setSaving(null) }
  }

  return (
    <li style={{ ...panelStyle, padding: '18px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--ink)', margin: 0 }}>{title}</h2>
          <div style={{ fontSize: '13px', color: 'var(--ink-3)', marginTop: '4px', overflowWrap: 'anywhere' }}>
            {builder} · {item.cohort_name ?? 'No cohort'} · Submitted {formatDate(item.submitted_at)}
          </div>
        </div>
        <Chip label={chip.label} tone={chip.tone} />
      </div>

      <div style={{ marginTop: '14px', fontSize: '13px', lineHeight: 1.6, color: 'var(--ink-3)', overflowWrap: 'anywhere' }}>
        {link
          ? <a href={link} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--blue)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>{link}</a>
          : <span>{item.submission_url || 'No link submitted.'}</span>}
        {item.submission_notes && <p style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap' }}>{item.submission_notes}</p>}
      </div>

      {lab && (
        <details style={{ marginTop: '12px', fontSize: '13px', color: 'var(--ink-3)', lineHeight: 1.6 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--ink-2)', fontWeight: 600, padding: '8px 0' }}>Review criteria</summary>
          <p style={{ margin: '4px 0 10px' }}>{lab.objective}</p>
          <ul style={{ margin: 0, paddingLeft: '20px' }}>
            {lab.reviewCriteria.map(c => <li key={c}>{c}</li>)}
          </ul>
          <p style={{ margin: '10px 0 0' }}><strong style={{ color: 'var(--ink-2)' }}>Accepted evidence:</strong> {lab.acceptedEvidence}</p>
        </details>
      )}

      {item.feedback && (
        <div style={{ marginTop: '12px', padding: '10px 12px', background: 'var(--bg-3)', borderRadius: '6px', fontSize: '13px', color: 'var(--ink-3)', lineHeight: 1.6 }}>
          <div style={{ ...monoLabel, marginBottom: '4px' }}>{waiting ? 'Feedback on the last version' : `Feedback · ${formatDate(item.reviewed_at)}`}</div>
          <span style={{ whiteSpace: 'pre-wrap' }}>{item.feedback}</span>
        </div>
      )}

      {item.status === 'approved' && (
        <div style={{ marginTop: '12px', fontSize: '13px', color: 'var(--success)' }}>{item.xp_awarded ?? 0} XP awarded</div>
      )}

      {waiting && (
        <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: 'var(--ink-2)' }}>
            Feedback for {builder}
            <textarea value={feedback} onChange={e => setFeedback(e.target.value)} rows={3} disabled={saving !== null}
              style={{ ...fieldStyle, resize: 'vertical' }} />
          </label>
          <div style={{ fontSize: '12px', color: 'var(--ink-4)' }}>Needed when you ask for changes. Approving is final.</div>
          {error && <div role="alert" style={{ fontSize: '13px', color: 'var(--red)' }}>{error}</div>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button type="button" disabled={saving !== null} onClick={() => submit('approved')} aria-label={`Approve ${title} by ${builder}`}
              style={{ ...buttonStyle, border: 'none', background: 'var(--gold)', color: '#000', cursor: saving ? 'wait' : 'pointer', opacity: saving ? 0.6 : 1 }}>
              {saving === 'approved' ? 'Approving…' : lab ? `Approve · ${lab.xp} XP` : 'Approve'}
            </button>
            <button type="button" disabled={saving !== null} onClick={() => submit('revision_requested')} aria-label={`Request changes to ${title} by ${builder}`}
              style={{ ...buttonStyle, border: '1px solid var(--line-2)', background: 'var(--bg-3)', color: 'var(--ink-2)', cursor: saving ? 'wait' : 'pointer', opacity: saving ? 0.6 : 1 }}>
              {saving === 'revision_requested' ? 'Sending…' : 'Request changes'}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
