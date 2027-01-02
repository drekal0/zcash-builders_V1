'use client'

// The workshop kit in the Content tab: add a file or a link, publish it, delete it.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { MAX_KIT_FILE_MB, addKitItem, deleteKitItem, downloadKitFile, fetchKit, type KitItem } from '@/lib/workshop-kit'
import { type Notify, Chip, Loading, Spinner, clearFocus, fieldStyle, goldFocus, monoLabel, panelStyle } from './shared'

const small: React.CSSProperties = { padding: '8px 14px', minHeight: 'var(--touch-min)', fontSize: '12px', borderRadius: '8px', border: '1px solid var(--line-2)', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer' }
const label: React.CSSProperties = { ...monoLabel, display: 'block', marginBottom: '6px' }
const EMPTY = { title: '', description: '', link: '' }

export default function KitSection({ notify }: { notify: Notify }) {
  const [items, setItems] = useState<KitItem[] | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [kind, setKind] = useState<'file' | 'link'>('file')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState('')
  const [asking, setAsking] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const { data, error: failed } = await fetchKit(createClient()!)
    if (failed) notify('The kit could not be loaded. Refresh the page to try again.', true)
    setItems(data ?? [])
  }, [notify])
  useEffect(() => { void Promise.resolve().then(load) }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (form.title.trim().length < 3) return setError('Give it a title of at least 3 characters.')
    if (kind === 'file' && !file) return setError('Choose a file.')
    if (kind === 'file' && file!.size > MAX_KIT_FILE_MB * 1024 * 1024) return setError(`The file is larger than ${MAX_KIT_FILE_MB} MB.`)
    if (kind === 'link' && !/^https:\/\/\S+$/i.test(form.link.trim())) return setError('Enter a link that starts with https://')
    setBusy('add'); setError('')
    const problem = await addKitItem(createClient()!, { ...form, file: kind === 'file' ? file : null })
    setBusy('')
    if (problem) return setError(problem)
    notify(`${form.title.trim()} added as a draft`)
    setForm(EMPTY); setFile(null)
    if (fileRef.current) fileRef.current.value = ''
    await load()
  }

  async function togglePublished(item: KitItem) {
    setBusy(item.id)
    const { data } = await createClient()!.from('kit_items').update({ published: !item.published }).eq('id', item.id).select('id')
    setBusy('')
    if (!data?.length) return notify('This could not be changed. Try again.', true)
    notify(item.published ? `Hosts no longer see ${item.title}` : `Hosts whose workshop has ended now see ${item.title}`)
    await load()
  }

  async function remove(item: KitItem) {
    setBusy(item.id)
    const ok = await deleteKitItem(createClient()!, item)
    setBusy(''); setAsking('')
    notify(ok ? `${item.title} deleted` : 'This could not be deleted. Try again.', !ok)
    if (ok) await load()
  }

  const bind = (field: keyof typeof EMPTY) => ({
    id: `kit-${field}`, value: form[field], style: fieldStyle, onFocus: goldFocus, onBlur: clearFocus,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setForm(prev => ({ ...prev, [field]: e.target.value })); setError('') },
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '860px' }}>
      <p style={{ fontSize: '13px', color: 'var(--ink-3)', margin: 0, lineHeight: 1.6 }}>
        The materials a region lead needs to run a hackathon. They can open the published ones after the last day of their workshop.
      </p>

      <div style={panelStyle}>
        {items === null ? <div style={{ padding: '0 20px 24px' }}><Loading label="Loading the kit…" /></div>
          : items.length === 0 ? <div style={{ padding: '24px', fontSize: '13px', color: 'var(--ink-3)' }}>The kit is empty. Add the first material below.</div>
          : (
            <ul aria-label="Kit materials" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {items.map((item, i) => (
                <li key={item.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px 16px', padding: '14px 18px', borderTop: i ? '1px solid var(--line)' : 'none' }}>
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 600, overflowWrap: 'anywhere' }}>
                      {item.title} <Chip label={item.published ? 'Published' : 'Draft'} tone={item.published ? 'success' : 'neutral'} />
                    </div>
                    {item.description && <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.5, marginTop: '3px', overflowWrap: 'anywhere' }}>{item.description}</div>}
                    {item.link_url
                      ? <a href={item.link_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12px', color: 'var(--gold)', overflowWrap: 'anywhere' }}>{item.link_url}</a>
                      : <button type="button" onClick={async () => { if (!await downloadKitFile(createClient()!, item)) notify('The file could not be opened. Try again.', true) }} style={{ padding: 0, border: 'none', background: 'none', fontSize: '12px', color: 'var(--gold)', cursor: 'pointer', textAlign: 'left', overflowWrap: 'anywhere' }}>{item.file_name}</button>}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {asking === item.id ? (
                      <>
                        <button type="button" disabled={!!busy} onClick={() => remove(item)} style={{ ...small, color: 'var(--red)', borderColor: 'var(--red-dim)' }}>Delete for good</button>
                        <button type="button" onClick={() => setAsking('')} style={small}>Keep it</button>
                      </>
                    ) : (
                      <>
                        <button type="button" disabled={!!busy} onClick={() => togglePublished(item)} aria-label={`${item.published ? 'Unpublish' : 'Publish'} ${item.title}`} style={small}>{item.published ? 'Unpublish' : 'Publish'}</button>
                        <button type="button" disabled={!!busy} onClick={() => setAsking(item.id)} aria-label={`Delete ${item.title}`} style={small}>Delete</button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </div>

      <form onSubmit={add} style={{ ...panelStyle, padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <h3 style={{ fontSize: '14px', fontWeight: 600, margin: 0 }}>Add a material</h3>
        <div><label htmlFor="kit-title" style={label}>Title</label><input {...bind('title')} maxLength={120} placeholder="e.g. Judging guide" /></div>
        <div><label htmlFor="kit-description" style={label}>Description (optional)</label><textarea {...bind('description')} rows={2} maxLength={500} style={{ ...fieldStyle, resize: 'vertical' }} /></div>
        <fieldset style={{ border: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: '4px 20px' }}>
          <legend className="sr-only">What you add</legend>
          {([['file', 'A file'], ['link', 'A link']] as const).map(([id, name]) => (
            <label key={id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--ink-2)', minHeight: 'var(--touch-min)' }}>
              <input type="radio" name="kit-kind" checked={kind === id} onChange={() => { setKind(id); setError('') }} /> {name}
            </label>
          ))}
        </fieldset>
        {kind === 'file' ? (
          <div>
            <label htmlFor="kit-file" style={label}>File, up to {MAX_KIT_FILE_MB} MB</label>
            <input ref={fileRef} id="kit-file" type="file" className="file:mr-3 file:px-4 file:py-2.5 file:rounded-lg file:border file:border-solid file:border-[var(--line-2)] file:bg-[var(--bg-3)] file:text-[var(--ink)] file:cursor-pointer" onChange={e => { setFile(e.target.files?.[0] ?? null); setError('') }} style={{ fontSize: '13px', color: 'var(--ink-2)', maxWidth: '100%' }} />
          </div>
        ) : (
          <div>
            <label htmlFor="kit-link" style={label}>Link</label>
            <input {...bind('link')} type="url" placeholder="https://" aria-describedby="kit-link-hint" />
            <div id="kit-link-hint" style={{ fontSize: '12px', color: 'var(--ink-4)', marginTop: '5px', lineHeight: 1.5 }}>Anyone who has this link may be able to open it. Use a file for anything private.</div>
          </div>
        )}
        {error && <div role="alert" style={{ fontSize: '13px', color: 'var(--red)' }}>{error}</div>}
        <button type="submit" disabled={!!busy} className="btn btn-primary" style={{ alignSelf: 'flex-start', minHeight: 'var(--touch-min)' }}>{busy === 'add' && <Spinner size={12} />} {busy === 'add' ? 'Adding…' : 'Add as a draft'}</button>
      </form>
    </div>
  )
}
