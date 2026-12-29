import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { EquipmentPage } from '@/features/equipment/types'
import { planKey } from '@/features/production/api'
import type { Calendar } from '@/features/production/model/calendar'
import type { DistributeInput, DistributeResult, Employee, ShiftHours, WorkOp, WorkSchedule, Ymd } from '@/features/production/types'
import { api } from '@/lib/api'

export interface EmployeesState extends Calendar {
  employees: Employee[]
}
/** `machineId` — only of a work of the nomenclature: an option of a machine already has its own */
export type OpNormInput = Pick<WorkOp, 'key' | 'setupMin' | 'perHour' | 'people'> & { machineId?: string | null }

const key = ['employees'] as const
const opsKey = ['work-ops'] as const

export const useEmployees = () => useQuery({ queryKey: key, queryFn: ({ signal }) => api.get<EmployeesState>('/employees', undefined, signal) })
/** machines a work of the nomenclature may occupy: a laminator, a creaser */
export const useMachines = () => useQuery({ queryKey: ['equipment', 'machines'], queryFn: ({ signal }) => api.get<EquipmentPage>('/equipment/items', { limit: 200 }, signal), select: (page) => page.items })
export const useWorkOps = () => useQuery({ queryKey: opsKey, queryFn: ({ signal }) => api.get<WorkOp[]>('/work-ops', undefined, signal) })

/** every change of people, shifts or norms moves the plan of the workshop */
function useChange<I, O>(fn: (input: I) => Promise<O>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const queryKey of [key, opsKey, planKey]) void qc.invalidateQueries({ queryKey })
    },
  })
}

/** what the card saves: of the access only the switch */
export type EmployeeDraft = Omit<Employee, 'access'> & { access: { enabled: boolean } }
/** the link for the first password; `reset` drops the password first */
export const useAccessLink = () => useChange(({ id, what }: { id: string; what: 'link' | 'reset' }) => api.post<{ token: string; employee: Employee }>(`/employees/${id}/${what}`))
export const useSaveEmployee = () => useChange(({ id, body }: { id: string; body: EmployeeDraft }) => api.put<Employee>(`/employees/${id}`, body))
export const useSaveSchedule = () => useChange((s: WorkSchedule) => api.put<WorkSchedule>(`/work-schedules/${s.id || 'new'}`, s))
export const useDeleteSchedule = () => useChange((id: string) => api.delete<void>(`/work-schedules/${id}`))
/** hours of a day; null — a day off, undefined — back to the schedule */
export const useSetShift = () => useChange(({ id, day, hours }: { id: string; day: Ymd; hours: ShiftHours | null | undefined }) => api.put<{ unpinned: number }>(`/shifts/${id}/${day}`, { hours }))
export const useApplyShifts = () => useChange((input: DistributeInput) => api.post<DistributeResult>('/shifts/distribute', { ...input, apply: true }))
export const useShiftPreview = (input: DistributeInput, enabled: boolean) =>
  useQuery({ queryKey: [...key, 'distribute', input], queryFn: () => api.post<DistributeResult>('/shifts/distribute', input), enabled: enabled && input.ids.length > 0 && input.to >= input.from, retry: false })
export const useSaveOps = () => useChange((ops: OpNormInput[]) => api.put<WorkOp[]>('/work-ops', ops))
