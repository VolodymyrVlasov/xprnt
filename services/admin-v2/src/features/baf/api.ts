import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { BafIndex, BafOrderView, ImportBody, ImportInfo, ImportResult } from './types'

const keys = {
  all: ['baf'] as const,
  index: ['baf', 'index'] as const,
  imports: ['baf', 'imports'] as const,
  open: ['baf', 'orders', 'open'] as const,
  order: (id: string) => ['baf', 'orders', id] as const,
}
export const useBafIndex = () => useQuery({ queryKey: keys.index, queryFn: ({ signal }) => api.get<BafIndex>('/baf/index', undefined, signal), staleTime: 0, gcTime: 0 })
/** unfinished orders nobody has turned into ours yet */
export const useOpenBafOrders = () => useQuery({ queryKey: keys.open, queryFn: ({ signal }) => api.get<BafOrderView[]>('/baf/orders', { open: '1' }, signal), staleTime: 0 })
export const useBafOrder = (id: string | null) => useQuery({ queryKey: keys.order(id ?? ''), queryFn: ({ signal }) => api.get<BafOrderView>(`/baf/orders/${encodeURIComponent(id!)}`, undefined, signal), enabled: Boolean(id), staleTime: 0 })

export const useBafImports = () => useQuery({ queryKey: keys.imports, queryFn: ({ signal }) => api.get<ImportInfo[]>('/baf/imports', undefined, signal), staleTime: 0 })
/** what the import would do; nothing is written */
export const useBafPreview = () => useMutation({ mutationFn: (body: ImportBody) => api.post<ImportResult>('/baf/preview', body) })

/** an import and its cancelling touch the same sections */
function useWrite<T, V>(mutationFn: (v: V) => Promise<T>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => Promise.all([keys.all, ['clients'], ['nomenclature'], ['suppliers'], ['products']].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  })
}
export const useBafImport = () => useWrite((body: ImportBody) => api.post<ImportResult>('/baf/import', body))
export const useBafUndo = () => useWrite((id: string) => api.post<ImportInfo[]>(`/baf/imports/${encodeURIComponent(id)}/undo`))
