/** Settings of printing, messages, discounts, rates, dictionaries and the sign-ins: apart from the orders database. */
import type { Dictionaries, DiscountSettings, ExchangeRates, MessageSettings, PrintSettings } from '@/features/settings/types'
import type { UserSession } from '@/features/profile/types'

import { FX, SUPPLIERS } from './data/nomenclature'
import { seedOffice } from './data/office'

const KEY = 'xprnt-mock-office'
const VERSION = 3
export interface Office {
  version: number
  /** by branch id */
  print: Record<string, PrintSettings>
  messages: MessageSettings
  discounts: DiscountSettings
  rates: Omit<ExchangeRates, 'nbu'>
  /** suppliers live in SUPPLIERS: the nomenclature reads them from there */
  reasons: Record<Exclude<keyof Dictionaries, 'suppliers'>, Array<{ id: string; name: string }>>
  suppliers: Array<{ id: string; name: string }>
  /** by user id */
  sessions: Record<string, UserSession[]>
  passwordAt: Record<string, string>
}
const seed = (): Office => ({ version: VERSION, ...seedOffice() })
function load(): Office {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Office | null
    if (was?.version === VERSION) return was
    // 29.12: «Готове» goes by itself; everything else entered by hand stays
    if (was?.version === 2) return { ...was, version: VERSION, messages: { ...was.messages, templates: was.messages.templates.map((t) => (t.mode === 'manual' && t.event.startsWith('ready') ? { ...t, mode: 'auto' as const } : t)) } }
  } catch {
    // corrupted storage: start again
  }
  return seed()
}
let office = load()
/** prices are counted from FX, positions show the names of SUPPLIERS */
function spread() {
  Object.assign(FX, office.rates.rates)
  SUPPLIERS.splice(0, SUPPLIERS.length, ...office.suppliers)
}
spread()
export const officeStore = {
  get: () => office,
  set(p: Partial<Office>) {
    office = { ...office, ...p }
    spread()
    try {
      localStorage.setItem(KEY, JSON.stringify(office))
    } catch {
      console.warn('Mock settings are not saved: the storage is full')
    }
  },
  reset() {
    office = seed()
    spread()
    localStorage.removeItem(KEY)
  },
}
