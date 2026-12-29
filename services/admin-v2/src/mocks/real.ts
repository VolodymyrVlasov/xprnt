/**
 * Orders, cash and forms of the prototype keep the sample branches and companies, so /references/* stays on mocks until
 * the step «orders».
 *
 * Endpoints of the sections that already work with the real order-service (VITE_REAL_API): their mocks are taken out.
 */
import type { RequestHandler } from 'msw'

import { REAL_CATALOG, REAL_CLIENTS, REAL_PEOPLE } from '@/lib/env'

const PEOPLE = ['/auth/', '/users/me$', '/users/me/(access|password|sessions)', '/employees', '/work-schedules', '/shifts/', '/branches', '/own-companies', '/system/permissions$']
/** the calculators, the constructor and «Склад» still count with the samples: they do not ask these addresses */
const CATALOG = ['/nomenclature', '/equipment', '/suppliers$', '/settings/fx$', '/exchange-rates', '/dictionaries$', '/files/']

const CLIENTS = /\/api\/v1(\/(contacts|companies|members|clients)$|\/(contacts|companies)\/(:id|duplicates|merge)$|\/clients\/(count|search)$|\/clients\/:kind\/|\/users\/me\/client-tabs$)/

const answers = (paths: string[]) => {
  const re = new RegExp(`/api/v1(${paths.join('|')})`)
  return (h: RequestHandler) => re.test(String((h.info as { path?: unknown }).path))
}
export const isPeople = answers(PEOPLE)
export const isCatalog = answers(CATALOG)
export const isClients = (h: RequestHandler) => CLIENTS.test(String((h.info as { path?: unknown }).path))
export const withoutReal = (all: RequestHandler[]) => all.filter((h) => !(REAL_PEOPLE && isPeople(h)) && !(REAL_CLIENTS && isClients(h)) && !(REAL_CATALOG && isCatalog(h)))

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
