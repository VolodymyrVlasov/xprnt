/**
 * Orders, cash and forms of the prototype keep the sample branches and companies, so /references/* stays on mocks until
 * the step «orders».
 *
 * Endpoints of the sections that already work with the real order-service (VITE_REAL_API): their mocks are taken out.
 */
import type { RequestHandler } from 'msw'

import { REAL_PEOPLE } from '@/lib/env'

const PEOPLE = ['/auth/', '/users/me$', '/users/me/(access|password|sessions)', '/employees', '/work-schedules', '/shifts/', '/branches', '/own-companies', '/system/permissions$']
const people = new RegExp(`/api/v1(${PEOPLE.join('|')})`)

export const isPeople = (h: RequestHandler) => people.test(String((h.info as { path?: unknown }).path))
export const withoutReal = (all: RequestHandler[]) => (REAL_PEOPLE ? all.filter((h) => !isPeople(h)) : all)

/** the role in a token of order-service: the mocks answer it as the demo user of the same role */
export function roleOfJwt(auth: string | null): string | null {
  const body = auth?.match(/^Bearer [\w-]+\.([\w-]+)\.[\w-]+$/)?.[1]
  if (!body) return null
  try {
    return (JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }).role ?? null
  } catch {
    return null
  }
}
