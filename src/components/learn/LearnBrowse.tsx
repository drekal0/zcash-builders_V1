'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Signed-in curriculum browser. Renders inside the student-portal chrome (the
// Sidebar), NOT the public marketing /learn page — so a signed-in builder never
// gets bounced to a page that shows "Sign in / Apply Now".
//
// Two distinct views share this component:
//   • view="curriculum" — stage tabs → module cards → lesson rows (the overview)
//   • view="tree"        — a compact file-tree of every lesson, grouped by session
//
// Both show the program the builder's cohort runs, link its lessons to
// /learn/[id], and show what the builder has completed.
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import Sidebar from '@/components/nav/Sidebar'
import type { Profile } from '@/types'
import { STAGE_META } from '@/lib/design-tokens'
import type { LessonMeta, ModuleOutline } from '@/lib/curriculum/outline'
import { fetchCohortProgram, type CohortProgram } from '@/lib/curriculum/cohort-program'
import { asLessonMeta } from '@/lib/curriculum/program-lessons'

type View = 'curriculum' | 'tree'

// A card in either view: one of the program's modules, or the optional lessons
// that admins published without putting them in a module.
interface Section {
  key: string
  label: string
  title: string
  lessons: LessonMeta[]
  lab: ModuleOutline['lab']
}

function stageSections(course: CohortProgram, stage: string): Section[] {
  const sections: Section[] = course.modules
    .filter(m => m.stage === stage)
    .map(m => ({ key: m.key, label: course.sessionOf.get(m.key) ?? '', title: m.title, lessons: m.lessons, lab: m.lab }))
  const extra = course.extraLessons.filter(l => l.stage === stage)
  if (extra.length) {
    sections.push({
      key: `extra-${stage}`, label: 'Optional', title: 'Extra lessons', lab: null,
      lessons: extra.map(l => asLessonMeta(l, `extra-${stage}`)),
    })
  }
  return sections
}

const stagesIn = (course: CohortProgram) => STAGE_META.filter(s => stageSections(course, s.id).length > 0)

// A completion dot / check used by both views.
function StatusDot({ completed, accent }: { completed: boolean; accent: string }) {
  return (
    <span style={{
      width: '18px', height: '18px', borderRadius: '50%', flexShrink: 0,
      border: `1.5px solid ${completed ? 'var(--success)' : 'var(--line-2)'}`,
      background: completed ? 'var(--success)' : 'transparent',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {completed && <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth={3}><polyline points="20 6 9 17 4 12" /></svg>}
      {!completed && <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: accent, opacity: 0.5 }} />}
    </span>
  )
}

