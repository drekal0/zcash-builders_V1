import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { MODULES } from './outline.ts'

// The database keeps its own copy of each lesson's module. These must match.
const dir = new URL('../../../supabase/migrations/', import.meta.url)
const sql = readdirSync(dir).sort().map(file => readFileSync(new URL(file, dir), 'utf8')).join('\n')

// The newest module wins, in case a later migration moves a lesson.
const moduleOf = new Map([...sql.matchAll(/\('((?:l|lab)-[\d-]+)', '(s\d\d-w\d[a-z]?)'\)/g)].map(m => [m[1], m[2]]))

test('every lesson and lab has the same module in the database as in the outline', () => {
  const outline = new Map(MODULES.flatMap(m => [
    ...m.lessons.map(l => [l.id, m.key]),
    ...(m.lab ? [[m.lab.id, m.key]] : []),
  ]))
  assert.ok(outline.size > 0)
  assert.deepEqual([...moduleOf].sort(), [...outline].sort())
})
