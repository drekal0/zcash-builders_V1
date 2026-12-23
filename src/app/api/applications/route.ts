import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { validateApplication } from '@/lib/applications/validation.mjs'

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Submit a valid application form.' }, { status: 400 })
  }

  const validation = validateApplication(body)
  if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })
  const { name, email, github, country, background, motivation, cohortId } = validation.value

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) return NextResponse.json({ error: 'Application submissions are temporarily unavailable.' }, { status: 503 })
  const client = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { error } = await client.rpc('submit_public_application', {
    p_name: name,
    p_email: email,
    p_github: github || null,
    p_country: country || null,
    p_background: background,
    p_motivation: motivation,
    p_cohort_id: cohortId,
    p_ip: request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown',
  })

  if (error?.message.includes('application_exists')) return NextResponse.json({ error: 'An application already exists for this email. Sign in with that email to check its status.' }, { status: 409 })
  if (error?.message.includes('rate_limited')) return NextResponse.json({ error: 'Too many applications were submitted from this network. Please try again later.' }, { status: 429 })
  if (error?.message.includes('cohort_unavailable')) return NextResponse.json({ error: 'That cohort is no longer accepting applications. Refresh the page and choose an open cohort.' }, { status: 409 })
  if (error) return NextResponse.json({ error: 'We could not submit your application. Please try again later.' }, { status: 500 })

  return NextResponse.json({ ok: true })
}
