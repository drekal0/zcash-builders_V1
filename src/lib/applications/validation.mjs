const allowedBackgrounds = new Set(['rust', 'typescript', 'python', 'mobile', 'go', 'other'])

export function validateApplication(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Submit a valid application form.' }
  }

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const github = typeof body.github === 'string' ? body.github.trim() : ''
  const country = typeof body.country === 'string' ? body.country.trim() : ''
  const motivation = typeof body.motivation === 'string' ? body.motivation.trim() : ''
  const cohortId = typeof body.cohortId === 'string' ? body.cohortId : ''

  if (name.length < 2 || name.length > 100) return { ok: false, error: 'Your name must be between 2 and 100 characters.' }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' }
  if (github.length > 100 || country.length > 100) return { ok: false, error: 'GitHub and country fields must be 100 characters or fewer.' }
  if (typeof body.background !== 'string' || !allowedBackgrounds.has(body.background)) return { ok: false, error: 'Select a listed primary language.' }
  if (motivation.length > 2000) return { ok: false, error: 'Motivation must be 2,000 characters or fewer.' }
  if (!cohortId || cohortId.length > 100) return { ok: false, error: 'Choose an available cohort.' }

  return {
    ok: true,
    value: { name, email, github, country, background: body.background, motivation, cohortId },
  }
}
