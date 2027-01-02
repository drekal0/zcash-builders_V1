import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

// The bundler finds './outline' without its extension; Node needs it.
registerHooks({ resolve: (name, context, next) => next(name === './outline' ? './outline.ts' : name, context) })
const { PROGRAM_PRESETS, offeredTo, programModules } = await import('./programs.ts')

// The database keeps its own copy of each preset. The newest one wins.
const dir = new URL('../../../supabase/migrations/', import.meta.url)
const sql = readdirSync(dir).sort().map(file => readFileSync(new URL(file, dir), 'utf8')).join('\n')
const row = /\('([\w-]+)', '([^']+)', '(\w+)', '(day|week)', (\d+),\s+'([^']+)',\s+true,\s+'(\[[^']+\])'::jsonb\)/g
const saved = new Map([...sql.matchAll(row)].map(([, id, name, format, unit, length, description, sessions]) =>
  [id, { id, name, format, unit, length: Number(length), description, isPreset: true, sessions: JSON.parse(sessions) }]))

test('every preset is the same in the database as in the code', () => {
  assert.deepEqual(Object.fromEntries(saved), Object.fromEntries(PROGRAM_PRESETS.map(p => [p.id, p])))
})

test('every preset has a session for each day or week, and only real modules', () => {
  for (const p of PROGRAM_PRESETS) {
    assert.equal(p.sessions.length, p.length, p.id)
    assert.equal(programModules(p).length, p.sessions.flatMap(s => s.moduleKeys).length, p.id)
  }
})

test('workshops are offered 2 days, 1, 2 and 6 weeks, and the 8 weeks stay with the Global Cohort', () => {
  const lengths = kind => PROGRAM_PRESETS.filter(p => offeredTo(p.id, kind)).map(p => `${p.length} ${p.unit}`)
  assert.deepEqual(lengths('regional'), ['2 day', '5 day', '2 week', '6 week'])
  assert.ok(lengths('global').includes('8 week'))
  assert.ok(lengths('organizer').includes('8 week'))
})
