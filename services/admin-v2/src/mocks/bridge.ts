/**
 * «Модулі» and «Налаштування» on the real server while the sections that use them are still samples. The server answers for
 * the modules it already has, the mocks for the rest; what the server says is repeated in the stores of the mocks, so the
 * sample orders and chats follow the real switches, limits and texts.
 */
import { bypass, http, HttpResponse, passthrough, type RequestHandler } from 'msw'

import type { AiSettings } from '@/features/chats/aiTypes'
import type { SystemModule } from '@/features/modules/contract'
import type { DiscountSettings, MessageSettings } from '@/features/settings/types'
import { REAL_CHATS, REAL_DELIVERY, REAL_LAYOUTS, REAL_MODULES, REAL_MONEY, REAL_ORDERS, REAL_SETTINGS } from '@/lib/env'

import { chatStore } from './chatStore'
import { SERVICE_MODULES } from './data/serviceModules'
import { navCounters } from './handlers/system'
import { API } from './handlers/utils'
import { activeModules, allModules } from './moduleStore'
import { officeStore } from './officeStore'
import { settingsStore } from './settingsStore'

export const MONEY_MODULES = ['kasa', 'liqpay', 'monopay', 'terminal', 'privat', 'mono']
/** come with «Чати»: while those are samples, a real channel must not look switched on by them */
export const CHAT_MODULES = ['telegram', 'whatsapp', 'viber', 'instagram', 'email']
/** service modules of order-service that the panel already uses: those of the money and «Нова Пошта» come with their screens */
export const SERVER_MODULES = ['sms', 'edo', 'ai', 'google', ...(REAL_MONEY ? MONEY_MODULES : []), ...(REAL_DELIVERY ? ['np'] : []), ...(REAL_CHATS ? CHAT_MODULES : [])]
/** words of /modules/… that are not an id of a module */
const WORDS = ['active', 'keys', 'programs', 'ai']

const ask = (request: Request) => fetch(bypass(request))
const owned = (id: string) => SERVER_MODULES.includes(id.split('.')[0])

/** the answer goes to the page as it is, `keep` repeats it in a store */
const mirrored = <T,>(keep: (body: T) => void) => async ({ request }: { request: Request }) => {
  const r = await ask(request)
  if (r.ok) keep((await r.clone().json()) as T)
  return r
}

export const joinModules = (real: SystemModule[], samples: SystemModule[]): SystemModule[] => [
  ...samples.filter((m) => m.type !== 'file').map((m) => (owned(m.id) && real.find((r) => r.id === m.id)) || m),
  ...real.filter((m) => m.type === 'file'),
]
const keepPrograms = (real: SystemModule[]) => settingsStore.set({ modules: real.flatMap((m) => (m.type === 'file' ? [m.program] : [])) })

export const moduleBridge: RequestHandler[] = [
  http.get(`${API}/modules/active`, async ({ request }) => {
    const r = await ask(request)
    if (!r.ok) return r
    // the server may already have a module whose section is still a sample here
    const real = ((await r.json()) as string[]).filter((id) => owned(id) || !SERVICE_MODULES.some((m) => m.id === id))
    settingsStore.fromServer(SERVER_MODULES, real)
    return HttpResponse.json([...real, ...activeModules().filter((id) => !owned(id))])
  }),
  http.get(`${API}/modules`, async ({ request }) => {
    const r = await ask(request)
    if (!r.ok) return r
    const real = (await r.json()) as SystemModule[]
    keepPrograms(real)
    return HttpResponse.json(joinModules(real, allModules()))
  }),
  ...(['get', 'put'] as const).map((m) => http[m](`${API}/modules/ai/settings`, mirrored<AiSettings>((ai) => {
    chatStore.get().settings.ai = ai
    chatStore.save()
  }))),
  http.all(`${API}/modules/:id*`, async ({ request, params }) => {
    const id = String(params.id)
    // a sample module: the next handler answers
    if (!WORDS.includes(id) && !owned(id) && allModules().some((m) => m.id === id && m.type !== 'file')) return undefined
    // a sample file is known to the samples only
    if (!REAL_LAYOUTS && new URL(request.url).pathname.endsWith('/run')) return undefined
    if (request.method === 'GET') return passthrough()
    const r = await ask(request)
    // the editor and the preflight of the samples read the programs from the store
    if (r.ok) {
      const list = await fetch(bypass(`${location.origin}${API}/modules`, { headers: { Authorization: request.headers.get('Authorization') ?? '' } }))
      if (list.ok) keepPrograms((await list.json()) as SystemModule[])
    }
    return r
  }),
]

export const settingsBridge: RequestHandler[] = [
  ...(['get', 'put'] as const).flatMap((m) => [
    http[m](`${API}/message-settings`, mirrored<MessageSettings>((messages) => officeStore.set({ messages }))),
    http[m](`${API}/discount-settings`, mirrored<DiscountSettings>((discounts) => officeStore.set({ discounts }))),
    http[m](`${API}/print-settings`, () => passthrough()),
  ]),
]

/** the numbers of the menu: new orders and unread chats are counted by the server, the rest are samples */
export const orderBridge: RequestHandler[] = [
  http.get(`${API}/nav/counters`, async ({ request }) => {
    const headers = { Authorization: request.headers.get('Authorization') ?? '', 'X-Branch-Id': request.headers.get('X-Branch-Id') ?? '' }
    const get = (path: string) => fetch(bypass(`${location.origin}${API}${path}`, { headers }))
    const [samples, fresh, unread, errors] = await Promise.all([navCounters({ request, params: {} }), get('/orders/?group=new&limit=1'), REAL_CHATS ? get('/chats/unread') : null, REAL_LAYOUTS ? get('/preflight/count') : null])
    if (!samples || !fresh.ok) return undefined
    const counters = (await samples.json()) as Record<string, number>
    if (unread) counters.chats = unread.ok ? Object.values((await unread.json()) as Record<string, number>).reduce((a, b) => a + b, 0) : 0
    // the server refuses those who have no «Префлайт»
    if (errors && 'preflight' in counters) counters.preflight = errors.ok ? ((await errors.json()) as { count: number }).count : 0
    return HttpResponse.json('orders' in counters ? { ...counters, orders: ((await fresh.json()) as { total: number }).total } : counters)
  }),
]

export const bridges = [...(REAL_ORDERS ? orderBridge : []), ...(REAL_MODULES ? moduleBridge : []), ...(REAL_SETTINGS ? settingsBridge : [])]
