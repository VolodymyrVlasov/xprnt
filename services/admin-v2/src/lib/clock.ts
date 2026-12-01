/**
 * Business "now" of the prototype. The mock data and artboards are anchored to
 * Wednesday 25.11.2026 14:20, so the dashboard reads the same as the design.
 * Session timers use the real clock. Remove once real data is used.
 */
export const DEMO_NOW = new Date(2026, 10, 25, 14, 20)

export function now(): Date {
  return new Date(DEMO_NOW)
}
