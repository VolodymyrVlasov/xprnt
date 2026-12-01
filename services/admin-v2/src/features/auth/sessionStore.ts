import { create } from 'zustand'

/**
 * Session UI state (not persisted):
 * active → idle ("Ви ще тут?" with countdown) → expired (re-login overlay over the current page).
 */
export type SessionPhase = 'active' | 'idle' | 'expired'

interface SessionState {
  phase: SessionPhase
  /** When the idle dialog was opened (ms) */
  idleSince: number | null
  /** Set when a different user signs in from the «Сесія завершилась» overlay → AppLayout navigates. */
  redirectTo: string | null
  requestRedirect: (to: string | null) => void
  setIdle: () => void
  setActive: () => void
  expire: () => void
}

export const useSessionStore = create<SessionState>()((set, get) => ({
  phase: 'active',
  idleSince: null,
  redirectTo: null,
  requestRedirect: (redirectTo) => set({ redirectTo }),
  setIdle: () => {
    if (get().phase === 'active') set({ phase: 'idle', idleSince: Date.now() })
  },
  setActive: () => set({ phase: 'active', idleSince: null }),
  expire: () => set({ phase: 'expired', idleSince: null }),
}))

export const IDLE_MINUTES = Math.max(0.1, Number(import.meta.env.VITE_IDLE_MINUTES ?? 15) || 15)
export const IDLE_MS = IDLE_MINUTES * 60_000
/** The dialog counts down the same amount of time again (15:00 → 0:00, 30 min total). */
export const COUNTDOWN_MS = IDLE_MS
