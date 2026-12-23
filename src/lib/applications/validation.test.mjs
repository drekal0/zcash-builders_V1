import assert from 'node:assert/strict'
import test from 'node:test'
import { validateApplication } from './validation.mjs'

const validApplication = {
  name: 'Ada Lovelace',
  email: 'ADA@example.com',
  github: 'ada',
  country: 'UK',
  background: 'typescript',
  motivation: '',
  cohortId: 'cohort-01',
}

test('normalizes a valid application and allows blank motivation', () => {
  const result = validateApplication(validApplication)
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.value.email, 'ada@example.com')
    assert.equal(result.value.motivation, '')
  }
})

test('rejects malformed requests and invalid field lengths and values', () => {
  assert.equal(validateApplication(null).ok, false)
  assert.equal(validateApplication({ ...validApplication, name: 'A' }).ok, false)
  assert.equal(validateApplication({ ...validApplication, email: 'not-an-email' }).ok, false)
  assert.equal(validateApplication({ ...validApplication, background: 'shell' }).ok, false)
  assert.equal(validateApplication({ ...validApplication, motivation: 'x'.repeat(2001) }).ok, false)
  assert.equal(validateApplication({ ...validApplication, cohortId: '' }).ok, false)
})
