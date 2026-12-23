'use client'

import { useEffect, useRef } from 'react'

interface TurnstileApi {
  render: (container: HTMLElement, options: {
    sitekey: string
    action: string
    theme: 'auto' | 'light' | 'dark'
    callback: (token: string) => void
    'expired-callback': () => void
    'error-callback': () => void
  }) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

export function TurnstileChallenge({
  siteKey,
  onToken,
  onError,
}: {
  siteKey: string
  onToken: (token: string) => void
  onError: () => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.onload = () => {
      if (!window.turnstile || !container.isConnected) {
        onError()
        return
      }

      widgetIdRef.current = window.turnstile.render(container, {
        sitekey: siteKey,
        action: 'application',
        theme: 'dark',
        callback: onToken,
        'expired-callback': () => onToken(''),
        'error-callback': onError,
      })
    }
    script.onerror = onError
    document.head.appendChild(script)

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current)
      }
      widgetIdRef.current = null
      script.remove()
    }
  }, [siteKey, onToken, onError])

  return <div ref={containerRef} aria-label="Complete the security check" />
}
