import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark'

interface UiState {
  theme: Theme
  sidebarCollapsed: boolean
  helpOpen: boolean
  /** header title set by a page (e.g. «Конструктор · Наліпки круглі»); null = from the route */
  pageTitle: string | null
  /** user id → the version whose «Про програму» this user has opened */
  seenVersion: Record<string, string>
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
      seenVersion: {},
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setHelpOpen: (helpOpen) => set({ helpOpen }),
      setPageTitle: (pageTitle) => set({ pageTitle }),
      setSeenVersion: (userId, version) => set((s) => ({ seenVersion: { ...s.seenVersion, [userId]: version } })),
    }),
    {
      name: 'xprnt-ui',
      partialize: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed, seenVersion: s.seenVersion }),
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
