// SSRF-safe fetching for the lab-auto-review function.
// -----------------------------------------------------------------------------
// Submissions and the GitHub API are fetched from inside a privileged function,
// so every request is checked before it leaves: HTTPS only, an allow-list of
// hosts, no credentials in the URL, the standard port, and — re-checked on every
// redirect hop — a destination that resolves exclusively to public IP addresses.
// Responses are bounded in size and time. This module does the fetching and the
// address checks; evidence.ts decides what a response proves.

export const MAX_REDIRECTS = 3
export const MAX_RESPONSE_BYTES = 256 * 1024
export const CHECK_TIMEOUT_MS = 8_000
export const MAX_URL_LENGTH = 2_048

// Hosts a *student submission* may point at.
export const REPO_HOSTS = new Set(['github.com', 'www.github.com', 'gitlab.com'])
// Hosts the function itself may call to gather evidence.
export const API_HOSTS = new Set(['api.github.com'])

type DnsRecordType = 'A' | 'AAAA'
export type DnsResolver = (
  hostname: string,
  recordType: DnsRecordType,
  signal: AbortSignal,
) => Promise<string[]>

export type DestinationCheck =
  | { ok: true; url: URL }
  | { ok: false; detail: string }

export type SafeFetchResult =
  | { ok: true; status: number; headers: Headers; text: string }
  | { ok: false; detail: string }

const systemDnsResolver: DnsResolver = (hostname, recordType) =>
  // Deno is only referenced when no resolver is injected (production path).
  (globalThis as { Deno?: { resolveDns: (hostname: string, recordType: DnsRecordType) => Promise<string[]> } }).Deno!.resolveDns(hostname, recordType)

export function parseAllowedUrl(raw: string, allowedHosts: Set<string> = REPO_HOSTS): DestinationCheck {
  if (raw.length > MAX_URL_LENGTH) {
    return { ok: false, detail: 'The URL is too long to check automatically.' }
  }

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, detail: 'The submission is not a valid URL.' }
  }

  if (url.protocol !== 'https:') {
    return { ok: false, detail: 'Automatic review only checks HTTPS links.' }
  }
  if (url.username || url.password) {
    return { ok: false, detail: 'Links cannot contain credentials.' }
  }
  if (url.port && url.port !== '443') {
    return { ok: false, detail: 'Links must use the standard HTTPS port.' }
  }
  if (!allowedHosts.has(url.hostname)) {
    return { ok: false, detail: 'This host is not supported for automatic review.' }
  }

  return { ok: true, url }
}

export async function validateDestination(
  candidate: string | URL,
  signal: AbortSignal,
  resolver: DnsResolver = systemDnsResolver,
  allowedHosts: Set<string> = REPO_HOSTS,
): Promise<DestinationCheck> {
  const parsed = parseAllowedUrl(String(candidate), allowedHosts)
  if (!parsed.ok) return parsed

  const answers = await Promise.allSettled([
    resolver(parsed.url.hostname, 'A', signal),
    resolver(parsed.url.hostname, 'AAAA', signal),
  ])

  const addresses: string[] = []
  for (const answer of answers) {
    if (answer.status === 'fulfilled') {
      addresses.push(...answer.value)
      continue
    }
    // A hostname can be IPv4-only or IPv6-only. A missing record family is
    // harmless; timeouts and other resolver errors make the destination unsafe.
    if (!isMissingDnsRecord(answer.reason)) {
      return { ok: false, detail: 'The destination could not be checked safely.' }
    }
  }

  if (addresses.length === 0 || addresses.some(address => !isPublicIp(address))) {
    return { ok: false, detail: 'The destination did not resolve exclusively to public addresses.' }
  }

  return parsed
}

