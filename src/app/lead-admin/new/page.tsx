'use client'

export const dynamic = 'force-dynamic'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import Sidebar from '@/components/nav/Sidebar'
import CreateWorkshop from '@/components/workshops/CreateWorkshop'
import type { Profile } from '@/types'

export default function NewWorkshopPage() {
  const router = useRouter()
  const [me, setMe] = useState<Profile | null>(null)

  useEffect(() => {
    const client = createClient()
    if (!client) { router.push('/login'); return }
    let active = true
    async function load() {
      const { data: { session } } = await client!.auth.getSession()
      if (!session) { router.push('/login?next=/lead-admin/new'); return }
      const { data } = await client!.from('profiles').select('*').eq('id', session.user.id).single()
      if (!active) return
      const profile = data as Profile | null
      if (profile?.role !== 'region_lead') { router.push('/lead-admin'); return }
      setMe(profile)
    }
    load()
    return () => { active = false }
  }, [router])

  if (!me) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', color: 'var(--ink-4)', fontFamily: 'var(--mono)', fontSize: '12px' }}>Loading…</div>
  )

  return (
    <>
      <Sidebar
        role={me.role}
        userName={me.name || 'Organizer'}
        userInitial={(me.name || 'ZB').split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)}
        cohort={me.cohort_id || ''}
      />
      <div className="page-with-nav">
        <main className="page-content">
          <header className="mb-8 max-[1025px]:pt-10">
            <Link href="/lead-admin" className="text-sm text-[var(--gold)] hover:underline">← Manage my Cohort</Link>
            <h1 className="text-h2 mt-2">New workshop</h1>
          </header>
          <CreateWorkshop userId={me.id} region={me.region} onCreated={(id, usesInvites) => router.push(`/lead-admin?cohort=${encodeURIComponent(id)}${usesInvites ? '&tab=invites' : ''}`)} />
        </main>
      </div>
    </>
  )
}
