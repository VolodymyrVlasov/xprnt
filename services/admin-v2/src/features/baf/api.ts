import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { BafIndex, BafOrderView, ImportInfo } from './types'

export const bafKeys = {
  all: ['baf'] as const,
  index: ['baf', 'index'] as const,
  imports: ['baf', 'imports'] as const,
  open: ['baf', 'orders', 'open'] as const,
  order: (id: string) => ['baf', 'orders', id] as const,
}
export const useBafIndex = () => useQuery({ queryKey: bafKeys.index, queryFn: ({ signal }) => api.get<BafIndex>('/baf/index', undefined, signal), staleTime: 0, gcTime: 0 })
/** unfinished orders nobody has turned into ours yet */
export const useOpenBafOrders = () => useQuery({ queryKey: bafKeys.open, queryFn: ({ signal }) => api.get<BafOrderView[]>('/baf/orders', { open: '1' }, signal), staleTime: 0 })
export const useBafOrder = (id: string | null) => useQuery({ queryKey: bafKeys.order(id ?? ''), queryFn: ({ signal }) => api.get<BafOrderView>(`/baf/orders/${encodeURIComponent(id!)}`, undefined, signal), enabled: Boolean(id), staleTime: 0 })

export const useBafImports = () => useQuery({ queryKey: bafKeys.imports, queryFn: ({ signal }) => api.get<ImportInfo[]>('/baf/imports', undefined, signal), staleTime: 0 })
/** an import and its cancelling touch the same sections */
export const refreshAfterImport = (qc: QueryClient) => Promise.all([bafKeys.all, ['clients'], ['nomenclature'], ['suppliers'], ['products']].map((queryKey) => qc.invalidateQueries({ queryKey })))
export function useBafUndo() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (id: string) => api.post<ImportInfo[]>(`/baf/imports/${encodeURIComponent(id)}/undo`), onSuccess: () => refreshAfterImport(qc) })
}
