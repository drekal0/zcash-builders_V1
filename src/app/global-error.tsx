'use client'

import { RouteError } from '@/components/RouteStates'
import './globals.css'

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#0a0a0a' }}>
        <RouteError reset={reset} />
      </body>
    </html>
  )
}
