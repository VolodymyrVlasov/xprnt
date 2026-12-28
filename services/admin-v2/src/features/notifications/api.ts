import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCurrentUser } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import type { AppNotification } from '@/types/notifications'

export function useNotifications(tab: 'all' | 'mentions') {
  const user = useCurrentUser()
  return useQuery({
    queryKey: ['notifications', user.id, tab],
    queryFn: ({ signal }) => api.get<{ items: AppNotification[]; unread: number; mentions_unread: number; mentions: number; total: number }>('/notifications', { tab, limit: 6 }, signal),
    // stands in for the notifications.created WebSocket
    refetchInterval: 10_000,
    placeholderData: keepPreviousData,
  })
}

export function useMarkRead() {
  const qc = useQueryClient()
  return async (b: { ids?: string[]; order?: string; all?: boolean }) => {
    await api.patch('/notifications/read', b)
    await Promise.all([qc.invalidateQueries({ queryKey: ['notifications'] }), qc.invalidateQueries({ queryKey: ['nav-counters'] })])
  }
}
