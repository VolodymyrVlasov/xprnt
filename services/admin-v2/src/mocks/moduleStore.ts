/**
 * State, check and switches of the modules: one list over the places where their settings are stored. Stands in for the
 * registry of modules on the server (features/modules/contract.ts).
 */
import type { Ability, CheckResult, ModuleImpact, ServiceModuleId, SystemModule } from '@/features/modules/contract'
import type { ServiceId } from '@/features/money/types'
import { now } from '@/lib/clock'
import { plural } from '@/lib/format'
import { stageIndex } from '@/lib/status'

import { waitingOf } from './chatModel'
import { chatStore } from './chatStore'
import { PROGRAM_TEXT, SERVICE_MODULES, type ServiceModule } from './data/serviceModules'
import { db } from './db'
import { linksOf } from './moneyStore'
import { settingsStore, switchedOff } from './settingsStore'

const SEEDED_CHECK = '2026-12-28T07:14:00.000Z'
const channelOf = (id: string) => chatStore.get().settings.channels.find((c) => c.channel === id)
const service: Partial<Record<ServiceModuleId, ServiceId>> = { kasa: 'prro', liqpay: 'liqpay', monopay: 'monopay', privat: 'privat', mono: 'mono' }

function connected(m: ServiceModule): boolean {
  const { keys } = settingsStore.get().services
  const s = service[m.id]
  if (s) return linksOf(db, s).length > 0
  switch (m.id) {
    case 'np':
      return Object.keys(db.delivery.connections).length > 0
    case 'sms':
    case 'google':
      return Boolean(keys[m.id].keyEnd)
    case 'edo':
      return Object.keys(keys.edo).length > 0
    case 'ai': {
      const { model, server } = chatStore.get().settings.ai
      return Boolean(model === 'local' ? server.trim() : keys.ai.keyEnd)
    }
    case 'terminal':
    case 'baf':
      return true
    default:
      return Boolean(channelOf(m.id)?.connected)
  }
}
const problem = (m: ServiceModule) => {
  const s = service[m.id]
  return s && linksOf(db, s).find((c) => c.state === 'error')
}
const enabled = (m: ServiceModule) => (channelOf(m.id) ? channelOf(m.id)!.enabled : !switchedOff(m.id))
const find = (id: ServiceModuleId) => SERVICE_MODULES.find((m) => m.id === id)!

export const isOn = (id: ServiceModuleId) => enabled(find(id)) && connected(find(id))

function view(m: ServiceModule): SystemModule {
  const { hides: _h, keeps: _k, waiting: _w, ...rest } = m
  const has = connected(m)
  const on = has && enabled(m)
  const checkedAt = has ? (channelOf(m.id)?.checkedAt ?? settingsStore.get().services.checkedAt[m.id] ?? SEEDED_CHECK) : null
  return { ...rest, enabled: on, checkedAt, state: !has ? 'none' : !on ? 'off' : problem(m) ? 'silent' : 'works' }
}

export const allModules = (): SystemModule[] => [
  ...SERVICE_MODULES.map(view),
  ...settingsStore.get().modules.map((p): SystemModule => ({ id: p.id, type: 'file', name: p.name, enabled: p.enabled, checkedAt: p.checkedAt, state: p.source ? p.status : 'none', places: PROGRAM_TEXT[p.place].places, program: p })),
]

export const activeModules = (): Ability[] => [...SERVICE_MODULES.map((m) => m.id).filter(isOn), ...(isOn('ai') ? (['invoices', 'help'] as const).filter((f) => chatStore.get().settings.ai.features[f]).map((f) => `ai.${f}` as const) : [])]

/** open cases that will stop with the module */
function waitingFor(m: ServiceModule): number {
  const live = db.orders.filter((o) => stageIndex(o.status) >= 0 && !['calculation', 'remind', 'canceled', 'returned', 'successful'].includes(o.status))
  if (m.type === 'payment') return live.filter((o) => o.payment_method === m.method && o.payment_status === 'pending' && Number(o.total_price) > 0).length
  if (m.type === 'fiscal') return db.money.receipts.filter((r) => r.state === 'error').length
  if (m.type === 'delivery') return live.filter((o) => o.delivery.type === 'np' && !o.delivery.ttn).length
  if (m.type === 'channel') return chatStore.get().chats.filter((c) => waitingOf(c).at(-1)?.channel === m.channel).length
  return 0
}
export function impactOf(id: string): ModuleImpact | null {
  const p = settingsStore.get().modules.find((x) => x.id === id)
  if (p) return { ...PROGRAM_TEXT[p.place], waiting: null, blocked: null }
  const m = SERVICE_MODULES.find((x) => x.id === id)
  if (!m) return null
  const count = waitingFor(m)
  return {
    hides: m.hides,
    keeps: m.keeps,
    waiting: count && m.waiting ? { count, text: plural(count, m.waiting) } : null,
    blocked: m.type === 'fiscal' && db.money.shifts.some((s) => !s.closed) ? 'Спершу закрийте зміну' : null,
  }
}

const saveServices = (p: Partial<ReturnType<typeof settingsStore.get>['services']>) => settingsStore.set({ services: { ...settingsStore.get().services, ...p } })

/** null — done; otherwise why not */
export function switchService(id: ServiceModuleId, on: boolean): string | null {
  const m = find(id)
  if (on && !connected(m)) return 'Спершу підключіть модуль'
  if (!on) {
    const blocked = impactOf(id)?.blocked
    if (blocked) return blocked
  }
  const ch = channelOf(id)
  if (ch) {
    ch.enabled = on
    chatStore.save()
  } else {
    const { off } = settingsStore.get().services
    saveServices({ off: on ? off.filter((x) => x !== id) : [...new Set([...off, id])] })
  }
  return null
}

/** MOCK: a connection answers what it has answered before */
export function checkService(id: ServiceModuleId): CheckResult {
  const m = find(id)
  if (!connected(m)) return { ok: false, text: 'Модуль не підключено' }
  const at = now().toISOString()
  const ch = channelOf(id)
  if (ch) {
    ch.checkedAt = at
    chatStore.save()
  } else saveServices({ checkedAt: { ...settingsStore.get().services.checkedAt, [id]: at } })
  const bad = problem(m)
  return bad ? { ok: false, text: bad.error?.text ?? 'Сервіс не відповідає' } : { ok: true, text: 'Звʼязок є' }
}

/** «Не відповідає»: what the bell of the admin says */
export const silentModules = () => allModules().filter((m) => m.state === 'silent')
