import { REGION_LABELS, type Region } from '@/types'
import { plural } from '@/lib/curriculum/pace'
import { keptProgram, programTotals } from '@/lib/curriculum/programs'
import { LANGUAGES, formatDates, webLink, type PublicWorkshop } from '@/lib/workshops'
import qs from '@/components/quick-starts/quick-starts.module.css'
import WorkshopSchedule from './WorkshopSchedule'
import styles from './workshops.module.css'

/** A workshop's name, host, facts and schedule. The page adds how to join between them. */
export default function WorkshopDetails({ workshop: w, children }: { workshop: PublicWorkshop; children: React.ReactNode }) {
  const program = keptProgram(w)
  const totals = program && programTotals(program)
  const website = webLink(w.website)
  const facts = [
    ['Dates', w.start_date ? formatDates({ start: w.start_date, end: w.end_date ?? w.start_date }) : 'To be announced'],
    ['Region', w.region && (REGION_LABELS[w.region as Region] ?? w.region)],
    ['Language', w.language && (LANGUAGES[w.language] ?? w.language)],
    ['Seats', w.max_students === null ? 'No limit' : `${w.max_students}${w.full ? ', all taken' : ''}`],
    ['Courses', totals && `${plural(totals.lessons, 'lesson')}, ${plural(totals.labs, 'lab')}`],
  ].filter(([, value]) => value)

  return (
    <>
      <h1 className="text-h1" style={{ overflowWrap: 'anywhere' }}>{w.name}</h1>
      {w.host && <p className={qs.lead}>Hosted by {w.host}</p>}
      <dl className={qs.facts}>
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {w.description && <p className={`${qs.text} ${styles.description}`} style={{ marginTop: 'var(--sp-8)' }}>{w.description}</p>}
      {website && <p className={qs.text}><a href={website} target="_blank" rel="noopener noreferrer" className={qs.textLink} style={{ overflowWrap: 'anywhere' }}>{website}</a></p>}

      {children}

      {program && (
        <section className={qs.section} aria-labelledby="schedule">
          <h2 id="schedule" className={qs.heading}>Schedule and courses</h2>
          {w.start_date && <p className={qs.text}>Dates are in {(w.timezone ?? 'UTC').replaceAll('_', ' ')} time.</p>}
          <div className={styles.schedule}><WorkshopSchedule program={program} startDate={w.start_date} timeZone={w.timezone} /></div>
        </section>
      )}
    </>
  )
}
