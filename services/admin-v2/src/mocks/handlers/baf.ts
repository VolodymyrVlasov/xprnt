import { http, HttpResponse } from 'msw'

import type { BafJob, ImportBody, ImportCounts, ImportInfo, ImportResult } from '@/features/baf/types'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import { bafView, importBaf, indexOf } from '../bafStore'
import { SUPPLIERS } from '../data/nomenclature'
import { db, saveDb } from '../db'
import { nomState } from '../nomenclatureStore'
import { API, error, handle } from './utils'

// Import from BAF (docs/admin-design/specs/39-baf-import.md). The preview and the journal of imports are simple here:
// the rules of changes and of cancelling are of the server.
const B = `${API}/baf`
const nom = { state: nomState, suppliers: SUPPLIERS }
const imports: ImportInfo[] = []
const full = (made: ReturnType<typeof importBaf>) => Object.fromEntries(Object.entries(made).map(([k, c]) => [k, { ...c, same: 0, skipped: 0 }])) as ImportCounts
const plain = (counts: ImportCounts, id: string | null): ImportResult => ({ ...counts, id, totals: {}, notes: [], branch: null })

const denied = (user: User) => (user.role.role === 'admin' ? null : error(403, 'Імпорт доступний лише адміністратору'))
const seller = (user: User) => (['admin', 'manager'].includes(user.role.role) ? null : error(403, 'Замовлення з BAF бачать менеджер і адміністратор'))

function write(body: ImportBody, user: User): ImportResult {
  const counts = full(importBaf(db, nom, body, now()))
  saveDb()
  const id = crypto.randomUUID()
  for (const x of imports) x.canUndo = false
  imports.unshift({ ...counts, id, at: now().toISOString(), author: `${user.name} ${user.lastname ?? ''}`.trim(), files: body.files, undoneAt: null, undoneBy: null, canUndo: true })
  return plain(counts, id)
}
const preview = (body: ImportBody) => plain(full(importBaf(structuredClone(db), structuredClone(nom), body, now())), null)

/** the work of the prototype is instant: a job only looks as if it goes on for a while */
const JOB_MS = 1500
let job: { view: BafJob; at: number } | null = null
function seen(): BafJob | null {
  if (!job) return null
  const part = Math.min(1, (Date.now() - job.at) / JOB_MS)
  const { view } = job
  return part < 1 ? { ...view, state: 'running', done: Math.floor(view.total * part), result: null } : { ...view, state: 'done', done: view.total }
}

export const bafHandlers = [
  http.post(
    `${B}/jobs`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const b = (await request.json()) as { write: boolean; body: ImportBody }
      const total = b.body.clients.length + b.body.suppliers.length + b.body.items.length + b.body.orders.length
      const result = b.write ? write(b.body, user) : preview(b.body)
      job = { at: Date.now(), view: { id: crypto.randomUUID(), write: b.write, files: b.body.files, state: 'running', done: 0, total, result, error: null } }
      return HttpResponse.json(seen(), { status: 202 })
    }),
  ),
  http.get(`${B}/jobs/current`, handle(({ user }) => denied(user) ?? HttpResponse.json(seen()))),
  http.get(`${B}/jobs/:id`, handle(({ params, user }) => denied(user) ?? (job?.view.id === params.id ? HttpResponse.json(seen()) : error(404, 'Завдання не знайдено')))),
  http.delete(
    `${B}/jobs/:id`,
    handle(({ params, user }) => {
      const no = denied(user)
      if (no) return no
      if (job?.view.id === params.id) job = null
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  http.get(`${B}/index`, handle(({ user }) => denied(user) ?? HttpResponse.json(indexOf(db, nom)))),

  http.get(`${B}/imports`, handle(({ user }) => denied(user) ?? HttpResponse.json(imports))),
  /** the sample data is not restored, the import is only marked */
  http.post(
    `${B}/imports/:id/undo`,
    handle(({ params, user }) => {
      const no = denied(user)
      if (no) return no
      const found = imports.find((x) => x.id === params.id)
      if (!found) return error(404, 'Імпорт не знайдено')
      Object.assign(found, { undoneAt: now().toISOString(), undoneBy: `${user.name} ${user.lastname ?? ''}`.trim(), canUndo: false })
      return HttpResponse.json(imports)
    }),
  ),

  http.get(
    `${B}/orders`,
    handle(({ url, user }) => {
      const no = seller(user)
      if (no) return no
      const all = db.bafOrders.map((o) => bafView(db, o)).filter((o) => url.searchParams.get('open') !== '1' || (o.open && !o.orderId))
      return HttpResponse.json(all.sort((a, b) => b.date.localeCompare(a.date)))
    }),
  ),
  http.get(
    `${B}/orders/:id`,
    handle(({ params, user }) => {
      const no = seller(user)
      if (no) return no
      const o = db.bafOrders.find((x) => x.id === params.id)
      return o ? HttpResponse.json(bafView(db, o)) : error(404, 'Замовлення BAF не знайдено')
    }),
  ),
]