// A GET that enforces every address and size guard on each redirect hop and
// returns the (bounded) response body as text. Callers parse it.
export async function safeFetch(
  raw: string,
  opts: {
    resolver?: DnsResolver
    fetcher?: typeof fetch
    allowedHosts?: Set<string>
    headers?: Record<string, string>
    maxBytes?: number
    signal?: AbortSignal
  } = {},
): Promise<SafeFetchResult> {
  const resolver = opts.resolver ?? systemDnsResolver
  const fetcher = opts.fetcher ?? fetch
  const allowedHosts = opts.allowedHosts ?? REPO_HOSTS
  const maxBytes = opts.maxBytes ?? MAX_RESPONSE_BYTES

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (opts.signal) opts.signal.addEventListener('abort', onAbort, { once: true })
  const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  let current = raw

  try {
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
      const destination = await validateDestination(current, controller.signal, resolver, allowedHosts)
      if (!destination.ok) return { ok: false, detail: destination.detail }

      const response = await fetcher(destination.url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'zcash-builders-auto-review',
          ...opts.headers,
          Range: `bytes=0-${maxBytes - 1}`,
        },
      })

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('Location')
        await response.body?.cancel()
        if (!location || redirectCount === MAX_REDIRECTS) {
          return { ok: false, detail: 'The redirect could not be checked safely.' }
        }
        current = new URL(location, destination.url).toString()
        continue
      }

      const declared = Number(response.headers.get('Content-Length') ?? 0)
      if (declared > maxBytes) {
        await response.body?.cancel()
        return { ok: false, detail: 'The response is too large to check automatically.' }
      }

      const bounded = await readBounded(response, maxBytes)
      if (bounded === null) {
        return { ok: false, detail: 'The response is too large to check automatically.' }
      }
      return { ok: true, status: response.status, headers: response.headers, text: bounded }
    }
  } catch {
    return { ok: false, detail: 'The destination could not be checked safely.' }
  } finally {
    clearTimeout(timeout)
    if (opts.signal) opts.signal.removeEventListener('abort', onAbort)
  }

  return { ok: false, detail: 'The redirect limit was reached.' }
}

async function readBounded(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytesRead = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytesRead += value.byteLength
      if (bytesRead > maxBytes) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(bytesRead)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

function isMissingDnsRecord(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { name?: string; code?: string }
  return candidate.name === 'NotFound' || candidate.code === 'ENODATA' || candidate.code === 'ENOTFOUND'
}

export function isPublicIp(address: string): boolean {
  if (address.includes('.') && !address.includes(':')) return isPublicIpv4(address)
  const groups = parseIpv6(address)
  if (!groups) return false

  // IPv4-mapped IPv6 addresses must pass the IPv4 checks too.
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) {
    return isPublicIpv4(`${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`)
  }

  // Permit only global unicast (2000::/3); this excludes loopback, unspecified,
  // unique-local, link-local, multicast, and IPv4-compatible addresses.
  if (groups[0] < 0x2000 || groups[0] > 0x3fff) return false

  // Exclude special-purpose and documentation ranges inside global unicast.
  if (groups[0] === 0x2001 && (groups[1] <= 0x01ff || groups[1] === 0x0db8)) return false
  if (groups[0] === 0x2002) return false // 6to4 embeds an IPv4 destination.
  return true
}

function isPublicIpv4(address: string): boolean {
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b, c] = parts

  if (a === 0 || a === 10 || a === 127 || a >= 224) return false
  if (a === 100 && b >= 64 && b <= 127) return false // shared address space
  if (a === 169 && b === 254) return false // link-local, including metadata endpoints
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 192 && b === 0 && c === 0) return false
  if (a === 192 && b === 0 && c === 2) return false
  if (a === 192 && b === 88 && c === 99) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  return true
}

function parseIpv6(address: string): number[] | null {
  const normalized = address.toLowerCase()
  if (!normalized.includes(':') || normalized.includes('%')) return null

  const halves = normalized.split('::')
  if (halves.length > 2) return null
  if (halves.length === 2 && halves[0].includes('.')) return null

  const parseSide = (side: string): number[] | null => {
    if (!side) return []
    const parts = side.split(':')
    const groups: number[] = []
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]
      if (part.includes('.')) {
        if (index !== parts.length - 1) return null
        const ipv4 = part.split('.').map(Number)
        if (ipv4.length !== 4 || ipv4.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return null
        groups.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3])
        continue
      }
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null
      groups.push(parseInt(part, 16))
    }
    return groups
  }

  const left = parseSide(halves[0])
  const right = parseSide(halves[1] ?? '')
  if (!left || !right) return null

  if (halves.length === 1) return left.length === 8 ? left : null
  const missing = 8 - left.length - right.length
  if (missing < 1) return null
  return [...left, ...Array(missing).fill(0), ...right]
}
