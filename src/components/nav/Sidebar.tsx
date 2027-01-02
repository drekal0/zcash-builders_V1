'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

interface SidebarProps {
  role?: 'student' | 'admin' | 'admin+student' | 'mentor' | 'region_lead'
  userName?: string
  userInitial?: string
  cohort?: string
}

const ZcashLogo = () => (
  <svg width="30" height="30" viewBox="0 0 1080 1080" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path
      d="m270,540c0-148.9,121.1-270,270-270s270,121.1,270,270-121.1,270-270,270-270-121.1-270-270Zm366.31-125.3v41.09l-114.28,155h114.28v54.5h-73.67v45.16h-45.28v-45.16h-73.67v-41.09l114.16-155h-114.16v-54.5h73.67v-45.28h45.28v45.28h73.67Z"
      fill="#f4b728"
      fillRule="evenodd"
    />
  </svg>
)

const icons = {
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
      <polyline points="9 22 9 12 15 12 15 22"/>
    </svg>
  ),
  dashboard: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
      <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
    </svg>
  ),
  learn: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
    </svg>
  ),
  review: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
    </svg>
  ),
  quickStarts: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>
    </svg>
  ),
  community: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
    </svg>
  ),
  admin: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
    </svg>
  ),
  people: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
      <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
    </svg>
  ),
  program: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 14h8M8 17h5"/>
    </svg>
  ),
  logout: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
      <polyline points="16 17 21 12 16 7"/>
      <line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  ),
  chevron: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6"/>
    </svg>
  ),
  menu: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="3" y1="6" x2="21" y2="6"/>
      <line x1="3" y1="12" x2="21" y2="12"/>
      <line x1="3" y1="18" x2="21" y2="18"/>
    </svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"/>
      <line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  ),
}

function isLearnRoute(pathname: string) {
  return pathname.startsWith('/learn') || pathname.startsWith('/dashboard')
}

