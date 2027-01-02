'use client'

// The host's Kit tab. The kit is the same for every workshop, so a host who has
// already finished one keeps it while they run the next.

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { downloadKitFile, fetchKit, type KitItem } from '@/lib/workshop-kit'
import { formatDates } from '@/lib/workshops'

export default function WorkshopKit({ endDate }: { endDate?: string | null }) {
  const [state, setState] = useState<{ open: boolean; items: KitItem[] } | 'failed' | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      const client = createClient()!
      const access = await client.rpc('has_kit_access')
      const kit = access.data ? await fetchKit(client) : null
      if (active) setState(access.error || kit?.error ? 'failed' : { open: !!access.data, items: kit?.data ?? [] })
    }
    void load()
    return () => { active = false }
  }, [])

  async function download(item: KitItem) {
    setError('')
    if (!await downloadKitFile(createClient()!, item)) setError(`${item.title} could not be downloaded. Try again.`)
  }

  return (
    <div style={{ maxWidth: '720px' }}>
      <h2 className="font-semibold text-lg">Workshop kit</h2>
      <p className="text-sm text-[var(--ink-3)] mt-1 mb-5">What you need to run a hackathon with your community, building on what you taught.</p>

      {state === null ? <p role="status" className="text-sm text-[var(--ink-3)]">Loading the kit…</p>
        : state === 'failed' ? <p role="alert" className="text-sm text-[var(--red)]">The kit could not be loaded. Refresh the page to try again.</p>
        : !state.open ? (
          <div className="bg-[var(--bg-3)] rounded-xl p-5 border border-[var(--line-2)]">
            <p className="text-sm font-medium">Opens when your workshop ends</p>
            <p className="text-sm text-[var(--ink-3)] mt-1">
              {endDate ? `The last day is ${formatDates({ start: endDate, end: endDate })}. Come back after that day.` : 'Set an end date in Settings first.'}
            </p>
          </div>
        ) : state.items.length === 0 ? <p className="text-sm text-[var(--ink-3)]">The kit has no materials yet. Please check back later.</p>
        : (
          <ul aria-label="Kit materials" style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid var(--line-2)', borderRadius: '12px', background: 'var(--bg-3)' }}>
            {state.items.map((item, i) => (
              <li key={item.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px 16px', padding: '14px 16px', borderTop: i ? '1px solid var(--line-2)' : 'none' }}>
                <div style={{ flex: '1 1 240px', minWidth: 0, overflowWrap: 'anywhere' }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 600 }}>{item.title}</h3>
                  {item.description && <p style={{ fontSize: '13px', color: 'var(--ink-3)', lineHeight: 1.5, marginTop: '2px' }}>{item.description}</p>}
                </div>
                {item.link_url
                  ? <a href={item.link_url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${item.title}`} className="btn btn-ghost" style={{ minHeight: 'var(--touch-min)' }}>Open</a>
                  : <button type="button" onClick={() => download(item)} aria-label={`Download ${item.title}`} className="btn btn-ghost" style={{ minHeight: 'var(--touch-min)' }}>Download</button>}
              </li>
            ))}
          </ul>
        )}
      {error && <p role="alert" className="text-sm text-[var(--red)] mt-4">{error}</p>}
    </div>
  )
}
