import assert from 'node:assert/strict'
import test from 'node:test'
import { filterWorkshops, formatDates, inviteState, isNow, joinLabel, lastDay, newCohortId, sessionDates, timezoneOptions, todayIn, webLink } from './workshops.ts'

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

test('workshops are filtered by region, language and date', () => {
  const now = new Date('2027-03-10T12:00:00Z')
  const w = (id, region, language, start_date, end_date) => ({ id, region, language, timezone: 'UTC', start_date, end_date })
  const list = [
    w('now', 'europe', 'en', '2027-03-08', '2027-03-10'), w('soon', 'europe', 'fr', '2027-03-11', '2027-03-12'),
    w('edge', 'africa', 'fr', '2027-04-09', '2027-04-10'), w('later', 'africa', 'en', '2027-04-10', '2027-04-11'), w('none', 'africa', 'en', null, null),
  ]
  const ids = f => filterWorkshops(list, { region: '', language: '', when: '', ...f }, now).map(x => x.id)
  assert.equal(ids({}).length, 5)
  assert.deepEqual(ids({ region: 'europe' }), ['now', 'soon'])
  assert.deepEqual(ids({ region: 'africa', language: 'fr' }), ['edge'])
  assert.deepEqual(ids({ when: 'now' }), ['now'])
  assert.deepEqual(ids({ when: 'soon' }), ['soon', 'edge'])
  assert.deepEqual(ids({ when: 'later' }), ['later'])
})

test('visitors read how to join', () => {
  const label = (status, join_method = 'application', full = false) => joinLabel({ status, join_method, full })
  assert.equal(label('open'), 'Taking applications')
  assert.equal(label('open', 'application', true), 'Full, with a waitlist')
  assert.equal(label('upcoming'), 'Applications not open yet')
  assert.equal(label('active'), 'Applications closed')
  assert.equal(label('open', 'invite'), 'Invite only')
  assert.equal(label('completed', 'invite'), 'Ended')
})

test('only web addresses become links', () => {
  assert.equal(webLink('https://example.org'), 'https://example.org')
  assert.equal(webLink('javascript:alert(1)'), null)
  assert.equal(webLink(null), null)
})

test('an invite link stops when it is switched off, expired or used up', () => {
  const now = new Date('2027-03-10T12:00:00Z')
  const state = x => inviteState({ revoked_at: null, expires_at: null, max_uses: null, used_count: 3, ...x }, now)
  assert.equal(state({}), 'Active')
  assert.equal(state({ max_uses: 4, expires_at: '2027-03-11T00:00:00Z' }), 'Active')
  assert.equal(state({ max_uses: 3 }), 'Used up')
  assert.equal(state({ expires_at: '2027-03-10T12:00:00Z' }), 'Expired')
  assert.equal(state({ revoked_at: '2027-03-09T00:00:00Z', max_uses: 3 }), 'Switched off')
})
