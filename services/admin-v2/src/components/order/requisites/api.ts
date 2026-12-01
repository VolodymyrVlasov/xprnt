import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { ClientCompany, ReferenceItem } from '@/types'

export interface Branch {
  id: string
  name: string
  address: string
  hours: string
  phone: string
  shelf: string
}

export function useCompanies(q: string) {
  return useQuery({
    queryKey: ['companies', q],
    queryFn: ({ signal }) => api.get<ClientCompany[]>('/companies', { q: q || undefined }, signal),
    placeholderData: keepPreviousData,
  })
}

export async function createCompany(body: unknown) {
  return api.post<ClientCompany>('/companies', body)
}

const ref = <T,>(path: string, query?: Record<string, string | undefined>) => ({
  queryKey: ['references', path, query],
  queryFn: ({ signal }: { signal: AbortSignal }) => api.get<T>(`/references/${path}`, query, signal),
  staleTime: Infinity,
})

export const useOrganizations = () => useQuery(ref<ReferenceItem[]>('organizations'))
export const useBranches = () => useQuery(ref<Branch[]>('branches'))
export const useNpCities = () => useQuery(ref<ReferenceItem[]>('np-cities'))
export function useNpWarehouses(city: string | null) {
  return useQuery({ ...ref<ReferenceItem[]>('np-warehouses', { city: city ?? undefined }), enabled: Boolean(city) })
}
