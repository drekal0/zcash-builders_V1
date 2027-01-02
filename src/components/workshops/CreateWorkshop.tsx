'use client'

// Create a workshop in four steps: length, courses, details, then preview and
// publish. Nothing is saved before the last step. The database keeps its own
// copy of the program, so later changes to it do not reach this workshop.

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { REGION_LABELS, type Region } from '@/types'
import { MODULE_MAP } from '@/lib/curriculum/outline'
import {
  PROGRAM_PRESETS, offeredTo, programFromRow, programTotals, type ProgramDefinition, type ProgramSession,
} from '@/lib/curriculum/programs'
import { plural } from '@/lib/curriculum/pace'
import { LANGUAGES, formatDates, lastDay, newCohortId, timezoneOptions, todayIn } from '@/lib/workshops'
import { Spinner, clearFocus, fieldStyle, goldFocus, monoLabel } from '@/components/admin/shared'
import SessionEditor, { type EditorSession } from './SessionEditor'
import WorkshopSchedule from './WorkshopSchedule'

const STEPS = ['Length', 'Courses', 'Details', 'Preview']

const button: React.CSSProperties = { padding: '10px 20px', fontSize: '13px', fontWeight: 600, borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: 'pointer' }
const primary: React.CSSProperties = { ...button, background: 'var(--gold)', color: '#000', border: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' }
const secondary: React.CSSProperties = { ...button, background: 'transparent', color: 'var(--ink-2)', border: '1px solid var(--line-2)' }
const hintStyle: React.CSSProperties = { fontSize: '12px', color: 'var(--ink-4)', marginTop: '5px', lineHeight: 1.5 }
const columns: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px' }

const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const lengthOf = (p: ProgramDefinition) => p.id === 'developer-workshop' ? '1 week' : plural(p.length, p.unit)
const toEditor = (p: ProgramDefinition): EditorSession[] =>
  p.sessions.map(s => ({ title: s.title ?? '', moduleKeys: s.moduleKeys.filter(k => MODULE_MAP.has(k)) }))

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} style={{ ...monoLabel, display: 'block', marginBottom: '6px' }}>{label}</label>
      {children}
      {hint && <div id={`${id}-hint`} style={hintStyle}>{hint}</div>}
    </div>
  )
}

function ProgramCard({ program, chosen, onChoose }: { program: ProgramDefinition; chosen: boolean; onChoose: () => void }) {
  const t = programTotals(program)
  return (
    <button type="button" onClick={onChoose} aria-pressed={chosen}
      style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', padding: '16px', borderRadius: '12px', cursor: 'pointer', border: `1px solid ${chosen ? 'var(--gold)' : 'var(--line-2)'}`, background: chosen ? 'var(--gold-faint)' : 'var(--bg-1)' }}>
      <div style={{ fontFamily: 'var(--serif)', fontSize: '24px', letterSpacing: '-0.02em', color: chosen ? 'var(--gold)' : 'var(--ink)' }}>{lengthOf(program)}</div>
      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-2)', margin: '4px 0 6px', overflowWrap: 'anywhere' }}>{program.name}</div>
      <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.5 }}>{program.description || `${plural(t.lessons, 'lesson')}, ${plural(t.labs, 'lab')}`}</div>
    </button>
  )
}

