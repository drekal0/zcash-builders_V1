'use client'

// What someone sees when they open an invite link. It loads in the browser,
// because an emailed sign-in link comes back to this page and finishes here.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { PublicWorkshop } from '@/lib/workshops'
import qs from '@/components/quick-starts/quick-starts.module.css'
import WorkshopDetails from './WorkshopDetails'
import styles from './workshops.module.css'

const UNAVAILABLE = 'We could not open this invite. Please try again in a few minutes'

export default function JoinWorkshop({ code }: { code: string }) {
  const router = useRouter()
  const [state, setState] = useState<{ email: string | null; joined?: boolean; workshop?: PublicWorkshop; problem?: string } | null>(null)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      const client = createClient()
      if (!client) return setState({ email: null, problem: UNAVAILABLE })
      const { data: { session } } = await client.auth.getSession()
      const { data, error: failed } = await client.rpc('invite_details', { p_code: code })
      if (!active) return
      const email = session ? session.user.email ?? 'your account' : null
      setState(failed || !data?.ok ? { email, problem: data?.message ?? UNAVAILABLE } : { email, joined: data.joined, workshop: data.workshop })
    }
    void load()
    return () => { active = false }
  }, [code])

  async function join() {
    if (joining) return
    setJoining(true); setError('')
    const { data, error: failed } = await createClient()!.rpc('join_with_invite', { p_code: code })
    if (failed || !data?.ok) {
      setError(data?.message ?? 'We could not add you to the workshop. Please try again.')
      setJoining(false)
      return
    }
    router.push('/dashboard')
  }

  if (!state) return <p role="status" className={styles.empty}>Opening your invite…</p>
  if (!state.workshop) {
    return (
      <>
        <h1 className="text-h1">This invite can’t be used</h1>
        <p role="alert" className={qs.lead}>{state.problem}.</p>
        <Link href="/workshops" className={`btn btn-primary ${styles.action}`}>See all workshops</Link>
      </>
    )
  }

  return (
    <WorkshopDetails workshop={state.workshop}>
      <section className={qs.section} aria-labelledby="join">
        <h2 id="join" className={qs.heading}>{state.joined ? 'You’re in this workshop' : 'You’re invited'}</h2>
        {state.joined ? (
          <Link href="/dashboard" className={`btn btn-primary ${styles.action}`}>Open my dashboard</Link>
        ) : state.email ? (
          <>
            <p className={qs.text}>You join as {state.email}. Your place is confirmed straight away, and the workshop opens on your dashboard.</p>
            <button type="button" onClick={join} disabled={joining} className={`btn btn-primary ${styles.action}`}>{joining ? 'Joining…' : 'Join this workshop'}</button>
          </>
        ) : (
          <>
            <p className={qs.text}>Sign in with GitHub or an email link. You then come back here to join. If you are new, signing in creates your account.</p>
            <Link href={`/login?next=${encodeURIComponent(`/join/${code}`)}`} className={`btn btn-primary ${styles.action}`}>Sign in to join</Link>
          </>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </section>
    </WorkshopDetails>
  )
}
