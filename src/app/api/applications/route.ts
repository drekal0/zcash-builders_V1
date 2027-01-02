import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { validateApplication } from '@/lib/applications/validation.mjs'
import { createClient as createSessionClient } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Submit a valid application form.' }, { status: 400 })
  }

  const validation = validateApplication(body)
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })
  const { name, email, github, country, background, motivation, cohortId } = validation.value

  const turnstileToken = 'turnstileToken' in body && typeof body.turnstileToken === 'string'
    ? body.turnstileToken
    : ''
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY
  if (!turnstileSecret) {
    return NextResponse.json({ error: 'Application submissions are temporarily unavailable.' }, { status: 503 })
  }
  if (!turnstileToken || turnstileToken.length > 2048) {
    return NextResponse.json({ error: 'Complete the security check before submitting your application.' }, { status: 400 })
  }

  const turnstileData = new URLSearchParams({ secret: turnstileSecret, response: turnstileToken })
  const clientIp = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (clientIp) turnstileData.set('remoteip', clientIp)

  let turnstileResult: { success?: boolean; action?: string }
  try {
    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: turnstileData,
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    })
    if (!verification.ok) throw new Error('Turnstile verification unavailable')
    turnstileResult = await verification.json()
  } catch {
    return NextResponse.json({ error: 'The security check could not be verified. Please try again.' }, { status: 503 })
  }
  if (!turnstileResult.success || turnstileResult.action !== 'application') {
    return NextResponse.json({ error: 'The security check expired or could not be verified. Please complete it again.' }, { status: 400 })
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return NextResponse.json({ error: 'Application submissions are temporarily unavailable.' }, { status: 503 })
  const client = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  // Someone signed in applies as their own account, whatever email was sent.
  const { data: { user } } = await (await createSessionClient()).auth.getUser()
  const { error } = await client.rpc('submit_public_application', {
    p_name: name,
    p_email: email,
    p_github: github || null,
    p_country: country || null,
    p_background: background,
    p_motivation: motivation,
    p_cohort_id: cohortId,
    p_ip: request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown',
    p_user_id: user?.id ?? null,
  })

  if (error?.message.includes('application_exists')) return NextResponse.json({ error: 'You already have a place in this cohort or an application being reviewed. Sign in with that email to check its status.' }, { status: 409 })
  if (error?.message.includes('rate_limited')) return NextResponse.json({ error: 'Too many applications were submitted from this network. Please try again later.' }, { status: 429 })
  if (error?.message.includes('cohort_unavailable')) return NextResponse.json({ error: 'That cohort is no longer accepting applications. Refresh the page and choose an open cohort.' }, { status: 409 })
  if (error) return NextResponse.json({ error: 'We could not submit your application. Please try again later.' }, { status: 500 })

  return NextResponse.json({ ok: true })
}
