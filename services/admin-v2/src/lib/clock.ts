import { REAL_PEOPLE } from './env'

/**
 * Business "now" of the prototype. Starts at Wednesday 25.11.2026 14:20 (the moment the
 * artboards show) and then runs with the real clock, so urgency countdowns move and simulated
 * new orders get fresh timestamps. Session timers use the real clock directly.
 * With real employees (VITE_REAL_API) the time is real too, and the samples are made around it.
 * Remove once real data is used.
 */
export const DEMO_NOW = REAL_PEOPLE ? new Date() : new Date(2026, 10, 25, 14, 20)

/** Real time when the app (or the mock worker) was loaded */
const APP_START = Date.now()

export function now(): Date {
  return new Date(DEMO_NOW.getTime() + (Date.now() - APP_START))
}
