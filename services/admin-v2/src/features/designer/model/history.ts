import { useCallback, useReducer } from 'react'

const LIMIT = 100

export interface History<T> {
  past: T[]
  now: T
  future: T[]
  /** the last change of the same kind (one drag, one field) is one step back */
  key: string | null
}
export type HistoryAction<T> = { type: 'set'; update: (now: T) => T; key?: string } | { type: 'undo' } | { type: 'redo' } | { type: 'reset'; now: T }

export function historyReducer<T>(s: History<T>, a: HistoryAction<T>): History<T> {
  switch (a.type) {
    case 'reset':
      return { past: [], now: a.now, future: [], key: null }
    case 'undo':
      return s.past.length ? { past: s.past.slice(0, -1), now: s.past[s.past.length - 1], future: [s.now, ...s.future], key: null } : s
    case 'redo':
      return s.future.length ? { past: [...s.past, s.now], now: s.future[0], future: s.future.slice(1), key: null } : s
    case 'set': {
      const next = a.update(s.now)
      if (next === s.now) return s
      const same = a.key !== undefined && a.key === s.key
      return { past: same ? s.past : [...s.past, s.now].slice(-LIMIT), now: next, future: [], key: a.key ?? null }
    }
  }
}

export function useHistory<T>(initial: T) {
  const [s, dispatch] = useReducer(historyReducer<T>, { past: [], now: initial, future: [], key: null })
  const set = useCallback((update: (now: T) => T, key?: string) => dispatch({ type: 'set', update, key }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])
  const reset = useCallback((now: T) => dispatch({ type: 'reset', now }), [])
  return { now: s.now, set, undo, redo, reset, canUndo: s.past.length > 0, canRedo: s.future.length > 0 }
}
