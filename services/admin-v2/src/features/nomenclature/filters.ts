import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { REAL_CATALOG } from '@/lib/env'

import type { Carrier, Unit } from './types'

export type NomTab = 'all' | 'in_stock' | 'none' | 'under_order'

export interface TreeSelection {
  kind: 'folder' | 'group'
  id: string
}

export interface NomFilters {
  q: string
  /** equipment ids; 'none' = «Без обладнання» */
  equipment: string[]
  suppliers: string[]
  carriers: Carrier[]
  stock: 'any' | 'some' | 'zero'
  stockBelow: number | null
  indiv: boolean
  marginBelow: number | null
  scheduled: boolean
}

export const defaultFilters = (): NomFilters => ({
  q: '',
  equipment: [],
  suppliers: [],
  carriers: ['sheet', 'roll'],
  stock: 'any',
  stockBelow: null,
  indiv: false,
  marginBelow: null,
  scheduled: false,
})

export type NomColumnId = 'name' | 'prices' | 'equipment' | 'stock' | 'cost' | 'margin' | 'article' | 'id' | 'supplier'

export const COLUMN_LABEL: Record<NomColumnId, string> = {
  name: 'Позиція',
  prices: 'Ціни на порогах',
  equipment: 'Обладнання',
  stock: 'Залишок',
  cost: 'Собівартість',
  margin: 'Маржа 1+',
  article: 'Артикул',
  id: 'ID',
  supplier: 'Постачальник',
}

export interface NomColumn {
  id: NomColumnId
  visible: boolean
}

export const DEFAULT_COLUMNS: NomColumn[] = (['name', 'prices', 'equipment', 'stock', 'cost', 'margin', 'article', 'id', 'supplier'] as NomColumnId[]).map((id) => ({
  id,
  visible: ['name', 'prices', 'equipment', 'stock'].includes(id),
}))

/** Filters live for the session; the column set is remembered for the user (localStorage). */
interface NomState {
  filters: NomFilters
  tab: NomTab
  selection: TreeSelection | null
  setFilters: (f: Partial<NomFilters>) => void
  resetFilters: () => void
  setTab: (t: NomTab) => void
  select: (s: TreeSelection | null) => void
}

export const useNomStore = create<NomState>()((set) => ({
  filters: defaultFilters(),
  tab: 'all',
  selection: REAL_CATALOG ? null : { kind: 'group', id: 'g-mondi' },
  setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f } })),
  resetFilters: () => set({ filters: defaultFilters() }),
  setTab: (tab) => set({ tab }),
  select: (selection) => set({ selection }),
}))

interface PrefsState {
  columns: NomColumn[]
  /** expanded folders of the tree */
  expanded: string[]
  setColumns: (c: NomColumn[]) => void
  toggleFolder: (id: string, open?: boolean) => void
}

export const useNomPrefs = create<PrefsState>()(
  persist(
    (set, get) => ({
      columns: DEFAULT_COLUMNS,
      expanded: REAL_CATALOG ? [] : ['f-materials', 'f-paper', 'f-coat', 'f-cut'],
      setColumns: (columns) => set({ columns }),
      toggleFolder: (id, open) => {
        const has = get().expanded.includes(id)
        const want = open ?? !has
        if (want === has) return
        set({ expanded: want ? [...get().expanded, id] : get().expanded.filter((x) => x !== id) })
      },
    }),
    { name: 'xprnt-nomenclature-prefs' },
  ),
)

/** Number of active filters (badge on the vertical tab). */
export function activeFilterCount(f: NomFilters): number {
  const d = defaultFilters()
  let n = 0
  if (f.q.trim().length >= 2) n++
  if (f.equipment.length) n++
  if (f.suppliers.length) n++
  if (f.carriers.length !== d.carriers.length || f.stock !== 'any' || f.stockBelow) n++
  if (f.indiv || f.marginBelow || f.scheduled) n++
  return n
}

export const UNIT_LABEL: Record<Unit, string> = { sheet: 'аркуш', m2: 'м²', mp: 'м.п.', pcs: 'шт', op: 'операція' }
