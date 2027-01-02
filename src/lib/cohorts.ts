export const COHORT_KINDS = { global: 'Global Cohort', organizer: 'Organizer-hosted', regional: 'Regional' } as const
export type CohortKind = keyof typeof COHORT_KINDS

/** Empty for a kind this version does not know, or a database one release behind. */
export const cohortKindLabel = (kind?: string | null) => COHORT_KINDS[kind as CohortKind] ?? ''

/** Same rule as the database: open through the end date, in UTC. */
export function cohortHasEnded(cohort: { status?: string | null; end_date?: string | null }, now = new Date()) {
  return cohort.status === 'completed' || (!!cohort.end_date && cohort.end_date < now.toISOString().slice(0, 10))
}
