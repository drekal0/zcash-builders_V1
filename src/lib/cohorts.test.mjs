import test from 'node:test'
import assert from 'node:assert/strict'
import { cohortHasEnded, cohortKindLabel } from './cohorts.ts'

test('a cohort is open through its end date', () => {
  const now = new Date('2027-05-10T23:00:00Z')
  assert.equal(cohortHasEnded({ status: 'open', end_date: '2027-05-10' }, now), false)
  assert.equal(cohortHasEnded({ status: 'open', end_date: '2027-05-09' }, now), true)
  assert.equal(cohortHasEnded({ status: 'open', end_date: null }, now), false)
  assert.equal(cohortHasEnded({ status: 'completed', end_date: '2027-12-01' }, now), true)
})

test('an unknown kind has no label', () => {
  assert.equal(cohortKindLabel('organizer'), 'Organizer-hosted')
  assert.equal(cohortKindLabel(undefined), '')
})