export default function Sidebar({ role = 'student', userName = 'Student', userInitial = 'S', cohort = 'Cohort 01' }: SidebarProps) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [learnExpanded, setLearnExpanded] = useState(() => isLearnRoute(pathname))
  const [signingOut, setSigningOut] = useState(false)
  const [myCohorts, setMyCohorts] = useState<{ id: string; name: string }[]>([])
  const [hasEnded, setHasEnded] = useState(false)   // access to one of their cohorts ended
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState('')
  const [previousPathname, setPreviousPathname] = useState(pathname)

  // On route change, close the sidebar and expand the learn dropdown on learn routes.
  // Adjusted during render rather than in an effect to avoid an extra commit.
  if (pathname !== previousPathname) {
    setPreviousPathname(pathname)
    setOpen(false)
    if (isLearnRoute(pathname)) setLearnExpanded(true)
  }

  // Prevent body scroll when sidebar is open on mobile
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [open])

  // The cohorts this builder can switch between
  useEffect(() => {
    let cancelled = false
    async function loadCohorts() {
      const client = createClient()
      if (!client) return
      const { data: { session } } = await client.auth.getSession()
      if (!session) return
      const { data } = await client
        .from('enrollments')
        .select('status, access_expires_at, cohorts(id, name)')
        .eq('user_id', session.user.id)
        .neq('status', 'expired')
        .order('enrolled_at')
        .overrideTypes<{ status: string; access_expires_at: string | null; cohorts: { id: string; name: string } | null }[], { merge: false }>()
      if (cancelled || !data) return
      const open = new Map<string, { id: string; name: string }>()
      for (const e of data) {
        const ended = e.status !== 'completed' && e.access_expires_at && new Date(e.access_expires_at) <= new Date()
        if (e.cohorts && !ended) open.set(e.cohorts.id, e.cohorts)
      }
      setMyCohorts([...open.values()])
      setHasEnded(data.some(e => e.cohorts && !open.has(e.cohorts.id)))
    }
    loadCohorts()
    return () => { cancelled = true }
  }, [])

  async function switchCohort(cohortId: string) {
    const client = createClient()
    if (!client) return
    setSwitching(true)
    setSwitchError('')
    const { data, error } = await client.rpc('set_active_cohort', { p_cohort_id: cohortId })
    if (error || !data?.ok) {
      setSwitchError(data?.message || 'Could not switch cohort. Please try again.')
      setSwitching(false)
      return
    }
    // Reload so the page, chat and program all follow the new cohort.
    window.location.reload()
  }

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await createClient()?.auth.signOut()
    } finally {
      // A full page load clears anything still held in memory from this account.
      window.location.href = '/login'
    }
  }

  const isActive = (href: string) => {
    if (href === '/portal') return pathname === '/portal'
    return pathname.startsWith(href)
  }

  // The program builder's address starts with the cohort page's, so only one lights up.
  const onPrograms = isActive('/lead-admin/programs')
  const onCohort = isActive('/lead-admin') && !onPrograms

  const navLinkStyle = (active: boolean): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    gap: '11px',
    padding: '10px 12px',
    borderRadius: '8px',
    color: active ? 'var(--gold)' : 'var(--ink-3)',
    background: active ? 'var(--gold-faint)' : 'transparent',
    border: `1px solid ${active ? 'var(--gold-dim)' : 'transparent'}`,
    fontSize: '13px',
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'all 0.15s',
    textDecoration: 'none',
    minHeight: 'var(--touch-min)',
  })

  const hintStyle: React.CSSProperties = { display: 'block', fontSize: '11px', fontWeight: 400, color: 'var(--ink-4)', marginTop: '2px' }

  const iconStyle: React.CSSProperties = {
    width: '15px',
    height: '15px',
    flexShrink: 0,
    opacity: 0.75,
  }

  return (
    <>
      {/* ── Hamburger button — tablet + mobile only ── */}
      <button
        className="menu-btn"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
      >
        <span style={iconStyle}>{icons.menu}</span>
      </button>

      {/* ── Overlay backdrop ── */}
      <div
        className={`sidebar-overlay ${open ? 'open' : ''}`}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      {/* ── Sidebar ── */}
      <nav
        className={`sidebar ${open ? 'open' : ''}`}
        aria-label="Main navigation"
      >
        {/* Close button (tablet + mobile) */}
        <button
          className="hide-desktop show-tablet"
          onClick={() => setOpen(false)}
          aria-label="Close navigation"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            width: '32px',
            height: '32px',
            background: 'var(--bg-3)',
            border: '1px solid var(--line-2)',
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: 'var(--ink-3)',
          }}
        >
          <span style={{ width: '14px', height: '14px' }}>{icons.close}</span>
        </button>

        {/* Logo */}
        <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: '12px', textDecoration: 'none' }}>
          <span style={{ display: 'flex', filter: 'drop-shadow(0 3px 10px var(--gold-glow))' }}>
            <ZcashLogo />
          </span>
          <span style={{ fontFamily: 'var(--serif)', fontSize: '20px', color: 'var(--ink)' }}>
            Zcash <em style={{ fontStyle: 'italic', color: 'var(--gold)' }}>Builders</em>
          </span>
        </Link>

        {/* Nav label */}
        <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--ink-5)', padding: '0 10px' }}>
          Student Portal
        </div>

        {/* Nav links */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>

          {/* Portal */}
          <Link href="/portal" style={navLinkStyle(isActive('/portal'))}>
            <span style={iconStyle}>{icons.home}</span>
            My Portal
          </Link>

          {/* Dashboard */}
          <Link href="/dashboard" style={navLinkStyle(isActive('/dashboard'))}>
            <span style={iconStyle}>{icons.dashboard}</span>
            Dashboard
          </Link>

          {/* Learning Path — expandable */}
          <button
            onClick={() => setLearnExpanded(!learnExpanded)}
            style={{
              ...navLinkStyle(isActive('/learn')),
              width: '100%',
              border: 'none',
              background: isActive('/learn') ? 'var(--gold-faint)' : 'transparent',
            }}
          >
            <span style={iconStyle}>{icons.learn}</span>
            <span style={{ flex: 1, textAlign: 'left' }}>Learning Path</span>
            <span style={{
              width: '12px',
              height: '12px',
              flexShrink: 0,
              transition: 'transform 0.2s',
              transform: learnExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
              opacity: 0.5,
            }}>
              {icons.chevron}
            </span>
          </button>

          {/* Learning Path children */}
          {learnExpanded && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', paddingLeft: '10px', borderLeft: '1px solid var(--line-2)', marginLeft: '15px' }}>
              <Link
                href="/learn/curriculum"
                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '6px', color: isActive('/learn/curriculum') ? 'var(--gold)' : 'var(--ink-3)', background: isActive('/learn/curriculum') ? 'var(--gold-faint)' : 'transparent', fontSize: '12px', fontWeight: 500, minHeight: '36px' }}
              >
                Curriculum
              </Link>
              <Link
                href="/learn/tree"
                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '6px', color: isActive('/learn/tree') ? 'var(--gold)' : 'var(--ink-3)', background: isActive('/learn/tree') ? 'var(--gold-faint)' : 'transparent', fontSize: '12px', fontWeight: 500, minHeight: '36px' }}
              >
                Lesson Tree
              </Link>
            </div>
          )}

          {/* Quick Starts — public guides, open to everyone */}
          <Link href="/quick-starts" style={navLinkStyle(isActive('/quick-starts'))}>
            <span style={iconStyle}>{icons.quickStarts}</span>
            Quick Starts
          </Link>

          {/* Community */}
          <Link href="/portal#community" style={navLinkStyle(false)}>
            <span style={iconStyle}>{icons.community}</span>
            Community
          </Link>

          {/* Lab review — mentors, region leads and admins */}
          {role !== 'student' && (
            <Link href="/review" style={navLinkStyle(isActive('/review'))}>
              <span style={iconStyle}>{icons.review}</span>
              Review Labs
            </Link>
          )}

          {/* Admin link — only for admin */}
          {(role === 'admin' || role === 'admin+student') && (
            <Link href="/admin" style={{ ...navLinkStyle(isActive('/admin')), color: 'var(--red)', borderColor: isActive('/admin') ? 'var(--red-dim)' : 'transparent', background: isActive('/admin') ? 'var(--red-faint)' : 'transparent', marginTop: '8px', borderTop: '1px solid var(--line)', paddingTop: '12px' }}>
              <span style={iconStyle}>{icons.admin}</span>
              Admin Panel
            </Link>
          )}

          {/* Organizer tools — a region lead's own cohort, and the program builder */}
          {(role === 'admin' || role === 'admin+student' || role === 'region_lead') && (
            <div role="group" aria-label="Organizer" style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px', borderTop: '1px solid var(--line)', paddingTop: '12px' }}>
              <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--ink-4)', padding: '0 12px 4px' }}>Organizer</div>
              {role === 'region_lead' && (
                <Link href="/lead-admin" aria-current={onCohort ? 'page' : undefined} style={navLinkStyle(onCohort)}>
                  <span style={iconStyle}>{icons.people}</span>
                  <span>Manage my Cohort<span style={hintStyle}>Applications, students, dates</span></span>
                </Link>
              )}
              <Link href="/lead-admin/programs" aria-current={onPrograms ? 'page' : undefined} style={navLinkStyle(onPrograms)}>
                <span style={iconStyle}>{icons.program}</span>
                <span>Design a Program<span style={hintStyle}>Choose the lessons and length</span></span>
              </Link>
            </div>
          )}
        </div>

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Cohort switcher — only for people in more than one cohort */}
        {(myCohorts.length > 1 || (hasEnded && myCohorts.some(c => c.id !== cohort))) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="sidebar-cohort" style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-4)', padding: '0 2px' }}>
              {switching ? 'Switching…' : 'Your cohort'}
            </label>
            <select
              id="sidebar-cohort"
              value={myCohorts.some(c => c.id === cohort) ? cohort : ''}
              onChange={e => switchCohort(e.target.value)}
              disabled={switching}
              style={{ width: '100%', minHeight: 'var(--touch-min)', padding: '8px 10px', background: 'var(--bg-3)', border: '1px solid var(--line-2)', borderRadius: '8px', color: 'var(--ink-2)', fontSize: '12px', cursor: 'pointer' }}
            >
              {!myCohorts.some(c => c.id === cohort) && <option value="" disabled>Choose a cohort</option>}
              {myCohorts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {switchError && <div role="alert" style={{ fontSize: '11px', color: 'var(--red)' }}>{switchError}</div>}
          </div>
        )}

        {/* User info */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', background: 'var(--bg-2)', border: '1px solid var(--line-2)', borderRadius: '8px' }}>
          <div style={{
            width: '28px', height: '28px', borderRadius: '50%', flexShrink: 0,
            background: 'rgba(244,183,40,0.12)', border: '1px solid var(--gold-dim)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: 'var(--serif)', fontSize: '13px', color: 'var(--gold)',
          }}>
            {userInitial}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {userName}
            </div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: '10px', color: 'var(--ink-4)' }}>
              {cohort}
            </div>
          </div>
          <div style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--success)', flexShrink: 0 }} />
        </div>

        {/* Sign out */}
        <button
          style={{
            display: 'flex', alignItems: 'center', gap: '9px',
            padding: '9px 12px', borderRadius: '8px',
            color: 'var(--ink-4)', background: 'none',
            border: '1px solid var(--line-2)', fontSize: '12px',
            cursor: 'pointer', transition: 'all 0.2s', width: '100%',
            minHeight: 'var(--touch-min)',
          }}
          onClick={handleSignOut}
          disabled={signingOut}
        >
          <span style={{ width: '13px', height: '13px' }}>{icons.logout}</span>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </nav>

      {/* ── Bottom nav — mobile only ── */}
      <nav className="bottom-nav" aria-label="Bottom navigation">
        <Link href="/portal" className={`bottom-nav-item ${pathname === '/portal' ? 'active' : ''}`} aria-label="My Portal">
          <span style={{ width: '20px', height: '20px' }}>{icons.home}</span>
          <span className="bottom-nav-label">Portal</span>
        </Link>
        <Link href="/dashboard" className={`bottom-nav-item ${pathname.startsWith('/dashboard') ? 'active' : ''}`} aria-label="Dashboard">
          <span style={{ width: '20px', height: '20px' }}>{icons.dashboard}</span>
          <span className="bottom-nav-label">Learn</span>
        </Link>
        <Link href="/learn/curriculum" className={`bottom-nav-item ${pathname.startsWith('/learn') ? 'active' : ''}`} aria-label="Learning Path">
          <span style={{ width: '20px', height: '20px' }}>{icons.learn}</span>
          <span className="bottom-nav-label">Path</span>
        </Link>
        <Link href="/portal#community" className="bottom-nav-item" aria-label="Community">
          <span style={{ width: '20px', height: '20px' }}>{icons.community}</span>
          <span className="bottom-nav-label">Chat</span>
        </Link>
      </nav>
    </>
  )
}
