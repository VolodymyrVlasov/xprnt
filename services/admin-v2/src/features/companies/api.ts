import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { CompaniesState, OwnCompany } from './types'

const key = ['own-companies'] as const
export const useCompanies = () => useQuery({ queryKey: key, queryFn: ({ signal }) => api.get<CompaniesState>('/own-companies', undefined, signal) })

export function useSaveCompany() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: OwnCompany }) => api.put<OwnCompany>(`/own-companies/${id}`, body),
    onSuccess: () => {
      for (const queryKey of [key, ['references', 'organizations']]) void qc.invalidateQueries({ queryKey })
    },
  })
}
