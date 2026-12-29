import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'

import { journal } from '@/features/money/api'
import type { Movement } from '@/features/nomenclature/types'
import { api } from '@/lib/api'
import { REAL_ORDERS } from '@/lib/env'
import type { Carrier } from '@/features/nomenclature/types'

import type { BalancePage, CountReason, CountStart, CountView, DocPage, DocState, DocType, DocView, OrderMaterial, ReceiptSave, ReceiptView, StockGroup, TransferSave, TransferView, WriteoffBody } from './types'

// ---------------------------------------------------------------- journal state (session)

export type StockTab = 'balances' | 'documents' | 'counts'
export type BalanceCol = 'name' | 'size' | 'onHand' | 'reserved' | 'available' | 'value' | 'lastAt'
export type BalanceSort = '' | 'onHand' | 'reserved' | 'available' | 'value' | 'lastAt'
export interface BalanceFilters {
  q: string
  groups: string[] | null
  suppliers: string[] | null
  carriers: Carrier[] | null
  inStock: boolean
  reserved: boolean
  sort: BalanceSort
  dir: 'asc' | 'desc'
}
export type DocCol = 'at' | 'number' | 'summary' | 'branch' | 'amount' | 'author' | 'state'
export interface DocFilters {
  q: string
  from: string | null
  to: string | null
  types: DocType[] | null
  states: DocState[] | null
}
export const useBalanceStore = journal<StockTab, BalanceFilters, BalanceCol>('xprnt-stock', 'balances', () => ({ q: '', groups: null, suppliers: null, carriers: null, inStock: false, reserved: false, sort: '', dir: 'desc' }), [])
export const useDocStore = journal<'all', DocFilters, DocCol>('xprnt-stock-docs', 'all', () => ({ q: '', from: null, to: null, types: null, states: null }), [])

// ---------------------------------------------------------------- queries
const KEY = 'stock'
/** orders move the stock without this section knowing: it is always read again */
const LIVE = { staleTime: 0 }
const enc = encodeURIComponent
const many = (v: string[] | null) => (v ? v.join(',') || 'none-chosen' : undefined)

