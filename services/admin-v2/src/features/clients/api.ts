import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { useCurrentUser } from '@/features/auth/authStore'
import { api, ApiError } from '@/lib/api'
import type { HistoryEvent } from '@/components/shared/HistorySheet'
import type { CardRoles, ClientDuplicate, ClientFilter, ClientKind, ClientMerge, ClientOrderRow, ClientPage, ClientSearchResult, ClientTab, Company, CompanyRow, CompanyView, Contact, ContactRow, ContactView, EdrResult, SupplierRow, Supply } from '@/types/clients'

// ---------------------------------------------------------------- journal state (session)

export type ContactCol = 'contact' | 'phone' | 'companies' | 'balance' | 'sum' | 'orders' | 'last' | 'manager'
export type CompanyCol = 'company' | 'code' | 'contact' | 'edo' | 'contract' | 'balance' | 'sum' | 'orders' | 'manager'

interface ClientsState {
  tab: string
  filters: ClientFilter
  hidden: { contacts: ContactCol[]; companies: CompanyCol[] }
  setTab: (t: string) => void
  setFilters: (p: Partial<ClientFilter>) => void
  reset: () => void
  toggleCol: (kind: ClientKind, col: string) => void
}

export const defaultClientFilters = (): ClientFilter => ({ q: '', balance: 'all', companies: 'all' })

export const useClientsStore = create<ClientsState>()(
  persist(
    (set) => ({
      tab: 'contacts',
      filters: defaultClientFilters(),
      // «Останнє», «Менеджер», «Замовлень» hidden by default (Clients-Contacts)
      hidden: { contacts: ['orders', 'last', 'manager'], companies: ['orders', 'manager'] },
      setTab: (tab) => set({ tab }),
      setFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
      reset: () => set({ filters: defaultClientFilters() }),
      toggleCol: (kind, col) =>
        set((s) => {
          const cur = s.hidden[kind] as string[]
          return { hidden: { ...s.hidden, [kind]: cur.includes(col) ? cur.filter((x) => x !== col) : [...cur, col] } }
        }),
    }),
    { name: 'xprnt-clients-journal', storage: createJSONStorage(() => sessionStorage) },
  ),
)

const toQuery = (f: ClientFilter) => ({ q: f.q || undefined, balance: f.balance !== 'all' ? f.balance : undefined, companies: f.companies !== 'all' ? f.companies : undefined })

// ---------------------------------------------------------------- queries

const path = (kind: ClientKind, id: string) => `/${kind}/${encodeURIComponent(id)}`

