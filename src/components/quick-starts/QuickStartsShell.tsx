import type { ReactNode } from 'react'
import Link from 'next/link'

import styles from './quick-starts.module.css'

/** Page frame for the public Quick Starts and workshop pages: header, content and footer. */
export function QuickStartsShell({ children, section = 'quick-starts' }: { children: ReactNode; section?: 'quick-starts' | 'workshops' }) {
  // Small phones only have room for the link to the section they are in.
  const link = (own: boolean) => own ? styles.navLink : `${styles.navLink} ${styles.navOptional}`
  return (
    <div className={`page-public ${styles.page}`}>
      <a href="#main" className={styles.skip}>Skip to content</a>

      <header className={styles.header}>
        <Link href="/" className={styles.logo}>Zcash <em>Builders</em></Link>
        <nav aria-label="Main" className={styles.nav}>
          <Link href="/quick-starts" className={link(section === 'quick-starts')}>Quick Starts</Link>
          <Link href="/workshops" className={link(section === 'workshops')}>Workshops</Link>
          <Link href="/learn" className={`${styles.navLink} ${styles.navOptional}`}>Curriculum</Link>
          <Link href="/apply" className={`btn btn-ghost ${styles.navButton}`}>Apply</Link>
        </nav>
      </header>

      <main id="main" className={styles.main}>{children}</main>

      <footer className={styles.footer}>
        <span>Zcash Builders · Community-run</span>
        <Link href="/">Home</Link>
      </footer>
    </div>
  )
}
