/** Which branches a person sees (specs/42-branches-split.md). The real server does the same on every request. */
import { ALL_BRANCHES, type MyBranches, seesAllByDefault } from '@/features/branches/scope'
import { fullAddress } from '@/features/branches/model'
import type { Order, User } from '@/types'

import { db } from './db'

/** «Права доступу» → «Філії, які видно»: on — all of them, off — own */
export const BRANCHES_KEY = 'branches_all'

const employeeOf = (user: User) => db.employees.find((e) => e.id === user.id)

/** «Основна філія»; a person outside of «Працівники» — the first one */
export function homeBranch(user: User): string {
  const id = employeeOf(user)?.branchId
  return db.branches.some((b) => b.id === id) ? id! : db.branches[0].id
}

/** the admin always, the others by «Права доступу» */
function seesAll({ role: { role } }: User): boolean {
  return role === 'admin' || (db.permissions?.[`${BRANCHES_KEY}:${role}`] ?? seesAllByDefault(role))
}

export function visibleBranches(user: User): string[] {
  const all = db.branches.map((b) => b.id)
  if (seesAll(user)) return all
  const own = new Set([homeBranch(user), ...(employeeOf(user)?.extraBranchIds ?? [])])
  return all.filter((id) => own.has(id))
}

export function myBranches(user: User): MyBranches {
  const ids = visibleBranches(user)
  return {
    branches: db.branches.filter((b) => ids.includes(b.id)).map((b) => ({ id: b.id, name: b.name, address: b.address && fullAddress(b) })),
    all: ids.length === db.branches.length,
    home: ids.includes(homeBranch(user)) ? homeBranch(user) : ids[0],
    initial: seesAll(user) ? ALL_BRANCHES : homeBranch(user),
  }
}

/** ids of the branches of this request: `?branchId=` or the choice in the header, never a branch the person may not see */
export function scopeOf({ request, url, user }: { request: Request; url: URL; user: User }): string[] {
  const { branches, all, initial } = myBranches(user)
  const ids = branches.map((b) => b.id)
  const asked = url.searchParams.get('branchId') ?? request.headers.get('X-Branch-Id') ?? initial
  if (ids.includes(asked)) return [asked]
  return asked === ALL_BRANCHES && all ? ids : initial === ALL_BRANCHES ? ids : [initial]
}

/** the only branch of the request; null — several */
export const oneBranch = (ctx: Parameters<typeof scopeOf>[0]): string | null => {
  const ids = scopeOf(ctx)
  return ids.length === 1 ? ids[0] : null
}

/** an order belongs to the branch that hands it over and to the one that makes it */
export const inBranches = (o: Pick<Order, 'branch_id' | 'production_branch_id'>, ids: string[]) => ids.includes(o.branch_id) || ids.includes(o.production_branch_id)

export const visibleOrder = (o: Order, user: User) => inBranches(o, visibleBranches(user))

/** an order of a branch the person does not work in: it opens from the card of the client, only to look at */
export function foreignOrder(ref: string, user: User): boolean {
  const o = db.orders.find((x) => x.id === ref || x.number === ref)
  return Boolean(o && !visibleOrder(o, user))
}

/** part of the income the branches of the request bring; the generated series are of the whole company */
export function branchShare(ctx: Parameters<typeof scopeOf>[0]): number {
  const ids = scopeOf(ctx)
  if (ids.length === db.branches.length) return 1
  const sum = (list: Order[]) => list.filter((o) => !['canceled', 'returned'].includes(o.status)).reduce((n, o) => n + Number(o.total_price), 0)
  return sum(db.orders.filter((o) => ids.includes(o.branch_id))) / (sum(db.orders) || 1)
}
