// Per-lab evidence checks for automatic review.
// -----------------------------------------------------------------------------
// Given a lab's evidence spec (from the lab_evidence table) and a student's
// submission URL, decide whether the submission proves the required work. A lab
// is auto-approved only when its own checks pass. Everything else — no spec, an
// unsupported host, a missing repository, a rate limit, or any failed check —
// returns 'manual' and lands in the mentor queue. The checker never auto-rejects:
// a failed heuristic should cost a mentor a glance, not cost the student their XP.
//
// github_repo checks run against the GitHub REST API with two bounded, SSRF-safe
// requests: the repository metadata, and its file tree. Set a GITHUB_TOKEN env
// var so the function uses the authenticated rate limit (5000/hr vs 60/hr).

import { API_HOSTS, type DnsResolver, REPO_HOSTS, safeFetch } from './security.ts'

export type EvidenceKind = 'github_repo' | 'manual_only'

export interface LabEvidence {
  kind: EvidenceKind
  requirements: {
    required_paths?: string[]
    require_any_of?: string[]
    forbid_fork?: boolean
    forbid_archived?: boolean
    fresh_after_start?: boolean
  }
}

export interface ReviewContext {
  cohortStart?: string | null // the cohort's start_date (YYYY-MM-DD), if set
  githubToken?: string
  resolver?: DnsResolver
  fetcher?: typeof fetch
}

export interface CheckResult {
  name: string
  ok: boolean | null // null = could not be evaluated (skipped)
  note: string
}

export interface Review {
  decision: 'approve' | 'manual'
  detail: string
  checks: CheckResult[]
}

const held = (detail: string, checks: CheckResult[] = []): Review => ({ decision: 'manual', detail, checks })

export async function reviewSubmission(
  evidence: LabEvidence | null,
  submissionUrl: string,
  ctx: ReviewContext = {},
): Promise<Review> {
  if (!evidence) {
    return held('No automatic checks are defined for this lab. A mentor will review it.')
  }
  if (evidence.kind === 'manual_only') {
    return held('This lab is reviewed by a mentor. Your submission is in the queue.')
  }

  const repo = parseRepo(submissionUrl)
  if (!repo) {
    return held('That link is not a GitHub repository the checker can read. A mentor will review it.')
  }
  if (repo.host !== 'github.com') {
    return held(`Automatic checks don't cover ${repo.host} yet. A mentor will review it.`)
  }

  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' }
  if (ctx.githubToken) headers.Authorization = `Bearer ${ctx.githubToken}`
  const api = (path: string) =>
    safeFetch(`https://api.github.com${path}`, {
      allowedHosts: API_HOSTS,
      headers,
      resolver: ctx.resolver,
      fetcher: ctx.fetcher,
    })

  // 1. Repository metadata.
  const metaRes = await api(`/repos/${repo.owner}/${repo.name}`)
  if (!metaRes.ok) return held('The repository could not be checked safely. A mentor will review it.')
  if (metaRes.status === 404) return held('The repository was not found — is it private? A mentor will review it.')
  if (metaRes.status === 403) return held('GitHub is rate-limiting checks right now. A mentor will review it.')
  if (metaRes.status !== 200) return held(`GitHub returned HTTP ${metaRes.status}. A mentor will review it.`)

  let meta: GithubRepo
  try {
    meta = JSON.parse(metaRes.text)
  } catch {
    return held('The repository data could not be read. A mentor will review it.')
  }

  const req = evidence.requirements ?? {}
  const checks: CheckResult[] = []

  if (req.forbid_fork) {
    checks.push({ name: 'original repository', ok: meta.fork === false, note: meta.fork ? 'the repo is a fork' : 'not a fork' })
  }
  if (req.forbid_archived) {
    checks.push({ name: 'active repository', ok: meta.archived === false, note: meta.archived ? 'the repo is archived' : 'not archived' })
  }
  if (req.fresh_after_start) {
    if (!ctx.cohortStart) {
      checks.push({ name: 'worked on during the cohort', ok: null, note: 'cohort start date not set; skipped' })
    } else {
      const pushed = Date.parse(meta.pushed_at ?? '')
      const start = Date.parse(`${ctx.cohortStart}T00:00:00Z`)
      const fresh = Number.isFinite(pushed) && Number.isFinite(start) && pushed >= start
      checks.push({ name: 'worked on during the cohort', ok: fresh, note: fresh ? 'pushed after the cohort started' : 'no pushes since the cohort started' })
    }
  }

  // 2. File tree — one request, matched case-insensitively against required paths.
  const needPaths = (req.required_paths ?? []).length > 0 || (req.require_any_of ?? []).length > 0
  if (needPaths) {
    const branch = meta.default_branch || 'main'
    const treeRes = await api(`/repos/${repo.owner}/${repo.name}/git/trees/${encodeURIComponent(branch)}?recursive=1`)
    if (!treeRes.ok) return held('The repository files could not be read. A mentor will review it.', checks)
    if (treeRes.status !== 200) return held('The repository files could not be read. A mentor will review it.', checks)

    let tree: GithubTree
    try {
      tree = JSON.parse(treeRes.text)
    } catch {
      return held('The repository files could not be read. A mentor will review it.', checks)
    }
    const paths = (tree.tree ?? []).map(entry => entry.path.toLowerCase())
    const present = (p: string) => {
      const target = p.replace(/\/$/, '').toLowerCase()
      return paths.some(path => path === target || path.startsWith(`${target}/`))
    }

    for (const path of req.required_paths ?? []) {
      checks.push({ name: `${path}`, ok: present(path), note: present(path) ? 'present' : 'missing' })
    }
    const anyOf = req.require_any_of ?? []
    if (anyOf.length > 0) {
      const found = anyOf.find(present)
      checks.push({
        name: 'code in the repository',
        ok: Boolean(found),
        note: found ? `found ${found}` : `none of: ${anyOf.join(', ')}`,
      })
    }
  }

  const failed = checks.filter(c => c.ok === false)
  if (failed.length > 0) {
    return { decision: 'manual', detail: summarise(checks, false), checks }
  }
  return { decision: 'approve', detail: summarise(checks, true), checks }
}

