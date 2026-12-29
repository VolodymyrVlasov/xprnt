import { http, HttpResponse } from 'msw'

import type { AiSettings } from '@/features/chats/aiTypes'
import type { ModuleKeys, ServiceModuleId } from '@/features/modules/contract'
import type { ModuleInput, ModuleManifest, ModuleValues, FileProgram } from '@/features/modules/types'

import { chatStore } from '../chatStore'
import { PROGRAMS } from '../data/modules'
import { SERVICE_MODULES } from '../data/serviceModules'
import { activeModules, allModules, checkService, impactOf, switchService } from '../moduleStore'
import { settingsStore } from '../settingsStore'
import { aiError } from './chats'
import { shortNameOf } from './companies'
import { API, error, handle } from './utils'

/** the server asks the program for its description */
function askProgram({ url }: ModuleInput): ModuleManifest | string {
  let at: URL
  try {
    at = new URL(url)
  } catch {
    return 'Адреса має вигляд http://192.168.1.20:8090'
  }
  if (!/^https?:$/.test(at.protocol)) return 'Адреса має починатися з http:// або https://'
  return PROGRAMS[at.port] ?? 'Програма за цією адресою не відповідає'
}
const all = () => settingsStore.get().modules
const save = (modules: FileProgram[]) => settingsStore.set({ modules })
const now = () => new Date().toISOString()
const admin = (resolver: Parameters<typeof handle>[0]) => handle((ctx) => (ctx.user.role.role === 'admin' ? resolver(ctx) : error(403, 'Недостатньо прав')))

const KEYED = ['sms', 'google', 'ai', 'edo'] as const
type Keyed = (typeof KEYED)[number]
const keyed = (f: (id: Keyed, ctx: Parameters<Parameters<typeof handle>[0]>[0]) => Response | Promise<Response>) =>
  admin((ctx) => {
    const id = KEYED.find((k) => k === ctx.params.id)
    return id ? f(id, ctx) : error(404, 'Ключ цього модуля зберігається інакше')
  })
const saveKeys = (keys: ModuleKeys) => {
  settingsStore.set({ services: { ...settingsStore.get().services, keys } })
  return HttpResponse.json(keys)
}
const isService = (id: unknown): id is ServiceModuleId => SERVICE_MODULES.some((m) => m.id === id)

