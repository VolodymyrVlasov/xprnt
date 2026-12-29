import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useAuthStore } from '@/features/auth/authStore'
import { api } from '@/lib/api'

import type { AskAnswer, OpenQuestion, Process, ProcessInput } from './types'

const KEY = ['help'] as const
const enc = encodeURIComponent

/** the server gives drafts only to the admin, so the list belongs to the user */
export const useProcesses = () => {
  // the panel «?» is on the login page too
  const id = useAuthStore((s) => s.user?.id)
  return useQuery({ queryKey: [...KEY, 'processes', id], enabled: Boolean(id), queryFn: ({ signal }) => api.get<Process[]>('/help/processes', undefined, signal) })
}
export const useOpenQuestions = (enabled: boolean) => useQuery({ queryKey: [...KEY, 'questions'], enabled, queryFn: ({ signal }) => api.get<OpenQuestion[]>('/help/questions', undefined, signal) })

function useHelpChange<A, R>(run: (arg: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: run, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) })
}
export const useAskHelp = () => useHelpChange((b: { question: string; page: string }) => api.post<AskAnswer>('/help/ask', b))
export const useSaveProcess = () => useHelpChange(({ id, ...b }: ProcessInput & { id: string | null }) => (id ? api.put<Process>(`/help/processes/${enc(id)}`, b) : api.post<Process>('/help/processes', b)))
export const useRemoveProcess = () => useHelpChange((id: string) => api.delete<void>(`/help/processes/${enc(id)}`))
export const useCloseQuestion = () => useHelpChange((id: string) => api.delete<void>(`/help/questions/${enc(id)}`))
