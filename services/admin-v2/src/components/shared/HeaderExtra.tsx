import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/** Renders children next to the page title in the app header (e.g. the «Передрук» badge). */
export function HeaderExtra({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    // the header is mounted before the page; look the slot up after mount
    const t = requestAnimationFrame(() => setEl(document.getElementById('header-title-extra')))
    return () => cancelAnimationFrame(t)
  }, [])
  return el ? createPortal(children, el) : null
}
