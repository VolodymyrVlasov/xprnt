import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark'

interface UiState {
  theme: Theme
  sidebarCollapsed: boolean
  helpOpen: boolean
  /** header title set by a page (e.g. «Конструктор · Наліпки круглі»); null = from the route */
  pageTitle: string | null
  /** «Закрити» of the header, when the page does it itself; null = by the route */
  closeHandler: (() => void) | null
  setCloseHandler: (f: (() => void) | null) => void
  /** user id → the version whose «Про програму» this user has opened */
  seenVersion: Record<string, string>
  /** user id → «Навчання» is taken off the top bar (switch of «Профіль») */
  trainingHidden: Record<string, boolean>
  setTrainingHidden: (userId: string, hidden: boolean) => void
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  toggleSidebar: () => void
  setHelpOpen: (open: boolean) => void
  setPageTitle: (t: string | null) => void
  setSeenVersion: (userId: string, version: string) => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      sidebarCollapsed: false,
      helpOpen: false,
      pageTitle: null,
      closeHandler: null,
      setCloseHandler: (closeHandler) => set({ closeHandler }),
      seenVersion: {},
      trainingHidden: {},
      setTrainingHidden: (userId, hidden) => set((s) => ({ trainingHidden: { ...s.trainingHidden, [userId]: hidden } })),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setHelpOpen: (helpOpen) => set({ helpOpen }),
      setPageTitle: (pageTitle) => set({ pageTitle }),
      setSeenVersion: (userId, version) => set((s) => ({ seenVersion: { ...s.seenVersion, [userId]: version } })),
    }),
    {
      name: 'xprnt-ui',
      partialize: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed, seenVersion: s.seenVersion, trainingHidden: s.trainingHidden }),
    },
  ),
)

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

/** Apply the persisted theme before first paint and keep <html class="dark"> in sync. */
export function initTheme() {
  applyTheme(useUiStore.getState().theme)
  useUiStore.subscribe((s) => applyTheme(s.theme))
}
