'use client'

import Link from 'next/link'

export function RouteLoading({ label = 'Loading page…' }: { label?: string }) {
  return (
    <main aria-busy="true" aria-live="polite" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)', color: 'var(--ink-3)', fontFamily: 'var(--sans)' }}>
      <div style={{ display: 'grid', justifyItems: 'center', gap: '14px' }}>
        <span aria-hidden="true" style={{ width: '30px', height: '30px', border: '2px solid var(--line-3)', borderTopColor: 'var(--gold)', borderRadius: '50%', animation: 'route-spin 0.8s linear infinite' }} />
        <span>{label}</span>
      </div>
      <style>{'@keyframes route-spin { to { transform: rotate(360deg); } }'}</style>
    </main>
  )
}

export function RouteError({ reset }: { reset: () => void }) {
  return (
    <main role="alert" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', background: 'var(--bg)', color: 'var(--ink)', fontFamily: 'var(--sans)' }}>
      <section style={{ width: 'min(100%, 480px)', padding: '32px', border: '1px solid var(--line-2)', borderRadius: '16px', background: 'var(--bg-1)', textAlign: 'center' }}>
        <p style={{ color: 'var(--gold)', fontFamily: 'var(--mono)', fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Something went wrong</p>
        <h1 style={{ margin: '12px 0', fontFamily: 'var(--serif)', fontSize: '32px', fontWeight: 400 }}>We couldn’t load this page.</h1>
        <p style={{ color: 'var(--ink-3)', fontSize: '14px', lineHeight: 1.6 }}>Try again. If the problem continues, return to the learning platform.</p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '24px' }}>
          <button onClick={reset} style={{ minHeight: '44px', padding: '0 18px', border: 0, borderRadius: '8px', background: 'var(--gold)', color: 'var(--bg)', fontWeight: 700, cursor: 'pointer' }}>Try again</button>
          <Link href="/" style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', padding: '0 18px', border: '1px solid var(--line-2)', borderRadius: '8px', color: 'var(--ink-2)' }}>Home</Link>
        </div>
      </section>
    </main>
  )
}

export function RouteNotFound() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', background: 'var(--bg)', color: 'var(--ink)', fontFamily: 'var(--sans)' }}>
      <section style={{ width: 'min(100%, 480px)', padding: '32px', border: '1px solid var(--line-2)', borderRadius: '16px', background: 'var(--bg-1)', textAlign: 'center' }}>
        <p style={{ color: 'var(--gold)', fontFamily: 'var(--mono)', fontSize: '11px', letterSpacing: '0.12em' }}>404 · NOT FOUND</p>
        <h1 style={{ margin: '12px 0', fontFamily: 'var(--serif)', fontSize: '32px', fontWeight: 400 }}>We couldn’t find that page.</h1>
        <p style={{ color: 'var(--ink-3)', fontSize: '14px', lineHeight: 1.6 }}>The link may be outdated, or the lesson may have moved.</p>
        <Link href="/learn" style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', marginTop: '24px', padding: '0 18px', borderRadius: '8px', background: 'var(--gold)', color: 'var(--bg)', fontWeight: 700 }}>Browse lessons</Link>
      </section>
    </main>
  )
}
