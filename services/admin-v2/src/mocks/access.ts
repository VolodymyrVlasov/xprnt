/** Sign-in of the employees in the prototype. The real rules are in order-service (services/access.py). */
import type { Employee, EmployeeAccess } from '@/features/production/types'
import { now } from '@/lib/clock'
import { DEFAULT_ACCESS, type NavKey, rolesOf } from '@/lib/permissions'
import type { Role, User } from '@/types'

import { db, findUser, saveDb } from './db'

const LINK_DAYS = 7
/** the people of the seed have worked for a long time */
const OLD: EmployeeAccess = { enabled: true, state: 'active', lastLoginAt: '2026-11-24T09:58:00', linkUntil: null, changedAt: null, changedBy: null }
const NEW: EmployeeAccess = { ...OLD, state: 'new', lastLoginAt: null }

export const accessOf = (e: Employee): EmployeeAccess => e.access ?? OLD
export const switchedOff = (userId: string) => db.employees.some((e) => e.id === userId && !accessOf(e).enabled)

/** the saved access of a person after the card is saved */
export function nextAccess(was: Employee | undefined, enabled: boolean, by: User): EmployeeAccess {
  const a = was ? accessOf(was) : NEW
  if (was && a.enabled === enabled) return a
  return { ...a, enabled, linkUntil: enabled ? a.linkUntil : null, changedAt: now().toISOString(), changedBy: `${by.name} ${by.lastname ?? ''}`.trim() }
}

/** «Права доступу» */
export const mayOpen = (user: User, key: NavKey) => rolesOf(user).some((r) => r === 'admin' || (db.permissions?.[`${key}:${r}`] ?? DEFAULT_ACCESS[r].includes(key)))
/** the person as GET /users/me gives them: with the changed rights of all their roles together */
export function withRights(user: User): User {
  const roles = rolesOf(user)
  const changed = new Set(Object.keys(db.permissions ?? {}).map((k) => k.slice(0, k.lastIndexOf(':'))))
  const rights: Record<string, boolean> = {}
  for (const key of changed) {
    const own = roles.map((r) => db.permissions?.[`${key}:${r}`] ?? (key in ACCESS_KEYS ? DEFAULT_ACCESS[r].includes(key as NavKey) : undefined))
    if (own.includes(true)) rights[key] = true
    else if (own.every((x) => x === false)) rights[key] = false
  }
  return { ...user, roles, rights }
}
const ACCESS_KEYS = Object.fromEntries(DEFAULT_ACCESS.admin.map((k) => [k, true]))

/** the login of the prototype gets the same rights as the card of the employee */
export function syncUser(e: Employee) {
  const user = findUser(e.id)
  if (!user) return
  Object.assign(user, { name: e.name, lastname: e.lastname, email: e.email, phone1: e.phone || null, role: roleRow(e.roles[0], user), roles: e.roles })
}
const roleRow = (r: Role, but?: User) => db.users.find((u) => u !== but && u.role.role === r)?.role ?? { id: r, role: r }

export function makeLink(e: Employee): string {
  const a = accessOf(e)
  const alive = a.linkUntil && new Date(a.linkUntil) > now()
  const until = alive ? a.linkUntil! : new Date(now().getTime() + LINK_DAYS * 86_400_000).toISOString()
  e.access = { ...a, linkUntil: until }
  saveDb()
  return `mock-link.${e.id}.${Date.parse(until)}`
}
export function dropPassword(e: Employee) {
  e.access = { ...accessOf(e), state: 'reset', linkUntil: null }
}
export function byLink(token: string): Employee | undefined {
  const [, id, until] = token.split('.')
  const e = db.employees.find((x) => x.id === id)
  const a = e && accessOf(e)
  return a?.enabled && a.linkUntil && Date.parse(a.linkUntil) === Number(until) && new Date(a.linkUntil) > now() ? e : undefined
}

/** the person has set a password: a login of the prototype appears */
export function acceptLink(e: Employee): User {
  e.access = { ...accessOf(e), state: 'active', linkUntil: null, lastLoginAt: now().toISOString() }
  let user = findUser(e.id)
  if (!user) {
    user = { ...db.users[0], id: e.id, middlename: null, phone2: null, telegram: null }
    db.users.push(user)
  }
  syncUser(e)
  saveDb()
  return user
}
