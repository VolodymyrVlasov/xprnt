import { useEffect, useState } from 'react'

export const ROW_MIN = 52
export const GROUP_ROW = 36
export const THEAD = 40

/** Height of the table wrapper (ResizeObserver). */
export function useElementHeight(el: HTMLElement | null) {
  const [h, setH] = useState(0)
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return h
}

export interface JournalLayout {
  /** total data rows that fit (new + received) */
  capacity: number
  /** «Нові» rows rendered inline (or inside the own-scroll block) */
  newShown: number
  /** «Нові» group scrolls on its own (max-height 50 %) */
  newScroll: boolean
  showMoreRow: boolean
  /** page_size for «Замовлення» */
  pageSize: number
  rowH: number
}

/**
 * logic/05 «Висота і пагінація»: rows = floor((available − group headers) / 52), new rows first,
 * the rest is a page of «Замовлення»; the actual row height = available / rows.
 */
export function computeLayout(wrapperH: number, newCount: number, expanded: boolean): JournalLayout {
  const showMoreRow = newCount > 3
  const fixed = THEAD + GROUP_ROW * 2 + (showMoreRow ? GROUP_ROW : 0)
  const available = Math.max(0, wrapperH - fixed)
  const capacity = Math.max(5, Math.floor(available / ROW_MIN))
  const want = expanded ? newCount : Math.min(3, newCount)
  const half = Math.max(1, Math.floor(capacity / 2))
  const newScroll = expanded && want > half
  const newShown = newScroll ? half : want
  const pageSize = Math.max(1, capacity - newShown)
  const rowH = capacity ? Math.max(ROW_MIN, available / capacity) : ROW_MIN
  return { capacity, newShown, newScroll, showMoreRow, pageSize, rowH }
}