const balanceQuery = (f: BalanceFilters) => ({ q: f.q || undefined, groups: many(f.groups), suppliers: many(f.suppliers), carriers: many(f.carriers), inStock: f.inStock ? 'true' : undefined, reserved: f.reserved ? 'true' : undefined, sort: f.sort || undefined, dir: f.sort ? f.dir : undefined })
export function useBalances(f: BalanceFilters) {
  const query = balanceQuery(f)
  return useInfiniteQuery({
    queryKey: [KEY, 'balances', query],
    queryFn: ({ signal, pageParam }) => api.get<BalancePage>('/stock/balances', { ...query, limit: 50, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    ...LIVE,
  })
}
/** everything found, for printing */
export const loadBalances = (f: BalanceFilters) => api.get<BalancePage>('/stock/balances', { ...balanceQuery(f), limit: 10_000 })
export const useBalanceSearch = (q: string, branchId: string | null, enabled: boolean) =>
  useQuery({ queryKey: [KEY, 'search', q, branchId], queryFn: ({ signal }) => api.get<BalancePage>('/stock/balances', { q: q || undefined, branchId: branchId ?? undefined, limit: 30 }, signal), enabled, placeholderData: keepPreviousData })
export const useStockGroups = (enabled = true) => useQuery({ queryKey: [KEY, 'groups'], queryFn: ({ signal }) => api.get<StockGroup[]>('/stock/groups', undefined, signal), enabled })

export function useDocuments(f: DocFilters) {
  const query = { q: f.q || undefined, from: f.from ?? undefined, to: f.to ?? undefined, types: many(f.types), states: many(f.states) }
  return useInfiniteQuery({
    queryKey: [KEY, 'documents', query],
    queryFn: ({ signal, pageParam }) => api.get<DocPage>('/stock/documents', { ...query, limit: 50, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    ...LIVE,
  })
}
export const useOpenCounts = () => useQuery({ queryKey: [KEY, 'counts-open'], queryFn: ({ signal }) => api.get<{ count: number }>('/stock/counts/open', undefined, signal), ...LIVE }).data?.count
export const useDocument = (id: string | null) => useQuery({ queryKey: [KEY, 'doc', id], queryFn: ({ signal }) => api.get<DocView>(`/stock/documents/${enc(id!)}`, undefined, signal), enabled: Boolean(id) })
/** the form starts from the answer: an old copy of a draft must not come back */
export const useReceiptDoc = (id: string | null) => useQuery({ queryKey: [KEY, 'receipt', id], queryFn: ({ signal }) => api.get<ReceiptView>(`/stock/receipts/${enc(id!)}`, undefined, signal), enabled: Boolean(id), gcTime: 0 })
export const useDuplicate = (supplierId: string | null, invoiceNo: string, except: string | null) =>
  useQuery({
    queryKey: [KEY, 'duplicate', supplierId, invoiceNo, except],
    queryFn: ({ signal }) => api.get<{ number: string | null }>('/stock/receipts/duplicate', { supplierId: supplierId!, invoiceNo, except: except ?? undefined }, signal),
    enabled: Boolean(supplierId && invoiceNo),
  }).data?.number
export const useCount = (id: string) => useQuery({ queryKey: [KEY, 'count', id], queryFn: ({ signal }) => api.get<CountView>(`/stock/counts/${enc(id)}`, undefined, signal), ...LIVE })
export const useTransfer = (id: string | null) => useQuery({ queryKey: [KEY, 'transfer', id], queryFn: ({ signal }) => api.get<TransferView>(`/stock/transfers/${enc(id!)}`, undefined, signal), enabled: Boolean(id) })
export const useItemMovements = (itemId: number) => useQuery({ queryKey: [KEY, 'movements', itemId], queryFn: ({ signal }) => api.get<Movement[]>(`/nomenclature/items/${itemId}/movements`, undefined, signal), ...LIVE })
export const useOrderMaterials = (ref: string, enabled: boolean) => useQuery({ queryKey: [KEY, 'order', ref], queryFn: ({ signal }) => api.get<OrderMaterial[]>(`/stock/orders/${enc(ref)}/materials`, undefined, signal), enabled: enabled && !REAL_ORDERS, ...LIVE })

// ---------------------------------------------------------------- writes
export interface Saved {
  id: string
  number: string
}
/** a document moves the balances, the cost and the prices of the calculators */
export function useStockWrites() {
  const qc = useQueryClient()
  const w = async <T>(p: Promise<T>): Promise<T> => {
    const r = await p
    await Promise.all([KEY, 'nomenclature', 'products'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    return r
  }
  const save = <B>(path: string, id: string | null, b: B) => w(id ? api.put<Saved>(`/stock/${path}/${enc(id)}`, b) : api.post<Saved>(`/stock/${path}`, b))
  return {
    saveReceipt: (id: string | null, b: ReceiptSave) => save('receipts', id, b),
    /** pages of one document; the answer is a draft filled by the AI */
    scanReceipt: (files: File[], branchId: string | null, sample: string | null) => {
      const form = new FormData()
      for (const f of files) form.append('files', f)
      if (branchId) form.append('branchId', branchId)
      if (sample) form.append('sample', sample)
      return w(api.post<Saved>('/stock/receipts/scan', form))
    },
    /** the draft of this page goes: it is not asked for again */
    mergeReceipt: async (id: string) => {
      const r = await api.post<Saved>(`/stock/receipts/${enc(id)}/merge`)
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === KEY && !(q.queryKey[1] === 'receipt' && q.queryKey[2] === id) })
      return r
    },
    saveTransfer: (id: string | null, b: TransferSave) => save('transfers', id, b),
    acceptTransfer: (id: string, received: Record<string, number>) => w(api.post<Saved>(`/stock/transfers/${enc(id)}/accept`, { received })),
    cancelTransfer: (id: string) => w(api.post<Saved>(`/stock/transfers/${enc(id)}/cancel`)),
    writeOff: (b: WriteoffBody) => w(api.post<Saved>('/stock/writeoffs', b)),
    cancelDocument: (id: string) => w(api.post<Saved>(`/stock/documents/${enc(id)}/cancel`)),
    deleteDraft: (id: string) => w(api.delete<void>(`/stock/documents/${enc(id)}`)),
    startCount: (b: CountStart) => w(api.post<Saved>('/stock/counts', b)),
    /** the answer is the whole count: the page changes without another request */
    setFact: async (id: string, line: string, b: { text?: string; reason?: CountReason | null }) => {
      const r = await api.put<CountView>(`/stock/counts/${enc(id)}/lines/${enc(line)}`, b)
      qc.setQueryData([KEY, 'count', id], r)
      return r
    },
    postCount: (id: string) => w(api.post<Saved>(`/stock/counts/${enc(id)}/post`)),
    dropCount: (id: string) => w(api.post<Saved>(`/stock/counts/${enc(id)}/cancel`)),
  }
}
