'use client'

export const dynamic = 'force-dynamic'

// ─────────────────────────────────────────────────────────────────────────────
// Design your session
// -----------------------------------------------------------------------------
// Organizers (admins and region leads) compose a program: start from a preset
// or build a custom one — name it, choose day/week sessions, pick the topics
// (modules) for each — see live totals, save it, and attach it to a cohort.
// Everything resolves back to the single-source curriculum in outline.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import Sidebar from '@/components/nav/Sidebar'
import type { Profile } from '@/types'
import { MODULES, MODULE_MAP } from '@/lib/curriculum/outline'
import { STAGE_META } from '@/lib/design-tokens'
import {
  PROGRAM_PRESETS, PROGRAM_PRESET_MAP, DEFAULT_PROGRAM_ID, offeredTo, type ProgramSession, type ProgramUnit,
  makeCustomProgram, programTotals, programFromRow, type ProgramDefinition,
} from '@/lib/curriculum/programs'

const ORGANIZER_ROLES = ['admin', 'admin+student', 'region_lead']
const stageColor = (id: string) => STAGE_META.find(m => m.id === id)?.color ?? 'var(--gold)'
const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'program'

type EditorSession = { title: string; moduleKeys: string[] }
type CohortRow = { id: string; name: string; kind: string; program_id: string | null; region_lead_id: string | null }
type CustomProgram = ProgramDefinition & { createdBy: string | null }
// Each result shows next to the button that caused it.
type Notice = { kind: 'ok' | 'err'; text: string; at: 'editor' | 'list' | 'attach' }

const customFromRow = (row: Parameters<typeof programFromRow>[0] & { created_by?: string | null }): CustomProgram =>
  ({ ...programFromRow(row), createdBy: row.created_by ?? null })
const lengthLabel = (p: ProgramDefinition) => `${p.length} ${p.unit}${p.length === 1 ? '' : 's'}`

const smallButton: React.CSSProperties = {
  fontSize: '12px', fontWeight: 600, padding: '7px 12px', borderRadius: '7px', border: '1px solid var(--line-2)',
  background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer', minHeight: 'var(--touch-min)',
}
const sectionHeading: React.CSSProperties = {
  fontSize: '13px', fontFamily: 'var(--mono)', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)', margin: '0 0 12px',
}

function NoticeBox({ notice }: { notice: Notice | null }) {
  return (
    <div role={notice?.kind === 'err' ? 'alert' : 'status'}
      style={notice ? { padding: '10px 14px', borderRadius: '8px', fontSize: '13px', margin: '0 0 20px', background: notice.kind === 'ok' ? 'var(--success-faint, rgba(16,122,107,.12))' : 'rgba(176,74,99,.12)', color: notice.kind === 'ok' ? 'var(--success)' : 'var(--danger, #b04a63)', border: '1px solid var(--line)' } : undefined}>
      {notice?.text}
    </div>
  )
}

