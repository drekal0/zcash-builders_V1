import {
  API_HOSTS,
  type DnsResolver,
  isPublicIp,
  MAX_RESPONSE_BYTES,
  parseAllowedUrl,
  safeFetch,
  validateDestination,
} from './security.ts'

const signal = () => new AbortController().signal
const publicResolver: DnsResolver = async (_hostname, type) =>
  type === 'A' ? ['140.82.121.4'] : Promise.reject(Object.assign(new Error('no AAAA record'), { name: 'NotFound' }))

Deno.test('only allows HTTPS links to supported repository hosts', () => {
  if (!parseAllowedUrl('https://github.com/zcash/zcash').ok) throw new Error('expected GitHub repository URL to pass')
  if (!parseAllowedUrl('https://gitlab.com/zcash/zcash').ok) throw new Error('expected GitLab repository URL to pass')
  for (const url of [
    'http://github.com/zcash/zcash',
    'https://github.com.evil.example/zcash/zcash',
    'https://github.com@127.0.0.1/zcash/zcash',
    'https://github.com:8443/zcash/zcash',
    'https://127.0.0.1/zcash/zcash',
  ]) {
    if (parseAllowedUrl(url).ok) throw new Error(`unexpectedly allowed ${url}`)
  }
})

Deno.test('api host allow-list is separate from the submission host allow-list', () => {
  if (!parseAllowedUrl('https://api.github.com/repos/zcash/zcash', API_HOSTS).ok) throw new Error('expected API host to pass with API hosts')
  if (parseAllowedUrl('https://api.github.com/repos/zcash/zcash').ok) throw new Error('API host must not be accepted as a submission host')
  if (parseAllowedUrl('https://github.com/zcash/zcash', API_HOSTS).ok) throw new Error('submission host must not be accepted as an API host')
})

Deno.test('rejects non-public IPv4 and IPv6 ranges', () => {
  for (const address of [
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254',
    '172.16.0.1', '192.168.1.1', '198.18.0.1', '224.0.0.1',
    '::', '::1', 'fc00::1', 'fe80::1', 'ff02::1', '2001:db8::1',
    '::ffff:127.0.0.1',
  ]) {
    if (isPublicIp(address)) throw new Error(`unexpectedly allowed ${address}`)
  }
  if (!isPublicIp('140.82.121.4')) throw new Error('expected public IPv4 to pass')
  if (!isPublicIp('2606:4700:90:0:f22e:fbec:5bed:a9b9')) throw new Error('expected public IPv6 to pass')
})

Deno.test('requires all returned DNS answers to be public', async () => {
  const unsafeResolver: DnsResolver = async (_hostname, type) =>
    type === 'A' ? ['140.82.121.4', '10.0.0.8'] : Promise.reject(Object.assign(new Error('no AAAA record'), { name: 'NotFound' }))
  const result = await validateDestination('https://github.com/zcash/zcash', signal(), unsafeResolver)
  if (result.ok) throw new Error('expected mixed public/private DNS answers to fail closed')

  const safe = await validateDestination('https://github.com/zcash/zcash', signal(), publicResolver)
  if (!safe.ok) throw new Error(`expected public DNS answers to pass: ${safe.detail}`)
})

Deno.test('fails closed when DNS cannot be checked', async () => {
  const failingResolver: DnsResolver = async () => { throw new Error('resolver timeout') }
  const result = await validateDestination('https://github.com/zcash/zcash', signal(), failingResolver)
  if (result.ok) throw new Error('expected resolver failure to fail closed')
})

Deno.test('safeFetch revalidates redirect targets before fetching them', async () => {
  let requests = 0
  const fetcher: typeof fetch = async () => {
    requests++
    return new Response(null, { status: 302, headers: { Location: 'https://attacker.example/private' } })
  }
  const result = await safeFetch('https://github.com/zcash/zcash', { resolver: publicResolver, fetcher })
  if (result.ok) throw new Error('expected an unvalidated redirect target to be refused')
  if (requests !== 1) throw new Error('unexpectedly fetched the unvalidated redirect target')
})

Deno.test('safeFetch follows only validated redirects and caps the redirect count', async () => {
  let requests = 0
  const fetcher: typeof fetch = async () => {
    requests++
    if (requests === 1) return new Response(null, { status: 302, headers: { Location: 'https://www.github.com/zcash/zcash' } })
    return new Response('ok', { status: 200 })
  }
  const result = await safeFetch('https://github.com/zcash/zcash', { resolver: publicResolver, fetcher })
  if (!result.ok || requests !== 2) throw new Error('expected one validated redirect and a reachable destination')

  let redirectRequests = 0
  const redirectLoop: typeof fetch = async () => {
    redirectRequests++
    return new Response(null, { status: 302, headers: { Location: `/zcash/zcash?hop=${redirectRequests}` } })
  }
  const loop = await safeFetch('https://github.com/zcash/zcash', { resolver: publicResolver, fetcher: redirectLoop })
  if (loop.ok || redirectRequests !== 4) throw new Error('expected the redirect limit to stop after three redirects')
})

Deno.test('safeFetch sends a response range and refuses oversized responses', async () => {
  let sawRange = false
  const fetcher: typeof fetch = async (_input, init) => {
    sawRange = new Headers(init?.headers).get('Range') === `bytes=0-${MAX_RESPONSE_BYTES - 1}`
    return new Response(null, { status: 200, headers: { 'Content-Length': String(MAX_RESPONSE_BYTES + 1) } })
  }
  const result = await safeFetch('https://github.com/zcash/zcash', { resolver: publicResolver, fetcher })
  if (result.ok || !sawRange) throw new Error('expected an oversized declared body to be refused with a Range header sent')

  const streamedBody = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(MAX_RESPONSE_BYTES + 1))
      controller.close()
    },
  })
  const streamResult = await safeFetch('https://github.com/zcash/zcash', {
    resolver: publicResolver,
    fetcher: async () => new Response(streamedBody, { status: 200 }),
  })
  if (streamResult.ok) throw new Error('expected the streamed byte cap to be enforced')
})

Deno.test('safeFetch returns the bounded body for a valid response', async () => {
  const fetcher: typeof fetch = async () => new Response('{"ok":true}', { status: 200 })
  const result = await safeFetch('https://api.github.com/repos/z/z', {
    allowedHosts: API_HOSTS,
    resolver: publicResolver,
    fetcher,
  })
  if (!result.ok || result.text !== '{"ok":true}') throw new Error('expected the bounded response body to be returned')
})
