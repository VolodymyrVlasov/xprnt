import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { api } from '@/lib/api'
import { REAL_ORDERS } from '@/lib/env'
import type { CursorPage } from '@/types'

import type { ContractBuyer, ContractDraft, ContractEvent, ContractFile, ContractPatch, ContractRow, ContractSettings, ContractState, ContractTemplateRow, ContractView, EndReason, OfferAcceptance, OfferRow, OfferVersion, PayKind, SendChannel, Terms, TextSection, TextView } from './types'

// ---------------------------------------------------------------- journal state (session)

export type ContractCol = 'number' | 'buyer' | 'seller' | 'terms' | 'debt' | 'until' | 'state' | 'manager'
export interface ContractFilters {
  q: string
  /** null — all */
  states: ContractState[] | null
  pay: PayKind[] | null
  sellerId: string | null
  /** ends not later than this day */
  until: string | null
  manager: string | null
  over: boolean
}
export const defaultContractFilters = (): ContractFilters => ({ q: '', states: null, pay: null, sellerId: null, until: null, manager: null, over: false })

interface ContractsStore {
  filters: ContractFilters
  hidden: ContractCol[]
  setFilters: (p: Partial<ContractFilters>) => void
  reset: () => void
  toggleCol: (c: ContractCol) => void
}
export const useContractsStore = create<ContractsStore>()(
  persist(
    (set) => ({
      filters: defaultContractFilters(),
      hidden: ['manager'],
      setFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
      reset: () => set({ filters: defaultContractFilters() }),
      toggleCol: (c) => set((s) => ({ hidden: s.hidden.includes(c) ? s.hidden.filter((x) => x !== c) : [...s.hidden, c] })),
    }),
    { name: 'xprnt-contracts-journal', storage: createJSONStorage(() => sessionStorage) },
  ),
)
const some = (list: string[] | null) => (list ? list.join(',') || 'none' : undefined)
const toQuery = (f: ContractFilters) => ({ q: f.q || undefined, states: some(f.states), pay: some(f.pay), sellerId: f.sellerId ?? undefined, until: f.until ?? undefined, manager: f.manager ?? undefined, over: f.over ? '1' : undefined })

// ---------------------------------------------------------------- queries

const KEY = 'contracts'
const path = (id: string) => `/contracts/${encodeURIComponent(id)}`

