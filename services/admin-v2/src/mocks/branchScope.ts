/** Which branches a person sees (specs/42-branches-split.md). The real server does the same on every request. */
import { ALL_BRANCHES, type MyBranches } from '@/features/branches/scope'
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

export function visibleBranches(user: User): string[] {
  const all = db.branches.map((b) => b.id)
  const role = user.role.role
  if (role === 'admin' || db.permissions?.[`${BRANCHES_KEY}:${role}`]) return all
  const own = new Set([homeBranch(user), ...(employeeOf(user)?.extraBranchIds ?? [])])
  return all.filter((id) => own.has(id))
}

export function myBranches(user: User): MyBranches {
  const ids = visibleBranches(user)
  return {
    branches: db.branches.filter((b) => ids.includes(b.id)).map((b) => ({ id: b.id, name: b.name, address: b.address && fullAddress(b) })),
    all: ids.length === db.branches.length,
    initial: user.role.role === 'admin' ? ALL_BRANCHES : homeBranch(user),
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
