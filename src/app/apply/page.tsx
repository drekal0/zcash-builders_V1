'use client'

export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { TurnstileChallenge } from '@/components/TurnstileChallenge'
import { REGION_LABELS, type Region } from '@/types'
import { cohortHasEnded, cohortKindLabel } from '@/lib/cohorts'
import { accessRule, plural } from '@/lib/curriculum/pace'
import { DEFAULT_PROGRAM_ID, PROGRAM_PRESET_MAP, keptProgram } from '@/lib/curriculum/programs'
import { formatDates } from '@/lib/workshops'

const ZcashLogo = () => (
  <svg width="32" height="32" viewBox="0 0 1080 1080" xmlns="http://www.w3.org/2000/svg">
    <path d="m270,540c0-148.9,121.1-270,270-270s270,121.1,270,270-121.1,270-270,270-270-121.1-270-270Zm366.31-125.3v41.09l-114.28,155h114.28v54.5h-73.67v45.16h-45.28v-45.16h-73.67v-41.09l114.16-155h-114.16v-54.5h73.67v-45.28h45.28v45.28h73.67Z" fill="#f4b728" fillRule="evenodd"/>
  </svg>
)

const backgrounds = [
  { value: 'rust',       label: 'Rust' },
  { value: 'typescript', label: 'TypeScript / JavaScript' },
  { value: 'python',     label: 'Python' },
  { value: 'mobile',     label: 'Mobile (iOS / Android)' },
  { value: 'go',         label: 'Go' },
  { value: 'other',      label: 'Other' },
]

interface FormData {
  name: string
  email: string
  github: string
  country: string
  background: string
  motivation: string
}

interface PublicCohort {
  id: string
  name: string
  region: string | null
  description: string | null
  program_id?: string | null
  program_snapshot?: unknown
  progress_window_days?: number | null
  kind?: string | null
  status?: string | null
  end_date?: string | null
  join_method?: string | null
  full?: boolean
}

// How long the cohort runs, such as "8 weeks". Visitors cannot read an
// organizer's own programs, so without a copy the length is unknown here.
function cohortLength(cohort: PublicCohort) {
  const program = keptProgram(cohort) ?? PROGRAM_PRESET_MAP.get(cohort.program_id ?? DEFAULT_PROGRAM_ID)
  return program ? plural(program.length, program.unit) : null
}

// What to call the cohort: its name, who hosts it, and its region if it has one.
function cohortTitle(cohort: PublicCohort) {
  const region = cohort.region && cohort.region !== 'global' ? REGION_LABELS[cohort.region as Region] ?? cohort.region : ''
  return [cohort.name, cohortKindLabel(cohort.kind), region].filter(Boolean).join(' · ')
}

// Someone whose access ended arrives with their cohort in the address. They may
// return to it even when it no longer takes newcomers; the server checks this too.
async function fetchOpenCohorts(): Promise<{ cohorts: PublicCohort[]; requested: string; error: string }> {
  const client = createClient()
  if (!client) return { cohorts: [], requested: '', error: 'Service not available. Please try again later.' }

  // Everything, so the form still opens if the database is one release behind.
  const [{ data, error }, full] = await Promise.all([
    client.from('cohorts').select('*').eq('is_public', true).eq('status', 'open').order('name'),
    client.rpc('full_cohorts'),
  ])
  if (error) return { cohorts: [], requested: '', error: 'We could not load open cohorts. Please refresh the page and try again.' }

  const fullIds = (full.data ?? []) as string[]
  const cohorts = ((data ?? []) as PublicCohort[])
    .filter(c => !cohortHasEnded(c) && c.join_method !== 'invite').map(c => ({ ...c, full: fullIds.includes(c.id) }))
  const requested = new URLSearchParams(window.location.search).get('cohort') ?? ''
  const { data: { session } } = await client.auth.getSession()
  if (requested && session && !cohorts.some(c => c.id === requested)) {
    const [mine, cohort] = await Promise.all([
      client.from('enrollments').select('id').eq('user_id', session.user.id).eq('cohort_id', requested).limit(1),
      client.from('cohorts').select('*').eq('id', requested).maybeSingle(),
    ])
    if (mine.data?.length && cohort.data && cohort.data.join_method !== 'invite' && !cohortHasEnded(cohort.data)) cohorts.push(cohort.data)
  }
  return { cohorts, requested: cohorts.some(c => c.id === requested) ? requested : '', error: '' }
}

