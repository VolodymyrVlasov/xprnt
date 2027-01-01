import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { CursorPage } from '@/types'

import type { Distribution, DistributionInput, DistributionRow, FinanceChats, FinanceSetup, Obligation, ObligationInput } from './types'

const KEY = 'fund-distribution'
const path = (id: string) => `/finance/distributions/${id}`

export const useSetup = () => useQuery({ queryKey: [KEY, 'setup'], queryFn: ({ signal }) => api.get<FinanceSetup>('/finance/setup', undefined, signal) })
export const useFinanceChats = () => useQuery({ queryKey: [KEY, 'chats'], queryFn: ({ signal }) => api.get<FinanceChats>('/finance/chats', undefined, signal), refetchOnMount: 'always' })
export const useObligations = () => useQuery({ queryKey: [KEY, 'obligations'], queryFn: ({ signal }) => api.get<Obligation[]>('/finance/obligations', undefined, signal) })
export function useDistributions() {
  return useInfiniteQuery({
    queryKey: [KEY, 'list'],
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<DistributionRow>>('/finance/distributions', { cursor: pageParam, limit: 50 }, signal),
    initialPageParam: '0',
    getNextPageParam: (p) => p.next_cursor,
  })
}
export const useDistribution = (id: string | null) => useQuery({ queryKey: [KEY, 'one', id], enabled: id !== null, queryFn: ({ signal }) => api.get<Distribution>(path(id!), undefined, signal) })
/** what a new one is made of, always fresh: another admin may have saved the last week a minute ago */
export const useDraftSource = (from: string | null, enabled: boolean) =>
  useQuery({
    queryKey: [KEY, 'draft', from],
    enabled,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const [setup, obligations, prev] = await Promise.all([
        api.get<FinanceSetup>('/finance/setup', undefined, signal),
        api.get<Obligation[]>('/finance/obligations', undefined, signal),
        api.get<Distribution | null>(from ? path(from) : path('latest'), undefined, signal),
      ])
      return { setup, obligations, prev }
    },
  })

export function useFinanceWrites() {
  const qc = useQueryClient()
  const fresh = async <T,>(p: Promise<T>) => {
    const r = await p
    await Promise.all(['setup', 'obligations', 'list'].map((k) => qc.invalidateQueries({ queryKey: [KEY, k] })))
    return r
  }
  const keep = (d: Distribution) => (qc.setQueryData([KEY, 'one', d.id], d), d)
  return {
    setup: (b: FinanceSetup) => fresh(api.put<FinanceSetup>('/finance/setup', b).then((r) => (qc.setQueryData([KEY, 'setup'], r), r))),
    obligation: (id: string, b: ObligationInput) => fresh(api.put<Obligation>(`/finance/obligations/${id}`, b)),
    removeObligation: (id: string) => fresh(api.delete(`/finance/obligations/${id}`)),
    save: (id: string, version: number, input: DistributionInput) => fresh(api.put<Distribution>(path(id), { version, input }).then(keep)),
    remove: (id: string) => fresh(api.delete(path(id))),
    send: (id: string, text: string) => fresh(api.post<Distribution>(`${path(id)}/send`, { text }).then(keep)),
  }
}
