import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { designKeys } from '@/features/designer/api'
import { api } from '@/lib/api'

import type { ModuleInput, ModuleManifest, ModuleValues, SystemModule } from './types'

const KEY = ['modules'] as const
export const useModules = () => useQuery({ queryKey: KEY, queryFn: ({ signal }) => api.get<SystemModule[]>('/modules', undefined, signal) })
export const askModule = (input: ModuleInput) => api.post<ModuleManifest>('/modules/check', input)

/** the editor takes its effects from the modules, so its settings are read again */
function useModuleChange<A, R>(run: (arg: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: KEY }), qc.invalidateQueries({ queryKey: designKeys.settings })])
    },
  })
}
export const useSaveModule = () => useModuleChange(({ id, ...p }: { id: string; enabled?: boolean; values?: ModuleValues }) => api.put<SystemModule>(`/modules/${id}`, p))
export const useAddModule = () => useModuleChange((input: ModuleInput) => api.post<SystemModule>('/modules', input))
export const useCheckModule = () => useModuleChange((id: string) => api.post<SystemModule>(`/modules/${id}/check`))
export const useRemoveModule = () => useModuleChange((id: string) => api.delete<void>(`/modules/${id}`))
