import { Navigate, Outlet, useLocation } from 'react-router'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { canAccessPath } from '@/lib/permissions'

import { useAuthStore } from './authStore'

/** Not signed in → /login (remembering where the user wanted to go). */
export function RequireAuth() {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const location = useLocation()
  if (!token || !user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <Outlet />
}

/** Section outside the role's access matrix → ForbiddenState (URL stays the same). */
export function RequireAccess() {
  const role = useAuthStore((s) => s.user!.role.role)
  const { pathname } = useLocation()
  if (!canAccessPath(role, pathname)) return <ForbiddenPage path={pathname} />
  return <Outlet />
}
