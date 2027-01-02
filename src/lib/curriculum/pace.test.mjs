import assert from 'node:assert/strict'
import test from 'node:test'
import { accessRule, accessState, cohortPace } from './pace.ts'

const now = new Date('2027-03-10T12:00:00Z')
const inDays = d => new Date(now.getTime() + d * 86_400_000).toISOString()
const active = d => ({ status: 'active', access_expires_at: d === null ? null : inDays(d) })

test('access without an end date never counts down', () => {
  const open = { ended: false, daysLeft: null, warning: false }
  assert.deepEqual(accessState(null, now), open)
  assert.deepEqual(accessState(active(null), now), open)
  assert.deepEqual(accessState({ status: 'completed', access_expires_at: inDays(-5) }, now), open)
})

test('the warning starts three days before access ends', () => {
  assert.deepEqual(accessState(active(14), now), { ended: false, daysLeft: 14, warning: false })
  assert.deepEqual(accessState(active(3.01), now), { ended: false, daysLeft: 4, warning: false })
  assert.deepEqual(accessState(active(3), now), { ended: false, daysLeft: 3, warning: true })
  assert.deepEqual(accessState(active(0.1), now), { ended: false, daysLeft: 1, warning: true })
  assert.equal(accessState(active(0), now).ended, true)
})

test('the rule is only shown for cohorts with a time limit', () => {
  assert.equal(accessRule(null), null)
  assert.match(accessRule(14), /every 14 days/)
})

const weeks = { unit: 'week', sessions: ['a', 'b', 'c'].map((key, i) => ({ label: `Week ${i + 1}`, moduleKeys: [key] })) }
const size = key => ({ a: 5, b: 6, c: 7 })[key]
const pace = (start, done, program = weeks) => cohortPace(program, start, size, done, '2027-03-10')

test('a cohort without a start date has no pace', () => {
  assert.equal(pace(null, 0), null)
  assert.equal(pace('not a date', 0), null)
})

test('before the start, it counts the days to go', () => {
  assert.deepEqual(pace('2027-03-12', 0), { state: 'upcoming', daysToStart: 2 })
})

test('in the first week nobody is behind', () => {
  assert.deepEqual(pace('2027-03-10', 0), { state: 'running', session: 'Week 1', number: 1, of: 3, behind: 0 })
})

test('only finished weeks are expected', () => {
  assert.deepEqual(pace('2027-03-03', 2), { state: 'running', session: 'Week 2', number: 2, of: 3, behind: 3 })
  assert.equal(pace('2027-03-03', 5).behind, 0)
  assert.equal(pace('2027-03-03', 9).behind, 0)
})

test('after the last week every lesson is expected', () => {
  assert.deepEqual(pace('2027-01-01', 10), { state: 'over', behind: 8 })
})

test('a program of days moves on each day', () => {
  assert.equal(pace('2027-03-09', 0, { ...weeks, unit: 'day' }).session, 'Week 2')
})
