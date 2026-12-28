import { useState } from 'react'

/** what is edited over what is saved; `null` — nothing is changed */
export function useDraft<T>(saved: T | undefined) {
  const [draft, setDraft] = useState<T | null>(null)
  const value = draft ?? saved
  return {
    value,
    dirty: draft !== null && JSON.stringify(draft) !== JSON.stringify(saved),
    up: (f: (v: T) => T) => setDraft((d) => (d ?? saved) === undefined ? d : f((d ?? saved) as T)),
    reset: () => setDraft(null),
  }
}
