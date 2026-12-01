import { useCallback, useState } from 'react'

/**
 * Row selection without checkboxes (logic/05): click — one; Ctrl/⌘ + click — toggle;
 * Shift + click — range from the last selected; Esc — clear.
 */
export function useSelection(order: string[]) {
  const [selected, setSelected] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string | null>(null)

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
    [anchor, order],
  )

  const selectOnly = useCallback((id: string) => {
    setSelected([id])
    setAnchor(id)
  }, [])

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
    [anchor, order],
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
