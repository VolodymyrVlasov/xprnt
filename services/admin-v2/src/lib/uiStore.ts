import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark'

interface UiState {
  theme: Theme
  sidebarCollapsed: boolean
  helpOpen: boolean
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  toggleSidebar: () => void
  setHelpOpen: (open: boolean) => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      sidebarCollapsed: false,
      helpOpen: false,
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      toggleSidebar: () => set({ sidebarCollapsed: !get().sidebarCollapsed }),
      setHelpOpen: (helpOpen) => set({ helpOpen }),
    }),
    {
      name: 'xprnt-ui',
      partialize: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed }),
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
