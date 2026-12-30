/** «Модулі» and «Налаштування» on the real server: the same descriptions on both sides, the samples follow the server. */
import { readFileSync } from 'node:fs'

import { getResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SystemModule } from '@/features/modules/contract'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.stubGlobal('location', { origin: 'http://localhost' })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const { moduleBridge, CHAT_MODULES, MONEY_MODULES, SERVER_MODULES, settingsBridge } = await import('../bridge')
const { SERVICE_MODULES, PROGRAM_TEXT } = await import('../data/serviceModules')
const { seedSettings } = await import('../data/designs')
const { seedModules } = await import('../data/modules')
const { seedAiSettings } = await import('../data/chatAi')
const { seedOffice } = await import('../data/office')
const { keyedOn, settingsStore } = await import('../settingsStore')
const { officeStore } = await import('../officeStore')
const { allModules } = await import('../moduleStore')
const { userByRole } = await import('../db')
const { makeToken } = await import('../handlers/utils')

const all = [...moduleBridge, ...settingsBridge, ...handlers]
const ask = async (method: string, path: string, body?: unknown) => {
  const r = await getResponse(all, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(userByRole('admin').id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, passed: r!.headers.get('x-msw-intention') === 'passthrough', body: await r!.json().catch(() => null) }
}
/** answers of the real server by address */
function server(answers: Record<string, unknown>) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (r: Request) => {
    const path = new URL(r.url).pathname.replace('/api/v1', '')
    asked.push(`${r.method} ${path}`)
    return Response.json(answers[path] ?? {})
  })
  return asked
}
afterEach(() => {
  settingsStore.reset()
  officeStore.reset()
})

it('order-service describes its modules, programs, texts and limits in the same way', () => {
  const same = JSON.parse(readFileSync('../order-service/src/panel_default.json', 'utf8')) as Record<string, unknown>
  const ai = seedAiSettings()
  const office = seedOffice()
  expect(same).toEqual({
    services: SERVICE_MODULES.filter((m) => [...SERVER_MODULES, ...MONEY_MODULES, ...CHAT_MODULES, 'np'].includes(m.id)),
    programText: PROGRAM_TEXT,
    programs: seedModules().filter((p) => p.builtin).map(({ id, name, version, place, params, source }) => ({ id, name, version, place, params, source })),
    // clients get no answers of the AI until the admin switches them on
    ai: { ...ai, auto: { ...ai.auto, on: false } },
    messages: office.messages,
    discounts: office.discounts,
    designs: seedSettings(),
  })
})

describe('modules', () => {
  it('the server answers for its modules, the samples for the rest', async () => {
    const real = allModules().filter((m) => SERVER_MODULES.includes(m.id) || m.type === 'file').map((m) => (m.id === 'sms' ? { ...m, state: 'works' } : m)) as SystemModule[]
    // «Нова Пошта» of the server waits for VITE_REAL_API=delivery
    const np = { ...allModules().find((m) => m.id === 'np')!, enabled: false }
    const asked = server({ '/modules': [np, ...real.filter((m) => m.id !== 'halftone')] })
    const list = (await ask('GET', '/modules')).body as SystemModule[]
    expect(list.find((m) => m.id === 'sms')?.state).toBe('works')
    expect(list.some((m) => m.id === 'kasa')).toBe(true)
    expect(list.filter((m) => m.id === 'np').map((m) => m.enabled)).toEqual([true])
    expect(list.some((m) => m.id === 'halftone')).toBe(false)
    expect(settingsStore.get().modules.some((m) => m.id === 'halftone')).toBe(false)
    expect((await ask('PUT', '/modules/liqpay', { enabled: false })).status).toBe(200)
    expect(asked).toEqual(['GET /modules'])
    await ask('PUT', '/modules/sms/key', { key: 'x' })
    await ask('DELETE', '/modules/programs/abc')
    expect(asked).toContain('PUT /modules/sms/key')
    expect(asked).toContain('DELETE /modules/programs/abc')
  })
  it('the samples follow the switches of the server', async () => {
    expect(keyedOn('sms')).toBe(false)
    server({ '/modules/active': ['sms', 'np', 'halftone'] })
    const on = (await ask('GET', '/modules/active')).body as string[]
    expect(on.filter((x) => ['sms', 'np', 'halftone'].includes(x)).sort()).toEqual(['halftone', 'np', 'sms'])
    expect(on).toContain('liqpay')
    expect(on.filter((x) => x.startsWith('ai'))).toEqual([])
    expect(keyedOn('sms')).toBe(true)
  })
})

it('the samples follow the real limit of a discount', async () => {
  server({ '/discount-settings': { managerItemPct: 7, managerOrderPct: 5 } })
  await ask('GET', '/discount-settings')
  expect(officeStore.get().discounts).toEqual({ managerItemPct: 7, managerOrderPct: 5 })
})
