import { create } from 'zustand'

/**
 * Long actions without an initiating button (bulk status change, batch print…): info plates at the
 * bottom right with a spinner, then ✓ / ! with the result (logic/05 «Довгі дії — глобальний спінер»).
 * Plates have NO action buttons — they only inform. Collapsed plates go to the side tray.
 */
export type BusyState = 'running' | 'ok' | 'error'

export interface BusyItem {
  id: string
  title: string
  sub?: string
  /** the result: a click on the title opens it */
  to?: string
  state: BusyState
  collapsed: boolean
}

interface BusyStore {
  items: BusyItem[]
  start: (title: string, sub?: string) => string
  finish: (id: string, state: Exclude<BusyState, 'running'>, title: string, sub?: string, to?: string) => void
  collapse: (id: string) => void
  collapseAll: () => void
  expandAll: () => void
  remove: (id: string) => void
}

const TIMEOUT_MS = 60_000

export const useBusyStore = create<BusyStore>()((set, get) => ({
  items: [],
  start: (title, sub) => {
    const id = crypto.randomUUID()
    set((s) => ({ items: [...s.items, { id, title, sub, state: 'running', collapsed: s.items.some((i) => i.collapsed) && s.items.every((i) => i.collapsed) }] }))
    window.setTimeout(() => {
      if (get().items.find((i) => i.id === id)?.state === 'running') get().finish(id, 'error', 'Сервер не відповідає', 'Спробуйте ще раз пізніше')
    }, TIMEOUT_MS)
    return id
  },
  finish: (id, state, title, sub, to) => {
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, state, title, sub, to } : i)) }))
    // success disappears after 5 s, error after 10 s
    window.setTimeout(() => get().remove(id), state === 'ok' ? 5_000 : 10_000)
  },
  collapse: (id) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, collapsed: true } : i)) })),
  collapseAll: () => set((s) => ({ items: s.items.map((i) => ({ ...i, collapsed: true })) })),
  expandAll: () => set((s) => ({ items: s.items.map((i) => ({ ...i, collapsed: false })) })),
  remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}))

/** Run a promise as a long action with a plate. */
export async function runBusy<T>(
  title: string,
  fn: () => Promise<T>,
  done: (r: T) => { title: string; sub?: string; to?: string },
  sub?: string,
): Promise<T | undefined> {
  const { start, finish } = useBusyStore.getState()
  const id = start(title, sub)
  try {
    const r = await fn()
    const d = done(r)
    finish(id, 'ok', d.title, d.sub, d.to)
    return r
  } catch (e) {
    finish(id, 'error', 'Не вдалося виконати дію', e instanceof Error ? e.message : undefined)
    return undefined
  }
}
