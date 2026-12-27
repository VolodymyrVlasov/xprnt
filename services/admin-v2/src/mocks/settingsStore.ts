/** Settings of the design editor and the modules: apart from the database, uploaded fonts are large. */
import type { SystemModule } from '@/features/modules/types'

import { seedSettings, type StoredSettings } from './data/designs'
import { seedModules } from './data/modules'

const KEY = 'xprnt-mock-settings'
const VERSION = 1
interface Stored {
  version: number
  settings: StoredSettings
  modules: SystemModule[]
}
const seed = (): Stored => ({ version: VERSION, settings: seedSettings(), modules: seedModules() })
function load(): Stored {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null
    if (was?.version === VERSION) return was
  } catch {
    // corrupted storage: start again
  }
  return seed()
}
let now = load()
export const settingsStore = {
  get: () => now,
  set(p: Partial<Pick<Stored, 'settings' | 'modules'>>) {
    now = { ...now, ...p }
    try {
      localStorage.setItem(KEY, JSON.stringify(now))
    } catch {
      console.warn('Mock settings are not saved: the storage is full')
    }
  },
  reset() {
    now = seed()
    localStorage.removeItem(KEY)
  },
}
