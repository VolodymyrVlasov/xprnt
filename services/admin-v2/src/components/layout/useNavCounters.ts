import { useQuery } from '@tanstack/react-query'

import { useAuthStore } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import type { NavCounters } from '@/types'

export function useNavCounters() {
  const role = useAuthStore((s) => s.user?.role.role)
  return useQuery({
    queryKey: ['nav-counters', role],
    queryFn: ({ signal }) => api.get<NavCounters>('/nav/counters', undefined, signal),
    enabled: Boolean(role),
    refetchInterval: 60_000,
  })
}
