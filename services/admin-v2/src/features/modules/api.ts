import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { AiSettings } from '@/features/chats/aiTypes'
import { designKeys } from '@/features/designer/api'
import { api } from '@/lib/api'
import type { PaymentMethod } from '@/types'

import { type Ability, type CheckResult, type ModuleImpact, type ModuleKeys, PAY_MODULE, type SystemModule } from './contract'
import type { FileProgram, ModuleInput, ModuleManifest, ModuleValues } from './types'

const KEY = ['modules'] as const
const enc = encodeURIComponent

export const useModules = () => useQuery({ queryKey: [...KEY, 'list'], queryFn: ({ signal }) => api.get<SystemModule[]>('/modules', undefined, signal) })
export const useModuleKeys = () => useQuery({ queryKey: [...KEY, 'keys'], queryFn: ({ signal }) => api.get<ModuleKeys>('/modules/keys', undefined, signal) })
export const useModuleImpact = (id: string) => useQuery({ queryKey: [...KEY, 'impact', id], queryFn: ({ signal }) => api.get<ModuleImpact>(`/modules/${enc(id)}/impact`, undefined, signal), gcTime: 0 })

/** Is the module switched on and connected. Until the answer comes everything is on: a failure must not hide buttons. */
export function useModuleOn(): (id: Ability) => boolean {
  const on = useQuery({ queryKey: [...KEY, 'active'], queryFn: ({ signal }) => api.get<Ability[]>('/modules/active', undefined, signal), staleTime: 60_000 }).data
  return (id) => !on || on.includes(id)
}
export function usePayModuleOn(): (m: PaymentMethod) => boolean {
  const on = useModuleOn()
  return (m) => {
    const id = PAY_MODULE[m]
    return !id || on(id)
  }
}

/** after a connection that is stored by another section */
export function useRefreshModules() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: KEY })
}

/** a switch or a key changes what other sections show, so everything is read again */
function useModuleChange<A, R>(run: (arg: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: run, onSuccess: () => qc.invalidateQueries() })
}
export const useSwitchModule = () => useModuleChange(({ id, enabled }: { id: string; enabled: boolean }) => api.put<SystemModule>(`/modules/${enc(id)}`, { enabled }))
export const useCheckModule = () => useModuleChange((id: string) => api.post<CheckResult>(`/modules/${enc(id)}/check`))
export const useSaveKey = () => useModuleChange((b: { id: 'sms' | 'google' | 'ai' | 'edo'; key: string; name?: string; companyId?: string }) => api.put<ModuleKeys>(`/modules/${b.id}/key`, b))
export const useAiSettings = () => useQuery({ queryKey: [...KEY, 'ai'], queryFn: ({ signal }) => api.get<AiSettings>('/modules/ai/settings', undefined, signal) })
export const useSaveAi = () => useModuleChange((b: AiSettings) => api.put<AiSettings>('/modules/ai/settings', b))
export const useDropKey = () => useModuleChange((b: { id: 'sms' | 'google' | 'ai' | 'edo'; companyId?: string }) => api.delete<ModuleKeys>(`/modules/${b.id}/key${b.companyId ? `?companyId=${enc(b.companyId)}` : ''}`))

// ---- programs for files
export const askModule = (input: ModuleInput) => api.post<ModuleManifest>('/modules/programs/check', input)
/** the editor takes its effects from the programs, so its settings are read again */
function useProgramChange<A, R>(run: (arg: A) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: KEY }), qc.invalidateQueries({ queryKey: designKeys.settings })])
    },
  })
}
export const useSaveProgram = () => useProgramChange(({ id, values }: { id: string; values: ModuleValues }) => api.put<FileProgram>(`/modules/programs/${enc(id)}`, { values }))
export const useAddProgram = () => useProgramChange((input: ModuleInput) => api.post<FileProgram>('/modules/programs', input))
export const useRemoveProgram = () => useProgramChange((id: string) => api.delete<void>(`/modules/programs/${enc(id)}`))
