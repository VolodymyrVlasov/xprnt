import { create } from 'zustand'

import type { Step } from './steps'

interface Tour {
  steps: Step[]
  at: number
  start: (steps: Step[]) => void
  go: (at: number) => void
  stop: () => void
}

/** the tour on the screen; not kept: a reload ends it */
export const useTour = create<Tour>()((set) => ({
  steps: [],
  at: 0,
  start: (steps) => set({ steps, at: 0 }),
  go: (at) => set({ at }),
  stop: () => set({ steps: [], at: 0 }),
}))
