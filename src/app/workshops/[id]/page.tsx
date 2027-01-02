// One regional workshop: /workshops/[id]
// A workshop its host does not list is a normal 404.

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { QuickStartsShell } from '@/components/quick-starts/QuickStartsShell'
import qs from '@/components/quick-starts/quick-starts.module.css'
import WorkshopDetails from '@/components/workshops/WorkshopDetails'
import styles from '@/components/workshops/workshops.module.css'
import { fetchPublicWorkshops } from '@/lib/public-workshops'
import type { PublicWorkshop } from '@/lib/workshops'

export async function generateMetadata({ params }: PageProps<'/workshops/[id]'>): Promise<Metadata> {
  const workshop = (await fetchPublicWorkshops(decodeURIComponent((await params).id)))?.[0]
  if (!workshop) return {}
  const title = workshop.name
  const description = workshop.description ?? 'A Zcash developer workshop run by a local community.'
  return { title, description, openGraph: { title, description, type: 'website' } }
}

function HowToJoin({ workshop: w }: { workshop: PublicWorkshop }) {
  if (w.status === 'completed') return <p className={qs.text}>This workshop has ended.</p>
  if (w.join_method === 'invite') {
    return <p className={qs.text}>This workshop is by invitation. The host shares a link with the people they invite. Open that link to join.</p>
  }
  if (w.status !== 'open') {
    return <p className={qs.text}>{w.status === 'upcoming' ? 'Applications are not open yet. Please check back later.' : 'Applications are closed.'}</p>
  }
  return (
    <>
      <p className={qs.text}>
        {w.full
          ? 'All seats are taken right now. You can still apply, and the host may waitlist you until a seat opens.'
          : 'Apply, and the host reads your application. It is free.'}
      </p>
      <Link href={`/apply?cohort=${encodeURIComponent(w.id)}`} className={`btn btn-primary ${styles.action}`}>Apply to this workshop</Link>
    </>
  )
}

export default async function WorkshopPage({ params }: PageProps<'/workshops/[id]'>) {
  const workshops = await fetchPublicWorkshops(decodeURIComponent((await params).id))
  if (workshops && !workshops.length) notFound()

  return (
    <QuickStartsShell section="workshops">
      <Link href="/workshops" className={qs.back}>← All workshops</Link>
      {!workshops ? (
        <p role="alert" className={styles.error}>We could not load this workshop. Please try again in a few minutes.</p>
      ) : (
        <WorkshopDetails workshop={workshops[0]}>
          <section className={qs.section} aria-labelledby="join">
            <h2 id="join" className={qs.heading}>How to join</h2>
            <HowToJoin workshop={workshops[0]} />
          </section>
        </WorkshopDetails>
      )}
    </QuickStartsShell>
  )
}
