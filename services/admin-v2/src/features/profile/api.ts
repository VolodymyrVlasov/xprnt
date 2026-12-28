import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useAuthStore } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import type { User } from '@/types'

import type { ProfileInput, UserAccess } from './types'

const key = ['users', 'me', 'access']
export const useAccess = () => useQuery({ queryKey: key, queryFn: ({ signal }) => api.get<UserAccess>('/users/me/access', undefined, signal) })
export function useProfileWrites() {
  const qc = useQueryClient()
  const access = async (p: Promise<UserAccess>) => qc.setQueryData(key, await p)
  return {
    save: async (b: ProfileInput) => {
      useAuthStore.getState().setUser(await api.put<User>('/users/me', b))
      void qc.invalidateQueries({ queryKey: ['employees'] })
    },
    password: (current: string, next: string) => access(api.post<UserAccess>('/users/me/password', { current, next })),
    closeSession: (id: string) => access(api.delete<UserAccess>(`/users/me/sessions/${encodeURIComponent(id)}`)),
  }
}
