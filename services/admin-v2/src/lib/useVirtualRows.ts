import { useEffect, useState } from 'react'

/**
 * Fixed-height row virtualization for journal tables (CHANGELOG 02.12: «віртуалізований список»).
 * The scroll container is the table body wrapper; rows outside the viewport (± overscan) are replaced
 * by two spacer rows (`padTop` / `padBottom`). `offset` = height of everything above the first
 * virtual row inside the container (sticky header, group rows). `nearEnd` turns true when the last
 * rendered row is close to the end — the caller loads the next portion (auto-load on scroll).
 */
export function useVirtualRows({ el, count, rowH, offset = 0, overscan = 10 }: { el: HTMLElement | null; count: number; rowH: number; offset?: number; overscan?: number }) {
  const [view, setView] = useState({ top: 0, h: 0 })
  useEffect(() => {
    if (!el) return
    const update = () => setView((v) => (v.top === el.scrollTop && v.h === el.clientHeight ? v : { top: el.scrollTop, h: el.clientHeight }))
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [el])

  const h = view.h || 900
  const start = Math.min(count, Math.max(0, Math.floor((view.top - offset) / rowH) - overscan))
  const end = Math.min(count, Math.max(start, Math.ceil((view.top - offset + h) / rowH) + overscan))
  return {
    start,
    end,
    padTop: start * rowH,
    padBottom: Math.max(0, count - end) * rowH,
    nearEnd: Math.ceil((view.top - offset + h) / rowH) >= count - 5,
  }
}
