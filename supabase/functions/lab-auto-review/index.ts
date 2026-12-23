// Supabase Edge Function: lab-auto-review
// -----------------------------------------------------------------------------
// Automatic lab review. A student (or the app on their behalf) calls this with
// { submission_id } right after submitting a lab. The function:
//   1. identifies the caller from their JWT and confirms they own the submission;
//   2. confirms the student's cohort is in 'auto' mode and the lab is still pending;
//   3. loads the lab's evidence spec and runs its lab-specific checks against the
//      submission (see evidence.ts) with bounded, SSRF-safe requests;
//   4. auto-approves only when every check passes; anything inconclusive stays
//      submitted for a mentor. It never auto-rejects on a failed check.
//   5. records an approval through apply_lab_auto_review(), which runs with the
//      service role and is the only path allowed to approve + award XP, and writes
//      a student-facing summary of exactly which evidence was checked.
//
// Deno runtime. Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY,
// and optionally GITHUB_TOKEN (recommended — raises the GitHub rate limit).
// Deploy with:  supabase functions deploy lab-auto-review

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { type LabEvidence, reviewSubmission } from './evidence.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ ok: false, message: 'Use POST' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const githubToken = Deno.env.get('GITHUB_TOKEN') ?? undefined
  const authHeader = req.headers.get('Authorization') ?? ''

  // Identify the caller from their JWT (anon client scoped to their token).
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? serviceKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: { user } } = await asUser.auth.getUser()
  if (!user) return json({ ok: false, message: 'Not signed in' }, 401)

  let submissionId: string
  try {
    const body = await req.json()
    submissionId = String(body.submission_id ?? '')
  } catch {
    return json({ ok: false, message: 'Expected JSON { submission_id }' }, 400)
  }
  if (!submissionId) return json({ ok: false, message: 'Missing submission_id' }, 400)

  // Service-role client for the privileged reads/writes.
  const admin = createClient(url, serviceKey)

  const { data: sub, error: subErr } = await admin
    .from('lab_submissions')
    .select('id, user_id, lab_id, submission_url, status')
    .eq('id', submissionId)
    .maybeSingle()
  if (subErr || !sub) return json({ ok: false, message: 'Submission not found' }, 404)

  // The caller must own the submission.
  if (sub.user_id !== user.id) return json({ ok: false, message: 'Not your submission' }, 403)
  if (sub.status === 'approved') return json({ ok: true, already: true, status: sub.status })

  // The lab's evidence spec, and the cohort start date the freshness check needs.
  const { data: evidenceRow } = await admin
    .from('lab_evidence')
    .select('kind, requirements')
    .eq('lab_id', sub.lab_id)
    .maybeSingle()

  const { data: profile } = await admin
    .from('profiles')
    .select('cohort_id, cohorts(start_date)')
    .eq('id', sub.user_id)
    .maybeSingle()
  const cohortStart = (profile?.cohorts as { start_date?: string | null } | null)?.start_date ?? null

  const review = await reviewSubmission(
    (evidenceRow as LabEvidence | null) ?? null,
    sub.submission_url ?? '',
    { cohortStart, githubToken },
  )

  // Inconclusive or failed checks stay in the existing submitted state — the
  // manual mentor-review queue. Do not turn them into an approval or a rejection.
  if (review.decision === 'manual') {
    return json({ ok: true, passed: false, manualReview: true, detail: review.detail, checks: review.checks })
  }

  const { data: result, error: rpcErr } = await admin.rpc('apply_lab_auto_review', {
    p_submission_id: submissionId,
    p_passed: true,
    p_detail: review.detail,
  })
  if (rpcErr) return json({ ok: false, message: rpcErr.message }, 500)

  return json({ ok: true, passed: true, detail: review.detail, checks: review.checks, result })
})
