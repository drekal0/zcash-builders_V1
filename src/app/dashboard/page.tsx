'use client'

export const dynamic = 'force-dynamic'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import Sidebar from '@/components/nav/Sidebar'
import Crest from '@/components/ui/Crest'
import type { Profile, LabSubmission, LabStatus } from '@/types'
import { STAGE_META } from '@/lib/design-tokens'
import { LESSON_MAP, type LessonMeta } from '@/lib/curriculum/lessons'
import { type LabMeta } from '@/lib/curriculum/outline'
import { isPublished } from '@/lib/curriculum/lessons'
import {
  type ProgramDefinition, PROGRAM_PRESET_MAP, DEFAULT_PROGRAM_ID,
  programFromRow, programModules, resolveSchedule,
} from '@/lib/curriculum/programs'

// ── curriculum ────────────────────────────────────────────────
// The dashboard renders the cohort's PROGRAM: its sessions (days or weeks),
// each holding the modules the organizer placed there, built from the
// single-source outline. See src/lib/curriculum/programs.ts.
const stageMeta = (stageId: string) => STAGE_META.find(m => m.id === stageId)

// Stage colours are CSS variables, so alpha has to go through color-mix
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`

// ── lesson row ────────────────────────────────────────────────
function LessonRow({ lesson, completed, isNext, accent }: {
  lesson: LessonMeta; completed: boolean; isNext: boolean; accent: string
}) {
  return (
    <Link href={`/learn/${lesson.id}`} className="dash-lesson-row"
      style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '8px', textDecoration: 'none' }}>
      <div style={{ width: '20px', height: '20px', borderRadius: '50%', border: `1.5px solid ${completed ? 'var(--success)' : isNext ? accent : 'var(--line-2)'}`, background: completed ? 'var(--success)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {completed && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth={3}><polyline points="20 6 9 17 4 12"/></svg>}
      </div>
      <span style={{ flex: 1, minWidth: 0, fontSize: '13px', color: completed ? 'var(--ink-4)' : 'var(--ink-2)', lineHeight: 1.4 }}>
        {lesson.title}
      </span>
      {isNext && (
        <span style={{ fontFamily: 'var(--mono)', fontSize: '9px', letterSpacing: '0.1em', textTransform: 'uppercase', color: accent, flexShrink: 0 }}>Up next</span>
      )}
      <span className="dash-lesson-min" style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)', flexShrink: 0 }}>{lesson.duration} min</span>
      <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: completed ? 'var(--success)' : 'var(--ink-5)', flexShrink: 0, minWidth: '52px', textAlign: 'right' }}>
        {completed ? '✓' : '+'}{lesson.xp} XP
      </span>
    </Link>
  )
}

// ── lab submission panel ──────────────────────────────────────
const LAB_STATUS: Record<LabStatus, { label: string; color: string }> = {
  submitted:          { label: 'Submitted',         color: 'var(--ink-3)' },
  under_review:       { label: 'Under review',      color: 'var(--gold)' },
  approved:           { label: 'Approved',          color: 'var(--success)' },
  revision_requested: { label: 'Changes requested', color: 'var(--danger)' },
}

const fieldStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-2)', border: '1px solid var(--line-2)', color: 'var(--ink)',
  padding: '9px 12px', borderRadius: '7px', fontSize: '12px', outline: 'none', boxSizing: 'border-box',
}

function LabPanel({ lab, stageColor, submission, autoReview, onSubmit }: {
  lab: LabMeta
  stageColor: string
  submission: LabSubmission | null
  autoReview: boolean
  onSubmit: (lab: LabMeta, url: string, notes: string) => Promise<string | null>
}) {
  const [url,        setUrl]        = useState(submission?.submission_url || '')
  const [notes,      setNotes]      = useState(submission?.submission_notes || '')
  const [submitting, setSubmitting] = useState(false)
  const [error,      setError]      = useState<string | null>(null)

  const status = submission ? LAB_STATUS[submission.status] : null
  const relatedLesson = LESSON_MAP.get(lab.lessonId)
  // A reviewer asking for changes reopens the form for a resubmission
  const canSubmit = !submission || submission.status === 'revision_requested'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!url.trim()) return
    setSubmitting(true)
    setError(await onSubmit(lab, url.trim(), notes.trim()))
    setSubmitting(false)
  }

  return (
    <div style={{ background: 'var(--bg-3)', border: `1px solid ${tint(stageColor, 25)}`, borderRadius: '10px', padding: '16px', marginTop: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '10px' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: stageColor, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '2px' }}>
            Lab · +{lab.xp} XP on approval
          </div>
          <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink-2)' }}>{lab.title}</div>
        </div>
        {status && (
          <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: status.color, padding: '2px 8px', borderRadius: '100px', background: 'var(--bg-4)', border: `1px solid ${tint(status.color, 30)}`, flexShrink: 0, whiteSpace: 'nowrap' }}>
            {status.label}
          </span>
        )}
      </div>

      <details style={{ marginBottom: '12px' }}>
        <summary style={{ cursor: 'pointer', color: 'var(--ink-2)', fontSize: '12px', fontWeight: 600, padding: '8px 0' }}>
          Lab instructions, evidence, and review criteria
        </summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '8px 0 4px', fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>{lab.objective}</p>
          <div>
            <strong style={{ color: 'var(--ink-2)' }}>Steps</strong>
            <ol style={{ margin: '4px 0 0', paddingLeft: '20px' }}>
              {lab.steps.map(step => <li key={step}>{step}</li>)}
            </ol>
          </div>
          <div>
            <strong style={{ color: 'var(--ink-2)' }}>Deliverables</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: '20px' }}>
              {lab.deliverables.map(deliverable => <li key={deliverable}>{deliverable}</li>)}
            </ul>
          </div>
          <p style={{ margin: 0 }}><strong style={{ color: 'var(--ink-2)' }}>Accepted evidence: </strong>{lab.acceptedEvidence}</p>
          <div>
            <strong style={{ color: 'var(--ink-2)' }}>Review criteria</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: '20px' }}>
              {lab.reviewCriteria.map(criterion => <li key={criterion}>{criterion}</li>)}
            </ul>
          </div>
          <p id={`workshop-checkpoint-${lab.id}`} style={{ margin: 0 }}><strong style={{ color: 'var(--ink-2)' }}>SDK workshop checkpoint: </strong>{lab.workshopCheckpoint}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
            {relatedLesson && (
              <Link href={`/learn/${lab.lessonId}`} style={{ color: 'var(--blue)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                Open related lesson: {relatedLesson.title} →
              </Link>
            )}
            <a href={`#workshop-checkpoint-${lab.id}`} style={{ color: 'var(--blue)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
              Jump to SDK workshop checkpoint ↓
            </a>
          </div>
          <p style={{ margin: 0 }}>
            <strong style={{ color: 'var(--ink-2)' }}>After submission: </strong>
            {autoReview
              ? 'Automated checks may approve clear passing evidence; otherwise the submission stays available for mentor review. Check the status and feedback here; revise and resubmit if changes are requested.'
              : 'A mentor reviews the evidence and posts a status or feedback here. If changes are requested, update your work and resubmit from this panel.'}
          </p>
        </div>
      </details>

      {submission?.feedback && (
        <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.5, padding: '10px 12px', background: 'var(--bg-2)', borderLeft: `2px solid ${status?.color}`, borderRadius: '4px', marginBottom: '10px' }}>
          <div style={{ fontFamily: 'var(--mono)', fontSize: '9px', letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-4)', marginBottom: '4px' }}>{submission.status === 'submitted' || submission.status === 'under_review' ? 'Feedback on your last version' : 'Reviewer feedback'}</div>
          <span style={{ whiteSpace: 'pre-wrap' }}>{submission.feedback}</span>
        </div>
      )}

      {canSubmit ? (
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://github.com/you/lab-repo" required
            aria-label={`Submission URL for ${lab.title}`}
            style={{ ...fieldStyle, fontFamily: 'var(--mono)' }}
            onFocus={e => e.target.style.borderColor = stageColor}
            onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
          />
          <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes for your reviewer (optional)…" rows={2}
            aria-label={`Notes for ${lab.title}`}
            style={{ ...fieldStyle, fontFamily: 'var(--sans)', resize: 'vertical' }}
            onFocus={e => e.target.style.borderColor = stageColor}
            onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
          />
          {error && <div role="alert" style={{ fontSize: '12px', color: 'var(--danger)' }}>{error}</div>}
          <button type="submit" disabled={submitting || !url.trim()}
            style={{ padding: '9px 16px', background: stageColor, color: '#000', fontWeight: 700, fontSize: '12px', border: 'none', borderRadius: '7px', cursor: submitting ? 'not-allowed' : 'pointer', opacity: submitting || !url.trim() ? 0.6 : 1, fontFamily: 'var(--sans)', alignSelf: 'flex-start' }}>
            {submitting ? 'Submitting…' : submission ? 'Resubmit for review' : 'Submit for review'}
          </button>
        </form>
      ) : submission && (
        <div>
          {submission.submission_url && (
            <a href={submission.submission_url} target="_blank" rel="noopener noreferrer" style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--blue)', textDecoration: 'none', overflowWrap: 'anywhere' }}>
              {submission.submission_url}
            </a>
          )}
          {submission.submission_notes && <p style={{ fontSize: '12px', color: 'var(--ink-4)', marginTop: '8px', marginBottom: 0 }}>{submission.submission_notes}</p>}
          {submission.status === 'approved' && !!submission.xp_awarded && (
            <p style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--success)', marginTop: '8px', marginBottom: 0 }}>✓ {submission.xp_awarded} XP awarded</p>
          )}
        </div>
      )}
    </div>
  )
}

