'use client'

import { useState } from 'react'
import Link from 'next/link'
import { REGION_LABELS, type Region } from '@/types'
import { LANGUAGES, WHEN, filterWorkshops, formatDates, joinLabel, type PublicWorkshop, type WorkshopFilters } from '@/lib/workshops'
import qs from '@/components/quick-starts/quick-starts.module.css'
import styles from './workshops.module.css'

const regionName = (id: string) => REGION_LABELS[id as Region] ?? id
const languageName = (id: string) => LANGUAGES[id] ?? id
/** Only what the listed workshops use, by name. */
const options = (values: (string | null)[], name: (id: string) => string) =>
  [...new Set(values.filter((v): v is string => !!v))].map(id => [id, name(id)] as const).sort((a, b) => a[1].localeCompare(b[1]))

// The chosen filters stay in the address, so a filtered list can be shared.
export default function WorkshopList({ workshops, initial }: { workshops: PublicWorkshop[]; initial: WorkshopFilters }) {
  const [filters, setFilters] = useState(initial)
  const shown = filterWorkshops(workshops, filters)

  function choose(next: WorkshopFilters) {
    setFilters(next)
    const query = new URLSearchParams(Object.entries(next).filter(([, v]) => v)).toString()
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname)
  }
  const fields = [
    ['region', 'Region', [['', 'All regions'], ...options(workshops.map(w => w.region), regionName)]],
    ['language', 'Language', [['', 'All languages'], ...options(workshops.map(w => w.language), languageName)]],
    ['when', 'Date', Object.entries(WHEN)],
  ] as const

  return (
    <>
      <div className={styles.filters} role="group" aria-label="Filter workshops">
        {fields.map(([field, label, choices]) => (
          <div key={field}>
            <label htmlFor={`filter-${field}`}>{label}</label>
            <select id={`filter-${field}`} value={filters[field]} onChange={e => choose({ ...filters, [field]: e.target.value })}>
              {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
        ))}
      </div>
      <p role="status" className="sr-only">{shown.length} of {workshops.length} workshops shown</p>

      {shown.length === 0 ? (
        <p className={styles.empty}>
          No workshop matches these filters.{' '}
          <button type="button" className={qs.textLink} onClick={() => choose({ region: '', language: '', when: '' })}>Show all workshops</button>
        </p>
      ) : (
        <ul className={qs.list} style={{ marginTop: 'var(--sp-8)' }}>
          {shown.map(w => (
            <li key={w.id} className={qs.listItem}>
              <Link href={`/workshops/${encodeURIComponent(w.id)}`} className={qs.listLink}>
                <h2 className={qs.listTitle} style={{ overflowWrap: 'anywhere' }}>{w.name}</h2>
                <p className={qs.listSummary}>
                  {[w.start_date ? formatDates({ start: w.start_date, end: w.end_date ?? w.start_date }) : 'Dates to be announced',
                    w.region && regionName(w.region), w.language && languageName(w.language)].filter(Boolean).join(', ')}
                </p>
                <p className={qs.listMeta}>{joinLabel(w)}{w.host && `. Hosted by ${w.host}`}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