export default function ApplyPage() {
  const [form, setForm] = useState<FormData>({
    name: '', email: '', github: '', country: '', background: '', motivation: '',
  })
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const [cohorts, setCohorts] = useState<PublicCohort[]>([])
  const [cohortsLoading, setCohortsLoading] = useState(true)
  const [cohortsError, setCohortsError] = useState('')
  const [selectedCohortId, setSelectedCohortId] = useState('')
  const [submittedCohortName, setSubmittedCohortName] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [authLoading, setAuthLoading] = useState(true)
  const [signedInEmail, setSignedInEmail] = useState('')
  const [githubAccount, setGithubAccount] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0)
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  const errorRef = useRef<HTMLDivElement>(null)

  const handleTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token)
    if (token) setError('')
  }, [])
  const handleTurnstileError = useCallback(() => {
    setTurnstileToken('')
    setError('The security check could not load. Check your connection and try again.')
  }, [])

  useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  useEffect(() => {
    let active = true
    const client = createClient()
    const userRequest = client
      ? client.auth.getUser()
      : Promise.resolve({ data: { user: null } })

    void userRequest.then(({ data: { user } }) => {
      if (!active) return
      if (user) {
        const githubIdentity = user.identities?.find(identity => identity.provider === 'github')
        const metadata = (githubIdentity?.identity_data ?? user.user_metadata) as Record<string, unknown>
        const displayName = [metadata.full_name, metadata.name]
          .find((value): value is string => typeof value === 'string' && value.trim().length > 0)
        const githubUsername = [metadata.user_name, metadata.preferred_username, metadata.login]
          .find((value): value is string => typeof value === 'string' && value.trim().length > 0)

        setSignedInEmail(user.email ?? '')
        setGithubAccount(!!githubIdentity)
        setForm(current => ({
          ...current,
          name: current.name || displayName?.trim() || '',
          email: user.email || current.email,
          github: current.github || githubUsername?.trim() || '',
        }))
      }
      setAuthLoading(false)
    }).catch(() => {
      if (active) setAuthLoading(false)
    })

    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    void fetchOpenCohorts().then(result => {
      if (!active) return
      setCohorts(result.cohorts)
      setCohortsError(result.error)
      setSelectedCohortId(result.requested || (result.cohorts.length === 1 ? result.cohorts[0].id : ''))
      setCohortsLoading(false)
    })
    return () => { active = false }
  }, [])

  function update(field: keyof FormData, value: string) {
    setForm(prev => ({ ...prev, [field]: value }))
    setError('')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (loading) return
    if (form.name.trim().length < 2 || form.name.trim().length > 100) return setError('Your name must be between 2 and 100 characters.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) || form.email.trim().length > 254) return setError('Enter a valid email address (maximum 254 characters).')
    if (form.github.trim().length > 100) return setError('GitHub username or URL must be 100 characters or fewer.')
    if (form.country.trim().length > 100) return setError('Country must be 100 characters or fewer.')
    if (!turnstileSiteKey) return setError('Applications are temporarily unavailable. Please try again later.')
    if (!turnstileToken) return setError('Complete the security check before submitting your application.')
    if (!selectedCohortId)      return setError('Please choose a cohort that is accepting applications.')
    if (!backgrounds.some(option => option.value === form.background)) return setError('Please select a listed primary language.')
    if (form.motivation.trim().length > 2000) return setError('Motivation must be 2,000 characters or fewer.')

    setLoading(true)

    const latest = await fetchOpenCohorts()
    const currentCohort = latest.cohorts.find(cohort => cohort.id === selectedCohortId)
    if (latest.error) {
      setError('We could not verify that cohort is still open. Please try again.')
      setLoading(false)
      return
    }

    if (!currentCohort) {
      setCohorts(latest.cohorts)
      setSelectedCohortId(latest.cohorts.length === 1 ? latest.cohorts[0].id : '')
      setError(latest.cohorts.length > 0
        ? 'That cohort is no longer accepting applications. The available cohort list has been refreshed; review it and submit again.'
        : 'That cohort is no longer accepting applications, and no other public cohorts are open right now.')
      setLoading(false)
      return
    }

    let response: Response
    try {
      response = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(), email: form.email.trim().toLowerCase(),
          github: form.github.trim(), country: form.country.trim(),
          background: form.background, motivation: form.motivation.trim(), cohortId: selectedCohortId,
          turnstileToken,
        }),
      })
    } catch {
      setError('We could not submit your application. Please check your connection and try again.')
      setLoading(false)
      setTurnstileToken('')
      setTurnstileResetSignal(signal => signal + 1)
      return
    }
    setTurnstileToken('')
    setTurnstileResetSignal(signal => signal + 1)
    const result = await response.json().catch(() => ({}))

    if (!response.ok) {
      setError(result.error ?? 'Something went wrong. Please try again.')
      setLoading(false)
      return
    }

    setSubmittedCohortName(currentCohort.name)
    setSubmitted(true)
    setLoading(false)
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--bg-3)',
    border: '1px solid var(--line-2)',
    color: 'var(--ink)',
    padding: '12px 14px',
    borderRadius: '8px',
    fontSize: '14px',
    fontFamily: 'var(--sans)',
    outline: 'none',
    minHeight: '44px',
    transition: 'border-color 0.15s',
  }

  const labelStyle: React.CSSProperties = {
    fontFamily: 'var(--mono)',
    fontSize: '10px',
    letterSpacing: '0.14em',
    textTransform: 'uppercase' as const,
    color: 'var(--ink-4)',
    display: 'block',
    marginBottom: '6px',
  }

  const selected = cohorts.find(cohort => cohort.id === selectedCohortId)
  const length = selected && cohortLength(selected)
  const workshop = selected?.kind === 'regional'
  const rule = workshop
    ? selected.end_date && `Lessons, labs and chat are open until the end of ${formatDates({ start: selected.end_date, end: selected.end_date })}`
    : accessRule(selected?.progress_window_days)

  // Success state
  if (submitted) {
    return (
      <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'clamp(20px,4vw,40px)' }}>
        <div style={{ width: 'min(480px,100%)', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px' }}>
          <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '28px' }}>
            ✓
          </div>
          <div style={{ fontFamily: 'var(--serif)', fontSize: 'clamp(24px,3vw,32px)' }}>
            Application received
          </div>
          <div style={{ fontSize: '14px', color: 'var(--ink-3)', lineHeight: 1.7, maxWidth: '380px' }}>
            Thanks <strong style={{ color: 'var(--ink-2)' }}>{form.name.split(' ')[0]}</strong> — we have your application for <strong style={{ color: 'var(--ink-2)' }}>{submittedCohortName}</strong>. Sign in with <strong style={{ color: 'var(--ink-2)' }}>{form.email}</strong> any time to see whether it is pending, accepted, waitlisted, or rejected.
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '8px' }}>
            <Link href="/application-status" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '11px 20px', background: 'var(--gold)', color: '#000', fontWeight: 600, fontSize: '13px', borderRadius: '8px', minHeight: '44px' }}>
              Check application status
            </Link>
            <Link href="/quick-starts" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '11px 20px', border: '1px solid var(--line-2)', color: 'var(--ink-3)', fontSize: '13px', borderRadius: '8px', minHeight: '44px' }}>
              Try a Quick Start
            </Link>
            <Link href="/learn" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '11px 20px', border: '1px solid var(--line-2)', color: 'var(--ink-3)', fontSize: '13px', borderRadius: '8px', minHeight: '44px' }}>
              Browse curriculum
            </Link>
            <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '11px 20px', border: '1px solid var(--line-2)', color: 'var(--ink-3)', fontSize: '13px', borderRadius: '8px', minHeight: '44px' }}>
              Back to home
            </Link>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg)', padding: 'clamp(32px,5vw,60px) clamp(16px,4vw,40px)' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '32px' }}>

        {/* Header */}
        <div>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '28px' }}>
            <ZcashLogo />
            <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', color: 'var(--ink)' }}>
              Zcash <em style={{ fontStyle: 'italic' }}>Builders</em>
            </span>
          </Link>

          <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--gold)', marginBottom: '10px' }}>
            {cohortsLoading ? 'Loading open cohorts…' : cohortsError ? 'Cohorts unavailable' : cohorts.length > 0 ? `${cohorts.length} public cohort${cohorts.length === 1 ? '' : 's'} accepting applications` : 'Applications currently closed'}
          </div>
          <h1 style={{ fontFamily: 'var(--serif)', fontSize: 'clamp(28px,4vw,42px)', letterSpacing: '-0.025em', marginBottom: '10px' }}>
            Apply to Zcash <em style={{ fontStyle: 'italic', color: 'var(--gold)' }}>Builders</em>
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--ink-3)', lineHeight: 1.7 }}>
            {length ? `${length} · ` : ''}Free{workshop ? '' : ' · Fully remote'}. We welcome developers at all levels — you don&apos;t need blockchain experience, just programming experience and genuine curiosity about privacy technology.
          </p>
        </div>

        {/* What you'll need callout */}
        <div style={{ background: 'var(--bg-2)', border: '1px solid var(--line)', borderRadius: '10px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--ink-4)' }}>Before you apply</div>
          <div style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.7 }}>
            ✓ &nbsp;Some programming experience (any language)<br/>
            {length?.includes('day')
              ? <>✓ &nbsp;Time to take part on all {length}</>
              : <>✓ &nbsp;About 5 hours per week{length ? ` for ${length}` : ''}</>}<br/>
            {rule && <>✓ &nbsp;{rule}<br/></>}
            ✓ &nbsp;A GitHub account<br/>
            ✓ &nbsp;No real ZEC required — final project demos run on testnet or local regtest
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

          <div style={{ padding: '14px 16px', background: 'var(--bg-2)', border: '1px solid var(--line-2)', borderRadius: '8px', fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.6 }}>
            {authLoading ? (
              <span role="status">Checking your sign-in…</span>
            ) : signedInEmail ? (
              <>
                {githubAccount ? 'Signed in with GitHub' : 'Signed in'} as <strong>{signedInEmail}</strong>. Your application uses this email, so this account is enrolled when you are accepted.
              </>
            ) : (
              <>
                Already have a GitHub account?{' '}
                <Link href={`/login?next=${encodeURIComponent(selectedCohortId ? `/apply?cohort=${selectedCohortId}` : '/apply')}`} style={{ color: 'var(--gold)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                  Sign in with GitHub to prefill your application
                </Link>.
              </>
            )}
          </div>

          {/* Cohort */}
          <div>
            {cohorts.length === 1
              ? <div style={labelStyle}>Selected cohort</div>
              : cohorts.length > 1
                ? <label htmlFor="application-cohort" style={labelStyle}>Choose a cohort *</label>
                : <div style={labelStyle}>Cohort availability</div>}
            {cohortsLoading ? (
              <div role="status" aria-live="polite" style={{ fontSize: '13px', color: 'var(--ink-3)', padding: '12px 14px', background: 'var(--bg-3)', border: '1px solid var(--line-2)', borderRadius: '8px' }}>Loading public cohorts…</div>
            ) : cohortsError ? (
              <div role="alert" style={{ fontSize: '13px', color: 'var(--red)', background: 'var(--red-faint)', border: '1px solid var(--red-dim)', padding: '12px 14px', borderRadius: '8px' }}>{cohortsError}</div>
            ) : cohorts.length === 0 ? (
              <div role="status" style={{ fontSize: '13px', color: 'var(--ink-3)', padding: '12px 14px', background: 'var(--bg-3)', border: '1px solid var(--line-2)', borderRadius: '8px' }}>There are no public cohorts accepting applications right now. Please check back later.</div>
            ) : cohorts.length === 1 ? (
              <div aria-live="polite" style={{ padding: '12px 14px', background: 'var(--bg-3)', border: '1px solid var(--line-2)', borderRadius: '8px' }}>
                <div style={{ fontSize: '14px', color: 'var(--ink-2)', fontWeight: 600 }}>{cohortTitle(cohorts[0])}</div>
                {cohorts[0].description && <div style={{ fontSize: '12px', color: 'var(--ink-4)', marginTop: '4px', lineHeight: 1.5 }}>{cohorts[0].description}</div>}
                <div style={{ fontSize: '11px', color: 'var(--ink-4)', marginTop: '6px' }}>Selected automatically because it is the only public cohort accepting applications.</div>
              </div>
            ) : (
              <>
                <select
                  id="application-cohort"
                  value={selectedCohortId}
                  onChange={e => { setSelectedCohortId(e.target.value); setError('') }}
                  required
                  style={inputStyle}
                  onFocus={e => e.target.style.borderColor = 'var(--gold)'}
                  onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
                >
                  <option value="" disabled>Select a cohort</option>
                  {cohorts.map(cohort => <option key={cohort.id} value={cohort.id}>{cohortTitle(cohort)}{cohort.full ? ' (full)' : ''}</option>)}
                </select>
                {cohorts.find(cohort => cohort.id === selectedCohortId)?.description && (
                  <div style={{ fontSize: '12px', color: 'var(--ink-4)', marginTop: '6px', lineHeight: 1.5 }}>{cohorts.find(cohort => cohort.id === selectedCohortId)?.description}</div>
                )}
              </>
            )}
            {selected?.full && (
              <div role="status" style={{ fontSize: '12px', color: 'var(--ink-3)', marginTop: '8px', lineHeight: 1.5 }}>
                All seats are taken right now. You can still apply, and you may be waitlisted until a seat opens.
              </div>
            )}
          </div>

          {/* Name + Email */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
            <div>
              <label htmlFor="application-name" style={labelStyle}>Full Name *</label>
              <input
                id="application-name"
                type="text"
                value={form.name}
                onChange={e => update('name', e.target.value)}
                placeholder="Amara Okonkwo"
                required
                style={inputStyle}
                onFocus={e => e.target.style.borderColor = 'var(--gold)'}
                onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
              />
            </div>
            <div>
              <label htmlFor="application-email" style={labelStyle}>Email *</label>
              <input
                id="application-email"
                type="email"
                value={form.email}
                onChange={e => update('email', e.target.value)}
                placeholder="amara@example.com"
                required
                readOnly={!!signedInEmail}
                style={signedInEmail ? { ...inputStyle, color: 'var(--ink-4)' } : inputStyle}
                onFocus={e => e.target.style.borderColor = 'var(--gold)'}
                onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
              />
            </div>
          </div>

          {/* GitHub + Country */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
            <div>
              <label htmlFor="application-github" style={labelStyle}>GitHub Username</label>
              <input
                id="application-github"
                type="text"
                value={form.github}
                onChange={e => update('github', e.target.value)}
                placeholder="akonkwo"
                style={inputStyle}
                onFocus={e => e.target.style.borderColor = 'var(--gold)'}
                onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
              />
            </div>
            <div>
              <label htmlFor="application-country" style={labelStyle}>Country</label>
              <input
                id="application-country"
                type="text"
                value={form.country}
                onChange={e => update('country', e.target.value)}
                placeholder="Nigeria"
                style={inputStyle}
                onFocus={e => e.target.style.borderColor = 'var(--gold)'}
                onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
              />
            </div>
          </div>

          {/* Primary language */}
          <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <legend style={labelStyle}>Primary Programming Language *</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '8px' }}>
              {backgrounds.map(bg => (
                <button
                  key={bg.value}
                  className="apply-language-button"
                  type="button"
                  onClick={() => update('background', bg.value)}
                  aria-pressed={form.background === bg.value}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: `1px solid ${form.background === bg.value ? 'var(--gold-dim)' : 'var(--line-2)'}`,
                    background: form.background === bg.value ? 'var(--gold-faint)' : 'var(--bg-3)',
                    color: form.background === bg.value ? 'var(--gold)' : 'var(--ink-3)',
                    fontSize: '13px',
                    fontFamily: 'var(--sans)',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'all 0.15s',
                    textAlign: 'left',
                    minHeight: '44px',
                  }}
                >
                  {bg.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Motivation */}
          <div>
            <label htmlFor="application-motivation" style={labelStyle}>Why do you want to build on Zcash? *</label>
            <textarea
              id="application-motivation"
              value={form.motivation}
              onChange={e => update('motivation', e.target.value)}
              placeholder="Tell us what you want to build, why privacy matters to you, and what you hope to get out of the program (at least 50 characters)."
              required
              minLength={50}
              aria-describedby="motivation-count"
              rows={5}
              style={{ ...inputStyle, minHeight: '140px', resize: 'vertical', lineHeight: 1.6 }}
              onFocus={e => e.target.style.borderColor = 'var(--gold)'}
              onBlur={e => e.target.style.borderColor = 'var(--line-2)'}
            />
            <div id="motivation-count" style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-5)', marginTop: '5px' }}>
              {form.motivation.length} characters
            </div>
          </div>

          <div>
            {turnstileSiteKey ? (
              <TurnstileChallenge
                key={turnstileResetSignal}
                siteKey={turnstileSiteKey}
                onToken={handleTurnstileToken}
                onError={handleTurnstileError}
              />
            ) : (
              <p role="status" style={{ fontSize: '12px', color: 'var(--ink-3)' }}>
                Application security check is not configured. Please try again later.
              </p>
            )}
          </div>

          {/* Error */}
          {error && (
            <div ref={errorRef} id="application-error" role="alert" aria-atomic="true" tabIndex={-1} style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--red)', background: 'var(--red-faint)', border: '1px solid var(--red-dim)', padding: '12px 14px', borderRadius: '8px' }}>
              {error}{error.startsWith('An application already exists') && <> <Link href="/application-status" style={{ color: 'var(--gold)', textDecoration: 'underline' }}>Check its status</Link>.</>}
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading || cohortsLoading || !!cohortsError || cohorts.length === 0 || !selectedCohortId || !turnstileSiteKey || !turnstileToken}
            style={{
              width: '100%',
              padding: '14px',
              background: loading || cohortsLoading || !!cohortsError || cohorts.length === 0 || !selectedCohortId || !turnstileSiteKey || !turnstileToken ? 'var(--gold-dim)' : 'var(--gold)',
              color: '#000',
              fontWeight: 700,
              fontSize: '15px',
              border: 'none',
              borderRadius: '8px',
              cursor: loading || cohortsLoading || !!cohortsError || cohorts.length === 0 || !selectedCohortId || !turnstileSiteKey || !turnstileToken ? 'not-allowed' : 'pointer',
              transition: 'background 0.2s',
              minHeight: '50px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontFamily: 'var(--sans)',
            }}
          >
            {loading ? (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} style={{ animation: 'spin 0.7s linear infinite' }}>
                  <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                </svg>
                Submitting…
              </>
            ) : (
              'Submit application →'
            )}
          </button>

          <div style={{ fontSize: '12px', color: 'var(--ink-4)', textAlign: 'center', lineHeight: 1.6 }}>
            Already enrolled?{' '}
            <Link href="/login" style={{ color: 'var(--gold)' }}>Sign in →</Link>
          </div>
        </form>
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        textarea:focus { border-color: var(--gold) !important; outline: none; }
        .apply-language-button:focus-visible, #application-error:focus { outline: 2px solid var(--gold); outline-offset: 3px; }
      `}</style>
    </main>
  )
}
