import { useCurrentUser } from '@/features/auth/authStore'
import { useUiStore } from '@/lib/uiStore'

import { VERSION } from './releases'

/** true until the user opens «Про програму» after an update; kept per user in this browser */
export function useNewVersion(): boolean {
  const { id } = useCurrentUser()
  return useUiStore((s) => s.seenVersion[id] !== VERSION)
}
