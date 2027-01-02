import assert from 'node:assert/strict'
import test from 'node:test'
import { formatDates, isNow, lastDay, newCohortId, sessionDates, timezoneOptions, todayIn } from './workshops.ts'

const program = (unit, length) => ({ unit, length, sessions: Array.from({ length }, () => ({ label: '', moduleKeys: [] })) })

test('each day or week gets its own dates', () => {
  assert.deepEqual(sessionDates(program('day', 2), '2027-02-28'), [
    { start: '2027-02-28', end: '2027-02-28' }, { start: '2027-03-01', end: '2027-03-01' }])
  assert.deepEqual(sessionDates(program('week', 2), '2027-03-01'), [
    { start: '2027-03-01', end: '2027-03-07' }, { start: '2027-03-08', end: '2027-03-14' }])
})

test('the end date comes from the length', () => {
  assert.equal(lastDay(program('day', 2), '2027-03-01'), '2027-03-02')
  assert.equal(lastDay(program('day', 5), '2027-03-01'), '2027-03-05')
  assert.equal(lastDay(program('week', 6), '2027-03-01'), '2027-04-11')
})

test('today depends on the time zone', () => {
  const late = new Date('2027-03-01T23:30:00Z')
  assert.equal(todayIn('UTC', late), '2027-03-01')
  assert.equal(todayIn('Africa/Lagos', late), '2027-03-02')
  assert.equal(todayIn('America/Bogota', late), '2027-03-01')
  assert.equal(todayIn('Not/AZone', late), '2027-03-01')
  assert.equal(todayIn(null, late), '2027-03-01')
})

test('dates are short to read', () => {
  assert.equal(formatDates({ start: '2027-03-01', end: '2027-03-01' }), 'Mon 1 Mar')
  assert.equal(formatDates({ start: '2027-03-29', end: '2027-04-04' }), '29 Mar – 4 Apr')
})

test('a session is now from its first through its last day', () => {
  const week = { start: '2027-03-01', end: '2027-03-07' }
  assert.deepEqual(['2027-02-28', '2027-03-01', '2027-03-07', '2027-03-08'].map(d => isNow(week, d)), [false, true, true, false])
})

test('an unlisted time zone is added, and a name becomes an ID', () => {
  assert.ok(timezoneOptions('Asia/Kolkata').some(([id]) => id === 'Asia/Kolkata'))
  assert.equal(timezoneOptions('UTC').length, timezoneOptions().length)
  assert.match(newCohortId('Lagos: Zcash Sprint!'), /^lagos-zcash-sprint-[0-9a-f]{6}$/)
  assert.match(newCohortId('ኢትዮጵያ'), /^cohort-[0-9a-f]{6}$/)
})
