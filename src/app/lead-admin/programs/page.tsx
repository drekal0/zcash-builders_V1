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

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import Sidebar from '@/components/nav/Sidebar'
import type { Profile } from '@/types'
import { MODULES } from '@/lib/curriculum/outline'
import { STAGE_META } from '@/lib/design-tokens'
import {
  PROGRAM_PRESETS, type ProgramSession, type ProgramUnit,
  makeCustomProgram, programTotals, programFromRow, type ProgramDefinition,
} from '@/lib/curriculum/programs'

const ORGANIZER_ROLES = ['admin', 'admin+student', 'region_lead']
const stageColor = (id: string) => STAGE_META.find(m => m.id === id)?.color ?? 'var(--gold)'
const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'program'

type EditorSession = { title: string; moduleKeys: string[] }
type CohortRow = { id: string; name: string; program_id: string | null }

export default function ProgramBuilderPage() {
  const router = useRouter()
  const client = createClient()

  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [custom, setCustom] = useState<ProgramDefinition[]>([])
  const [cohorts, setCohorts] = useState<CohortRow[]>([])

  // editor state
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<ProgramUnit>('day')
  const [sessions, setSessions] = useState<EditorSession[]>([{ title: '', moduleKeys: [] }])
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // assign state
  const [assignCohort, setAssignCohort] = useState('')
  const [assignProgram, setAssignProgram] = useState('')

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
        client.from('cohorts').select('id, name, program_id').order('created_at', { ascending: false }),
      ])
      if (cancelled) return
      setCustom(((progRes.data ?? []) as Parameters<typeof programFromRow>[0][]).map(programFromRow))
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
  function loadPreset(p: ProgramDefinition) {
    setName(`${p.name} (copy)`)
    setUnit(p.unit)
    setSessions(p.sessions.map(s => ({ title: s.title ?? '', moduleKeys: [...s.moduleKeys] })))
    setMsg(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function saveProgram() {
    if (!client || !profile || !canSave) return
    setSaving(true); setMsg(null)
    const id = `${slugify(name)}-${Math.random().toString(36).slice(2, 7)}`
    const { error } = await client.from('program_templates').insert({
      id,
      name: name.trim(),
      format: 'custom',
      unit,
      length: sessions.length,
      description: '',
      is_preset: false,
      sessions: draftSessions,
      created_by: profile.id,
    })
    setSaving(false)
    if (error) { setMsg({ kind: 'err', text: 'Could not save — check you have organizer access.' }); return }
    setMsg({ kind: 'ok', text: `Saved “${name.trim()}”. You can now attach it to a cohort below.` })
    // reload the custom list so it (and the attach dropdown) include the new one
    const { data } = await client.from('program_templates').select('*').eq('is_preset', false).order('created_at', { ascending: false })
    setCustom(((data ?? []) as Parameters<typeof programFromRow>[0][]).map(programFromRow))
  }

  async function attach() {
    if (!client || !assignCohort || !assignProgram) return
    setMsg(null)
    const { error } = await client.from('cohorts').update({ program_id: assignProgram }).eq('id', assignCohort)
    if (error) { setMsg({ kind: 'err', text: 'Could not attach the program to that cohort.' }); return }
    setCohorts(prev => prev.map(c => c.id === assignCohort ? { ...c, program_id: assignProgram } : c))
    setMsg({ kind: 'ok', text: 'Program attached — learners in that cohort now see it on their dashboard.' })
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: '12px' }}>Loading…</div>
  )

  const allPrograms = [...PROGRAM_PRESETS, ...custom]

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

          <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: '6px' }}>Organizer</div>
          <h1 style={{ fontFamily: 'var(--serif)', fontSize: 'clamp(24px,3vw,34px)', letterSpacing: '-0.02em', margin: '0 0 8px' }}>Design your session</h1>
          <p style={{ fontSize: '14px', color: 'var(--ink-3)', maxWidth: '58ch', margin: '0 0 28px' }}>
            Run the curriculum your way — a two-day sprint, a one-week workshop, a multi-week residency. Start from a preset or build your own, then attach it to a cohort.
          </p>

          {msg && (
            <div style={{ padding: '10px 14px', borderRadius: '8px', fontSize: '13px', marginBottom: '20px', background: msg.kind === 'ok' ? 'var(--success-faint, rgba(16,122,107,.12))' : 'rgba(176,74,99,.12)', color: msg.kind === 'ok' ? 'var(--success)' : 'var(--danger, #b04a63)', border: '1px solid var(--line)' }}>
              {msg.text}
            </div>
          )}

          {/* Presets */}
          <h2 style={{ fontSize: '13px', fontFamily: 'var(--mono)', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)', margin: '0 0 12px' }}>Start from a preset</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: '12px', marginBottom: '36px' }}>
            {PROGRAM_PRESETS.map(p => {
              const t = programTotals(p)
              return (
                <div key={p.id} style={{ border: '1px solid var(--line)', borderRadius: '12px', padding: '15px 16px', background: 'var(--bg-1)' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)' }}>{p.name}</div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--gold)', margin: '3px 0 8px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{p.length} {p.unit}{p.length > 1 ? 's' : ''}</div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.45, marginBottom: '10px' }}>{p.description}</div>
                  <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)', marginBottom: '12px' }}>{t.lessons} lessons · {t.labs} labs · ~{t.hours}h · {t.xp} XP</div>
                  <button onClick={() => loadPreset(p)} style={{ fontSize: '12px', fontWeight: 600, padding: '7px 12px', borderRadius: '7px', border: '1px solid var(--line-2)', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer' }}>Customize →</button>
                </div>
              )
            })}
          </div>

          {/* Builder */}
          <h2 style={{ fontSize: '13px', fontFamily: 'var(--mono)', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)', margin: '0 0 12px' }}>Build a custom program</h2>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '18px' }}>
            <label style={{ flex: 1, minWidth: '220px' }}>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Session name</div>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', padding: '14px 16px', borderRadius: '12px', background: 'var(--bg-2)', border: '1px solid var(--line)', marginBottom: '40px' }}>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--ink-3)' }}>
              <b style={{ color: 'var(--ink)' }}>{totals.sessions}</b> {unit}s ·{' '}
              <b style={{ color: 'var(--ink)' }}>{totals.modules}</b> topics ·{' '}
              <b style={{ color: 'var(--ink)' }}>{totals.lessons}</b> lessons ·{' '}
              <b style={{ color: 'var(--ink)' }}>{totals.labs}</b> labs · ~<b style={{ color: 'var(--ink)' }}>{totals.hours}</b>h ·{' '}
              <b style={{ color: 'var(--gold)' }}>{totals.xp}</b> XP
            </div>
            <div style={{ flex: 1 }} />
            <button onClick={saveProgram} disabled={!canSave}
              style={{ fontSize: '13px', fontWeight: 700, padding: '9px 18px', borderRadius: '8px', border: 'none', background: canSave ? 'var(--gold)' : 'var(--line-2)', color: canSave ? '#000' : 'var(--ink-5)', cursor: canSave ? 'pointer' : 'not-allowed' }}>
              {saving ? 'Saving…' : 'Save program'}
            </button>
          </div>

          {/* Attach to a cohort */}
          <h2 style={{ fontSize: '13px', fontFamily: 'var(--mono)', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)', margin: '0 0 12px' }}>Attach a program to a cohort</h2>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Cohort</div>
              <select value={assignCohort} onChange={e => setAssignCohort(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', color: 'var(--ink)', fontSize: '14px' }}>
                <option value="">Select a cohort…</option>
                {cohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginBottom: '5px' }}>Program</div>
              <select value={assignProgram} onChange={e => setAssignProgram(e.target.value)}
                style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', color: 'var(--ink)', fontSize: '14px' }}>
                <option value="">Select a program…</option>
                <optgroup label="Presets">
                  {PROGRAM_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name} · {p.length} {p.unit}s</option>)}
                </optgroup>
                {custom.length > 0 && (
                  <optgroup label="Your programs">
                    {custom.map(p => <option key={p.id} value={p.id}>{p.name} · {p.length} {p.unit}s</option>)}
                  </optgroup>
                )}
              </select>
            </label>
            <button onClick={attach} disabled={!assignCohort || !assignProgram}
              style={{ fontSize: '13px', fontWeight: 700, padding: '9px 18px', borderRadius: '8px', border: 'none', background: (assignCohort && assignProgram) ? 'var(--ink)' : 'var(--line-2)', color: (assignCohort && assignProgram) ? 'var(--bg)' : 'var(--ink-5)', cursor: (assignCohort && assignProgram) ? 'pointer' : 'not-allowed' }}>
              Attach
            </button>
          </div>
          <p style={{ fontSize: '12px', color: 'var(--ink-5)', marginTop: '10px' }}>
            {allPrograms.length} programs available ({PROGRAM_PRESETS.length} presets, {custom.length} custom).
          </p>

        </main>
      </div>
    </>
  )
}
