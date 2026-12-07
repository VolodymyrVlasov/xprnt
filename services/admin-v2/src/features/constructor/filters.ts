import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import type { ProductFilters } from './api'

/** Default: everything except «Архів» (Cnst-List chip «Стан 3»). */
export const defaultProductFilters = (): ProductFilters => ({ templates: [], categories: [], statuses: ['draft', 'enabled', 'disabled'], calculator: 'all', from: null, to: null })

interface State {
  filters: ProductFilters
  offset: number
  set: (p: Partial<ProductFilters>) => void
  reset: () => void
  setOffset: (o: number) => void
}

export const useProductFilters = create<State>()(
  persist(
    (set) => ({
      filters: defaultProductFilters(),
      offset: 0,
      set: (p) => set((s) => ({ filters: { ...s.filters, ...p }, offset: 0 })),
      reset: () => set({ filters: defaultProductFilters(), offset: 0 }),
      setOffset: (offset) => set({ offset }),
    }),
    { name: 'xprnt-constructor-filters', storage: createJSONStorage(() => sessionStorage) },
  ),
)
