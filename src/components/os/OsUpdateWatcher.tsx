// REDSEC OS — OsUpdateWatcher: the always-on client for the server update
// channel. Mounted once near the OS root, it:
//   - checks the server right after the desktop is up (this call ALSO runs the
//     server auto-deploy engine, so any OS modification ships a build),
//   - re-checks every 60 s and whenever the network comes back,
//   - pops the "New update available" OS notification (the store does it once
//     per build) that sends the user to Settings ▸ Update.
// Renders nothing — pure side effect. Never throws.
'use client'

import { useEffect } from 'react'
import { useOsUpdate } from '@/lib/os/osupdate'

const POLL_MS = 60_000

export default function OsUpdateWatcher() {
  const check = useOsUpdate((s) => s.check)

  useEffect(() => {
    let dead = false
    /* small delay — let the desktop finish booting before the first contact */
    const first = setTimeout(() => {
      if (!dead) void check({ silent: true })
    }, 4_000)

    const timer = setInterval(() => {
      if (!dead && navigator.onLine) void check({ silent: true })
    }, POLL_MS)

    const onOnline = () => {
      if (!dead) void check({ silent: true })
    }
    window.addEventListener('online', onOnline)

    return () => {
      dead = true
      clearTimeout(first)
      clearInterval(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [check])

  return null
}
