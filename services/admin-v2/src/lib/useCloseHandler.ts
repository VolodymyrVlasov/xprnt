import { useEffect, useRef } from 'react'

import { useUiStore } from '@/lib/uiStore'

/** A page that has its own way of closing: «Закрити» of the header calls it while the page is mounted. */
export function useCloseHandler(close: () => void) {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })
  useEffect(() => {
    useUiStore.getState().setCloseHandler(() => latest.current())
    return () => useUiStore.getState().setCloseHandler(null)
  }, [])
}
