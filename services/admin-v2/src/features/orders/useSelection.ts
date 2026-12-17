import { useCallback, useState } from 'react'

const NONE = { selected: [] as string[], anchor: null as string | null }

/**
 * Row selection without checkboxes (logic/05): click — one; Ctrl/⌘ + click — toggle;
 * Shift + click — range from the last selected; Esc — clear.
 */
export function useSelection(order: string[], scope = '') {
  // selection is remembered per scope (journal tab, Orders-Tab-*)
  const [byScope, setByScope] = useState<Record<string, { selected: string[]; anchor: string | null }>>({})
  const cur = byScope[scope] ?? NONE
  const selected = cur.selected
  const anchor = cur.anchor
  const setSelected = useCallback(
    (v: string[] | ((prev: string[]) => string[])) =>
      setByScope((m) => {
        const c = m[scope] ?? NONE
        return { ...m, [scope]: { ...c, selected: typeof v === 'function' ? v(c.selected) : v } }
      }),
    [scope],
  )
  const setAnchor = useCallback((a: string | null) => setByScope((m) => ({ ...m, [scope]: { ...(m[scope] ?? NONE), anchor: a } })), [scope])

  const click = useCallback(
    (id: string, e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => {
      if (e.shiftKey && anchor && order.includes(anchor)) {
        const a = order.indexOf(anchor)
        const b = order.indexOf(id)
        const range = order.slice(Math.min(a, b), Math.max(a, b) + 1)
        setSelected((prev) => (e.metaKey || e.ctrlKey ? [...new Set([...prev, ...range])] : range))
        return
      }
      if (e.metaKey || e.ctrlKey) {
        setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
        setAnchor(id)
        return
      }
      setSelected([id])
      setAnchor(id)
    },
    [anchor, order, setSelected, setAnchor],
  )

  const selectOnly = useCallback((id: string) => {
    setSelected([id])
    setAnchor(id)
  }, [setSelected, setAnchor])

  /** ↑ / ↓ */
  const step = useCallback(
    (dir: 1 | -1) => {
      if (!order.length) return
      const cur = anchor && order.includes(anchor) ? order.indexOf(anchor) : dir === 1 ? -1 : order.length
      const next = order[Math.max(0, Math.min(order.length - 1, cur + dir))]
      setSelected([next])
      setAnchor(next)
      return next
    },
    [anchor, order, setSelected, setAnchor],
  )

  return {
    selected,
    anchor,
    click,
    selectOnly,
    step,
    clear: () => setSelected([]),
    selectAll: () => setSelected(order),
    /** keep only ids still present on the page */
    prune: (ids: string[]) => setSelected((prev) => prev.filter((x) => ids.includes(x))),
  }
}