export function useContractList(f: ContractFilters) {
  const q = { ...toQuery(f), limit: 50 }
  return useInfiniteQuery({
    queryKey: [KEY, 'list', q],
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<ContractRow>>('/contracts', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}
export function useContractCount() {
  const q = toQuery(useContractsStore((s) => s.filters))
  return useQuery({ queryKey: [KEY, 'count', q], queryFn: ({ signal }) => api.get<{ count: number }>('/contracts/count', q, signal), placeholderData: keepPreviousData }).data?.count
}
export const useContractManagers = (enabled: boolean) => useQuery({ queryKey: [KEY, 'managers'], queryFn: ({ signal }) => api.get<string[]>('/contracts/managers', undefined, signal), enabled })
export const useContract = (id: string) => useQuery({ queryKey: [KEY, 'doc', id], queryFn: ({ signal }) => api.get<ContractView>(path(id), undefined, signal), retry: false })
/** the contract of a client that has not ended, a draft too */
export const useClientContract = (buyerId: string | null) =>
  useQuery({
    queryKey: [KEY, 'client', buyerId],
    queryFn: async ({ signal }) => (await api.get<CursorPage<ContractRow>>('/contracts', { buyerId: buyerId!, states: 'draft,sent,signed,soon' }, signal)).items[0] ?? null,
    enabled: buyerId !== null,
  })
export const useContractHistory = (id: string | null) => useQuery({ queryKey: [KEY, 'history', id], queryFn: ({ signal }) => api.get<ContractEvent[]>(`${path(id!)}/history`, undefined, signal), enabled: id !== null })
/** companies and contacts by a search text, or one by its id */
export const useContractBuyers = (p: { q?: string; id?: string }, enabled = true) =>
  useQuery({ queryKey: [KEY, 'buyers', p], queryFn: ({ signal }) => api.get<ContractBuyer[]>('/contracts/buyers', p, signal), enabled, placeholderData: keepPreviousData })

export const useContractSettings = () => useQuery({ queryKey: [KEY, 'settings'], queryFn: ({ signal }) => api.get<ContractSettings>('/contract-settings', undefined, signal) })
export const useContractTemplates = () => useQuery({ queryKey: [KEY, 'templates'], queryFn: ({ signal }) => api.get<ContractTemplateRow[]>('/contract-templates', undefined, signal) })
export const useOfferRows = () => useQuery({ queryKey: [KEY, 'offer', 'rows'], queryFn: ({ signal }) => api.get<OfferRow[]>('/offer/versions', undefined, signal) })
export const useOfferVersion = (version: number | null) => useQuery({ queryKey: [KEY, 'offer', version], queryFn: ({ signal }) => api.get<OfferVersion>(`/offer/versions/${version}`, undefined, signal), enabled: version !== null })
export const useAcceptances = (contactId: string) => useQuery({ queryKey: [KEY, 'acceptances', contactId], queryFn: ({ signal }) => api.get<OfferAcceptance[]>(`/contacts/${encodeURIComponent(contactId)}/offer-acceptances`, undefined, signal) })

/** a text in the editor lives at `url`: it is read, previewed and saved there */
export const useText = (url: string) => useQuery({ queryKey: [KEY, 'text', url], queryFn: ({ signal }) => api.get<TextView>(url, undefined, signal), retry: false })
export const useTextPreview = (url: string, sections: TextSection[] | null) =>
  useQuery({ queryKey: [KEY, 'preview', url, sections], queryFn: ({ signal }) => api.post<TextView>(`${url}/preview`, { sections }, signal), enabled: sections !== null, placeholderData: keepPreviousData, gcTime: 0 })

// ---------------------------------------------------------------- writes

/** a contract changes what the client, the orders and the super-orders may do */
export function useContractWrites() {
  const qc = useQueryClient()
  const run = async <T,>(p: Promise<T>) => {
    const r = await p
    await Promise.all([KEY, 'clients', 'orders', 'super-orders'].map((k) => qc.invalidateQueries({ queryKey: [k] })))
    return r
  }
  return {
    create: (b: ContractDraft) => run(api.post<ContractView>('/contracts', b)),
    patch: (id: string, b: ContractPatch) => run(api.patch<ContractView>(path(id), b)),
    remove: (id: string) => run(api.delete<null>(path(id))),
    send: (id: string, b: { addendumId?: string; channel: SendChannel; email?: string }) => run(api.post<ContractView>(`${path(id)}/send`, b)),
    recall: (id: string, addendumId?: string) => run(api.post<ContractView>(`${path(id)}/recall`, { addendumId })),
    sign: (id: string, b: { addendumId?: string; date: string; file?: ContractFile | null }) => run(api.post<ContractView>(`${path(id)}/sign`, b)),
    addAddendum: (id: string, b: { from: string; terms: Terms }) => run(api.post<ContractView>(`${path(id)}/addenda`, b)),
    removeAddendum: (id: string, addendumId: string) => run(api.delete<ContractView>(`${path(id)}/addenda/${encodeURIComponent(addendumId)}`)),
    end: (id: string, b: { date: string; reason: EndReason }) => run(api.post<ContractView>(`${path(id)}/end`, b)),
    addFile: (id: string, f: ContractFile) => run(api.post<ContractView>(`${path(id)}/files`, f)),
    saveSettings: (b: ContractSettings) => run(api.put<ContractSettings>('/contract-settings', b)),
    copyTemplate: (name: string) => run(api.post<{ id: string }>('/contract-templates', { name })),
    publish: (b: { from: string; reviewedBy: string; reviewed: boolean }) => run(api.post<OfferVersion>('/offer/publish', b)),
    saveText: (url: string, sections: TextSection[]) => run(url.startsWith('/contracts/') ? api.patch(url.replace(/\/text$/, ''), { sections }) : api.put(url, { sections })),
  }
}

const MAX_FILE = 20_000_000
/** false — the file does not suit, the reason is on the screen */
export function fileFits(f: File): boolean {
  const reason = f.size > MAX_FILE ? 'Файл більший за 20 МБ' : f.type === 'application/pdf' || f.type.startsWith('image/') ? null : 'Потрібен PDF або зображення'
  if (reason) toast.error(reason, { description: f.name })
  return !reason
}
/** PDF or a picture; the server keeps the file, the contract gets its id */
export async function uploadFile(file: File): Promise<ContractFile> {
  if (REAL_ORDERS) {
    const body = new FormData()
    body.append('file', file)
    return api.post<ContractFile>('/contract-files', body)
  }
  const url = await new Promise<string>((done, failed) => {
    const r = new FileReader()
    r.onload = () => done(r.result as string)
    r.onerror = () => failed(r.error)
    r.readAsDataURL(file)
  })
  return api.post<ContractFile>('/contract-files', { name: file.name, size: file.size, url })
}
export async function downloadFile(f: ContractFile) {
  const { url } = await api.get<{ url: string }>(`/contract-files/${encodeURIComponent(f.id)}`)
  const a = document.createElement('a')
  a.href = url
  a.download = f.name
  a.click()
}
