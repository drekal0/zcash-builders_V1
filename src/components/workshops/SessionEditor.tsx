'use client'

// Pick the topics for each day or week. Used when designing a program and when
// creating a workshop. A topic sits in one session at a time.

import { MODULES } from '@/lib/curriculum/outline'
import type { ProgramUnit } from '@/lib/curriculum/programs'
import { STAGE_META } from '@/lib/design-tokens'

export type EditorSession = { title: string; moduleKeys: string[] }

const stageColor = (id: string) => STAGE_META.find(m => m.id === id)?.color ?? 'var(--gold)'

export default function SessionEditor({ unit, sessions, onChange, fixed = false }: {
  unit: ProgramUnit
  sessions: EditorSession[]
  onChange: (sessions: EditorSession[]) => void
  /** Keep the number of days or weeks. */
  fixed?: boolean
}) {
  const placed = new Set(sessions.flatMap(s => s.moduleKeys))
  const word = unit === 'day' ? 'Day' : 'Week'
  const update = (index: number, change: Partial<EditorSession>) =>
    onChange(sessions.map((s, i) => i === index ? { ...s, ...change } : s))
  const toggle = (index: number, key: string) => {
    const keys = sessions[index].moduleKeys
    update(index, { moduleKeys: keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key] })
  }

  return (
    <>
      <style>{`.pm-chip{cursor:pointer;transition:all .12s}.pm-chip:hover{border-color:var(--ink-4)}`}</style>
      {sessions.map((s, i) => (
        <div key={i} role="group" aria-label={`${word} ${i + 1}`} style={{ border: '1px solid var(--line)', borderRadius: '12px', padding: '14px 16px', marginBottom: '12px', background: 'var(--bg-1)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
            <span style={{ fontFamily: 'var(--mono)', fontSize: '11px', color: 'var(--gold)', fontWeight: 600, whiteSpace: 'nowrap' }}>{word} {i + 1}</span>
            <input value={s.title} onChange={e => update(i, { title: e.target.value })} aria-label={`Theme for ${word} ${i + 1}`}
              placeholder="theme (optional)" maxLength={80}
              style={{ flex: 1, minWidth: 0, padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--bg)', color: 'var(--ink-2)', fontSize: '12px' }} />
            {!fixed && sessions.length > 1 && (
              <button type="button" onClick={() => onChange(sessions.filter((_, j) => j !== i))} aria-label={`Remove ${word} ${i + 1}`} style={{ background: 'none', border: 'none', color: 'var(--ink-5)', cursor: 'pointer', fontSize: '16px', lineHeight: 1 }}>×</button>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {MODULES.map(m => {
              const inThis = s.moduleKeys.includes(m.key)
              const inOther = !inThis && placed.has(m.key)
              return (
                <button key={m.key} type="button" className="pm-chip" onClick={() => toggle(i, m.key)} disabled={inOther} aria-pressed={inThis}
                  title={inOther ? 'Already placed in another session' : m.title}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 9px', borderRadius: '999px', fontSize: '11px',
                    border: `1px solid ${inThis ? stageColor(m.stage) : 'var(--line-2)'}`,
                    background: inThis ? `color-mix(in srgb, ${stageColor(m.stage)} 14%, transparent)` : 'transparent',
                    color: inOther ? 'var(--ink-5)' : inThis ? 'var(--ink)' : 'var(--ink-3)',
                    opacity: inOther ? 0.4 : 1, cursor: inOther ? 'not-allowed' : 'pointer',
                  }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: stageColor(m.stage) }} />
                  {m.title}
                  <span style={{ fontFamily: 'var(--mono)', color: 'var(--ink-5)' }}>{m.lessons.length}{m.lab ? '+lab' : ''}</span>
                </button>
              )
            })}
          </div>
        </div>
      ))}

      {!fixed && (
        <button type="button" onClick={() => onChange([...sessions, { title: '', moduleKeys: [] }])} style={{ fontSize: '12px', fontWeight: 600, padding: '8px 14px', borderRadius: '8px', border: '1px dashed var(--line-2)', background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer', marginBottom: '20px' }}>
          + Add {unit}
        </button>
      )}
    </>
  )
}
