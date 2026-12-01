import { useEffect } from 'react'

import { useAuthStore } from './authStore'
import { COUNTDOWN_MS, IDLE_MS, useSessionStore } from './sessionStore'

const EVENTS = ['pointermove', 'keydown', 'wheel', 'touchstart'] as const
const CHANNEL = 'xprnt-session'

/**
 * Idle timer: resets on activity in any tab (BroadcastChannel «xprnt-session»).
 * IDLE_MS without activity → "Ви ще тут?"; COUNTDOWN_MS more → session expired.
 */
export function useIdleTimer() {
  const token = useAuthStore((s) => s.token)

  useEffect(() => {
    if (!token) return
    let lastActivity = Date.now()
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null
    let lastBroadcast = 0

    const onActivity = () => {
      // While the dialog is open only the "Так, я тут" button counts.
      if (useSessionStore.getState().phase !== 'active') return
      lastActivity = Date.now()
      if (channel && lastActivity - lastBroadcast > 5000) {
        lastBroadcast = lastActivity
        channel.postMessage({ type: 'activity', at: lastActivity })
      }
    }
    if (channel) {
      channel.onmessage = (e: MessageEvent<{ type: string; at?: number }>) => {
        if (e.data.type === 'activity' && e.data.at) lastActivity = Math.max(lastActivity, e.data.at)
        if (e.data.type === 'active') useSessionStore.getState().setActive()
      }
    }

    const tick = window.setInterval(() => {
      const s = useSessionStore.getState()
      if (s.phase === 'active' && Date.now() - lastActivity >= IDLE_MS) s.setIdle()
      if (s.phase === 'idle' && s.idleSince && Date.now() - s.idleSince >= COUNTDOWN_MS) s.expire()
    }, 1000)

    const unsub = useSessionStore.subscribe((s, prev) => {
      if (s.phase === 'active' && prev.phase !== 'active') {
        lastActivity = Date.now()
        channel?.postMessage({ type: 'active' })
      }
    })

    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity))
      window.clearInterval(tick)
      unsub()
      channel?.close()
    }
  }, [token])
}
