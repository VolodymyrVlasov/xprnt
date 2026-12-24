import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import type { ProductFilters } from './api'

/** Default: no filters (there is no archive: Чернетка / Увімкнено / Вимкнено). */
export const defaultProductFilters = (): ProductFilters => ({ templates: [], categories: [], statuses: [], calculator: 'all', from: null, to: null })

interface State {
  filters: ProductFilters
  set: (p: Partial<ProductFilters>) => void
  reset: () => void
}

export const useProductFilters = create<State>()(
  persist(
    (set) => ({
      filters: defaultProductFilters(),
      set: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
      reset: () => set({ filters: defaultProductFilters() }),
    }),
    { name: 'xprnt-constructor-filters-v2', storage: createJSONStorage(() => sessionStorage) },
  ),
)
