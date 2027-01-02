import { type ProgramDefinition, resolveSchedule } from '@/lib/curriculum/programs'
import { formatDates, isNow, sessionDates, todayIn } from '@/lib/workshops'

/** A program day by day or week by week, with dates once it has a start date. */
export default function WorkshopSchedule({ program, startDate, timeZone }: {
  program: ProgramDefinition
  startDate?: string | null
  timeZone?: string | null
}) {
  const dates = startDate ? sessionDates(program, startDate) : null
  const today = todayIn(timeZone)
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid var(--line-2)', borderRadius: '12px', background: 'var(--bg-3)' }}>
      {resolveSchedule(program).map((s, i) => (
        <li key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', padding: '14px 16px', borderTop: i ? '1px solid var(--line-2)' : 'none' }}>
          <div style={{ width: '130px', flexShrink: 0 }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink)' }}>{s.label}</div>
            {dates && <div style={{ fontSize: '12px', color: isNow(dates[i], today) ? 'var(--gold)' : 'var(--ink-3)', marginTop: '2px' }}>{formatDates(dates[i])}</div>}
          </div>
          <div style={{ flex: 1, minWidth: '200px' }}>
            {s.title && <div style={{ fontSize: '13px', color: 'var(--ink)' }}>{s.title}</div>}
            <div style={{ fontSize: '12px', color: 'var(--ink-3)', lineHeight: 1.5, marginTop: s.title ? '2px' : 0 }}>
              {s.modules.map(m => m.title).join(', ') || 'No courses'}
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}
