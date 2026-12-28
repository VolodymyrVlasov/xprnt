/**
 * The branch chosen in the header (specs/42-branches-split.md): one choice for the whole admin. It goes to the server
 * with every request as `X-Branch-Id`; the server answers only with the data of the branches the person may see.
 */
import { useQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { useAuthStore } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import { queryClient } from '@/lib/queryClient'
import type { Role } from '@/types'

export const ALL_BRANCHES = 'all'

/** «Філії, які видно» until the admin changes it: a manager spreads the work between the branches */
export const seesAllByDefault = (role: Role) => role === 'admin' || role === 'manager'

export interface MyBranches {
  /** the branches the person may see */
  branches: { id: string; name: string; address: string }[]
  /** every branch of the system is visible: «Усі філії» is offered */
  all: boolean
  /** «Основна філія»: takes a new order while «Усі філії» is chosen */
  home: string
  /** what is chosen before the person chooses: a branch id or `all` */
  initial: string
}

/** user id → branch id or `all` */
const useScopeStore = create<{ chosen: Record<string, string> }>()(persist(() => ({ chosen: {} as Record<string, string> }), { name: 'xprnt-branch' }))

/** for lib/api: nothing until the person chooses, then the server takes the initial one */
export const chosenBranch = (): string | undefined => useScopeStore.getState().chosen[useAuthStore.getState().user?.id ?? '']

export function chooseBranch(id: string) {
  const user = useAuthStore.getState().user
  if (!user) return
  useScopeStore.setState((s) => ({ chosen: { ...s.chosen, [user.id]: id } }))
  // the answers of another branch must not flash on the pages opened later
  queryClient.removeQueries({ type: 'inactive' })
  void queryClient.invalidateQueries()
}

export interface BranchScope {
  branches: MyBranches['branches']
  /** two or more branches: the choice in the header, the fields «Філія» are visible */
  multi: boolean
  canAll: boolean
  /** null — «Усі філії» */
  branchId: string | null
  /** the chosen branch or, with «Усі філії», the main one of the person */
  home: string | null
  /** «Усі філії» of several: the tables have the column «Філія» */
  showBranch: boolean
  nameOf: (id: string) => string
}

export function useBranchScope(): BranchScope {
  const userId = useAuthStore((s) => s.user?.id ?? '')
  const chosen = useScopeStore((s) => s.chosen[userId])
  const { data } = useQuery({ queryKey: ['branches', 'mine', userId], queryFn: ({ signal }) => api.get<MyBranches>('/branches/mine', undefined, signal), enabled: Boolean(userId) })
  const branches = data?.branches ?? []
  const multi = branches.length > 1
  const canAll = data?.all ?? false
  const valid = chosen === ALL_BRANCHES ? canAll : branches.some((b) => b.id === chosen)
  const id = valid ? chosen : data?.initial
  // one branch is never «all»: a new order, a machine, a shift get it silently
  const branchId = multi ? (id === ALL_BRANCHES ? null : (id ?? null)) : (branches[0]?.id ?? null)
  return { branches, multi, canAll, branchId, home: branchId ?? data?.home ?? null, showBranch: multi && branchId === null, nameOf: (x) => branches.find((b) => b.id === x)?.name ?? 'Інша філія' }
}
