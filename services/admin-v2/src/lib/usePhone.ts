import { useSyncExternalStore } from 'react'

/** The same condition as the `phone:` variant in styles/globals.css: a narrow screen, or a phone on its side. */
export const PHONE_QUERY = '(width < 768px) or ((height < 500px) and (pointer: coarse))'

const query = () => window.matchMedia(PHONE_QUERY)
const subscribe = (cb: () => void) => {
  const q = query()
  q.addEventListener('change', cb)
  return () => q.removeEventListener('change', cb)
}

/** true on a phone. Only where the markup itself differs; for looks use the `phone:` variant. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => query().matches, () => false)
}
