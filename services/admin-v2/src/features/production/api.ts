import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { BranchHours, PlanItem, PlanResponse, PlanSettings, ReadyResponse, TaskPin, Ymd } from './types'

/** everything the plan depends on (people, shifts, norms) invalidates this key */
export const planKey = ['production'] as const

export type PlanSettingsForm = PlanSettings & { branch: BranchHours }

/** the queue moves with time and with orders of other people */
const REFRESH = 60_000

export const usePlan = (from: Ymd, to: Ymd) =>
  useQuery({ queryKey: [...planKey, 'plan', from, to], queryFn: ({ signal }) => api.get<PlanResponse>('/production/plan', { from, to }, signal), placeholderData: keepPreviousData, refetchInterval: REFRESH })

/** the nearest ready time of these items; `order` — the number of an order that is already in the queue */
export const useReady = (items: PlanItem[], order?: string) =>
  useQuery({ queryKey: [...planKey, 'ready', order ?? null, items], queryFn: () => api.post<ReadyResponse>('/production/ready', { items, order }), enabled: items.length > 0, placeholderData: keepPreviousData, refetchInterval: REFRESH })

export const usePlanSettings = (enabled = true) => useQuery({ queryKey: [...planKey, 'settings'], queryFn: ({ signal }) => api.get<PlanSettingsForm>('/production/settings', undefined, signal), enabled })

export function useSavePlanSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (s: PlanSettingsForm) => api.put<PlanSettingsForm>('/production/settings', s),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: planKey })
      // the hours belong to the branch
      for (const queryKey of [['employees'], ['branches'], ['references', 'branches']]) void qc.invalidateQueries({ queryKey })
    },
  })
}

export function usePinTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, pin }: { id: string; pin: TaskPin }) => api.put<void>(`/production/tasks/${encodeURIComponent(id)}`, pin),
    onSuccess: () => qc.invalidateQueries({ queryKey: planKey }),
  })
}