export default function LearnBrowse({ view }: { view: View }) {
  const router = useRouter()
  const client = createClient()

  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set())
  const [activeStage, setActiveStage] = useState('00')
  const [course, setCourse] = useState<CohortProgram | null>(null)

  useEffect(() => {
    if (!client) { router.push('/login'); return }
    let cancelled = false

    async function load() {
      if (!client) return
      const { data: { session } } = await client.auth.getSession()
      if (!session) { router.push(`/login?next=/learn/${view === 'tree' ? 'tree' : 'curriculum'}`); return }
      const userId = session.user.id

      const [profileRes, progressRes] = await Promise.all([
        client.from('profiles').select('*').eq('id', userId).single(),
        client.from('lesson_progress').select('lesson_id').eq('user_id', userId).eq('completed', true),
      ])
      if (cancelled) return

      const p = profileRes.data as Profile | null
      if (!p || !p.cohort_id) { router.push('/portal'); return }
      setProfile(p)

      const loaded = await fetchCohortProgram(client, p.cohort_id)
      if (cancelled) return
      setCourse(loaded)

      const done = new Set<string>(((progressRes.data ?? []) as { lesson_id: string }[]).map(r => r.lesson_id))
      setCompletedIds(done)

      // Open the stage the builder is currently working through.
      const upNext = loaded.lessons.find(l => !done.has(l.id)) ?? loaded.lessons[0]
      setActiveStage(upNext?.stage ?? stagesIn(loaded)[0]?.id ?? '00')

      setLoading(false)
    }

    load()
    return () => { cancelled = true }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  if (loading || !course) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: '10px', color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: '12px' }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ animation: 'spin 0.7s linear infinite' }}>
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
      Loading curriculum…
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  const labs = course.modules.flatMap(m => (m.lab ? [m.lab] : []))
  const completedCount = course.lessons.filter(l => completedIds.has(l.id)).length
  const totalXp = [...course.lessons, ...labs].reduce((total, item) => total + item.xp, 0)
  const stageCount = stagesIn(course).length

  return (
    <>
      <style>{`
        .lb-row{transition:background .12s;text-decoration:none}
        .lb-row:hover,.lb-row:focus-visible{background:var(--bg-3)}
        .lb-tree-item{transition:color .12s,background .12s;text-decoration:none}
        .lb-tree-item:hover{background:var(--bg-3)}
        .lb-tree-item:hover .lb-item-name{text-decoration:underline;text-decoration-color:var(--ink-4)}
        .lb-arrow{opacity:0;transition:opacity .15s,transform .15s}
        .lb-tree-item:hover .lb-arrow{opacity:1;transform:translateX(2px)}
      `}</style>

      <Sidebar
        role={profile?.role || 'student'}
        userName={profile?.name || 'Builder'}
        userInitial={(profile?.name || 'ZB').split(' ').map((w: string) => w[0]).join('').toUpperCase().slice(0, 2)}
        cohort={profile?.cohort_id || 'Cohort 01'}
      />

      <div className="page-with-nav">
        <main style={{ maxWidth: view === 'tree' ? '1040px' : '880px', margin: '0 auto', padding: 'clamp(32px,4vw,56px) var(--page-px) 100px' }}>

          {/* ── Header ── */}
          <div style={{ marginBottom: '28px' }}>
            <div className="text-label" style={{ marginBottom: '12px' }}>
              {course.program.name} · {course.program.length}-{course.program.unit}
            </div>
            <h1 className="text-h1" style={{ marginBottom: '12px' }}>
              {view === 'tree' ? 'Every lesson, at a glance' : 'The Zcash Builder Curriculum'}
            </h1>
            <p className="text-body" style={{ maxWidth: '560px', color: 'var(--ink-3)' }}>
              {view === 'tree'
                ? 'Your whole program as a navigable tree — jump straight to any lesson. Completed lessons are marked.'
                : `Browse the lessons in your cohort’s program.${stageCount > 1 ? ' Pick a stage and open any lesson.' : ''}`}
            </p>

            {/* progress + view switch */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '18px' }}>
              <div className="pill" style={{ color: 'var(--ink-3)', borderColor: 'var(--line-2)' }}>
                <span style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{completedCount}</span>&nbsp;/ {course.lessons.length} done
              </div>
              <div className="pill" style={{ color: 'var(--ink-3)', borderColor: 'var(--line-2)' }}>
                <span style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{labs.length}</span>&nbsp;labs
              </div>
              <div className="pill" style={{ color: 'var(--ink-3)', borderColor: 'var(--line-2)' }}>
                <span style={{ color: 'var(--gold)', fontWeight: 600 }}>{totalXp.toLocaleString()}</span>&nbsp;XP
              </div>

              <div style={{ flex: 1 }} />

              <div style={{ display: 'inline-flex', gap: '2px', background: 'var(--bg-2)', border: '1px solid var(--line)', borderRadius: '8px', padding: '3px' }}>
                <Link href="/learn/curriculum" className="btn" style={viewTabStyle(view === 'curriculum')}>Curriculum</Link>
                <Link href="/learn/tree" className="btn" style={viewTabStyle(view === 'tree')}>Lesson Tree</Link>
              </div>
            </div>
          </div>

          {view === 'curriculum'
            ? <CurriculumView activeStage={activeStage} setActiveStage={setActiveStage} completedIds={completedIds} course={course} />
            : <TreeView completedIds={completedIds} course={course} />}
        </main>
      </div>
    </>
  )
}

function viewTabStyle(active: boolean): React.CSSProperties {
  return {
    padding: '7px 14px', borderRadius: '6px', fontSize: '12px', fontWeight: 600,
    fontFamily: 'var(--mono)', letterSpacing: '0.04em', textDecoration: 'none',
    color: active ? '#000' : 'var(--ink-3)',
    background: active ? 'var(--gold)' : 'transparent',
    border: 'none', minHeight: '32px', display: 'inline-flex', alignItems: 'center',
  }
}