export const moduleHandlers = [
  http.get(`${API}/modules`, admin(() => HttpResponse.json(allModules()))),
  // no secrets, and the login page asks it too
  http.get(`${API}/modules/active`, handle(() => HttpResponse.json(activeModules()), { auth: false, failable: false })),
  http.get(`${API}/modules/keys`, admin(() => HttpResponse.json(settingsStore.get().services.keys))),
  http.get(`${API}/modules/ai/settings`, admin(() => HttpResponse.json(chatStore.get().settings.ai))),
  http.put(
    `${API}/modules/ai/settings`,
    admin(async ({ request }) => {
      const ai = (await request.json()) as AiSettings
      const wrong = aiError(ai)
      if (wrong) return error(422, wrong)
      chatStore.get().settings.ai = ai
      chatStore.save()
      return HttpResponse.json(ai)
    }),
  ),
  http.get(`${API}/modules/:id/impact`, admin(({ params }) => {
    const found = impactOf(String(params.id))
    return found ? HttpResponse.json(found) : error(404, 'Модуль не знайдено')
  })),

  http.put(
    `${API}/modules/:id/key`,
    keyed(async (id, { request }) => {
      const b = (await request.json()) as { key: string; name?: string; companyId?: string }
      const { keys } = settingsStore.get().services
      const key = b.key.trim()
      const was = id === 'edo' ? (keys.edo[b.companyId ?? ''] ?? '') : keys[id].keyEnd
      if (!key && !was) return error(422, 'Вкажіть ключ')
      if (key && key.length < 8) return error(422, 'Ключ закороткий')
      const keyEnd = key ? key.slice(-4) : was
      const name = b.name?.trim() ?? ''
      if (id === 'edo') return shortNameOf(b.companyId ?? '') ? saveKeys({ ...keys, edo: { ...keys.edo, [b.companyId!]: keyEnd } }) : error(404, 'Компанію не знайдено')
      if (id === 'sms') return /^[\w .-]{1,11}$/.test(name) ? saveKeys({ ...keys, sms: { sender: name, keyEnd } }) : error(422, 'Підпис: до 11 латинських літер або цифр')
      if (id === 'google') return name ? saveKeys({ ...keys, google: { clientId: name, keyEnd } }) : error(422, 'Вкажіть Client ID')
      return saveKeys({ ...keys, ai: { keyEnd } })
    }),
  ),
  http.delete(
    `${API}/modules/:id/key`,
    keyed((id, { url }) => {
      const { keys } = settingsStore.get().services
      if (id === 'edo') return saveKeys({ ...keys, edo: Object.fromEntries(Object.entries(keys.edo).filter(([c]) => c !== url.searchParams.get('companyId'))) })
      return saveKeys({ ...keys, [id]: { ...keys[id], keyEnd: '' } })
    }),
  ),

  http.post(
    `${API}/modules/programs/check`,
    admin(async ({ request }) => {
      const m = askProgram((await request.json()) as ModuleInput)
      return typeof m === 'string' ? error(422, m) : HttpResponse.json(m)
    }),
  ),

  http.post(
    `${API}/modules/programs`,
    admin(async ({ request }) => {
      const input = (await request.json()) as ModuleInput
      const found = askProgram(input)
      if (typeof found === 'string') return error(422, found)
      const source = input.url.replace(/\/+$/, '')
      if (all().some((m) => m.source === source)) return error(409, 'Цю програму вже підключено')
      // a place without a program is taken by the first one
      const empty = all().find((m) => m.place === found.place && !m.source)
      const enabled = found.place === 'image' || !all().some((m) => m.place === found.place && m.enabled)
      const next: FileProgram = { ...found, id: empty?.id ?? crypto.randomUUID(), builtin: false, source, enabled, status: enabled ? 'works' : 'off', values: Object.fromEntries(found.params.map((p) => [p.key, p.default])), hasKey: Boolean(input.key), checkedAt: now() }
      save(empty ? all().map((m) => (m === empty ? next : m)) : [...all(), next])
      return HttpResponse.json(next, { status: 201 })
    }),
  ),

  http.put(
    `${API}/modules/programs/:id`,
    admin(async ({ params, request }) => {
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      const next = { ...was, values: { ...was.values, ...((await request.json()) as { values: ModuleValues }).values } }
      save(all().map((m) => (m.id === was.id ? next : m)))
      return HttpResponse.json(next)
    }),
  ),

  http.put(
    `${API}/modules/:id`,
    admin(async ({ params, request }) => {
      const { enabled } = (await request.json()) as { enabled: boolean }
      const { id } = params
      if (isService(id)) {
        const no = switchService(id, enabled)
        return no ? error(409, no) : HttpResponse.json(allModules().find((m) => m.id === id))
      }
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      if (enabled && !was.source) return error(409, 'Спершу підключіть програму')
      const next: FileProgram = { ...was, enabled, status: enabled ? 'works' : 'off' }
      // files are checked and laid out by one program; several effects of an image live together
      save(all().map((m) => (m.id === was.id ? next : enabled && m.place === was.place && m.place !== 'image' ? { ...m, enabled: false, status: 'off' } : m)))
      return HttpResponse.json(allModules().find((m) => m.id === was.id))
    }),
  ),

  http.post(
    `${API}/modules/:id/check`,
    admin(({ params }) => {
      if (isService(params.id)) return HttpResponse.json(checkService(params.id))
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      const answers = was.builtin || typeof askProgram({ url: was.source, key: '' }) !== 'string'
      const next: FileProgram = { ...was, status: answers ? (was.enabled ? 'works' : 'off') : 'silent', checkedAt: now() }
      save(all().map((m) => (m.id === was.id ? next : m)))
      return HttpResponse.json(answers ? { ok: true, text: 'Звʼязок є' } : { ok: false, text: 'Програма не відповідає' })
    }),
  ),

  http.delete(
    `${API}/modules/programs/:id`,
    admin(({ params }) => {
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      if (was.builtin) return error(409, 'Вбудований модуль можна лише вимкнути')
      save(all().filter((m) => m !== was))
      return new HttpResponse(null, { status: 204 })
    }),
  ),
]
