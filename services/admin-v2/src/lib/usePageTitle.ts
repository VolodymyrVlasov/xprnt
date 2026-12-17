import { useEffect } from 'react'

import { useUiStore } from '@/lib/uiStore'

/** Overrides the header title while the page is mounted. */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    useUiStore.getState().setPageTitle(title)
    return () => useUiStore.getState().setPageTitle(null)
  }, [title])
}
