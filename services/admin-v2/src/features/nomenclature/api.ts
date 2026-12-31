import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { NomFilters, NomTab, TreeSelection } from './filters'
import type { BulkAssign, Cost, Equipment, FxRates, Group, GroupSave, Item, ItemsPage, ModeUsage, Movement, NomNode, PriceVersion, Roll, Supplier, Unit } from './types'

/** cost and tiers are null without «Фінансові дані» */
export interface GroupDetail extends Omit<Group, 'tiers'> {
  tiers: Group['tiers'] | null
  folderPath: string
  items: { id: number; name: string; costUah: number | null; individual: string | null; attributes?: Record<string, string> }[]
  /** products of the constructor that ask about the option: option id → product names */
  optionProducts: Record<string, string[]>
}

export interface ItemDetail extends Omit<Item, 'cost'> {
  cost: Cost | null
  /** today's 11 prices */
  prices: number[]
  priceHistory: PriceVersion[]
}

export const nomKeys = {
  all: ['nomenclature'] as const,
  tree: ['nomenclature', 'tree'] as const,
  items: ['nomenclature', 'items'] as const,
  itemList: (q: unknown) => ['nomenclature', 'items', 'list', q] as const,
  item: (id: number) => ['nomenclature', 'items', 'one', id] as const,
  group: (id: string) => ['nomenclature', 'group', id] as const,
  rolls: (id: number) => ['nomenclature', 'rolls', id] as const,
  movements: (id: number) => ['nomenclature', 'movements', id] as const,
}

const REF = { staleTime: Infinity }

export const useEquipment = () => useQuery({ queryKey: ['equipment'], queryFn: ({ signal }) => api.get<Equipment[]>('/equipment', undefined, signal), ...REF })
export const useSuppliers = () => useQuery({ queryKey: ['suppliers'], queryFn: ({ signal }) => api.get<Supplier[]>('/suppliers', undefined, signal), ...REF })
export const useFx = () => useQuery({ queryKey: ['settings', 'fx'], queryFn: ({ signal }) => api.get<FxRates>('/settings/fx', undefined, signal), ...REF })
export const useModeUsage = () => useQuery({ queryKey: ['nomenclature', 'mode-usage'], queryFn: ({ signal }) => api.get<ModeUsage[]>('/nomenclature/mode-usage', undefined, signal), ...REF })

export function useTree() {
  return useQuery({ queryKey: nomKeys.tree, queryFn: ({ signal }) => api.get<NomNode[]>('/nomenclature/tree', undefined, signal) })
}

export function filtersToQuery(f: NomFilters, sel: TreeSelection | null, tab: NomTab) {
  return {
    groupId: sel?.kind === 'group' ? sel.id : undefined,
    folderId: sel?.kind === 'folder' ? sel.id : undefined,
    q: f.q.trim().length >= 2 ? f.q.trim() : undefined,
    equipment: f.equipment.join(',') || undefined,
    supplier: f.suppliers.join(',') || undefined,
    carrier: f.carriers.length === 1 ? f.carriers[0] : f.carriers.length === 0 ? 'none' : undefined,
    stock: f.stock === 'any' ? undefined : f.stock,
    stockBelow: f.stockBelow ?? undefined,
    indiv: f.indiv || undefined,
    marginBelow: f.marginBelow ?? undefined,
    scheduled: f.scheduled || undefined,
    tab,
  }
}

/** Journal rows in portions of 50 (same paging as the orders journal). */
export function useItems(filters: NomFilters, sel: TreeSelection | null, tab: NomTab) {
  const q = { ...filtersToQuery(filters, sel, tab), limit: 50 }
  return useInfiniteQuery({
    queryKey: nomKeys.itemList(q),
    queryFn: ({ signal, pageParam }) => api.get<ItemsPage>('/nomenclature/items', { ...q, cursor: pageParam }, signal),
    initialPageParam: '0',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  })
}

export function useGroup(id: string | null) {
  return useQuery({
    queryKey: nomKeys.group(id ?? ''),
    queryFn: ({ signal }) => api.get<GroupDetail>(`/nomenclature/groups/${id}`, undefined, signal),
    enabled: Boolean(id),
  })
}

export function useItem(id: number | null) {
  return useQuery({
    queryKey: nomKeys.item(id ?? 0),
    queryFn: ({ signal }) => api.get<ItemDetail>(`/nomenclature/items/${id}`, undefined, signal),
    enabled: id !== null,
  })
}

export function useRolls(id: number | null) {
  return useQuery({ queryKey: nomKeys.rolls(id ?? 0), queryFn: ({ signal }) => api.get<Roll[]>(`/nomenclature/items/${id}/rolls`, undefined, signal), enabled: id !== null })
}

export function useMovements(id: number | null) {
  return useQuery({ queryKey: nomKeys.movements(id ?? 0), queryFn: ({ signal }) => api.get<Movement[]>(`/nomenclature/items/${id}/movements`, undefined, signal), enabled: id !== null })
}

// ---------------------------------------------------------------- mutations (each invalidates tree / items / group)
function useInvalidate() {
  const qc = useQueryClient()
  // not awaited: the mutation resolves at once, lists refresh in the background
  return () => {
    void qc.invalidateQueries({ queryKey: nomKeys.all })
  }
}

export function useCreateNode() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: (b: { kind: NomNode['kind']; name: string; parentId: string | null; unit?: Unit }) => api.post<NomNode>('/nomenclature/nodes', b),
    onSuccess: inv,
  })
}

export function usePatchNode() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string; name?: string; parentId?: string | null; order?: number; description?: string }) => api.patch<NomNode>(`/nomenclature/nodes/${id}`, b),
    onSuccess: inv,
  })
}

export function useSaveGroup() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: ({ id, ...b }: GroupSave & { id: string }) => api.put<GroupDetail>(`/nomenclature/groups/${id}`, b),
    onSuccess: inv,
  })
}

export function useSaveItem() {
  const inv = useInvalidate()
  return useMutation({
    mutationFn: (b: Item & { isNew?: boolean }) => {
      const { isNew, ...body } = b
      return isNew ? api.post<ItemDetail>('/nomenclature/items', body) : api.put<ItemDetail>(`/nomenclature/items/${b.id}`, body)
    },
    onSuccess: inv,
  })
}

export function useDuplicateItem() {
  const inv = useInvalidate()
  return useMutation({ mutationFn: (id: number) => api.post<Item>(`/nomenclature/items/${id}/duplicate`), onSuccess: inv })
}

export function useBulkAssign() {
  const inv = useInvalidate()
  return useMutation({ mutationFn: (b: BulkAssign) => api.post<{ changed: number }>('/nomenclature/items/bulk-assign', b), onSuccess: inv })
}

export function useCloseRoll() {
  const inv = useInvalidate()
  return useMutation({ mutationFn: ({ id, actualCoreMm }: { id: string; actualCoreMm: number }) => api.post<Roll>(`/nomenclature/rolls/${id}/close`, { actualCoreMm }), onSuccess: inv })
}