function summarise(checks: CheckResult[], approved: boolean): string {
  const passed = checks.filter(c => c.ok === true).map(c => `${c.name} (${c.note})`)
  const missed = checks.filter(c => c.ok === false).map(c => `${c.name} (${c.note})`)
  const skipped = checks.filter(c => c.ok === null).map(c => `${c.name} (${c.note})`)
  const parts: string[] = []
  if (approved) {
    parts.push('Auto-approved by the platform.')
    if (passed.length) parts.push(`Verified: ${passed.join('; ')}.`)
    if (skipped.length) parts.push(`Not checked: ${skipped.join('; ')}.`)
  } else {
    parts.push('Held for a mentor to review.')
    if (missed.length) parts.push(`Not met: ${missed.join('; ')}.`)
    if (passed.length) parts.push(`Already verified: ${passed.join('; ')}.`)
  }
  return parts.join(' ')
}

export function parseRepo(raw: string): { host: string; owner: string; name: string } | null {
  const parsed = (() => {
    try {
      return new URL(raw)
    } catch {
      return null
    }
  })()
  if (!parsed || parsed.protocol !== 'https:') return null
  if (!REPO_HOSTS.has(parsed.hostname)) return null

  const segments = parsed.pathname.split('/').filter(Boolean)
  if (segments.length < 2) return null
  const owner = segments[0]
  const name = segments[1].replace(/\.git$/, '')
  if (!owner || !name) return null
  const host = parsed.hostname === 'www.github.com' ? 'github.com' : parsed.hostname
  return { host, owner, name }
}

interface GithubRepo {
  fork?: boolean
  archived?: boolean
  private?: boolean
  pushed_at?: string
  created_at?: string
  default_branch?: string
}

interface GithubTree {
  tree?: { path: string; type: string }[]
  truncated?: boolean
}
