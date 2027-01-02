import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { ALL_LESSON_META } from './outline.ts'

// Read as text: the content files are bundled for the server, not for Node.
const dir = new URL('./content/', import.meta.url)
const source = readdirSync(dir).map(file => readFileSync(new URL(file, dir), 'utf8')).join('\n')

test('every lesson in the outline has text, so no link opens an empty lesson', () => {
  const written = new Set([...source.matchAll(/['"](l-\d\d-\d\d)['"]\s*:\s*\{/g)].map(m => m[1]))
  assert.deepEqual(ALL_LESSON_META.map(l => l.id).filter(id => !written.has(id)), [])
})
