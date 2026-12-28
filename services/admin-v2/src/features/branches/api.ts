import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { Branch, BranchRow } from './types'

const key = ['branches'] as const
export const useBranchList = () => useQuery({ queryKey: key, queryFn: ({ signal }) => api.get<BranchRow[]>('/branches', undefined, signal) })

/** the hours move the plan, the shifts and the ready time; the name is in the orders */
export function useSaveBranch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Branch }) => api.put<Branch>(`/branches/${id}`, body),
    onSuccess: () => void qc.invalidateQueries(),
  })
}
