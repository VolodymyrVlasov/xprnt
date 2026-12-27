import { http, HttpResponse } from 'msw'

import type { ModuleInput, ModuleManifest, ModuleValues, SystemModule } from '@/features/modules/types'

import { PROGRAMS } from '../data/modules'
import { settingsStore } from '../settingsStore'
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
const save = (modules: SystemModule[]) => settingsStore.set({ modules })
const now = () => new Date().toISOString()
const admin = (resolver: Parameters<typeof handle>[0]) => handle((ctx) => (ctx.user.role.role === 'admin' ? resolver(ctx) : error(403, 'Недостатньо прав')))

export const moduleHandlers = [
  http.get(`${API}/modules`, admin(() => HttpResponse.json(all()))),

  http.post(
    `${API}/modules/check`,
    admin(async ({ request }) => {
      const m = askProgram((await request.json()) as ModuleInput)
      return typeof m === 'string' ? error(422, m) : HttpResponse.json(m)
    }),
  ),

  http.post(
    `${API}/modules`,
    admin(async ({ request }) => {
      const input = (await request.json()) as ModuleInput
      const found = askProgram(input)
      if (typeof found === 'string') return error(422, found)
      const source = input.url.replace(/\/+$/, '')
      if (all().some((m) => m.source === source)) return error(409, 'Цю програму вже підключено')
      // a place without a program is taken by the first one
      const empty = all().find((m) => m.place === found.place && !m.source)
      const enabled = found.place === 'image' || !all().some((m) => m.place === found.place && m.enabled)
      const next: SystemModule = { ...found, id: empty?.id ?? crypto.randomUUID(), builtin: false, source, enabled, status: enabled ? 'works' : 'off', values: Object.fromEntries(found.params.map((p) => [p.key, p.default])), hasKey: Boolean(input.key), checkedAt: now() }
      save(empty ? all().map((m) => (m === empty ? next : m)) : [...all(), next])
      return HttpResponse.json(next, { status: 201 })
    }),
  ),

  http.put(
    `${API}/modules/:id`,
    admin(async ({ params, request }) => {
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      const p = (await request.json()) as { enabled?: boolean; values?: ModuleValues }
      if (p.enabled && !was.source) return error(409, 'Спершу підключіть програму')
      const enabled = p.enabled ?? was.enabled
      const next: SystemModule = { ...was, enabled, status: enabled ? 'works' : 'off', values: { ...was.values, ...p.values } }
      // files are checked and laid out by one program; several effects of an image live together
      save(all().map((m) => (m.id === was.id ? next : enabled && m.place === was.place && m.place !== 'image' ? { ...m, enabled: false, status: 'off' } : m)))
      return HttpResponse.json(next)
    }),
  ),

  http.post(
    `${API}/modules/:id/check`,
    admin(({ params }) => {
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      const answers = was.builtin || typeof askProgram({ url: was.source, key: '' }) !== 'string'
      const next: SystemModule = { ...was, status: answers ? (was.enabled ? 'works' : 'off') : 'silent', checkedAt: now() }
      save(all().map((m) => (m.id === was.id ? next : m)))
      return HttpResponse.json(next)
    }),
  ),

  http.delete(
    `${API}/modules/:id`,
    admin(({ params }) => {
      const was = all().find((m) => m.id === params.id)
      if (!was) return error(404, 'Модуль не знайдено')
      if (was.builtin) return error(409, 'Вбудований модуль можна лише вимкнути')
      save(all().filter((m) => m !== was))
      return new HttpResponse(null, { status: 204 })
    }),
  ),
]