export default function ProgramBuilderPage() {
  const router = useRouter()
  const client = createClient()

  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [custom, setCustom] = useState<CustomProgram[]>([])
  const [cohorts, setCohorts] = useState<CohortRow[]>([])

  // editor state
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<ProgramUnit>('day')
  const [sessions, setSessions] = useState<EditorSession[]>([{ title: '', moduleKeys: [] }])
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const editorRef = useRef<HTMLHeadingElement>(null)

  // list state
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // assign state
  const [assignCohort, setAssignCohort] = useState('')
  const [assignProgram, setAssignProgram] = useState('')
  const [attaching, setAttaching] = useState(false)

  useEffect(() => {
    if (!client) { router.push('/login'); return }
    let cancelled = false
    async function load() {
      if (!client) return
      const { data: { session } } = await client.auth.getSession()
      if (!session) { router.push('/login?next=/lead-admin/programs'); return }
      const { data: p } = await client.from('profiles').select('*').eq('id', session.user.id).single()
      if (cancelled) return
      const prof = p as Profile | null
      if (!prof || !ORGANIZER_ROLES.includes(prof.role)) { router.push('/dashboard'); return }
      setProfile(prof)

      const [progRes, cohortRes] = await Promise.all([
        client.from('program_templates').select('*').eq('is_preset', false).order('created_at', { ascending: false }),
        client.from('cohorts').select('id, name, kind, program_id, region_lead_id').order('created_at', { ascending: false }),
      ])
      if (cancelled) return
      setCustom(((progRes.data ?? []) as Parameters<typeof customFromRow>[0][]).map(customFromRow))
      if (progRes.error || cohortRes.error) setNotice({ kind: 'err', at: 'list', text: 'Could not load your programs and cohorts. Reload the page to try again.' })
      setCohorts((cohortRes.data ?? []) as CohortRow[])
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  // ── live preview of the program being edited ────────────────────────────────
  const draftSessions: ProgramSession[] = sessions.map((s, i) => ({
    label: `${unit === 'day' ? 'Day' : 'Week'} ${i + 1}`,
    title: s.title.trim() || undefined,
    moduleKeys: s.moduleKeys,
  }))
  const draft = makeCustomProgram({ id: 'draft', name: name || 'Untitled program', unit, sessions: draftSessions })
  const totals = programTotals(draft)
  const placedModules = new Set(sessions.flatMap(s => s.moduleKeys))
  const canSave = name.trim().length > 1 && placedModules.size > 0 && !saving

  function toggleModule(sessionIdx: number, key: string) {
    setSessions(prev => prev.map((s, i) => {
      if (i !== sessionIdx) {
        // a module lives in one session at a time — drop it elsewhere
        return { ...s, moduleKeys: s.moduleKeys.filter(k => k !== key) }
      }
      const has = s.moduleKeys.includes(key)
      return { ...s, moduleKeys: has ? s.moduleKeys.filter(k => k !== key) : [...s.moduleKeys, key] }
    }))
  }
  const addSession = () => setSessions(prev => [...prev, { title: '', moduleKeys: [] }])
  const removeSession = (idx: number) => setSessions(prev => prev.filter((_, i) => i !== idx))
  // Admins manage every cohort and program. Region leads manage their own.
  const isAdmin = profile?.role === 'admin' || profile?.role === 'admin+student'
  const myCohorts = isAdmin ? cohorts : cohorts.filter(c => c.region_lead_id === profile?.id)
  const mine = custom.filter(p => p.createdBy === profile?.id)
  const others = isAdmin ? custom.filter(p => p.createdBy !== profile?.id) : []
  const manageable = [...mine, ...others]
  const cohortsUsing = (programId: string) => cohorts.filter(c => c.program_id === programId)
  const editing = editingId ? custom.find(p => p.id === editingId) ?? null : null

  const attachTo = myCohorts.find(c => c.id === assignCohort)
  const currentProgram = attachTo &&
    (custom.find(p => p.id === attachTo.program_id) ?? PROGRAM_PRESET_MAP.get(attachTo.program_id ?? DEFAULT_PROGRAM_ID))

  function openEditor(p: ProgramDefinition, editId: string | null) {
    setEditingId(editId)
    setName(editId ? p.name : `${p.name} (copy)`)
    setUnit(p.unit)
    setSessions(p.sessions.map(s => ({ title: s.title ?? '', moduleKeys: s.moduleKeys.filter(k => MODULE_MAP.has(k)) })))
    setNotice(null)
    setConfirmDelete(null)
    editorRef.current?.focus({ preventScroll: true })
    editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  function clearEditor() {
    setEditingId(null)
    setName('')
    setUnit('day')
    setSessions([{ title: '', moduleKeys: [] }])
  }

  async function saveProgram() {
    if (!client || !profile || !canSave) return
    setSaving(true); setNotice(null)
    const fields = { name: name.trim(), unit, length: sessions.length, sessions: draftSessions }
    const { data, error } = editingId
      ? await client.from('program_templates')
          .update({ ...fields, updated_at: new Date().toISOString() }).eq('id', editingId).select()
      : await client.from('program_templates').insert({
          ...fields,
          id: `${slugify(name)}-${Math.random().toString(36).slice(2, 7)}`,
          format: 'custom', description: '', is_preset: false, created_by: profile.id,
        }).select()
    setSaving(false)
    // No row back means the database did not change anything.
    if (error || !data?.length) {
      setNotice({ kind: 'err', at: 'editor', text: 'Could not save the program. Check that you still have organizer access, then try again.' })
      return
    }
    const saved = customFromRow(data[0])
    setCustom(prev => editingId ? prev.map(p => p.id === saved.id ? saved : p) : [saved, ...prev])
    setNotice({ kind: 'ok', at: 'editor', text: editingId ? `Saved your changes to “${saved.name}”.` : `Saved “${saved.name}”. You can now attach it to a cohort below.` })
    clearEditor()
  }

  async function deleteProgram(p: CustomProgram) {
    if (!client) return
    setDeleting(true); setNotice(null)
    const { data, error } = await client.from('program_templates').delete().eq('id', p.id).select('id')
    setDeleting(false); setConfirmDelete(null)
    if (error || !data?.length) {
      // 23503: a cohort started using it after this page loaded.
      setNotice({ kind: 'err', at: 'list', text: error?.code === '23503'
        ? `A cohort uses “${p.name}”. Attach a different program to that cohort first.`
        : `Could not delete “${p.name}”. Try again.` })
      return
    }
    setCustom(prev => prev.filter(x => x.id !== p.id))
    if (editingId === p.id) clearEditor()
    if (assignProgram === p.id) setAssignProgram('')
    setNotice({ kind: 'ok', at: 'list', text: `Deleted “${p.name}”.` })
  }

  async function attach() {
    if (!client || !attachTo || !assignProgram) return
    setAttaching(true); setNotice(null)
    const { data, error } = await client.rpc('attach_program_to_cohort', { p_cohort_id: attachTo.id, p_program_id: assignProgram })
    setAttaching(false)
    if (error || !data?.ok) {
      setNotice({ kind: 'err', at: 'attach', text: data?.message ?? 'Could not attach the program. Try again.' })
      return
    }
    setCohorts(prev => prev.map(c => c.id === attachTo.id ? { ...c, program_id: assignProgram } : c))
    setNotice({ kind: 'ok', at: 'attach', text: `Program attached. Learners in ${attachTo.name} now see it on their dashboard.` })
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: '12px' }}>Loading…</div>
  )

  const canAttach = !!attachTo && !!assignProgram && !attaching

  return (
    <>
      <style>{`.pm-chip{cursor:pointer;transition:all .12s}.pm-chip:hover{border-color:var(--ink-4)}`}</style>
      <Sidebar
        role={profile?.role || 'region_lead'}
        userName={profile?.name || 'Organizer'}
        userInitial={(profile?.name || 'ZB').split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)}
        cohort={profile?.cohort_id || ''}
      />

      <div className="page-with-nav">
        <main style={{ maxWidth: '860px', margin: '0 auto', padding: 'clamp(28px,4vw,52px) var(--page-px,20px) 100px' }}>

          <div className="max-[1025px]:pt-8" style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: '6px' }}>Organizer</div>
          <h1 style={{ fontFamily: 'var(--serif)', fontSize: 'clamp(24px,3vw,34px)', letterSpacing: '-0.02em', margin: '0 0 8px' }}>Design a Program</h1>
          <p style={{ fontSize: '14px', color: 'var(--ink-3)', maxWidth: '58ch', margin: '0 0 28px' }}>
            Run the curriculum your way — a two-day sprint, a one- or two-week workshop, a longer residency. Start from a preset or build your own, then attach it to a cohort.
          </p>

          {/* Presets */}
          <h2 style={sectionHeading}>Start from a preset</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: '12px', marginBottom: '36px' }}>
            {PROGRAM_PRESETS.map(p => {
              const t = programTotals(p)
              return (
                <div key={p.id} style={{ border: '1px solid var(--line)', borderRadius: '12px', padding: '15px 16px', background: 'var(--bg-1)' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)' }}>{p.name}</div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--gold)', margin: '3px 0 8px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{p.length} {p.unit}{p.length > 1 ? 's' : ''}</div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.45, marginBottom: '10px' }}>{p.description}</div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)', marginBottom: '12px' }}>{t.lessons} lessons · {t.labs} labs · ~{t.hours}h · {t.xp} XP</div>
                  <button onClick={() => openEditor(p, null)} aria-label={`Customize ${p.name}, ${lengthLabel(p)}`} style={smallButton}>Customize →</button>
                </div>
              )
            })}
          </div>

          {/* Builder */}
          <h2 ref={editorRef} tabIndex={-1} style={{ ...sectionHeading, outline: 'none', scrollMarginTop: '72px' }}>{editing ? 'Edit program' : 'Build a custom program'}</h2>
          {editing && cohortsUsing(editing.id).length > 0 && (
            <p style={{ fontSize: '13px', color: 'var(--gold)', lineHeight: 1.5, margin: '0 0 14px' }}>
              In use by {cohortsUsing(editing.id).map(c => c.name).join(', ')}. Learners there see your changes as soon as you save.
            </p>
          )}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '18px' }}>
            <label style={{ flex: 1, minWidth: '220px' }}>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Program name</div>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Lagos Zcash Sprint — Jan 2027"
                style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', color: 'var(--ink)', fontSize: '14px' }} />
            </label>
            <label>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Schedule in</div>
              <select value={unit} onChange={e => setUnit(e.target.value as ProgramUnit)}
                style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', color: 'var(--ink)', fontSize: '14px' }}>
                <option value="day">Days</option>
                <option value="week">Weeks</option>
              </select>
            </label>
          </div>

          {sessions.map((s, i) => (
            <div key={i} style={{ border: '1px solid var(--line)', borderRadius: '12px', padding: '14px 16px', marginBottom: '12px', background: 'var(--bg-1)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--gold)', fontWeight: 600, whiteSpace: 'nowrap' }}>{unit === 'day' ? 'Day' : 'Week'} {i + 1}</span>
                <input value={s.title} onChange={e => setSessions(prev => prev.map((x, j) => j === i ? { ...x, title: e.target.value } : x))}
                  placeholder="theme (optional)"
                  style={{ flex: 1, padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--bg)', color: 'var(--ink-2)', fontSize: '12px' }} />
                {sessions.length > 1 && (
                  <button onClick={() => removeSession(i)} aria-label="Remove session" style={{ background: 'none', border: 'none', color: 'var(--ink-5)', cursor: 'pointer', fontSize: '16px', lineHeight: 1 }}>×</button>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {MODULES.map(m => {
                  const inThis = s.moduleKeys.includes(m.key)
                  const inOther = !inThis && placedModules.has(m.key)
                  return (
                    <button key={m.key} className="pm-chip" onClick={() => toggleModule(i, m.key)} disabled={inOther}
                      title={inOther ? 'Already placed in another session' : m.title}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 9px', borderRadius: '999px', fontSize: '11px',
                        border: `1px solid ${inThis ? stageColor(m.stage) : 'var(--line-2)'}`,
                        background: inThis ? `color-mix(in srgb, ${stageColor(m.stage)} 14%, transparent)` : 'transparent',
                        color: inOther ? 'var(--ink-5)' : inThis ? 'var(--ink)' : 'var(--ink-3)',
                        opacity: inOther ? 0.4 : 1, cursor: inOther ? 'not-allowed' : 'pointer',
                      }}>
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: stageColor(m.stage) }} />
                      {m.title}
                      <span style={{ fontFamily: 'var(--mono)', color: 'var(--ink-5)' }}>{m.lessons.length}{m.lab ? '+lab' : ''}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}

          <button onClick={addSession} style={{ fontSize: '12px', fontWeight: 600, padding: '8px 14px', borderRadius: '8px', border: '1px dashed var(--line-2)', background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer', marginBottom: '20px' }}>
            + Add {unit === 'day' ? 'day' : 'week'}
          </button>

          {/* Totals + save */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-2)', border: '1px solid var(--line)', marginBottom: '20px' }}>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-3)' }}>
              <b style={{ color: 'var(--ink)' }}>{totals.sessions}</b> {unit}{totals.sessions === 1 ? '' : 's'} ·{' '}
              <b style={{ color: 'var(--ink)' }}>{totals.modules}</b> topics ·{' '}
              <b style={{ color: 'var(--ink)' }}>{totals.lessons}</b> lessons ·{' '}
              <b style={{ color: 'var(--ink)' }}>{totals.labs}</b> labs · ~<b style={{ color: 'var(--ink)' }}>{totals.hours}</b>h ·{' '}
              <b style={{ color: 'var(--gold)' }}>{totals.xp}</b> XP
            </div>
            <div style={{ flex: 1 }} />
            {editing && <button onClick={() => { clearEditor(); setNotice(null) }} disabled={saving} style={smallButton}>Cancel</button>}
            <button onClick={saveProgram} disabled={!canSave}
              style={{ fontSize: '13px', fontWeight: 700, padding: '9px 18px', borderRadius: '8px', border: 'none', background: canSave ? 'var(--gold)' : 'var(--line-2)', color: canSave ? '#000' : 'var(--ink-5)', cursor: canSave ? 'pointer' : 'not-allowed' }}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Save program'}
            </button>
          </div>

          <NoticeBox notice={notice?.at === 'editor' ? notice : null} />

          {/* Saved programs */}
          <h2 style={{ ...sectionHeading, marginTop: '40px' }}>{isAdmin ? 'Custom programs' : 'Your programs'}</h2>
          <NoticeBox notice={notice?.at === 'list' ? notice : null} />
          {manageable.length === 0 ? (
            <p style={{ fontSize: '13px', color: 'var(--ink-3)', margin: 0 }}>No custom programs yet. Save one above and it appears here.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid var(--line)', borderRadius: '12px', background: 'var(--bg-1)' }}>
              {manageable.map((p, i) => {
                const usedBy = cohortsUsing(p.id)
                return (
                  <li key={p.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 14px', padding: '13px 16px', borderTop: i ? '1px solid var(--line)' : 'none' }}>
                    <div style={{ flex: 1, minWidth: '180px' }}>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)', overflowWrap: 'anywhere' }}>{p.name}</div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginTop: '3px', lineHeight: 1.5 }}>
                        {lengthLabel(p)}{p.createdBy !== profile?.id ? ' · By another organizer' : ''}{usedBy.length ? ` · Used by ${usedBy.map(c => c.name).join(', ')}` : ''}
                      </div>
                    </div>
                    {confirmDelete === p.id ? (
                      <div role="group" aria-label={`Delete ${p.name}?`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>Delete for good?</span>
                        <button onClick={() => deleteProgram(p)} disabled={deleting} style={{ ...smallButton, color: 'var(--red)', borderColor: 'var(--red-dim)' }}>{deleting ? 'Deleting…' : 'Delete'}</button>
                        <button onClick={() => setConfirmDelete(null)} disabled={deleting} autoFocus style={smallButton}>Keep</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button onClick={() => openEditor(p, p.id)} aria-label={`Edit ${p.name}`} style={smallButton}>Edit</button>
                        {usedBy.length === 0 && (
                          <button onClick={() => { setNotice(null); setConfirmDelete(p.id) }} aria-label={`Delete ${p.name}`} style={smallButton}>Delete</button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {manageable.some(p => cohortsUsing(p.id).length > 0) && (
            <p style={{ fontSize: '12px', color: 'var(--ink-4)', margin: '10px 0 0' }}>To delete a program in use, attach a different one to its cohort first.</p>
          )}

          {/* Attach to a cohort */}
          <h2 style={{ ...sectionHeading, marginTop: '40px' }}>Attach a program to a cohort</h2>
          <NoticeBox notice={notice?.at === 'attach' ? notice : null} />
          {myCohorts.length === 0 ? (
            <p style={{ fontSize: '13px', color: 'var(--ink-3)', margin: 0 }}>
              {isAdmin ? 'There are no cohorts yet.' : <>You don&apos;t lead a cohort yet. <Link href="/lead-admin" style={{ color: 'var(--gold)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>Create one</Link> first.</>}
            </p>
          ) : <>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Cohort</div>
              <select value={assignCohort} onChange={e => {
                  setAssignCohort(e.target.value)
                  if (!offeredTo(assignProgram, myCohorts.find(c => c.id === e.target.value)?.kind)) setAssignProgram('')
                }}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', color: 'var(--ink)', fontSize: '14px' }}>
                <option value="">Select a cohort…</option>
                {myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Program</div>
              <select value={assignProgram} onChange={e => setAssignProgram(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', color: 'var(--ink)', fontSize: '14px' }}>
                <option value="">Select a program…</option>
                <optgroup label="Presets">
                  {PROGRAM_PRESETS.filter(p => offeredTo(p.id, attachTo?.kind)).map(p => <option key={p.id} value={p.id}>{p.name} · {lengthLabel(p)}</option>)}
                </optgroup>
                {mine.length > 0 && (
                  <optgroup label="Your programs">
                    {mine.map(p => <option key={p.id} value={p.id}>{p.name} · {lengthLabel(p)}</option>)}
                  </optgroup>
                )}
                {others.length > 0 && (
                  <optgroup label="Other organizers' programs">
                    {others.map(p => <option key={p.id} value={p.id}>{p.name} · {lengthLabel(p)}</option>)}
                  </optgroup>
                )}
              </select>
            </label>
            <button onClick={attach} disabled={!canAttach}
              style={{ fontSize: '13px', fontWeight: 700, padding: '9px 18px', borderRadius: '8px', border: 'none', background: canAttach ? 'var(--ink)' : 'var(--line-2)', color: canAttach ? 'var(--bg)' : 'var(--ink-5)', cursor: canAttach ? 'pointer' : 'not-allowed' }}>
              {attaching ? 'Attaching…' : 'Attach'}
            </button>
          </div>
          {attachTo && (
            <p style={{ fontSize: '12px', color: 'var(--ink-3)', marginTop: '10px' }}>
              {attachTo.name} now runs {currentProgram ? `${currentProgram.name} (${lengthLabel(currentProgram)})` : 'a program that could not be loaded'}.
            </p>
          )}
          </>}

        </main>
      </div>
    </>
  )
}
