import { delay, HttpResponse } from 'msw'

import { DEMO_STORAGE_KEY } from '@/lib/demo'
import { REAL_PEOPLE } from '@/lib/env'
import type { Role, User } from '@/types'

import { foreignOrder } from '../branchScope'
import { switchedOff } from '../access'
import { findUser, userByRole } from '../db'
import { roleOfJwt } from '../real'

export const API = '/api/v1'

/** Prototype "simulate server error" flag (Profile → Демо), written by lib/demo.ts */
export function isFailing(): boolean {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY)
    return Boolean(raw && (JSON.parse(raw) as { state?: { failServer?: boolean } }).state?.failServer)
  } catch {
    return false
  }
}

export function makeToken(userId: string): string {
  return `mock.${userId}.${Date.now()}`
}

export function userFromRequest(request: Request): User | undefined {
  const auth = request.headers.get('Authorization')
  const m = auth?.match(/^Bearer mock\.([^.]+)\.\d+$/)
  if (m) return switchedOff(m[1]) ? undefined : findUser(m[1])
  const role = REAL_PEOPLE ? roleOfJwt(auth) : null
  return role ? userByRole(role as Role) : undefined
}

export function error(status: number, detail: string) {
  return HttpResponse.json({ detail }, { status })
}

interface Ctx {
  request: Request
  params: Record<string, string | readonly string[] | undefined>
  url: URL
  user: User
}

interface Options {
  /** default true: request needs `Authorization: Bearer <token>` */
  auth?: boolean
  /** default true: affected by the "simulate server error" flag */
  failable?: boolean
}

/**
 * Wraps every mock resolver: random latency 300–700 ms, demo 500 flag, bearer auth.
 */
export function handle(
  resolver: (ctx: Ctx) => Response | Promise<Response>,
  { auth = true, failable = true }: Options = {},
) {
  return async ({ request, params }: { request: Request; params: Ctx['params'] }) => {
    await delay(300 + Math.floor(Math.random() * 400))
    if (failable && isFailing()) return error(500, 'Сервер тимчасово недоступний (демо: імітація помилки)')
    const user = userFromRequest(request)
    if (auth && !user) return error(401, 'Not authenticated')
    // another branch sells it: only to look at
    if (user && request.method !== 'GET' && typeof params.ref === 'string' && foreignOrder(decodeURIComponent(params.ref), user)) return error(403, 'Замовлення іншої філії можна лише переглядати')
    return resolver({ request, params, url: new URL(request.url), user: user as User })
  }
}

export function dateParam(url: URL, name: string, fallback: Date): Date {
  const v = url.searchParams.get(name)
  if (!v) return fallback
  const [y, m, d] = v.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/**
 * Cursor paging of a journal (CHANGELOG 02.12: infinite scroll, portions of 50): `cursor` is an opaque
 * offset, `limit` the portion size → `{ total, items, next_cursor }` (null when everything is loaded).
 */
export function cursorPage<T>(url: URL, all: T[], defLimit = 50) {
  const off = Math.max(0, Number(url.searchParams.get('cursor') ?? 0) || 0)
  const limit = Math.max(1, Number(url.searchParams.get('limit') ?? defLimit))
  const next = off + limit
  return { total: all.length, items: all.slice(off, next), next_cursor: next < all.length ? String(next) : null }
}
