import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/**
 * Prototype-only switches shown in Profile → «Демо».
 * Stored in localStorage under DEMO_STORAGE_KEY so the MSW handlers can read
 * the "simulate server error" flag without importing app code.
 */
export const DEMO_STORAGE_KEY = 'xprnt-demo'

interface DemoState {
  failServer: boolean
  setFailServer: (v: boolean) => void
}

export const useDemoStore = create<DemoState>()(
  persist(
    (set) => ({
      failServer: false,
      setFailServer: (failServer) => set({ failServer }),
    }),
    { name: DEMO_STORAGE_KEY },
  ),
)
