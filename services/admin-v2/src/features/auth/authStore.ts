import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { applyRights, rolesOf } from '@/lib/permissions'
import type { Role, User } from '@/types'

interface AuthState {
  token: string | null
  user: User | null
  setSession: (token: string, user: User) => void
  setUser: (user: User) => void
  clear: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setSession: (token, user) => set({ token, user }),
      setUser: (user) => set({ user }),
      clear: () => set({ token: null, user: null }),
    }),
    { name: 'xprnt-auth' },
  ),
)

// before any component reads the menu: `subscribe` of the store runs in the order of registration
applyRights(useAuthStore.getState().user)
useAuthStore.subscribe((s, prev) => {
  if (s.user !== prev.user) applyRights(s.user)
})

export function useCurrentUser(): User {
  const user = useAuthStore((s) => s.user)
  if (!user) throw new Error('useCurrentUser outside RequireAuth')
  return user
}

/** the highest right of the person; what all of them allow together is in NAV_ACCESS and CAPABILITIES under it */
export function useRole(): Role {
  return useCurrentUser().role.role
}

export function useRoles(): Role[] {
  return rolesOf(useCurrentUser())
}

export function userFullName(u: Pick<User, 'name' | 'lastname'>): string {
  return [u.name, u.lastname].filter(Boolean).join(' ')
}

export function userInitials(u: Pick<User, 'name' | 'lastname'>): string {
  return `${u.name.charAt(0)}${(u.lastname ?? '').charAt(0)}`.toUpperCase()
}
