import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/** Renders children into a place of the app header kept for the page. */
export function HeaderSlot({ id, children }: { id: 'header-title-extra' | 'header-rail'; children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    // the header is mounted before the page; look the slot up after mount
    const t = requestAnimationFrame(() => setEl(document.getElementById(id)))
    return () => cancelAnimationFrame(t)
  }, [id])
  return el ? createPortal(children, el) : null
}

/** Next to the page title (e.g. the «Передрук» badge). */
export const HeaderExtra = ({ children }: { children: React.ReactNode }) => <HeaderSlot id="header-title-extra">{children}</HeaderSlot>