// ── Curriculum view: stage tabs → module cards → lesson rows ──────────────────
function CurriculumView({ activeStage, setActiveStage, completedIds, course }: {
  activeStage: string; setActiveStage: (s: string) => void; completedIds: Set<string>; course: CohortProgram
}) {
  const accent = `var(--stage-${activeStage})`
  const sections = stageSections(course, activeStage)

  return (
    <>
      {/* stage tabs */}
      <div style={{ display: 'flex', gap: '2px', marginBottom: '24px', background: 'var(--bg-2)', border: '1px solid var(--line)', borderRadius: '10px', padding: '4px' }}>
        {stagesIn(course).map(tab => {
          const active = activeStage === tab.id
          return (
            <button key={tab.id} onClick={() => setActiveStage(tab.id)} style={{
              flex: 1, padding: '9px 8px', borderRadius: '7px', fontFamily: 'var(--mono)', fontSize: '10px',
              letterSpacing: '0.1em', fontWeight: 600, border: 'none', cursor: 'pointer', transition: 'all 0.15s',
              color: active ? `var(--stage-${tab.id})` : 'var(--ink-4)', background: active ? 'var(--bg-4)' : 'transparent',
              borderBottom: active ? `2px solid var(--stage-${tab.id})` : '2px solid transparent', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {tab.id} · {tab.name}
            </button>
          )
        })}
      </div>

      {sections.map(m => (
        <div key={m.key} className="card" style={{ marginBottom: '14px', overflow: 'hidden' }}>
          <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'baseline', gap: '10px' }}>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: accent, flexShrink: 0, textTransform: 'uppercase' }}>{m.label}</span>
            <span style={{ fontSize: '14px', color: 'var(--ink)', fontWeight: 600 }}>{m.title}</span>
            <span style={{ flex: 1 }} />
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-5)' }}>{m.lessons.length} {m.lessons.length === 1 ? 'lesson' : 'lessons'}</span>
          </div>
          <div style={{ padding: '6px' }}>
            {m.lessons.map((l) => {
              const completed = completedIds.has(l.id)
              const body = (
                <div className="lb-row" style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '8px' }}>
                  <StatusDot completed={completed} accent={accent} />
                  <span style={{ flex: 1, fontSize: '13px', color: completed ? 'var(--ink-4)' : 'var(--ink-2)' }}>{l.title}</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-5)' }}>{l.duration}m</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: completed ? 'var(--success)' : 'var(--gold)', minWidth: '52px', textAlign: 'right' }}>{completed ? '✓' : '+'}{l.xp} XP</span>
                </div>
              )
              return <Link key={l.id} href={`/learn/${l.id}`} style={{ textDecoration: 'none', display: 'block' }}>{body}</Link>
            })}
            {m.lab && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', margin: '4px', borderRadius: '8px', background: 'var(--bg-2)', border: '1px dashed var(--line-2)' }}>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.1em', color: accent, textTransform: 'uppercase' }}>Lab</span>
                <span style={{ flex: 1, fontSize: '13px', color: 'var(--ink-2)' }}>{m.lab.title}</span>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--gold)' }}>+{m.lab.xp} XP</span>
              </div>
            )}
          </div>
        </div>
      ))}
    </>
  )
}

// ── Tree view: file-tree of every lesson, grouped by stage → session ─────────────
function TreeView({ completedIds, course }: { completedIds: Set<string>; course: CohortProgram }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
      {stagesIn(course).map(stage => {
        const accent = `var(--stage-${stage.id})`
        const sections = stageSections(course, stage.id)
        return (
          <section key={stage.id}>
            {/* stage banner */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', letterSpacing: '0.08em', color: accent, border: `1px solid ${stage.border}`, background: 'var(--bg-2)', padding: '5px 10px', borderRadius: '6px', whiteSpace: 'nowrap' }}>
                STAGE {stage.id} · {stage.name}
              </span>
              <span style={{ flex: 1, height: '1px', background: 'var(--line)' }} />
            </div>

            {sections.map(m => (
              <div key={m.key} style={{ marginBottom: '16px', paddingLeft: '4px' }}>
                <div style={{ fontSize: '12px', color: 'var(--ink-3)', fontWeight: 600, marginBottom: '2px', display: 'flex', gap: '8px', alignItems: 'baseline' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)' }}>{m.label}</span>
                  {m.title}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', paddingLeft: '2px' }}>
                  {m.lessons.map((l, i) => {
                    const last = i === m.lessons.length - 1 && !m.lab
                          const completed = completedIds.has(l.id)
                    const body = (
                      <div className="lb-tree-item" style={{ display: 'flex', alignItems: 'center', gap: '9px', padding: '7px 8px', borderRadius: '6px', fontSize: '12.5px', color: 'var(--ink-2)' }}>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-5)', flexShrink: 0 }}>{last ? '└──' : '├──'}</span>
                        <StatusDot completed={completed} accent={accent} />
                        <span className="lb-item-name" style={{ flex: 1, color: completed ? 'var(--ink-4)' : undefined }}>{l.title}</span>
                        <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)', flexShrink: 0 }}>{l.duration}m</span>
                        <span className="lb-arrow" style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--ink-3)', flexShrink: 0 }}>→</span>
                      </div>
                    )
                    return <Link key={l.id} href={`/learn/${l.id}`} style={{ textDecoration: 'none' }}>{body}</Link>
                  })}
                  {m.lab && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '9px', padding: '7px 8px', fontSize: '12.5px', color: 'var(--ink-3)' }}>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-5)', flexShrink: 0 }}>└──</span>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: '9px', letterSpacing: '0.08em', color: accent, textTransform: 'uppercase', border: `1px solid ${stage.border}`, borderRadius: '4px', padding: '1px 5px', flexShrink: 0 }}>LAB</span>
                      <span style={{ flex: 1 }}>{m.lab.title}</span>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--gold)', flexShrink: 0 }}>+{m.lab.xp} XP</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
