// Regional workshops: /workshops
// Public: no sign-in needed. Shows the workshops whose host lists them.

import type { Metadata } from 'next'

import { QuickStartsShell } from '@/components/quick-starts/QuickStartsShell'
import qs from '@/components/quick-starts/quick-starts.module.css'
import WorkshopList from '@/components/workshops/WorkshopList'
import styles from '@/components/workshops/workshops.module.css'
import { fetchPublicWorkshops } from '@/lib/public-workshops'

const title = 'Regional Workshops'
const description = 'Zcash developer workshops run by local communities. Find one near you, in your language.'

export const metadata: Metadata = { title, description, openGraph: { title, description, type: 'website' } }

export default async function WorkshopsPage({ searchParams }: PageProps<'/workshops'>) {
  const [params, workshops] = await Promise.all([searchParams, fetchPublicWorkshops()])
  const filter = (name: string) => (typeof params[name] === 'string' ? params[name] : '')

  return (
    <QuickStartsShell section="workshops">
      <h1 className="text-h1">Regional Workshops</h1>
      <p className={qs.lead}>
        Learn to build with Zcash with a community near you. Each workshop has its own host, dates and courses.
      </p>
      {!workshops ? (
        <p role="alert" className={styles.error}>We could not load the workshops. Please try again in a few minutes.</p>
      ) : workshops.length === 0 ? (
        <p className={styles.empty}>No workshops are planned right now. Please check back later.</p>
      ) : (
        <WorkshopList workshops={workshops} initial={{ region: filter('region'), language: filter('language'), when: filter('when') }} />
      )}
    </QuickStartsShell>
  )
}
