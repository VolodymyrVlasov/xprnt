import { create } from 'zustand'

import type { Carrier, EquipmentStatus } from './types'

export type EquipTab = 'all' | EquipmentStatus
export type EquipSort = 'name_asc' | 'name_desc' | 'status_asc' | 'status_desc'

export interface EquipFilters {
  q: string
  states: EquipmentStatus[]
  carriers: Carrier[]
}

export const defaultEquipFilters = (): EquipFilters => ({ q: '', states: ['working', 'repair'], carriers: ['sheet', 'roll'] })

export function equipFilterCount(f: EquipFilters): number {
  return Number(f.q.trim().length >= 2) + Number(f.states.length !== 2) + Number(f.carriers.length !== 2)
}

/** Journal state for the session: folder (null = «Усе обладнання»), tab, sort and filters. */
interface EquipState {
  folderId: string | null
  tab: EquipTab
  sort: EquipSort
  filters: EquipFilters
  setFolder: (id: string | null) => void
  setTab: (t: EquipTab) => void
  setSort: (s: EquipSort) => void
  setFilters: (f: Partial<EquipFilters>) => void
  resetFilters: () => void
}

export const useEquipStore = create<EquipState>()((set) => ({
  folderId: null,
  tab: 'all',
  sort: 'name_asc',
  filters: defaultEquipFilters(),
  setFolder: (folderId) => set({ folderId }),
  setTab: (tab) => set({ tab }),
  setSort: (sort) => set({ sort }),
  setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f } })),
  resetFilters: () => set({ filters: defaultEquipFilters() }),
}))

/** drop target of «Усе обладнання» (clears the folder) */
export const ALL_DROP = 'folder:all'
