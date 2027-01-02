'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Profile, Application, Cohort, Region } from '@/types'
import { REGION_LABELS } from '@/types'
import ApplicantHistory from '@/components/admin/ApplicantHistory'

// ─── tabs ────────────────────────────────────────────────────────────────────
type Tab = 'overview' | 'applications' | 'students' | 'settings'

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
  const [cohort, setCohort]           = useState<Cohort | null>(null)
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
    max_students: null as number | null, status: 'upcoming', is_public: true,
  })
  const [settingsSaving, setSettingsSaving] = useState(false)

  // application detail
  const [selectedApp, setSelectedApp] = useState<Application | null>(null)
  const [adminNotes, setAdminNotes]   = useState('')

  // ── fetch ──────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async (userId: string | undefined) => {
    if (!client) return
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

    // fetch the cohort this lead owns
    const { data: cohortData } = await client
      .from('cohorts')
      .select('*')
      .eq('region_lead_id', userId)
      .single()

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
      })

      // applications for this cohort (pending + recent)
      const { data: apps } = await client
        .from('applications')
        .select('*')
        .or(`cohort_id.eq.${cohortData.id},and(cohort_id.is.null,status.eq.pending)`)
        .order('created_at', { ascending: false })
      setApplications(apps ?? [])

      // enrolled students
      const { data: enrolled } = await client
        .from('enrollments')
        .select('enrolled_at, profiles(*)')
        .eq('cohort_id', cohortData.id)
        .neq('status', 'expired')
        .order('enrolled_at', { ascending: false })
        .overrideTypes<{ enrolled_at: string; profiles: Profile | null }[], { merge: false }>()
      // Show when they joined this cohort, whichever cohort they are viewing now.
      setStudents((enrolled ?? []).flatMap(e => e.profiles ? [{ ...e.profiles, enrolled_at: e.enrolled_at }] : []))
    }

    setLoading(false)
  }, [client])

  useEffect(() => {
    client?.auth.getUser().then(({ data: { user } }) => fetchData(user?.id))
  }, [client, fetchData])

  async function refreshData() {
    if (!client) return
    setLoading(true)
    const { data: { user } } = await client.auth.getUser()
    await fetchData(user?.id)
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
      p_max_students: settings.max_students  || null,
      p_status:       settings.status        || null,
      p_is_public:    settings.is_public,
    })
    setSettingsSaving(false)
    if (error || !data?.ok) {
      showToast(false, error?.message ?? 'Failed to save')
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

  const pendingApps = applications.filter(a => a.status === 'pending')

  // ─── UI ────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* toast */}
      {toast && (
        <div className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-lg shadow-lg text-sm font-medium ${
          toast.ok ? 'bg-[var(--success-glow)] text-[var(--success)]' : 'bg-[var(--red-faint)] text-[var(--red)]'
        }`}>
          {toast.ok ? '✅' : '❌'} {toast.msg}
        </div>
      )}

      {/* header */}
      <header className="border-b border-[var(--line-2)] px-6 py-4 flex items-center gap-4">
        <div className="w-8 h-8 rounded-full bg-[var(--gold)] flex items-center justify-center text-[var(--bg)] font-bold text-sm">
          Z
        </div>
        <div>
          <h1 className="font-semibold text-[var(--ink)]">Region Lead Dashboard</h1>
          {cohort && (
            <p className="text-xs text-[var(--ink-3)]">
              {cohort.name} · {REGION_LABELS[cohort.region as Region] ?? cohort.region}
            </p>
          )}
        </div>
        <div className="ml-auto flex items-center gap-4 text-sm text-[var(--ink-4)]">
          {cohort && (
            <Link href="/review" className="inline-flex items-center min-h-[44px] whitespace-nowrap hover:underline" style={{ color: 'var(--gold)' }}>
              Review labs
            </Link>
          )}
          {me.name}
        </div>
      </header>

      {/* no cohort yet */}
      {!cohort ? (
        <NoCohortSetup client={client} onCreated={refreshData} />
      ) : (
        <div className="max-w-6xl mx-auto px-4 py-8">
          {/* stats strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            {[
              { label: 'Enrolled', value: students.length, color: 'text-[var(--gold)]' },
              { label: 'Pending', value: pendingApps.length, color: 'text-[var(--gold)]' },
              { label: 'Capacity', value: cohort.max_students == null ? 'Unlimited' : cohort.max_students, color: 'text-[var(--blue)]' },
              { label: 'Spots Left', value: cohort.max_students == null ? 'Unlimited' : Math.max(0, cohort.max_students - students.length), color: 'text-[var(--success)]' },
            ].map(s => (
              <div key={s.label} className="bg-[var(--bg-3)] rounded-xl p-4 border border-[var(--line-2)]">
                <div className={`text-3xl font-bold ${s.color}`}>{s.value}</div>
                <div className="text-xs text-[var(--ink-3)] mt-1">{s.label}</div>
              </div>
            ))}
          </div>

          {/* tabs */}
          <div className="flex gap-1 mb-6 border-b border-[var(--line-2)]">
            {(['overview', 'applications', 'students', 'settings'] as Tab[]).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-4 py-2 text-sm font-medium capitalize transition-colors ${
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
                  <Info label="Language" value={cohort.language ?? 'en'} />
                  <Info label="Timezone" value={cohort.timezone ?? 'UTC'} />
                  <Info label="Start" value={cohort.start_date ?? '—'} />
                  <Info label="End" value={cohort.end_date ?? '—'} />
                  <Info label="Status" value={
                    <Badge label={cohort.status} cls={STATUS_COLORS[cohort.status] ?? ''} />
                  } />
                </div>
                {cohort.website && (
                  <a href={cohort.website} target="_blank" rel="noopener noreferrer"
                    className="mt-4 inline-block text-sm text-[var(--gold)] hover:underline">
                    {cohort.website} ↗
                  </a>
                )}
              </div>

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
                    <option value="en">English</option>
                    <option value="es">Spanish</option>
                    <option value="fr">French</option>
                    <option value="pt">Portuguese</option>
                    <option value="ar">Arabic</option>
                    <option value="sw">Swahili</option>
                    <option value="yo">Yoruba</option>
                    <option value="ha">Hausa</option>
                    <option value="ig">Igbo</option>
                  </select>
                </Field>

                <Field label="Timezone">
                  <select
                    value={settings.timezone}
                    onChange={e => setSettings(s => ({ ...s, timezone: e.target.value }))}
                    className="w-full bg-[var(--bg-4)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
                  >
                    <option value="UTC">UTC</option>
                    <option value="Africa/Lagos">Africa/Lagos (WAT)</option>
                    <option value="Africa/Nairobi">Africa/Nairobi (EAT)</option>
                    <option value="Africa/Accra">Africa/Accra (GMT)</option>
                    <option value="Africa/Johannesburg">Africa/Johannesburg (SAST)</option>
                    <option value="America/Sao_Paulo">America/São_Paulo (BRT)</option>
                    <option value="America/Mexico_City">America/Mexico_City (CST)</option>
                    <option value="America/Bogota">America/Bogotá (COT)</option>
                    <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                    <option value="Europe/London">Europe/London (GMT/BST)</option>
                    <option value="Europe/Berlin">Europe/Berlin (CET)</option>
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

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="is_public"
                  checked={settings.is_public}
                  onChange={e => setSettings(s => ({ ...s, is_public: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--gold)]"
                />
                <label htmlFor="is_public" className="text-sm text-[var(--ink-2)]">
                  List this cohort publicly on the main site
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

      {/* ── application detail modal ── */}
      {selectedApp && (
        <div
          className="fixed inset-0 z-50 bg-[var(--overlay)] flex items-center justify-center p-4"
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
    </div>
  )
}

// ─── NoCohortSetup — shown when region lead has no cohort yet ─────────────────
function NoCohortSetup({
  client, onCreated
}: {
  client: ReturnType<typeof createClient>
  onCreated: () => void
}) {
  const [form, setForm] = useState({
    id: '', name: '', region: 'west-africa' as Region,
    language: 'en', timezone: 'Africa/Lagos',
    description: '', website: '',
    start_date: '', end_date: '', max_students: null as number | null,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState('')

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!form.id || !form.name) { setError('Cohort ID and name are required'); return }
    if (!client) { setError('Supabase is not configured'); return }
    setSaving(true)
    const { data, error: err } = await client.rpc('create_regional_cohort', {
      p_cohort_id:    form.id,
      p_name:         form.name,
      p_region:       form.region,
      p_language:     form.language,
      p_timezone:     form.timezone,
      p_description:  form.description || null,
      p_website:      form.website      || null,
      p_start_date:   form.start_date   || null,
      p_end_date:     form.end_date     || null,
      p_max_students: form.max_students,
    })
    setSaving(false)
    if (err || !data?.ok) { setError(err?.message ?? data?.message ?? 'Failed'); return }
    onCreated()
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-16">
      <h2 className="text-2xl font-bold mb-2">Set up your cohort</h2>
      <p className="text-[var(--ink-3)] text-sm mb-8">
        You haven&apos;t created a cohort yet. Fill in the details below to launch your regional cohort.
      </p>

      {error && (
        <div className="mb-4 px-4 py-3 bg-[var(--red-faint)] border border-[var(--red-dim)] rounded-lg text-[var(--red)] text-sm">
          {error}
        </div>
      )}

      <form onSubmit={create} className="space-y-4">
        <Field label="Cohort ID (unique slug)">
          <input
            value={form.id}
            onChange={e => setForm(f => ({ ...f, id: e.target.value.toLowerCase().replace(/\s+/g, '-') }))}
            className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)]"
            placeholder="e.g. cohort-ea-01"
            required
          />
          <p className="text-xs text-[var(--ink-4)] mt-1">Lowercase, hyphens only. Cannot be changed later.</p>
        </Field>

        <Field label="Cohort Name">
          <input
            value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)]"
            placeholder="e.g. East Africa Cohort 01"
            required
          />
        </Field>

        <Field label="Region">
          <select
            value={form.region}
            onChange={e => setForm(f => ({ ...f, region: e.target.value as Region }))}
            className="w-full bg-[var(--bg-4)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
          >
            {(Object.entries(REGION_LABELS) as [Region, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Field>

        <Field label="Description">
          <textarea
            value={form.description}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
            rows={2}
            className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--ink-4)] focus:outline-none focus:border-[var(--gold)] resize-none"
            placeholder="Short description of the cohort"
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Start Date">
            <input type="date" value={form.start_date}
              onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))}
              className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
            />
          </Field>
          <Field label="End Date">
            <input type="date" value={form.end_date}
              onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))}
              className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
            />
          </Field>
        </div>

        <Field label="Max Students">
          <input type="number" min={1} max={200} placeholder="Leave blank for unlimited" value={form.max_students ?? ''}
            onChange={e => setForm(f => ({ ...f, max_students: e.target.value === '' ? null : (parseInt(e.target.value) || null) }))}
            className="w-full bg-[var(--bg-3)] border border-[var(--line-2)] rounded-lg px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--gold)]"
          />
        </Field>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-3 bg-[var(--gold)] text-[var(--bg)] font-semibold rounded-lg hover:bg-[var(--gold-soft)] disabled:opacity-50 transition-colors"
        >
          {saving ? 'Creating…' : 'Create Cohort'}
        </button>
      </form>
    </div>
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
