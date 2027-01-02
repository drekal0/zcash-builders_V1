'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Profile, Application, Cohort, Region } from '@/types'
import { REGION_LABELS } from '@/types'
import ApplicantHistory from '@/components/admin/ApplicantHistory'
import Sidebar from '@/components/nav/Sidebar'
import InviteLinks from '@/components/workshops/InviteLinks'
import WorkshopKit from '@/components/workshops/WorkshopKit'
import WorkshopSchedule from '@/components/workshops/WorkshopSchedule'
import { cohortHasEnded } from '@/lib/cohorts'
import { keptProgram } from '@/lib/curriculum/programs'
import { LANGUAGES, formatDates, timezoneOptions } from '@/lib/workshops'

// ─── tabs ────────────────────────────────────────────────────────────────────
type Tab = 'overview' | 'invites' | 'applications' | 'students' | 'kit' | 'settings'

// ─── helpers ─────────────────────────────────────────────────────────────────
const STATUS_COLORS: Record<string, string> = {
  pending:      'bg-[var(--gold-faint)] text-[var(--gold)] border-[var(--gold-dim)]',
  accepted:     'bg-[var(--success-glow)]  text-[var(--success)]  border-[var(--success)]',
  waitlisted:   'bg-[var(--blue-faint)]   text-[var(--blue)]   border-[var(--blue-dim)]',
  rejected:     'bg-[var(--red-faint)]    text-[var(--red)]    border-[var(--red-dim)]',
  upcoming:     'bg-[var(--bg-4)]      text-[var(--ink-2)]',
  active:       'bg-[var(--success-glow)]     text-[var(--success)]',
  open:         'bg-[var(--blue-faint)]      text-[var(--blue)]',
  completed:    'bg-[var(--bg-3)]      text-[var(--ink-2)]',
}

const STATUS_LABELS: Record<string, string> = { upcoming: 'Upcoming', open: 'Open', active: 'Active', completed: 'Ended' }

function Badge({ label, cls }: { label: string; cls: string }) {
  return (
    <span className={`px-2 py-0.5 rounded text-xs font-medium border ${cls}`}>
      {label}
    </span>
  )
}

