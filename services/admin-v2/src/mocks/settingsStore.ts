/** Settings of the design editor and the modules: apart from the database, uploaded fonts are large. */
import type { ModuleKeys, ServiceModuleId } from '@/features/modules/contract'
import type { FileProgram } from '@/features/modules/types'

import { seedSettings, type StoredSettings } from './data/designs'
import { seedModules } from './data/modules'

const KEY = 'xprnt-mock-settings'
const VERSION = 1
/** switches of the services and their keys (ends only); the programs for files keep theirs in `modules` */
export interface Services {
  off: ServiceModuleId[]
  checkedAt: Partial<Record<ServiceModuleId, string>>
  keys: ModuleKeys
}
interface Stored {
  version: number
  settings: StoredSettings
  modules: FileProgram[]
  services: Services
}
// the end of the AI key is invented
const seedServices = (): Services => ({ off: [], checkedAt: {}, keys: { sms: { sender: '', keyEnd: '' }, google: { clientId: '', keyEnd: '' }, ai: { keyEnd: '9f2c' }, edo: {} } })
const seed = (): Stored => ({ version: VERSION, settings: seedSettings(), modules: seedModules(), services: seedServices() })
function load(): Stored {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null
    if (was?.version === VERSION) return { ...seed(), ...was }
  } catch {
    // corrupted storage: start again
  }
  return seed()
}
let now = load()
/** switches of the modules the real server has (mocks/bridge.ts); null — all of them are samples */
let server: { owned: string[]; on: string[] } | null = null
export const settingsStore = {
  get: () => now,
  set(p: Partial<Pick<Stored, 'settings' | 'modules' | 'services'>>) {
    now = { ...now, ...p }
    try {
      localStorage.setItem(KEY, JSON.stringify(now))
    } catch {
      console.warn('Mock settings are not saved: the storage is full')
    }
  },
  fromServer(owned: string[], on: string[]) {
    server = { owned, on }
  },
  reset() {
    server = null
    now = seed()
    localStorage.removeItem(KEY)
  },
}
export const switchedOff = (id: ServiceModuleId) => (server?.owned.includes(id) ? !server.on.includes(id) : now.services.off.includes(id))
/** a module with a key of its own: switched on and the key is there */
export const keyedOn = (id: 'sms' | 'google' | 'edo') => {
  if (server?.owned.includes(id)) return server.on.includes(id)
  const { keys } = now.services
  return !switchedOff(id) && (id === 'edo' ? Object.keys(keys.edo).length > 0 : Boolean(keys[id].keyEnd))
}