export default function CreateWorkshop({ userId, region, onCreated }: {
  userId: string
  region?: string | null
  onCreated: (cohortId: string, usesInvites: boolean) => void
}) {
  const [step, setStep] = useState(0)
  const [mine, setMine] = useState<ProgramDefinition[]>([])
  const [base, setBase] = useState<ProgramDefinition | null>(null)
  const [sessions, setSessions] = useState<EditorSession[]>([])
  const [form, setForm] = useState({
    name: '', region: region && region in REGION_LABELS ? region : 'west-africa', language: 'en', timezone: deviceZone(),
    start: '', end: '', seats: '30', description: '', website: '',
  })
  const [joinMethod, setJoinMethod] = useState<'application' | 'invite'>('application')
  const [openNow, setOpenNow] = useState(true)
  const [isPublic, setIsPublic] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let active = true
    createClient()?.from('program_templates').select('*').eq('is_preset', false).eq('created_by', userId).then(({ data }) => {
      if (active) setMine(((data ?? []) as Parameters<typeof programFromRow>[0][]).map(programFromRow))
    })
    return () => { active = false }
  }, [userId])

  const presets = PROGRAM_PRESETS.filter(p => offeredTo(p.id, 'regional'))
  const chosenSessions: ProgramSession[] = sessions.map((s, i) => ({
    label: base?.sessions[i]?.label ?? '',
    ...(s.title.trim() && { title: s.title.trim() }),
    moduleKeys: s.moduleKeys,
  }))
  const program: ProgramDefinition | null = base && { ...base, sessions: chosenSessions }
  const totals = program && programTotals(program)
  const end = form.end || (base && form.start ? lastDay(base, form.start) : '')

  function goTo(next: number) {
    setStep(next)
    setError('')
    headingRef.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }
  function choose(p: ProgramDefinition) {
    setError('')
    if (p.id === base?.id) return
    setBase(p)
    setSessions(toEditor(p))
    setForm(prev => ({ ...prev, end: '' }))
  }
  function next(e: React.FormEvent) {
    e.preventDefault()
    if (step === 0 && !base) return setError('Choose how long the workshop runs.')
    if (step === 1 && !totals?.modules) return setError('Choose at least one course.')
    if (step === 2) {
      if (form.name.trim().length < 3) return setError('Give the workshop a name of at least 3 characters.')
      if (end < form.start) return setError('The end date is before the start date.')
      if (end < todayIn(form.timezone)) return setError('These dates have already passed.')
    }
    if (step < 3) return goTo(step + 1)
    publish()
  }

  async function publish() {
    if (saving || !base) return
    const client = createClient()
    if (!client) return setError('Service not available. Please try again later.')
    setSaving(true); setError('')
    const id = newCohortId(form.name)
    const { data, error: failed } = await client.rpc('create_regional_cohort', {
      p_cohort_id: id,
      p_name: form.name.trim(),
      p_region: form.region,
      p_language: form.language,
      p_timezone: form.timezone,
      p_description: form.description.trim() || null,
      p_website: form.website.trim() || null,
      p_start_date: form.start,
      p_end_date: end,
      p_max_students: form.seats ? Number(form.seats) : null,
      p_program_id: base.id,
      p_sessions: chosenSessions,
      p_status: openNow || joinMethod === 'invite' ? 'open' : 'upcoming',
      p_is_public: isPublic,
      ...(joinMethod === 'invite' && { p_join_method: 'invite' }),
    })
    setSaving(false)
    if (failed || !data?.ok) return setError(data?.message ?? 'Could not create the workshop. Nothing was saved. Try again.')
    onCreated(id, joinMethod === 'invite')
  }

  const bind = (field: keyof typeof form) => ({
    id: `workshop-${field}`,
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      setForm(prev => ({ ...prev, [field]: e.target.value })); setError('')
    },
    onFocus: goldFocus, onBlur: clearFocus, style: fieldStyle,
  })

  return (
    <form onSubmit={next} style={{ maxWidth: '860px' }}>
      <ol aria-label="Steps" style={{ listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: '8px 20px', margin: '0 0 24px', padding: 0 }}>
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === step ? 'step' : undefined} style={{ fontSize: '13px', fontWeight: i === step ? 600 : 400, color: i === step ? 'var(--gold)' : i < step ? 'var(--ink-2)' : 'var(--ink-4)' }}>
            {i < step ? '✓' : `${i + 1}.`} {label}
          </li>
        ))}
      </ol>

      <h2 ref={headingRef} tabIndex={-1} style={{ fontFamily: 'var(--serif)', fontSize: '24px', fontWeight: 400, letterSpacing: '-0.02em', margin: '0 0 6px', outline: 'none' }}>
        {['How long is your workshop?', 'Choose the courses', 'Workshop details', 'Check and publish'][step]}
      </h2>

      {step === 0 && (
        <>
          <p style={{ fontSize: '13px', color: 'var(--ink-3)', margin: '0 0 18px' }}>Each length comes with a ready program. You can change its courses next.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
            {presets.map(p => <ProgramCard key={p.id} program={p} chosen={p.id === base?.id} onChoose={() => choose(p)} />)}
          </div>
          {mine.length > 0 && (
            <>
              <h3 style={{ fontSize: '14px', fontWeight: 600, margin: '28px 0 12px' }}>Your own programs</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px' }}>
                {mine.map(p => <ProgramCard key={p.id} program={p} chosen={p.id === base?.id} onChoose={() => choose(p)} />)}
              </div>
            </>
          )}
          <p style={{ fontSize: '13px', color: 'var(--ink-3)', margin: '18px 0 0' }}>
            Need another length? <Link href="/lead-admin/programs" style={{ color: 'var(--gold)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>Design a program</Link> first, then choose it here.
          </p>
        </>
      )}

      {step === 1 && base && totals && (
        <>
          <p style={{ fontSize: '13px', color: 'var(--ink-3)', margin: '0 0 18px', lineHeight: 1.6 }}>
            Select a course to add or remove it. To move one to another {base.unit}, remove it first. Learners finish when they complete every lesson you choose here.
          </p>
          <SessionEditor unit={base.unit} sessions={sessions} onChange={s => { setSessions(s); setError('') }} fixed />
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 16px' }}>
            <span style={{ fontSize: '13px', color: 'var(--ink-2)' }}>{plural(totals.lessons, 'lesson')}, {plural(totals.labs, 'lab')}, about {totals.hours} hours</span>
            <button type="button" onClick={() => setSessions(toEditor(base))} style={{ ...secondary, padding: '8px 14px', fontSize: '12px' }}>Back to the original courses</button>
          </div>
        </>
      )}

      {step === 2 && base && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '16px' }}>
          <Field id="workshop-name" label="Name"><input {...bind('name')} type="text" required maxLength={100} placeholder="e.g. Lagos Zcash Workshop" /></Field>
          <div style={columns}>
            <Field id="workshop-start" label="Start date"><input {...bind('start')} type="date" required /></Field>
            <Field id="workshop-end" label="End date" hint={`Set from the length (${lengthOf(base)}). You can change it.`}>
              <input {...bind('end')} value={end} type="date" required aria-describedby="workshop-end-hint" />
            </Field>
            <Field id="workshop-timezone" label="Time zone">
              <select {...bind('timezone')}>{timezoneOptions(deviceZone()).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            </Field>
            <Field id="workshop-region" label="Region">
              <select {...bind('region')}>{(Object.entries(REGION_LABELS) as [Region, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            </Field>
            <Field id="workshop-language" label="Language">
              <select {...bind('language')}>{Object.entries(LANGUAGES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            </Field>
            <Field id="workshop-seats" label="Seats" hint="Leave empty for no limit.">
              <input {...bind('seats')} type="number" min={1} step={1} aria-describedby="workshop-seats-hint" />
            </Field>
          </div>
          <Field id="workshop-description" label="Description (optional)">
            <textarea {...bind('description')} rows={3} maxLength={500} style={{ ...fieldStyle, resize: 'vertical' }} placeholder="Who it is for, and where you meet" />
          </Field>
          <Field id="workshop-website" label="Website or community link (optional)"><input {...bind('website')} type="url" placeholder="https://" /></Field>
        </div>
      )}

      {step === 3 && program && totals && (
        <>
          <div style={{ padding: '18px 20px', borderRadius: '12px', border: '1px solid var(--line-2)', background: 'var(--bg-1)', margin: '16px 0' }}>
            <div style={{ fontSize: '18px', fontWeight: 600, overflowWrap: 'anywhere' }}>{form.name.trim()}</div>
            <div style={{ fontSize: '13px', color: 'var(--ink-3)', lineHeight: 1.7, marginTop: '4px' }}>
              {lengthOf(program)}, {formatDates({ start: form.start, end })} ({form.timezone.replaceAll('_', ' ')} time)<br />
              {REGION_LABELS[form.region as Region]}, {LANGUAGES[form.language]}, {form.seats ? plural(Number(form.seats), 'seat') : 'no seat limit'}<br />
              {plural(totals.lessons, 'lesson')}, {plural(totals.labs, 'lab')}, about {totals.hours} hours
            </div>
            {form.description.trim() && <p style={{ fontSize: '13px', color: 'var(--ink-2)', margin: '10px 0 0', lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{form.description.trim()}</p>}
          </div>
          <WorkshopSchedule program={program} startDate={form.start} timeZone={form.timezone} />
          <fieldset style={{ border: 'none', margin: '24px 0 0', padding: 0 }}>
            <legend style={{ fontSize: '14px', fontWeight: 600, padding: 0, marginBottom: '6px' }}>How do people join?</legend>
            {([
              ['application', 'They apply', 'You read each application and decide who joins.'],
              ['invite', 'With an invite link', 'Anyone you give the link to joins straight away. You create it after you publish.'],
            ] as const).map(([id, label, hint]) => (
              <label key={id} style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '8px 0', fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.5 }}>
                <input type="radio" name="join-method" value={id} checked={joinMethod === id} onChange={() => setJoinMethod(id)} style={{ marginTop: '3px' }} />
                <span>{label}<span style={{ display: 'block', fontSize: '12px', color: 'var(--ink-3)' }}>{hint}</span></span>
              </label>
            ))}
          </fieldset>
          <fieldset style={{ border: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexDirection: 'column' }}>
            {([
              ...(joinMethod === 'application' ? [['Take applications as soon as I publish', openNow, setOpenNow] as const] : []),
              ['Show it on the public workshops page, with my name as the host', isPublic, setIsPublic] as const,
            ]).map(([label, checked, set]) => (
              <label key={label} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: 'var(--ink-2)', minHeight: 'var(--touch-min)' }}>
                <input type="checkbox" checked={checked} onChange={e => set(e.target.checked)} /> {label}
              </label>
            ))}
          </fieldset>
        </>
      )}

      {error && <div role="alert" style={{ fontSize: '13px', color: 'var(--red)', marginTop: '18px' }}>{error}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '24px' }}>
        {step > 0 && <button type="button" onClick={() => goTo(step - 1)} disabled={saving} style={secondary}>Back</button>}
        <button type="submit" disabled={saving} style={{ ...primary, cursor: saving ? 'wait' : 'pointer' }}>
          {saving && <Spinner size={12} />}{step < 3 ? 'Continue' : saving ? 'Publishing…' : 'Publish workshop'}
        </button>
      </div>
    </form>
  )
}
