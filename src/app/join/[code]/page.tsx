// An invite link to a workshop: /join/[code]
// The code is the invitation, so the address is kept out of search engines and
// is not passed on to other sites.

import type { Metadata } from 'next'

import { QuickStartsShell } from '@/components/quick-starts/QuickStartsShell'
import JoinWorkshop from '@/components/workshops/JoinWorkshop'

export const metadata: Metadata = { title: 'Join a workshop', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function JoinPage({ params }: PageProps<'/join/[code]'>) {
  return (
    <QuickStartsShell section="workshops">
      <JoinWorkshop code={(await params).code} />
    </QuickStartsShell>
  )
}