// ─── component ───────────────────────────────────────────────────────────────
export default function LeadAdminPage() {
  const client = createClient()

  const [me, setMe]                   = useState<Profile | null>(null)
  const [cohorts, setCohorts]         = useState<Cohort[]>([])
  const [cohort, setCohort]           = useState<Cohort | null>(null)
  const latestLoad                    = useRef(0)
  const [applications, setApplications] = useState<Application[]>([])
  const [students, setStudents]       = useState<Profile[]>([])
  const [tab, setTab]                 = useState<Tab>('overview')
  const [loading, setLoading]         = useState(client !== null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [toast, setToast]             = useState<{ ok: boolean; msg: string } | null>(null)

  // settings form
  const [settings, setSettings] = useState({
    name: '', description: '', website: '',
    language: 'en', timezone: 'UTC',
    start_date: '', end_date: '',
    max_students: null as number | null, status: 'upcoming', is_public: true, join_method: 'application',
  })
  const [settingsSaving, setSettingsSaving] = useState(false)

  // application detail
  const [selectedApp, setSelectedApp] = useState<Application | null>(null)
  const [adminNotes, setAdminNotes]   = useState('')

  // ── fetch ──────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async (userId: string | undefined, cohortId?: string) => {
    if (!client) return
    // Only the last workshop someone chose may fill the page.
    const load = ++latestLoad.current
    if (!userId) { setLoading(false); return }

    const { data: profile } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (!profile || profile.role !== 'region_lead') {
      setLoading(false)
      return
    }
    setMe(profile)

    // Every workshop this lead runs, newest first. Opens the one asked for, or
    // the newest that has not ended.
    const { data: mine } = await client
      .from('cohorts')
      .select('*')
      .eq('region_lead_id', userId)
      .order('created_at', { ascending: false })
    if (load !== latestLoad.current) return
    const list = (mine ?? []) as Cohort[]
    setCohorts(list)
    const cohortData = list.find(c => c.id === cohortId) ?? list.find(c => !cohortHasEnded(c)) ?? list[0]

    if (cohortData) {
      setCohort(cohortData)
      setSettings({
        name:         cohortData.name         ?? '',
        description:  cohortData.description  ?? '',
        website:      cohortData.website       ?? '',
        language:     cohortData.language      ?? 'en',
        timezone:     cohortData.timezone      ?? 'UTC',
        start_date:   cohortData.start_date    ?? '',
        end_date:     cohortData.end_date      ?? '',
        max_students: cohortData.max_students ?? null,
        status:       cohortData.status        ?? 'upcoming',
        is_public:    cohortData.is_public     ?? true,
        join_method:  cohortData.join_method   ?? 'application',
      })

      // applications for this cohort (pending + recent)
      const { data: apps } = await client
        .from('applications')
        .select('*')
        .or(`cohort_id.eq.${cohortData.id},and(cohort_id.is.null,status.eq.pending)`)
        .order('created_at', { ascending: false })
      if (load !== latestLoad.current) return
      setApplications(apps ?? [])

      // enrolled students
      const { data: enrolled } = await client
        .from('enrollments')
        .select('enrolled_at, profiles(*)')
        .eq('cohort_id', cohortData.id)
        .neq('status', 'expired')
        .order('enrolled_at', { ascending: false })
        .overrideTypes<{ enrolled_at: string; profiles: Profile | null }[], { merge: false }>()
      if (load !== latestLoad.current) return
      // Show when they joined this cohort, whichever cohort they are viewing now.
      setStudents((enrolled ?? []).flatMap(e => e.profiles ? [{ ...e.profiles, enrolled_at: e.enrolled_at }] : []))
    }

    setLoading(false)
  }, [client])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    client?.auth.getUser().then(({ data: { user } }) => fetchData(user?.id, params.get('cohort') ?? undefined)
      .then(() => { if (params.get('tab') === 'invites') setTab('invites') }))
  }, [client, fetchData])

  async function refreshData() {
    if (!client) return
    setLoading(true)
    const { data: { user } } = await client.auth.getUser()
    await fetchData(user?.id, cohort?.id)
  }

  async function openCohort(id: string) {
    if (!me || id === cohort?.id) return
    setSelectedApp(null)
    setTab('overview')
    window.history.replaceState(null, '', `/lead-admin?cohort=${encodeURIComponent(id)}`)
    setLoading(true)
    await fetchData(me.id, id)
  }

  // ── accept & enroll ────────────────────────────────────────────────────────
  async function acceptApp(app: Application) {
    if (!cohort || !client) return
    setActionLoading(app.id)
    const { data, error } = await client.rpc('accept_and_enroll', {
      p_application_id: app.id,
      p_cohort_id: cohort.id,
      p_admin_notes: adminNotes || null,
    })
    setActionLoading(null)
    if (error || !data?.ok) {
      showToast(false, error?.message ?? data?.message ?? 'Failed')
    } else {
      showToast(true, data.message)
      setSelectedApp(null)
      setAdminNotes('')
      await refreshData()
    }
  }

  // ── reject ─────────────────────────────────────────────────────────────────
  async function rejectApp(app: Application) {
    if (!client) return
    setActionLoading(app.id)
    await client
      .from('applications')
      .update({ status: 'rejected', reviewed_by: me!.id, reviewed_at: new Date().toISOString() })
      .eq('id', app.id)
    setActionLoading(null)
    showToast(true, 'Application rejected')
    setSelectedApp(null)
    await refreshData()
  }

  // ── save cohort settings ───────────────────────────────────────────────────
  async function saveSettings(e: React.FormEvent) {
    e.preventDefault()
    if (!cohort || !client) return
    if (settings.start_date && settings.end_date && settings.end_date < settings.start_date) return showToast(false, 'The end date is before the start date.')
    setSettingsSaving(true)
    const { data, error } = await client.rpc('update_regional_cohort', {
      p_cohort_id:    cohort.id,
      p_name:         settings.name         || null,
      p_language:     settings.language      || null,
      p_timezone:     settings.timezone      || null,
      p_description:  settings.description  || null,
      p_website:      settings.website       || null,
      p_start_date:   settings.start_date    || null,
      p_end_date:     settings.end_date      || null,
      p_max_students: settings.max_students  ?? 0, // 0 removes the limit
      p_status:       settings.status        || null,
      p_is_public:    settings.is_public,
      // Only when it changes, so the rest still saves if the database is one release behind.
      ...(settings.join_method !== (cohort.join_method ?? 'application') && { p_join_method: settings.join_method }),
    })
    setSettingsSaving(false)
    if (error || !data?.ok) {
      showToast(false, error?.message ?? data?.message ?? 'Failed to save')
    } else {
      showToast(true, 'Cohort settings saved')
      await refreshData()
    }
  }

  function showToast(ok: boolean, msg: string) {
    setToast({ ok, msg })
    setTimeout(() => setToast(null), 4000)
  }

  // ─── guards ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[var(--gold)] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!me || me.role !== 'region_lead') {
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center text-[var(--ink)]">
        <div className="text-center">
          <div className="text-4xl mb-4">🚫</div>
          <p className="text-[var(--ink-3)]">Region lead access only.</p>
        </div>
      </div>
    )
  }

  const program = keptProgram(cohort)
  const pendingApps = applications.filter(a => a.status === 'pending')
  const usesInvites = cohort?.join_method === 'invite'
  const tabs: Tab[] = ['overview', ...(usesInvites ? ['invites' as const] : []), ...(!usesInvites || applications.length ? ['applications' as const] : []), 'students', 'kit', 'settings']

  // ─── UI ────────────────────────────────────────────────────────────────────
  return (
    <>
      <Sidebar
        role={me.role}
        userName={me.name || 'Organizer'}
        userInitial={(me.name || 'ZB').split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)}
        cohort={me.cohort_id || ''}
      />
      {/* toast */}
      {toast && (
        <div className={`fixed top-4 right-4 z-[200] px-4 py-3 rounded-lg shadow-lg text-sm font-medium ${
          toast.ok ? 'bg-[var(--success-glow)] text-[var(--success)]' : 'bg-[var(--red-faint)] text-[var(--red)]'
        }`}>
          {toast.ok ? '✅' : '❌'} {toast.msg}
        </div>
      )}

      <div className="page-with-nav">
      <main className="page-content">
      <header className="mb-8 max-[1025px]:pt-10">
        <div className="text-label mb-1.5" style={{ color: 'var(--gold)' }}>Organizer</div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-h2">Manage my Cohort</h1>
          {cohort && <Link href="/lead-admin/new" className="btn btn-primary">New workshop</Link>}
        </div>
        {cohort && (
          <p className="text-sm text-[var(--ink-3)] mt-2">
            {cohort.name} · {REGION_LABELS[cohort.region as Region] ?? cohort.region}
          </p>
        )}
      </header>

      {/* no cohort yet */}
      {!cohort ? (
        <div className="max-w-lg bg-[var(--bg-3)] rounded-xl p-6 border border-[var(--line-2)]">
          <h2 className="font-semibold text-lg mb-2">You have no workshop yet</h2>
          <p className="text-sm text-[var(--ink-3)] mb-5">
            Choose a length, pick the courses, set the dates and publish. Applications and students then appear here.
          </p>
          <Link href="/lead-admin/new" className="btn btn-primary">Create your first workshop</Link>
        </div>
      ) : (
        <div>
          {/* every workshop this lead runs */}
          {cohorts.length > 1 && (
            <section aria-label="Your workshops" className="mb-8">
              <h2 className="text-sm font-semibold mb-3">Your workshops</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {cohorts.map(c => (
                  <button
                    key={c.id}
                    onClick={() => openCohort(c.id)}
                    aria-pressed={c.id === cohort.id}
                    className={`text-left rounded-xl p-4 border transition-colors ${c.id === cohort.id ? 'border-[var(--gold)] bg-[var(--gold-faint)]' : 'border-[var(--line-2)] hover:border-[var(--line-3)]'}`}
                  >
                    <span className="block text-sm font-medium break-words">{c.name}</span>
                    <span className="block text-xs text-[var(--ink-3)] mt-1">
                      {c.start_date ? formatDates({ start: c.start_date, end: c.end_date || c.start_date }) : 'No dates yet'} · {cohortHasEnded(c) ? 'Ended' : STATUS_LABELS[c.status]}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* stats strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            {[
              { label: 'Enrolled', value: students.length, color: 'text-[var(--gold)]' },
              { label: 'Pending', value: pendingApps.length, color: 'text-[var(--gold)]' },
              { label: 'Capacity', value: cohort.max_students == null ? 'Unlimited' : cohort.max_students, color: 'text-[var(--blue)]' },
              { label: 'Spots Left', value: cohort.max_students == null ? 'Unlimited' : Math.max(0, cohort.max_students - students.length), color: 'text-[var(--success)]' },
            ].map(s => (
              <div key={s.label} className="bg-[var(--bg-3)] rounded-xl p-4 border border-[var(--line-2)]">
                <div className={`text-2xl sm:text-3xl font-bold ${s.color}`}>{s.value}</div>
                <div className="text-xs text-[var(--ink-3)] mt-1">{s.label}</div>
              </div>
            ))}
          </div>

          {/* tabs */}
          <div className="flex gap-1 mb-6 border-b border-[var(--line-2)] overflow-x-auto [scrollbar-width:none]">
            {tabs.map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`min-h-[44px] shrink-0 px-2.5 sm:px-4 py-2 text-sm font-medium capitalize transition-colors ${
                  tab === t
                    ? 'text-[var(--gold)] border-b-2 border-[var(--gold)]'
                    : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                }`}
              >
                {t}
                {t === 'applications' && pendingApps.length > 0 && (
                  <span className="ml-1.5 bg-[var(--gold)] text-[var(--bg)] text-xs rounded-full px-1.5 py-0.5 font-bold">
                    {pendingApps.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* ── overview ── */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="bg-[var(--bg-3)] rounded-xl p-6 border border-[var(--line-2)]">
                <h2 className="font-semibold text-lg mb-3">{cohort.name}</h2>
                {cohort.description && <p className="text-[var(--ink-3)] text-sm mb-4">{cohort.description}</p>}
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                  <Info label="Region" value={REGION_LABELS[cohort.region as Region] ?? cohort.region ?? '—'} />
                  <Info label="Language" value={LANGUAGES[cohort.language ?? 'en'] ?? cohort.language} />
                  <Info label="Timezone" value={cohort.timezone ?? 'UTC'} />
                  <Info label="Start" value={cohort.start_date ?? '—'} />
                  <Info label="End" value={cohort.end_date ?? '—'} />
                  <Info label="Status" value={
                    <Badge label={cohort.status} cls={STATUS_COLORS[cohort.status] ?? ''} />
                  } />
                </div>
                <p className="mt-4 text-sm text-[var(--ink-3)]">
                  {usesInvites ? 'People join with an invite link.' : 'People apply, and you decide who joins.'}{' '}
                  {cohort.is_public
                    ? <Link href={`/workshops/${encodeURIComponent(cohort.id)}`} className="text-[var(--gold)] hover:underline">See its public page</Link>
                    : 'It is not on the public workshops page.'}
                </p>
                {cohort.website && (
                  <a href={cohort.website} target="_blank" rel="noopener noreferrer"
                    className="mt-4 inline-block text-sm text-[var(--gold)] hover:underline">
                    {cohort.website} ↗
                  </a>
                )}
              </div>

              {program && (
                <section aria-label="Schedule">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                    <h2 className="font-semibold text-lg">Schedule</h2>
                    <span className="text-xs text-[var(--ink-3)]">
                      {program.name}{cohort.start_date ? ` · ${(cohort.timezone ?? 'UTC').replaceAll('_', ' ')} time` : ' · Set a start date in Settings to see the dates'}
                    </span>
                  </div>
                  <WorkshopSchedule program={program} startDate={cohort.start_date} timeZone={cohort.timezone} />
                </section>
              )}

              {/* recent activity */}
              {pendingApps.length > 0 && (
                <div className="bg-[var(--gold-faint)] border border-[var(--gold-dim)]/40 rounded-xl p-5">
                  <h3 className="font-medium text-[var(--gold)] mb-3">
                    {pendingApps.length} application{pendingApps.length > 1 ? 's' : ''} waiting for review
                  </h3>
                  <button
                    onClick={() => setTab('applications')}
                    className="text-sm text-[var(--gold)] hover:underline"
                  >
                    Review applications →
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'invites' && usesInvites && <InviteLinks key={cohort.id} cohortId={cohort.id} ended={cohortHasEnded(cohort)} />}

          {tab === 'kit' && <WorkshopKit key={cohort.id} endDate={cohort.end_date} />}

          {/* ── applications ── */}
          {tab === 'applications' && (
            <div className="space-y-4">
              {applications.length === 0 ? (
                <p className="text-[var(--ink-4)] text-sm">No applications yet.</p>
              ) : (
                applications.map(app => (
                  <div
                    key={app.id}
                    className="bg-[var(--bg-3)] rounded-xl p-5 border border-[var(--line-2)] hover:border-[var(--line-3)] transition-colors cursor-pointer"
                    onClick={() => { setSelectedApp(app); setAdminNotes(app.admin_notes ?? '') }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-medium">{app.name}</div>
                        <div className="text-sm text-[var(--ink-3)]">{app.email} · {app.country}</div>
                        {app.github && (
                          <a
                            href={`https://github.com/${app.github}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-[var(--gold)] hover:underline mt-0.5 block"
                            onClick={e => e.stopPropagation()}
                          >
                            github.com/{app.github}
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge label={app.status} cls={STATUS_COLORS[app.status] ?? ''} />
                        <span className="text-xs text-[var(--ink-4)]">
                          {new Date(app.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    {app.background && (
                      <div className="mt-2 text-xs text-[var(--ink-4)]">Background: {app.background}</div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* ── students ── */}
          {tab === 'students' && (
            <div className="space-y-3">
              {students.length === 0 ? (
                <p className="text-[var(--ink-4)] text-sm">No students enrolled yet.</p>
              ) : (
                students.map(s => (
                  <div key={s.id} className="bg-[var(--bg-3)] rounded-xl p-4 border border-[var(--line-2)] flex items-center gap-4">
                    <div className="w-9 h-9 rounded-full bg-[var(--gold-faint)] flex items-center justify-center text-[var(--gold)] font-bold text-sm shrink-0">
                      {(s.name ?? '?')[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">{s.name}</div>
                      <div className="text-xs text-[var(--ink-3)]">{s.country ?? '—'}</div>
                    </div>
                    <div className="text-right text-xs text-[var(--ink-4)]">
                      <div className="text-[var(--gold)] font-medium">{s.xp ?? 0} XP</div>
                      {s.enrolled_at && (
                        <div>Enrolled {new Date(s.enrolled_at).toLocaleDateString()}</div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* ── settings ── */}
          {tab === 'settings' && (
            <form onSubmit={saveSettings} className="max-w-2xl space-y-5">
              <h2 className="font-semibold text-lg">Cohort Settings</h2>
              <p className="text-sm text-[var(--ink-3)]">
                Customize how your regional cohort appears and operates.
              </p>

              <Field label="Cohort Name">
                <input
                  value={settings.name}
                  onChange={e => setSettings(s => ({ ...s, name: e.target.value }))}
                  className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)]"
                  placeholder="e.g. East Africa Cohort 01"
                />
              </Field>

              <Field label="Description">
                <textarea
                  value={settings.description}
                  onChange={e => setSettings(s => ({ ...s, description: e.target.value }))}
                  rows={3}
                  className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)] resize-none"
                  placeholder="What is this cohort about?"
                />
              </Field>

              <Field label="Website / Community Link">
                <input
                  type="url"
                  value={settings.website}
                  onChange={e => setSettings(s => ({ ...s, website: e.target.value }))}
                  className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)]"
                  placeholder="https://..."
                />
              </Field>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Language">
                  <select
                    value={settings.language}
                    onChange={e => setSettings(s => ({ ...s, language: e.target.value }))}
                    className="w-full bg-[var(--bg-4)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  >
                    {Object.entries(LANGUAGES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </Field>

                <Field label="Timezone">
                  <select
                    value={settings.timezone}
                    onChange={e => setSettings(s => ({ ...s, timezone: e.target.value }))}
                    className="w-full bg-[var(--bg-4)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  >
                    {timezoneOptions(settings.timezone).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Start Date">
                  <input
                    type="date"
                    value={settings.start_date}
                    onChange={e => setSettings(s => ({ ...s, start_date: e.target.value }))}
                    className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </Field>
                <Field label="End Date">
                  <input
                    type="date"
                    value={settings.end_date}
                    onChange={e => setSettings(s => ({ ...s, end_date: e.target.value }))}
                    className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  />
                  <p className="text-xs text-[var(--ink-3)] mt-1">Learners have access until the end of this day.</p>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Max Students">
                  <input
                    type="number"
                    min={1}
                    max={200}
                    placeholder="Leave blank for unlimited"
                    value={settings.max_students ?? ''}
                    onChange={e => setSettings(s => ({ ...s, max_students: e.target.value === '' ? null : (parseInt(e.target.value) || null) }))}
                    className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </Field>

                <Field label="Status">
                  <select
                    value={settings.status}
                    onChange={e => setSettings(s => ({ ...s, status: e.target.value }))}
                    className="w-full bg-[var(--bg-4)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="open">Open (accepting apps)</option>
                    <option value="active">Active</option>
                    <option value="completed">Completed</option>
                  </select>
                </Field>
              </div>

              <div>
                <label htmlFor="join_method" className="block text-xs text-[var(--ink-3)] mb-1">How people join</label>
                <select
                  id="join_method"
                  value={settings.join_method}
                  onChange={e => setSettings(s => ({ ...s, join_method: e.target.value }))}
                  className="w-full bg-[var(--bg-4)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                >
                  <option value="application">They apply</option>
                  <option value="invite">With an invite link</option>
                </select>
                {usesInvites && settings.join_method === 'application' && (
                  <p className="text-xs text-[var(--ink-3)] mt-1">Your invite links stop working when you save this.</p>
                )}
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="is_public"
                  checked={settings.is_public}
                  onChange={e => setSettings(s => ({ ...s, is_public: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--gold)]"
                />
                <label htmlFor="is_public" className="text-sm text-[var(--ink-2)]">
                  Show it on the public workshops page, with my name as the host
                </label>
              </div>

              <button
                type="submit"
                disabled={settingsSaving}
                className="px-6 py-2 bg-[var(--gold)] text-[var(--bg)] text-sm font-semibold rounded-lg hover:bg-[var(--gold-soft)] disabled:opacity-50 transition-colors"
              >
                {settingsSaving ? 'Saving…' : 'Save Settings'}
              </button>
            </form>
          )}
        </div>
      )}

      </main>
      </div>

      {/* ── application detail modal ── */}
      {selectedApp && (
        <div
          className="fixed inset-0 z-[200] bg-[var(--overlay)] flex items-center justify-center p-4"
          onClick={e => { if (e.target === e.currentTarget) setSelectedApp(null) }}
        >
          <div className="bg-[var(--bg-2)] border border-[var(--line-2)] rounded-2xl w-full max-w-lg shadow-2xl overflow-y-auto max-h-[90vh]">
            <div className="p-6">
              <div className="flex items-start justify-between mb-5">
                <div>
                  <h3 className="font-semibold text-lg">{selectedApp.name}</h3>
                  <div className="text-sm text-[var(--ink-3)]">{selectedApp.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge label={selectedApp.status} cls={STATUS_COLORS[selectedApp.status] ?? ''} />
                  <button onClick={() => setSelectedApp(null)} className="text-[var(--ink-4)] hover:text-[var(--ink)] text-xl leading-none">×</button>
                </div>
              </div>

              <div className="space-y-3 text-sm mb-5">
                <Row label="Country" value={selectedApp.country} />
                {selectedApp.github && (
                  <Row label="GitHub" value={
                    <a href={`https://github.com/${selectedApp.github}`} target="_blank" rel="noopener noreferrer"
                      className="text-[var(--gold)] hover:underline">
                      {selectedApp.github}
                    </a>
                  } />
                )}
                {selectedApp.background && <Row label="Background" value={selectedApp.background} />}
                {selectedApp.motivation && (
                  <div className="bg-[var(--bg-3)] rounded-lg p-3 text-[var(--ink-2)]">
                    <div className="text-xs text-[var(--ink-4)] mb-1">Motivation</div>
                    {selectedApp.motivation}
                  </div>
                )}
              </div>

              <div className="mb-5"><ApplicantHistory key={selectedApp.id} applicationId={selectedApp.id} /></div>

              {/* admin notes */}
              <div className="mb-5">
                <label className="block text-xs text-[var(--ink-3)] mb-1">Notes (optional)</label>
                <textarea
                  value={adminNotes}
                  onChange={e => setAdminNotes(e.target.value)}
                  rows={2}
                  className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)] resize-none"
                  placeholder="Internal notes…"
                />
              </div>

              {(selectedApp.status === 'pending' || selectedApp.status === 'waitlisted') && (
                <div className="flex gap-3">
                  <button
                    onClick={() => acceptApp(selectedApp)}
                    disabled={actionLoading === selectedApp.id}
                    className="flex-1 py-2 bg-[var(--gold)] text-[var(--bg)] text-sm font-semibold rounded-lg hover:bg-[var(--gold-soft)] disabled:opacity-50 transition-colors"
                  >
                    {actionLoading === selectedApp.id ? 'Processing…' : `✓ Accept & Enroll into ${cohort?.name}`}
                  </button>
                  <button
                    onClick={() => rejectApp(selectedApp)}
                    disabled={actionLoading === selectedApp.id}
                    className="px-4 py-2 bg-[var(--red-faint)] text-[var(--red)] text-sm font-medium rounded-lg hover:bg-[var(--red-dim)] disabled:opacity-50 transition-colors border border-[var(--red-dim)]"
                  >
                    Reject
                  </button>
                </div>
              )}

              {selectedApp.status !== 'pending' && selectedApp.status !== 'waitlisted' && (
                <div className="text-sm text-[var(--ink-4)] text-center">
                  This application has already been {selectedApp.status}.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ─── tiny layout helpers ──────────────────────────────────────────────────────
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs text-[var(--ink-3)] mb-1">{label}</label>
      {children}
    </div>
  )
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-[var(--ink-4)] mb-0.5">{label}</div>
      <div className="text-sm text-[var(--ink)]">{value}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="text-[var(--ink-4)] w-24 shrink-0">{label}</span>
      <span className="text-[var(--ink)]">{value}</span>
    </div>
  )
}
