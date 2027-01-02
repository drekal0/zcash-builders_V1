import assert from 'node:assert/strict'
import test from 'node:test'
import { addCustomLessons, neighbours } from './program-lessons.ts'

const modules = [
  { key: 'b', stage: '02', week: 5, title: 'B', lab: null, lessons: [{ id: 'b1' }] },
  { key: 'a', stage: '01', week: 3, title: 'A', lab: null, lessons: [{ id: 'a1' }, { id: 'a2' }] },
]
const custom = (id, module_key) => ({ id, module_key, stage: '01', week: 3, title: id, subtitle: null, type: 'lesson', xp: 5, duration: 1 })
const ids = list => list.map(m => m.lessons.map(l => l.id))

test('an added lesson goes at the end of its module', () => {
  assert.deepEqual(ids(addCustomLessons(modules, [custom('c1', 'a')])), [['b1'], ['a1', 'a2', 'c1']])
})

test('lessons without a module, or from another program, are left out', () => {
  assert.deepEqual(ids(addCustomLessons(modules, [custom('c1', null), custom('c2', 'z')])), [['b1'], ['a1', 'a2']])
})

test('the outline is not changed', () => {
  addCustomLessons(modules, [custom('c1', 'a')])
  assert.equal(modules[1].lessons.length, 2)
})

test('next and previous stay inside the program', () => {
  const order = ['b1', 'a1', 'a2']
  assert.deepEqual(neighbours(order, 'b1'), { prev: undefined, next: 'a1' })
  assert.deepEqual(neighbours(order, 'a2'), { prev: 'a1', next: undefined })
  assert.deepEqual(neighbours(order, 'outside'), {})
})