// ── main page ─────────────────────────────────────────────────
export default function DashboardPage() {
  const router = useRouter()
  const client = createClient()

  const [profile,      setProfile]      = useState<Profile | null>(null)
  const [loading,      setLoading]      = useState(true)
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set())
  const [labSubs,      setLabSubs]      = useState<Record<string, LabSubmission>>({})
  const [openStages,   setOpenStages]   = useState<Set<string>>(new Set())
  const [autoReview,   setAutoReview]   = useState(false)
  const [program,      setProgram]      = useState<ProgramDefinition>(
    PROGRAM_PRESET_MAP.get(DEFAULT_PROGRAM_ID)!,
  )

  useEffect(() => {
    if (!client) { router.push('/login'); return }
    let cancelled = false

    async function load() {
      if (!client) return
      const { data: { session } } = await client.auth.getSession()
      if (!session) { router.push('/login?next=/dashboard'); return }
      const userId = session.user.id

      const [profileRes, progressRes, labRes] = await Promise.all([
        client.from('profiles').select('*').eq('id', userId).single(),
        client.from('lesson_progress').select('lesson_id').eq('user_id', userId).eq('completed', true),
        client.from('lab_submissions').select('*').eq('user_id', userId),
      ])
      if (cancelled) return

      // Same gate as the lesson reader: lessons are for enrolled builders
      const p = profileRes.data as Profile | null
      if (!p || !p.cohort_id) { router.push('/portal'); return }
      setProfile(p)

      // The cohort's lab review mode and its program. Both columns were added
      // by later migrations; fall back gracefully if absent.
      const { data: cohort } = await client
        .from('cohorts').select('lab_review_mode, program_id').eq('id', p.cohort_id).maybeSingle()
      const cohortRow = cohort as { lab_review_mode?: string; program_id?: string | null } | null
      if (!cancelled && cohortRow?.lab_review_mode === 'auto') setAutoReview(true)

      // Resolve the program the cohort runs; default to the 8-week residency.
      let resolved = PROGRAM_PRESET_MAP.get(DEFAULT_PROGRAM_ID)!
      if (cohortRow?.program_id) {
        const { data: progRow } = await client
          .from('program_templates').select('*').eq('id', cohortRow.program_id).maybeSingle()
        if (progRow) resolved = programFromRow(progRow as Parameters<typeof programFromRow>[0])
      }
      if (!cancelled) setProgram(resolved)

      // Only count progress against lessons that exist in the library
      const done = new Set<string>(
        ((progressRes.data ?? []) as { lesson_id: string }[])
          .map(r => r.lesson_id)
          .filter(id => LESSON_MAP.has(id))
      )
      setCompletedIds(done)

      const subs: Record<string, LabSubmission> = {}
      ;((labRes.data ?? []) as LabSubmission[]).forEach(s => { subs[s.lab_id] = s })
      setLabSubs(subs)

      // Open the session where the student left off (first with an unfinished,
      // published lesson); otherwise open the first session.
      const sched = resolveSchedule(resolved)
      const resumeSession = sched.find(s =>
        s.modules.some(m => m.lessons.some(l => isPublished(l.id) && !done.has(l.id))),
      ) ?? sched[0]
      if (!cancelled && resumeSession) setOpenStages(new Set([resumeSession.label]))

      setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  // Returns an error message, or null on success
  async function submitLab(lab: LabMeta, stage: string, url: string, notes: string): Promise<string | null> {
    if (!client || !profile) return 'You need to be signed in to submit a lab.'
    const { data, error } = await client
      .from('lab_submissions')
      .upsert({
        user_id: profile.id,
        lab_id: lab.id,
        stage,
        submission_url: url,
        submission_notes: notes || null,
        status: 'submitted',
        submitted_at: new Date().toISOString(),
      }, { onConflict: 'user_id,lab_id' })
      .select()
      .single()
    if (error || !data) return 'Could not submit your lab — please try again.'
    const submission = data as LabSubmission
    setLabSubs(prev => ({ ...prev, [lab.id]: submission }))

    // Auto-review cohorts: ask the platform to check the submission now. The
    // function decides (approve / send to manual); the student can't influence
    // the outcome. Any failure here just leaves the lab in the manual queue.
    if (autoReview) {
      try {
        await client.functions.invoke('lab-auto-review', { body: { submission_id: submission.id } })
        const { data: fresh } = await client
          .from('lab_submissions').select('*').eq('id', submission.id).maybeSingle()
        if (fresh) {
          const updated = fresh as LabSubmission
          setLabSubs(prev => ({ ...prev, [lab.id]: updated }))
          if (updated.status === 'approved') {
            // Reflect any XP the auto-review awarded in the header count.
            const { data: pr } = await client
              .from('profiles').select('xp').eq('id', profile.id).maybeSingle()
            const xp = (pr as { xp?: number } | null)?.xp
            if (typeof xp === 'number') setProfile(prevP => prevP ? { ...prevP, xp } : prevP)
          }
        }
      } catch {
        /* auto-review unavailable — the lab stays submitted for manual review */
      }
    }
    return null
  }

  function toggleStage(stageId: string) {
    setOpenStages(prev => {
      const next = new Set(prev)
      if (next.has(stageId)) next.delete(stageId)
      else next.add(stageId)
      return next
    })
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: '10px', color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: '12px' }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ animation: 'spin 0.7s linear infinite' }}>
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      Loading dashboard…
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  // Everything below is scoped to the cohort's PROGRAM, not the whole catalog.
  const schedule         = resolveSchedule(program)
  const programMods      = programModules(program)
  const programLessons   = programMods.flatMap(m =>
    m.lessons.filter(l => isPublished(l.id)).map(l => LESSON_MAP.get(l.id)!),
  ) as LessonMeta[]
  const programLabs      = programMods.map(m => m.lab).filter((l): l is LabMeta => !!l)
  const submittedLabs    = programLabs.filter(l => labSubs[l.id]).length
  const totalLessons     = programLessons.length
  const completedLessons = programLessons.filter(l => completedIds.has(l.id)).length
  const overallPct       = totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0
  const nextLesson       = programLessons.find(l => !completedIds.has(l.id)) ?? null
  const nextSession      = nextLesson
    ? schedule.find(s => s.modules.some(m => m.lessons.some(l => l.id === nextLesson.id))) ?? null
    : null
  const lengthLabel      = `${program.length}-${program.unit}`

  return (
    <>
      <style>{`.dash-lesson-row{transition:background .12s}.dash-lesson-row:hover,.dash-lesson-row:focus-visible{background:var(--bg-3)}@media (max-width:520px){.dash-lesson-min{display:none}}@media (max-width:1024px){.dash-head{padding-top:40px}}`}</style>

      <Sidebar
        role={profile?.role || 'student'}
        userName={profile?.name || 'Builder'}
        userInitial={(profile?.name || 'ZB').split(' ').map((w: string) => w[0]).join('').toUpperCase().slice(0, 2)}
        cohort={profile?.cohort_id || 'Cohort 01'}
      />

      <div className="page-with-nav">
      <div className="page-content" style={{ maxWidth: '800px' }}>

        {/* Header — editorial serif numeral */}
        <div className="dash-head" style={{ marginBottom: '20px' }}>
          <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: '10px' }}>
            Learning Dashboard
          </div>
          <h1 className="num-display" style={{ fontSize: 'clamp(46px,8vw,88px)', margin: '0 0 10px' }}>
            {nextSession ? <>{nextSession.label}<span style={{ color: 'var(--ember)' }}>.</span></> : <>Complete<span style={{ color: 'var(--ember)' }}>.</span></>}
          </h1>
          <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-4)', letterSpacing: '0.02em' }}>
            {program.name} · {lengthLabel} · {completedLessons} / {totalLessons} lessons · {submittedLabs} / {programLabs.length} labs submitted · {profile?.xp || 0} XP
          </div>
        </div>

        {/* Stat row */}
        <div className="stat-row" style={{ marginBottom: '20px' }}>
          <div className="stat">
            <div className="stat-k"><span className="stat-sq" style={{ background: 'var(--gold)' }} />Total XP</div>
            <div className="stat-v">{(profile?.xp || 0).toLocaleString()}</div>
          </div>
          <div className="stat">
            <div className="stat-k"><span className="stat-sq" style={{ background: 'var(--ember)' }} />Lessons</div>
            <div className="stat-v">{completedLessons} <small>/ {totalLessons}</small></div>
          </div>
          <div className="stat">
            <div className="stat-k"><span className="stat-sq" style={{ background: 'var(--gold-dim)' }} />Labs</div>
            <div className="stat-v">{submittedLabs} <small>/ {programLabs.length}</small></div>
          </div>
          <div className="stat" style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div>
              <div className="stat-k"><span className="stat-sq" style={{ background: 'var(--ice)' }} />Progress</div>
              <div className="stat-v">{overallPct}%</div>
            </div>
            <div className="donut" aria-hidden="true" style={{ ['--p' as string]: overallPct, width: '52px', height: '52px', marginLeft: 'auto' }} />
          </div>
        </div>

        {/* Continue where you left off */}
        {nextLesson ? (
          <Link href={`/learn/${nextLesson.id}`}
            style={{ display: 'flex', alignItems: 'center', gap: '18px', padding: '18px 22px', marginBottom: '24px', background: 'radial-gradient(130% 150% at 90% -30%, var(--gold-faint) 0%, transparent 55%), var(--bg-1)', border: '1px solid var(--gold-dim)', borderRadius: '14px', textDecoration: 'none', boxShadow: 'var(--glow)' }}>
            <span className="crest-glow" style={{ flexShrink: 0 }}>
              <Crest label={nextLesson.stage} size={56} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: '4px' }}>
                {completedLessons === 0 ? 'Start here' : 'Continue'} · Stage {nextLesson.stage} · Week {nextLesson.week}
              </div>
              <div style={{ fontFamily: 'var(--serif)', fontSize: '20px', letterSpacing: '-0.015em', color: 'var(--ink)', marginBottom: '3px' }}>{nextLesson.title}</div>
              <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-4)' }}>{nextLesson.duration} min · +{nextLesson.xp} XP</div>
            </div>
            <span className="btn-grad" style={{ padding: '10px 18px', fontWeight: 700, fontSize: '12px', borderRadius: '8px', flexShrink: 0, whiteSpace: 'nowrap' }}>
              {completedLessons === 0 ? 'Start' : 'Resume'} →
            </span>
          </Link>
        ) : (
          <div style={{ padding: '18px 20px', marginBottom: '24px', background: 'var(--bg-1)', border: `1px solid ${tint('var(--success)', 40)}`, borderRadius: '12px' }}>
            <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--success)', marginBottom: '2px' }}>You&apos;re all caught up</div>
            <div style={{ fontSize: '13px', color: 'var(--ink-4)' }}>Every published lesson is complete. New weeks appear here as they are released — use the time to ship your labs.</div>
          </div>
        )}

        {/* Program sessions (days or weeks the organizer defined) */}
        <div id="labs">
          {schedule.map((sess, si) => {
            const sessLessons = sess.modules.flatMap(m => m.lessons.filter(l => isPublished(l.id)))
            const published   = sessLessons.length > 0
            const isOpen      = published && openStages.has(sess.label)
            const done        = sessLessons.filter(l => completedIds.has(l.id)).length
            const pct         = published ? Math.round((done / sessLessons.length) * 100) : 0
            const headStage   = stageMeta(sess.modules[0]?.stage ?? '00')
            const accent      = headStage?.color ?? 'var(--gold)'

            return (
              <div key={sess.label} style={{ marginBottom: '12px', border: '1px solid var(--line)', borderRadius: '12px', overflow: 'hidden', opacity: published ? 1 : 0.6 }}>
                {/* Session header */}
                <button onClick={() => toggleStage(sess.label)} disabled={!published} aria-expanded={isOpen}
                  style={{ display: 'flex', alignItems: 'center', gap: '14px', width: '100%', padding: '16px 20px', background: 'var(--bg-1)', border: 'none', cursor: published ? 'pointer' : 'default', textAlign: 'left' }}>
                  <span style={{ flexShrink: 0, lineHeight: 0 }}>
                    <Crest label={sess.label.replace(/[^0-9]/g, '') || String(si + 1)} size={34} sublabel="" dim={!published} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--ink-2)', marginBottom: '2px' }}>
                      {sess.label}{sess.title ? ` — ${sess.title}` : ''}
                    </div>
                    {published ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ flex: 1, height: '3px', background: 'var(--bg-4)', borderRadius: '2px', overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, background: accent, borderRadius: '2px' }} />
                        </div>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)', flexShrink: 0 }}>{done}/{sessLessons.length}</span>
                      </div>
                    ) : (
                      <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)' }}>Lessons coming soon</div>
                    )}
                  </div>
                  {published && (
                    <span style={{ color: 'var(--ink-4)', fontSize: '16px', transform: isOpen ? 'rotate(180deg)' : 'rotate(0)', transition: 'transform 0.2s', flexShrink: 0 }}>▾</span>
                  )}
                </button>

                {/* Session content — its modules, each with lessons + lab */}
                {isOpen && (
                  <div style={{ background: 'var(--bg)', borderTop: '1px solid var(--line)' }}>
                    {sess.modules.map(m => {
                      const mAccent  = stageMeta(m.stage)?.color ?? accent
                      const mLessons = m.lessons.filter(l => isPublished(l.id)).map(l => LESSON_MAP.get(l.id)!) as LessonMeta[]
                      return (
                        <div key={m.key} style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
                          <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-4)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: '8px' }}>
                            {m.title}
                          </div>
                          {mLessons.length === 0 && !m.lab ? (
                            <div style={{ fontSize: '13px', color: 'var(--ink-5)', padding: '6px 12px' }}>Lessons for this topic are coming soon.</div>
                          ) : (
                            <>
                              {mLessons.map(lesson => (
                                <LessonRow
                                  key={lesson.id}
                                  lesson={lesson}
                                  completed={completedIds.has(lesson.id)}
                                  isNext={lesson.id === nextLesson?.id}
                                  accent={mAccent}
                                />
                              ))}
                              {m.lab && (
                                <LabPanel
                                  key={m.lab.id}
                                  lab={m.lab}
                                  stageColor={mAccent}
                                  submission={labSubs[m.lab.id] || null}
                                  autoReview={autoReview}
                                  onSubmit={(l, url, notes) => submitLab(l, m.stage, url, notes)}
                                />
                              )}
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      </div>
    </>
  )
}
