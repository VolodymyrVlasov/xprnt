import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useAuthStore } from '@/features/auth/authStore'
import { nomKeys } from '@/features/nomenclature/api'
import { api, API_BASE, ApiError } from '@/lib/api'

import type { EquipFilters, EquipSort, EquipTab } from './filters'
import type { Currency, Equipment, EquipmentDetail, EquipmentEvent, EquipmentFolder, EquipmentPage, OptionUsage } from './types'

export const eqKeys = {
  all: ['equipment-section'] as const,
  list: (q: unknown) => ['equipment-section', 'list', q] as const,
  item: (id: string) => ['equipment-section', 'item', id] as const,
  folders: ['equipment-section', 'folders'] as const,
  events: (id: string) => ['equipment-section', 'events', id] as const,
}

/** nomenclature's GET /equipment (staleTime: Infinity) is derived from the same machines */
function useInvalidate() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: eqKeys.all })
    void qc.invalidateQueries({ queryKey: ['equipment'] })
    void qc.invalidateQueries({ queryKey: nomKeys.all })
    // the machines decide what a branch can make
    void qc.invalidateQueries({ queryKey: ['production'] })
    void qc.invalidateQueries({ queryKey: ['branches'] })
  }
}

export function filtersToQuery(f: EquipFilters, folderId: string | null, tab: EquipTab, sort: EquipSort) {
  return {
    folderId: folderId ?? undefined,
    status: tab === 'all' ? undefined : tab,
    q: f.q.trim().length >= 2 ? f.q.trim() : undefined,
    states: f.states.length === 2 ? undefined : f.states.join(',') || 'none',
    carrier: f.carriers.length === 2 ? undefined : f.carriers.join(',') || 'none',
    sort,
  }
}

export function useEquipmentList(f: EquipFilters, folderId: string | null, tab: EquipTab, sort: EquipSort) {
  const q = { ...filtersToQuery(f, folderId, tab, sort), limit: 50 }
  return useInfiniteQuery({
    queryKey: eqKeys.list(q),
    queryFn: ({ signal, pageParam }) => api.get<EquipmentPage>('/equipment/items', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}

export const useEquipmentItem = (id: string | null) =>
  useQuery({ queryKey: eqKeys.item(id ?? ''), queryFn: ({ signal }) => api.get<EquipmentDetail>(`/equipment/items/${id}`, undefined, signal), enabled: Boolean(id) })

export const useFolders = () => useQuery({ queryKey: eqKeys.folders, queryFn: ({ signal }) => api.get<EquipmentFolder[]>('/equipment/folders', undefined, signal) })

export const useEvents = (id: string | null) =>
  useQuery({ queryKey: eqKeys.events(id ?? ''), queryFn: ({ signal }) => api.get<EquipmentEvent[]>(`/equipment/items/${id}/events`, undefined, signal), enabled: Boolean(id) })

export const fetchUsage = (equipmentId: string, optionId: string) => api.get<OptionUsage>('/equipment/usage', { equipmentId, optionId })

export function useSaveEquipment() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: ({ id, body, move }: { id: string | null; body: Partial<Equipment>; move?: boolean }) => (id ? api.put<EquipmentDetail>(`/equipment/items/${id}${move ? '?move=1' : ''}`, body) : api.post<EquipmentDetail>('/equipment/items', body)),
    onSuccess: inv,
  })
}

export function useDuplicateEquipment() {
  const inv = useInvalidate()
  return useMutation({ mutationFn: ({ id, branchId }: { id: string; branchId?: string }) => api.post<EquipmentDetail>(`/equipment/items/${id}/duplicate`, { branchId }), onSuccess: inv })
}

export function useMoveToFolder() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: async ({ ids, folderId }: { ids: string[]; folderId: string | null }) => {
      for (const id of ids) await api.put(`/equipment/items/${id}/folder`, { folderId })
    },
    onSuccess: inv,
  })
}

export function useFolderMutations() {
  const inv = useInvalidate()
  return {
    create: useMutation({ mutationFn: (b: { name: string; parentId: string | null }) => api.post<EquipmentFolder>('/equipment/folders', b), onSuccess: inv }),
    rename: useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => api.put<EquipmentFolder>(`/equipment/folders/${id}`, { name }), onSuccess: inv }),
    remove: useMutation({ mutationFn: (id: string) => api.delete<null>(`/equipment/folders/${id}`), onSuccess: inv }),
  }
}

export interface EventBody {
  type: EquipmentEvent['type']
  comment: string
  photoIds?: string[]
  repairCost?: number | null
  currency?: Currency
  orderId?: string
  orderItemId?: string
}

export function useCreateEvent() {
  const qc = useQueryClient()
  const inv = useInvalidate()
  return useMutation({
    mutationFn: ({ equipmentId, body }: { equipmentId: string; body: EventBody }) => api.post<{ id: string; status: Equipment['status'] }>(`/equipment/items/${equipmentId}/events`, body),
    onSuccess: () => {
      inv()
      // a breakdown is in the notifications too; from an order — also in the order history
      void qc.invalidateQueries({ queryKey: ['orders'] })
      void qc.invalidateQueries({ queryKey: ['notifications'] })
      void qc.invalidateQueries({ queryKey: ['nav'] })
    },
  })
}

export interface UploadedFile {
  id: string
  name: string
  size: number
  url: string
}

/** POST /equipment/files (multipart) — the mock keeps the bytes as an object URL in memory. */
export async function uploadFile(file: File): Promise<UploadedFile> {
  const form = new FormData()
  form.append('file', file)
  const token = useAuthStore.getState().token
  const res = await fetch(`${API_BASE}/equipment/files`, { method: 'POST', body: form, headers: token ? { Authorization: `Bearer ${token}` } : undefined })
  const data = (await res.json().catch(() => null)) as (UploadedFile & { detail?: string }) | null
  if (!res.ok || !data) throw new ApiError(res.status, data?.detail ?? `Помилка сервера (${res.status})`, data)
  return data
}
