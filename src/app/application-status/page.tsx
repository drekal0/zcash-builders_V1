'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { accessRule } from '@/lib/curriculum/pace'
import { QuickStartsPrompt } from '@/components/quick-starts/QuickStartsPrompt'

type ApplicationStatus = 'pending' | 'accepted' | 'waitlisted' | 'rejected' | 'ended'

// The signed-in person's latest application, from get_my_application().
interface MyApplication {
  status: Exclude<ApplicationStatus, 'ended'>
  cohort_id: string | null
  cohort_name: string | null
  progress_window_days: number | null
  access_ended: boolean
  can_reapply: boolean
}

const statusCopy: Record<ApplicationStatus, { title: string; message: string; color: string }> = {
  pending: {
    title: 'Under review',
    message: 'Your application is still being reviewed. Check back here for updates.',
    color: 'var(--gold)',
  },
  accepted: {
    title: 'Accepted',
    message: 'You’ve been accepted to the cohort. Sign in to your learner portal to get started.',
    color: 'var(--success)',
  },
  waitlisted: {
    title: 'Waitlisted',
    message: 'You’re on the waitlist. We’ll update this page if your status changes.',
    color: 'var(--ink-2)',
  },
  rejected: {
    title: 'Rejected',
    message: 'Your application was not selected for this cohort. Thank you for your interest.',
    color: 'var(--red)',
  },
  ended: {
    title: 'Access ended',
    message: 'You did not complete a new lesson in time. Your progress and XP are saved, and you continue from where you stopped if you are accepted again.',
    color: 'var(--ember)',
  },
}

export default function ApplicationStatusPage() {
  const [loading, setLoading] = useState(true)
  const [signedIn, setSignedIn] = useState(false)
  const [application, setApplication] = useState<MyApplication | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function loadStatus() {
      const client = createClient()
      if (!client) {
        if (active) {
          setError('Application status is temporarily unavailable. Please try again later.')
          setLoading(false)
        }
        return
      }

      const { data: { session }, error: sessionError } = await client.auth.getSession()
      if (!active) return
      if (sessionError) {
        setError('We could not verify your sign-in. Please try signing in again.')
        setLoading(false)
        return
      }
      if (!session) {
        setSignedIn(false)
        setLoading(false)
        return
      }

      setSignedIn(true)
      const { data, error: statusError } = await client.rpc('get_my_application')
      if (!active) return
      if (statusError) {
        setError('We could not load your application status. Please try again later.')
      } else if (data) {
        setApplication(data as MyApplication)
      }
      setLoading(false)
    }

    void loadStatus()
    return () => { active = false }
  }, [])

  const status: ApplicationStatus | undefined = application?.access_ended ? 'ended' : application?.status
  const rule = accessRule(application?.progress_window_days)

  const actionStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '11px 18px',
    borderRadius: '8px',
    minHeight: '44px',
    fontSize: '13px',
    fontWeight: 600,
  }

  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'clamp(20px,4vw,40px)' }}>
      <section aria-labelledby="application-status-heading" style={{ width: 'min(480px,100%)', display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '10px', alignSelf: 'center' }}>
          <svg width="32" height="32" viewBox="0 0 1080 1080" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="m270,540c0-148.9,121.1-270,270-270s270,121.1,270,270-121.1,270-270,270-270-121.1-270-270Zm366.31-125.3v41.09l-114.28,155h114.28v54.5h-73.67v45.16h-45.28v-45.16h-73.67v-41.09l114.16-155h-114.16v-54.5h73.67v-45.28h45.28v45.28h73.67Z" fill="#f4b728" fillRule="evenodd" />
          </svg>
          <span style={{ fontFamily: 'var(--serif)', fontSize: '18px', color: 'var(--ink)' }}>Zcash <em style={{ fontStyle: 'italic' }}>Builders</em></span>
        </Link>

        <div style={{ background: 'var(--bg-2)', border: '1px solid var(--line-2)', borderRadius: '12px', padding: 'clamp(24px,4vw,32px)', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div>
            <h1 id="application-status-heading" style={{ fontFamily: 'var(--serif)', fontSize: '28px', marginBottom: '8px' }}>Application status</h1>
            <p style={{ fontSize: '13px', color: 'var(--ink-3)', lineHeight: 1.6 }}>
              Your status is visible only after you sign in with the email address used to apply.
            </p>
          </div>

          {loading ? (
            <p role="status" aria-live="polite" style={{ fontSize: '13px', color: 'var(--ink-3)' }}>Checking your sign-in…</p>
          ) : error ? (
            <div role="alert" style={{ fontSize: '13px', color: 'var(--red)', background: 'var(--red-faint)', border: '1px solid var(--red-dim)', padding: '12px 14px', borderRadius: '8px', lineHeight: 1.6 }}>{error}</div>
          ) : !signedIn ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.6 }}>We’ll email a secure sign-in link to verify that you own the address.</p>
              <Link href="/login?next=/application-status" style={{ ...actionStyle, background: 'var(--gold)', color: '#000', alignSelf: 'flex-start' }}>Sign in with email</Link>
            </div>
          ) : status ? (
            <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div>
                <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--ink-4)', marginBottom: '6px' }}>{application?.cohort_name ?? 'Your application'}</div>
                <h2 style={{ fontFamily: 'var(--serif)', fontSize: '24px', color: statusCopy[status].color, marginBottom: '6px' }}>{statusCopy[status].title}</h2>
                <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.6 }}>
                  {status === 'ended' && !rule ? 'This cohort is over, or your place in it has ended. Your progress and XP are saved.' : statusCopy[status].message}
                </p>
                {status === 'accepted' && rule && (
                  <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.6, marginTop: '8px' }}>{rule}</p>
                )}
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                {status === 'accepted' && <Link href="/portal" style={{ ...actionStyle, background: 'var(--gold)', color: '#000' }}>Open learner portal</Link>}
                {application?.can_reapply && <Link href={`/apply?cohort=${encodeURIComponent(application.cohort_id ?? '')}`} style={{ ...actionStyle, background: 'var(--gold)', color: '#000' }}>Apply again</Link>}
                <button onClick={async () => { const client = createClient(); if (client) { await client.auth.signOut(); window.location.reload() } }} style={{ ...actionStyle, background: 'transparent', border: '1px solid var(--line-2)', color: 'var(--ink-2)', cursor: 'pointer' }}>Sign out</button>
              </div>
            </div>
          ) : (
            <div aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.6 }}>We couldn’t find an application for the signed-in email address. Sign out and use the email you applied with.</p>
              <button onClick={async () => { const client = createClient(); if (client) { await client.auth.signOut(); window.location.reload() } }} style={{ ...actionStyle, background: 'transparent', border: '1px solid var(--line-2)', color: 'var(--ink-2)', cursor: 'pointer', alignSelf: 'flex-start' }}>Sign out</button>
            </div>
          )}
        </div>

        {/* Waiting, waitlisted, rejected or no application: the guides are still open. */}
        {!loading && !error && signedIn && status !== 'accepted' && <QuickStartsPrompt />}

        <Link href="/apply" style={{ color: 'var(--ink-4)', fontSize: '12px', textAlign: 'center' }}>Back to applications</Link>
      </section>
    </main>
  )
}
