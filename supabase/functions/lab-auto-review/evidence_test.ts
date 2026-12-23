import { type LabEvidence, parseRepo, reviewSubmission } from './evidence.ts'
import type { DnsResolver } from './security.ts'

const publicResolver: DnsResolver = async (_hostname, type) =>
  type === 'A' ? ['140.82.121.4'] : Promise.reject(Object.assign(new Error('no AAAA record'), { name: 'NotFound' }))

interface MockApi {
  meta?: Record<string, unknown>
  metaStatus?: number
  tree?: { path: string; type: string }[]
  treeStatus?: number
}

// A fetcher that answers the two GitHub API calls the checker makes.
const mockFetcher = (api: MockApi): typeof fetch => async input => {
  const path = new URL(String(input)).pathname
  if (path.includes('/git/trees/')) {
    return new Response(JSON.stringify({ tree: api.tree ?? [] }), { status: api.treeStatus ?? 200 })
  }
  return new Response(JSON.stringify(api.meta ?? {}), { status: api.metaStatus ?? 200 })
}

const repoLab: LabEvidence = {
  kind: 'github_repo',
  requirements: {
    required_paths: ['README.md'],
    require_any_of: ['src', 'package.json'],
    forbid_fork: true,
    forbid_archived: true,
    fresh_after_start: true,
  },
}

const goodTree = [
  { path: 'README.md', type: 'blob' },
  { path: 'src', type: 'tree' },
  { path: 'src/index.ts', type: 'blob' },
]

Deno.test('no evidence spec routes to a mentor', async () => {
  const r = await reviewSubmission(null, 'https://github.com/a/b', { resolver: publicResolver })
  if (r.decision !== 'manual') throw new Error('expected manual for a lab with no spec')
})

Deno.test('manual_only labs always route to a mentor', async () => {
  const r = await reviewSubmission({ kind: 'manual_only', requirements: {} }, 'https://github.com/a/b', { resolver: publicResolver })
  if (r.decision !== 'manual') throw new Error('expected manual for a manual_only lab')
})

Deno.test('a non-repository link routes to a mentor', async () => {
  for (const url of ['https://github.com/just-a-profile', 'https://example.com/x/y', 'not a url']) {
    const r = await reviewSubmission(repoLab, url, { resolver: publicResolver, fetcher: mockFetcher({}) })
    if (r.decision !== 'manual') throw new Error(`expected manual for ${url}`)
  }
})

Deno.test('GitLab repositories are not auto-checked yet', async () => {
  const r = await reviewSubmission(repoLab, 'https://gitlab.com/a/b', { resolver: publicResolver, fetcher: mockFetcher({}) })
  if (r.decision !== 'manual') throw new Error('expected manual for an unsupported host')
})

Deno.test('a repo meeting every check is auto-approved and lists the evidence', async () => {
  const fetcher = mockFetcher({ meta: { fork: false, archived: false, pushed_at: '2026-03-01T00:00:00Z', default_branch: 'main' }, tree: goodTree })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'approve') throw new Error(`expected approve, got ${r.decision}: ${r.detail}`)
  if (!r.detail.includes('README.md') || !r.detail.toLowerCase().includes('code')) throw new Error(`detail should enumerate checks: ${r.detail}`)
})

Deno.test('a fork is held for review', async () => {
  const fetcher = mockFetcher({ meta: { fork: true, archived: false, pushed_at: '2026-03-01T00:00:00Z', default_branch: 'main' }, tree: goodTree })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'manual') throw new Error('expected a fork to be held for review')
  if (!r.detail.toLowerCase().includes('fork')) throw new Error(`detail should say why: ${r.detail}`)
})

Deno.test('a missing required file is held for review', async () => {
  const fetcher = mockFetcher({ meta: { fork: false, archived: false, pushed_at: '2026-03-01T00:00:00Z', default_branch: 'main' }, tree: [{ path: 'src', type: 'tree' }] })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'manual') throw new Error('expected a missing README to be held')
})

Deno.test('an empty repo with no code is held for review', async () => {
  const fetcher = mockFetcher({ meta: { fork: false, archived: false, pushed_at: '2026-03-01T00:00:00Z', default_branch: 'main' }, tree: [{ path: 'README.md', type: 'blob' }] })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'manual') throw new Error('expected a repo with no code artefact to be held')
})

Deno.test('a repo untouched since the cohort started is held for review', async () => {
  const fetcher = mockFetcher({ meta: { fork: false, archived: false, pushed_at: '2025-12-01T00:00:00Z', default_branch: 'main' }, tree: goodTree })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'manual') throw new Error('expected a stale repo to be held when the cohort start is known')
})

Deno.test('freshness is skipped, not failed, when the cohort has no start date', async () => {
  const fetcher = mockFetcher({ meta: { fork: false, archived: false, pushed_at: '2020-01-01T00:00:00Z', default_branch: 'main' }, tree: goodTree })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: null, resolver: publicResolver, fetcher })
  if (r.decision !== 'approve') throw new Error(`expected approve when freshness cannot be judged: ${r.detail}`)
  if (!r.detail.toLowerCase().includes('not checked')) throw new Error(`detail should note the skipped check: ${r.detail}`)
})

Deno.test('a missing repository (404) is held for review', async () => {
  const fetcher = mockFetcher({ metaStatus: 404 })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'manual') throw new Error('expected a 404 repo to be held')
  if (!r.detail.toLowerCase().includes('not found')) throw new Error(`detail should explain: ${r.detail}`)
})

Deno.test('a GitHub rate limit (403) is held for review', async () => {
  const fetcher = mockFetcher({ metaStatus: 403 })
  const r = await reviewSubmission(repoLab, 'https://github.com/dev/lab', { cohortStart: '2026-01-15', resolver: publicResolver, fetcher })
  if (r.decision !== 'manual') throw new Error('expected a rate-limited check to be held')
})

Deno.test('parseRepo extracts owner and name and strips .git and extra path', () => {
  const cases: [string, string | null][] = [
    ['https://github.com/dev/lab', 'dev/lab'],
    ['https://github.com/dev/lab.git', 'dev/lab'],
    ['https://www.github.com/dev/lab/tree/main', 'dev/lab'],
    ['https://github.com/dev', null],
    ['https://example.com/dev/lab', null],
  ]
  for (const [url, want] of cases) {
    const r = parseRepo(url)
    const got = r ? `${r.owner}/${r.name}` : null
    if (got !== want) throw new Error(`parseRepo(${url}) = ${got}, want ${want}`)
  }
})
