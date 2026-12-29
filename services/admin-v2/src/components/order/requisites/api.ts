import { keepPreviousData, useQuery } from '@tanstack/react-query'

import type { Organization } from '@/features/companies/types'
import { api } from '@/lib/api'
import { SAMPLE_CLIENTS } from '@/lib/env'
import type { ReferenceItem } from '@/types'
import type { ClientSearchResult, CompanyView, ContactView } from '@/types/clients'

/** a branch as an order needs it; the section «Філії» has the whole record (features/branches) */
export interface BranchRef {
  id: string
  name: string
  address: string
  hours: string
  phone: string
  shelf: string
  /** orders can be collected here */
  pickup: boolean
  workshop: boolean
}

/** «Контакт · Платник» search: two columns (contacts, companies); empty q → recent clients. */
export function useClientSearch(q: string) {
  return useQuery({
    queryKey: ['clients', 'search', SAMPLE_CLIENTS, q],
    queryFn: ({ signal }) => api.get<ClientSearchResult>(`${SAMPLE_CLIENTS}/clients/search`, { q: q || undefined }, signal),
    placeholderData: keepPreviousData,
  })
}

export const getContact = (id: string) => api.get<ContactView>(`${SAMPLE_CLIENTS}/contacts/${encodeURIComponent(id)}`)
export const getCompany = (id: string) => api.get<CompanyView>(`${SAMPLE_CLIENTS}/companies/${encodeURIComponent(id)}`)

export function useCompanyView(id: string | null) {
  return useQuery({ queryKey: ['clients', 'company', SAMPLE_CLIENTS, id], queryFn: () => getCompany(id!), enabled: Boolean(id) })
}

const ref = <T,>(path: string, query?: Record<string, string | undefined>) => ({
  queryKey: ['references', path, query],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.get<T>(`/references/${path}`, query, signal),
  staleTime: Infinity,
})

export const useOrganizations = () => useQuery(ref<Organization[]>('organizations'))
export const useBranches = () => useQuery(ref<BranchRef[]>('branches'))
export const useNpCities = () => useQuery(ref<ReferenceItem[]>('np-cities'))
export function useNpWarehouses(city: string | null) {
  return useQuery({ ...ref<ReferenceItem[]>('np-warehouses', { city: city ?? undefined }), enabled: Boolean(city) })
}
