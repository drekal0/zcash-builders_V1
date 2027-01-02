'use client'

// Create or edit a cohort. New cohorts made here are hosted by the organizer who
// creates them. The database checks the "manage_cohort" permission again.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { DEFAULT_PROGRAM_ID, offeredTo } from '@/lib/curriculum/programs'
import { newCohortId } from '@/lib/workshops'
import { type Notify, Spinner, clearFocus, fieldStyle, goldFocus, monoLabel, panelStyle } from './shared'

export type CohortRow = {
  id: string
  name: string
  kind?: string | null
  region?: string | null
  description?: string | null
  start_date?: string | null
  end_date?: string | null
  max_students?: number | null
  program_id?: string | null
  progress_window_days?: number | null
  status: string
  is_public?: boolean | null
  lab_review_mode: 'manual' | 'auto'
}

const STATUSES = [
  { id: 'upcoming',  label: 'Upcoming',  hint: 'Not taking applications yet.' },
  { id: 'open',      label: 'Open',      hint: 'Taking applications.' },
  { id: 'active',    label: 'Active',    hint: 'Running, with applications closed.' },
  { id: 'completed', label: 'Completed', hint: 'Over. Nobody can apply or be accepted.' },
]

const text = (value: string | number | null | undefined) => (value == null ? '' : String(value))

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} style={{ ...monoLabel, display: 'block', marginBottom: '6px' }}>{label}</label>
      {children}
      {hint && <div id={`${id}-hint`} style={{ fontSize: '12px', color: 'var(--ink-4)', marginTop: '5px', lineHeight: 1.5 }}>{hint}</div>}
    </div>
  )
}

type Props = {
  cohort: CohortRow | null // null creates a new one
  organizerId: string | null
  programs: { id: string; name: string }[]
  notify: Notify
  onSaved: () => void
  onCancel: () => void
}

export default function CohortForm({ cohort, organizerId, programs, notify, onSaved, onCancel }: Props) {
  const [form, setForm] = useState({
    name: text(cohort?.name),
    description: text(cohort?.description),
    start: text(cohort?.start_date),
    end: text(cohort?.end_date),
    seats: text(cohort ? cohort.max_students : 30),
    program: cohort?.program_id ?? DEFAULT_PROGRAM_ID,
    period: text(cohort ? cohort.progress_window_days : 14),
    status: cohort?.status ?? 'upcoming',
    isPublic: cohort ? !!cohort.is_public : true,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // A workshop's access follows its dates, not a progress period.
  const workshop = cohort?.kind === 'regional'
  const periodChanged = !!cohort && form.period !== text(cohort.progress_window_days)

  function set(field: keyof typeof form, value: string | boolean) {
    setForm(prev => ({ ...prev, [field]: value }))
    setError('')
  }
  const bind = (field: Exclude<keyof typeof form, 'isPublic'>) => ({
    id: `cohort-${field}`,
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(field, e.target.value),
    onFocus: goldFocus,
    onBlur: clearFocus,
    style: fieldStyle,
  })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    if (form.name.trim().length < 3) return setError('Give the cohort a name of at least 3 characters.')
    if (form.start && form.end && form.end < form.start) return setError('The end date is before the start date.')
    const client = createClient()
    if (!client) return setError('Service not available. Please try again later.')

    const values = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      start_date: form.start || null,
      end_date: form.end || null,
      max_students: form.seats ? Number(form.seats) : null,
      program_id: form.program,
      progress_window_days: form.period ? Number(form.period) : null,
      status: form.status,
      is_public: form.isPublic,
    }
    setSaving(true)
    const { data, error: failed } = cohort
      ? await client.from('cohorts').update(values).eq('id', cohort.id).select('id')
      : await client.from('cohorts').insert({ ...values, id: newCohortId(values.name), kind: 'organizer', organizer_id: organizerId }).select('id')
    setSaving(false)
    // Without the permission an update changes nothing and reports no error.
    if (failed || !data?.length) {
      return setError(failed && failed.code !== '42501' ? failed.message : 'You need the “Manage cohort” permission to do this.')
    }
    notify(cohort ? `${values.name} saved` : `${values.name} created`)
    onSaved()
  }

  return (
    <form onSubmit={save} style={{ ...panelStyle, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <h2 style={{ fontFamily: 'var(--serif)', fontSize: '20px', fontWeight: 400, margin: 0 }}>
        {cohort ? `Edit ${cohort.name}` : 'New organizer-hosted cohort'}
      </h2>

      <Field id="cohort-name" label="Name">
        <input {...bind('name')} type="text" required maxLength={100} />
      </Field>
      <Field id="cohort-description" label="Description (optional)">
        <textarea {...bind('description')} rows={2} maxLength={500} style={{ ...fieldStyle, resize: 'vertical' }} />
      </Field>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px' }}>
        <Field id="cohort-start" label="Start date"><input {...bind('start')} type="date" /></Field>
        <Field id="cohort-end" label="End date" hint={workshop ? 'Learners have access until the end of this day.' : 'After this day, nobody can apply or be accepted.'}>
          <input {...bind('end')} type="date" aria-describedby="cohort-end-hint" />
        </Field>
        <Field id="cohort-seats" label="Seats" hint="Leave empty for no limit.">
          <input {...bind('seats')} type="number" min={1} step={1} aria-describedby="cohort-seats-hint" />
        </Field>
        {!workshop && <Field
          id="cohort-period"
          label="Days to finish a lesson"
          hint={periodChanged
            ? (form.period ? 'Learners who still have access get a full new period from today.' : 'Access will no longer end, also for learners whose access has ended.')
            : cohort ? 'Leave empty if access should not end.' : 'A learner who finishes no new lesson in this time loses access.'}
        >
          <input {...bind('period')} type="number" min={1} max={365} step={1} required={!cohort} aria-describedby="cohort-period-hint" />
        </Field>}
        <Field id="cohort-program" label="Program">
          <select {...bind('program')}>
            {/* The program it runs now always stays in the list. */}
            {programs.filter(p => p.id === form.program || offeredTo(p.id, cohort?.kind)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            {!programs.some(p => p.id === form.program) && <option value={form.program}>{form.program}</option>}
          </select>
        </Field>
        <Field id="cohort-status" label="Status" hint={STATUSES.find(s => s.id === form.status)?.hint}>
          <select {...bind('status')} aria-describedby="cohort-status-hint">
            {STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: 'var(--ink-2)', minHeight: 'var(--touch-min)' }}>
        <input type="checkbox" checked={form.isPublic} onChange={e => set('isPublic', e.target.checked)} />
        {workshop ? 'Show on the public workshops page' : 'Show on the application form while it is open'}
      </label>

      {error && <div role="alert" style={{ fontSize: '13px', color: 'var(--red)' }}>{error}</div>}

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 18px', background: 'var(--gold)', color: '#000', fontWeight: 700, fontSize: '13px', border: 'none', borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: saving ? 'wait' : 'pointer' }}>
          {saving && <Spinner size={12} />}{cohort ? 'Save changes' : 'Create cohort'}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} style={{ padding: '10px 18px', background: 'transparent', color: 'var(--ink-2)', fontSize: '13px', border: '1px solid var(--line-2)', borderRadius: '8px', minHeight: 'var(--touch-min)', cursor: 'pointer' }}>
          Cancel
        </button>
      </div>
    </form>
  )
}