export function useClientList(kind: ClientKind, tab: string, f: ClientFilter) {
  const q = { ...toQuery(f), tab, limit: 50 }
  return useInfiniteQuery({
    queryKey: ['clients', 'list', kind, q],
    queryFn: ({ signal, pageParam }) => api.get<ClientPage<ContactRow | CompanyRow>>(kind === 'contacts' ? '/contacts' : '/companies', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}

export function useClientCounts(tabs: string[], f: ClientFilter) {
  const q = toQuery(f)
  return useQueries({
    queries: tabs.map((tab) => ({
      queryKey: ['clients', 'count', tab, q],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.get<{ count: number }>('/clients/count', { ...q, tab }, signal),
      placeholderData: keepPreviousData,
    })),
    combine: (rs) => Object.fromEntries(tabs.map((t, i) => [t, rs[i].data?.count])) as Record<string, number | undefined>,
  })
}

export function useClientTabs() {
  const user = useCurrentUser()
  return useQuery({ queryKey: ['client-tabs', user.id], queryFn: ({ signal }) => api.get<ClientTab[]>('/users/me/client-tabs', undefined, signal), staleTime: Infinity })
}

export function useSaveClientTabs() {
  const user = useCurrentUser()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (tabs: ClientTab[]) => {
      qc.setQueryData(['client-tabs', user.id], tabs)
      return api.put<ClientTab[]>('/users/me/client-tabs', tabs)
    },
  })
}

/** retry only what may pass the second time */
const retry = (n: number, e: Error) => n < 2 && !(e instanceof ApiError && e.status < 500)
/** `base` — SAMPLE_CLIENTS for the sections that are not on the server yet */
export const useContact = (id: string | null, base = '') => useQuery({ queryKey: ['clients', 'contact', base, id], queryFn: () => api.get<ContactView>(base + path('contacts', id!)), enabled: Boolean(id), retry })
export const useCompany = (id: string | null, base = '') => useQuery({ queryKey: ['clients', 'company', base, id], queryFn: () => api.get<CompanyView>(base + path('companies', id!)), enabled: Boolean(id), retry })
export const useClientOrders = (kind: ClientKind, id: string | null) => useQuery({ queryKey: ['clients', 'orders', kind, id], queryFn: () => api.get<ClientOrderRow[]>(`/clients${path(kind, id!)}/orders`), enabled: Boolean(id) })
export const useClientHistory = (kind: ClientKind, id: string | null) => useQuery({ queryKey: ['clients', 'history', kind, id], queryFn: () => api.get<HistoryEvent[]>(`/clients${path(kind, id!)}/history`), enabled: Boolean(id) })
/** «Поставки» of a supplier */
export const useSupplies = (kind: ClientKind, id: string | null) => useQuery({ enabled: Boolean(id), queryKey: ['clients', 'supplies', kind, id], queryFn: ({ signal }) => api.get<Supply[]>(`/clients${path(kind, id!)}/supplies`, undefined, signal) })
/** «Постачальники»: all of them, the dictionary is short */
export const useSuppliers = (q: string, enabled = true) =>
  useQuery({ queryKey: ['clients', 'suppliers', q], queryFn: ({ signal }) => api.get<SupplierRow[]>('/clients/suppliers', { q: q || undefined }, signal), placeholderData: keepPreviousData, enabled })
/** contacts and companies to pick from; empty q — the newest */
export const useClientSearch = (q: string) =>
  useQuery({ queryKey: ['clients', 'pick', q], queryFn: ({ signal }) => api.get<ClientSearchResult>('/clients/search', { q: q || undefined }, signal), placeholderData: keepPreviousData })

// ---------------------------------------------------------------- writes (side effects stay with the caller)

/** `ignoreDuplicates` — «Це інша людина» was chosen: the same phone or code does not stop saving */
type Input<T> = Partial<T> & { ignoreDuplicates?: boolean }

export const saveContact = (id: string, b: Input<Contact> & { lastname?: string }) => api.put<ContactView>(path('contacts', id), b)
export const saveCompany = (id: string, b: Input<Company>) => api.put<CompanyView>(path('companies', id), b)
export const createClient = (b: { contact?: Input<Contact>; company?: Input<Company>; linkContactId?: string; linkCompanyId?: string; supplier?: ClientKind; client?: boolean }) =>
  api.post<{ contactId: string | null; companyId: string | null }>('/clients', b)
/** «Клієнт» and «Постачальник»; what is not sent stays */
export const saveRoles = (kind: ClientKind, id: string, b: CardRoles) => api.put<ContactView | CompanyView>(`${path(kind, id)}/roles`, b)
export const setMember = (b: { contactId: string; companyId: string; role?: string; isMain?: boolean; isMainContact?: boolean; until?: string }) => api.put('/members', b)
export const findDuplicates = (kind: ClientKind, b: { name?: string; phone?: string; email?: string; code?: string; exclude?: string }) => api.get<ClientDuplicate[]>(`/${kind}/duplicates`, b)
export const edrLookup = (code: string) => api.get<EdrResult>(`/edr/${encodeURIComponent(code)}`)
export const mergeClients = (kind: ClientKind, b: ClientMerge, base = '') => api.post<ContactView | CompanyView>(`${base}/${kind}/merge`, b)
