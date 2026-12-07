import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { useCurrentUser } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import type { CursorPage } from '@/types'
import type { ClientFilter, ClientKind, ClientTab, Company, CompanyRow, CompanyView, Contact, ContactRow, ContactView, EdrResult } from '@/types/clients'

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

export const defaultClientFilters = (): ClientFilter => ({ q: '', balance: 'all', companies: 'all', archived: false })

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

const toQuery = (f: ClientFilter) => ({ q: f.q || undefined, balance: f.balance !== 'all' ? f.balance : undefined, companies: f.companies !== 'all' ? f.companies : undefined, archived: f.archived ? '1' : undefined })

// ---------------------------------------------------------------- queries

export function useClientList(kind: ClientKind, tab: string, f: ClientFilter) {
  const q = { ...toQuery(f), tab, limit: 50 }
  return useInfiniteQuery({
    queryKey: ['clients', 'list', kind, q],
    queryFn: ({ signal, pageParam }) => api.get<CursorPage<ContactRow | CompanyRow>>(kind === 'contacts' ? '/contacts' : '/companies', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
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

export const useContact = (id: string | null) => useQuery({ queryKey: ['clients', 'contact', id], queryFn: () => api.get<ContactView>(`/contacts/${encodeURIComponent(id!)}`), enabled: Boolean(id) })
export const useCompany = (id: string | null) => useQuery({ queryKey: ['clients', 'company', id], queryFn: () => api.get<CompanyView>(`/companies/${encodeURIComponent(id!)}`), enabled: Boolean(id) })

// ---------------------------------------------------------------- writes (side effects stay with the caller)

export const saveContact = (id: string, b: Partial<Contact>) => api.put<ContactView>(`/contacts/${encodeURIComponent(id)}`, b)
export const saveCompany = (id: string, b: Partial<Company>) => api.put<CompanyView>(`/companies/${encodeURIComponent(id)}`, b)
export const createClient = (b: { contact?: Partial<Contact> & { name: string }; company?: Partial<Company> & { name: string }; link_company_id?: string; role?: string }) =>
  api.post<{ contact_id: string | null; company_id: string | null }>('/clients', b)
export const setMember = (b: { contact_id: string; company_id: string; role?: string; is_main?: boolean; until?: string | null }) => api.put('/members', b)
export const archiveClient = (kind: ClientKind, id: string) => api.post(`/${kind}/${encodeURIComponent(id)}/archive`)
export const findDuplicates = (b: { name?: string; phone?: string; email?: string; exclude?: string }) =>
  api.get<Array<{ id: string; name: string; phone: string | null; companies: string[]; exact: boolean }>>('/contacts/duplicates', b)
export const edrLookup = (code: string) => api.get<EdrResult>(`/edr/${encodeURIComponent(code)}`)
export const mergeContacts = (b: { keep_id: string; drop_id: string; name: string; phone: string | null; email: string | null; manager: string | null }) => api.post<ContactView>('/contacts/merge', b)
