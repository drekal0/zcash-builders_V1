'use client'

// A host's invite links: make one, see who used it, switch it off. The link is
// shown once, because the database only keeps a hash of it.

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { CopyButton } from '@/components/landing/CopyButton'
import { plural } from '@/lib/curriculum/pace'
import { inviteState } from '@/lib/workshops'
import { Spinner, clearFocus, fieldStyle, goldFocus, monoLabel } from '@/components/admin/shared'

interface Invite {
  id: string; code_end: string; expires_at: string | null; max_uses: number | null
  used_count: number; revoked_at: string | null; created_at: string
}

const LENGTHS = [['', 'Until the workshop ends'], ['1', '1 day'], ['7', '7 days'], ['30', '30 days']]
const label: React.CSSProperties = { ...monoLabel, display: 'block', marginBottom: '6px' }
const small: React.CSSProperties = { padding: '8px 14px', minHeight: 'var(--touch-min)', fontSize: '12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer' }
const day = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function InviteLinks({ cohortId, ended }: { cohortId: string; ended: boolean }) {
  const [invites, setInvites] = useState<Invite[] | null>(null)
  const [days, setDays] = useState('')
  const [limit, setLimit] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState('')
  const [asking, setAsking] = useState('')
  const [error, setError] = useState('')

  const fetchInvites = useCallback(async () => {
    const res = await createClient()?.from('cohort_invites')
      .select('id, code_end, expires_at, max_uses, used_count, revoked_at, created_at')
      .eq('cohort_id', cohortId).order('created_at', { ascending: false })
    return res?.data as Invite[] | null | undefined
  }, [cohortId])

  useEffect(() => {
    let active = true
    void fetchInvites().then(list => {
      if (!active) return
      setInvites(list ?? [])
      if (!list) setError('Your links could not be loaded. Refresh the page to try again.')
    })
    return () => { active = false }
  }, [fetchInvites])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy('create'); setError(''); setLink('')
    const { data, error: failed } = await createClient()!.rpc('create_invite', {
      p_cohort_id: cohortId,
      p_expires_at: days ? new Date(Date.now() + Number(days) * 86_400_000).toISOString() : null,
      p_max_uses: limit ? Number(limit) : null,
    })
    setBusy('')
    if (failed || !data?.ok) return setError(data?.message ?? 'The link could not be created. Try again.')
    setLink(`${window.location.origin}/join/${data.code}`)
    setInvites(await fetchInvites() ?? invites)
  }

  async function switchOff(id: string) {
    setBusy(id); setError('')
    const { data, error: failed } = await createClient()!.rpc('revoke_invite', { p_invite_id: id })
    setBusy(''); setAsking('')
    if (failed || !data?.ok) return setError(data?.message ?? 'The link could not be switched off. Try again.')
    setLink('')
    setInvites(await fetchInvites() ?? invites)
  }

  return (
    <div style={{ maxWidth: '720px' }}>
      <h2 className="font-semibold text-lg">Invite links</h2>
      <p className="text-sm text-[var(--ink-3)] mt-1 mb-5">Anyone who opens a link and signs in joins straight away, while seats last. Share it only with people you want in the workshop.</p>

      {ended ? <p className="text-sm text-[var(--ink-3)] mb-5">This workshop has ended, so nobody can join any more.</p> : (
        <form onSubmit={create} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px', alignItems: 'end' }}>
          <div>
            <label htmlFor="invite-days" style={label}>Link works for</label>
            <select id="invite-days" value={days} onChange={e => setDays(e.target.value)} onFocus={goldFocus} onBlur={clearFocus} style={fieldStyle}>
              {LENGTHS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="invite-limit" style={label}>People who can use it</label>
            <input id="invite-limit" type="number" min={1} max={10000} step={1} placeholder="No limit" value={limit} onChange={e => setLimit(e.target.value)} onFocus={goldFocus} onBlur={clearFocus} style={fieldStyle} />
          </div>
          <button type="submit" disabled={!!busy} className="btn btn-primary" style={{ minHeight: 'var(--touch-min)' }}>{busy === 'create' && <Spinner size={12} />} Create invite link</button>
        </form>
      )}

      {error && <p role="alert" style={{ fontSize: '13px', color: 'var(--red)', marginTop: '14px' }}>{error}</p>}
      {link && (
        <div role="status" style={{ marginTop: '18px', padding: '16px', borderRadius: '12px', border: '1px solid var(--gold-dim)', background: 'var(--gold-faint)' }}>
          <p style={{ fontSize: '13px', fontWeight: 600, margin: '0 0 8px' }}>Copy your link now. We don’t keep it, so it can’t be shown again.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
            <code style={{ flex: 1, minWidth: '220px', fontSize: '12px', overflowWrap: 'anywhere', userSelect: 'all' }}>{link}</code>
            <CopyButton text={link} label="invite link" />
          </div>
        </div>
      )}

      {invites === null ? <p role="status" className="text-sm text-[var(--ink-3)] mt-6">Loading your links…</p> : invites.length > 0 && (
        <ul aria-label="Your invite links" style={{ listStyle: 'none', margin: '24px 0 0', padding: 0, border: '1px solid var(--line-2)', borderRadius: '12px', background: 'var(--bg-3)' }}>
          {invites.map((invite, i) => {
            const state = ended ? 'Ended' : inviteState(invite)
            return (
              <li key={invite.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 16px', padding: '12px 16px', borderTop: i ? '1px solid var(--line-2)' : 'none' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>
                    Link ending in <code>{invite.code_end}</code> <span style={{ fontWeight: 400, color: state === 'Active' ? 'var(--success)' : 'var(--ink-3)' }}>{state}</span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginTop: '2px' }}>
                    {invite.max_uses === null ? `${plural(invite.used_count, 'person').replace('persons', 'people')} joined` : `${invite.used_count} of ${invite.max_uses} joined`}, {invite.expires_at ? `works until ${day(invite.expires_at)}` : 'works until the workshop ends'}
                  </div>
                </div>
                {state === 'Active' && (asking === invite.id ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--ink-3)' }}>
                    Nobody new can use it. People who joined stay.
                    <button type="button" onClick={() => switchOff(invite.id)} disabled={!!busy} style={{ ...small, color: 'var(--red)', borderColor: 'var(--red-dim)' }}>Switch it off</button>
                    <button type="button" onClick={() => setAsking('')} style={small}>Keep it</button>
                  </div>
                ) : <button type="button" onClick={() => setAsking(invite.id)} style={small}>Switch off</button>)}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
