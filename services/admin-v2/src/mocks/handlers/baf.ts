import { delay, http, HttpResponse } from 'msw'

import type { ImportBody, ImportCounts, ImportInfo, ImportResult } from '@/features/baf/types'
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

export const bafHandlers = [
  http.get(`${B}/index`, handle(({ user }) => denied(user) ?? HttpResponse.json(indexOf(db, nom)))),

  http.post(
    `${B}/preview`,
    handle(async ({ request, user }) => denied(user) ?? HttpResponse.json(plain(full(importBaf(structuredClone(db), structuredClone(nom), (await request.json()) as ImportBody, now())), null))),
  ),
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

  http.post(
    `${B}/import`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as ImportBody
      await delay(600)
      const counts = full(importBaf(db, nom, body, now()))
      saveDb()
      const id = crypto.randomUUID()
      for (const x of imports) x.canUndo = false
      imports.unshift({ ...counts, id, at: now().toISOString(), author: `${user.name} ${user.lastname ?? ''}`.trim(), files: body.files, undoneAt: null, undoneBy: null, canUndo: true })
      return HttpResponse.json(plain(counts, id))
    }),
  ),

  /** ?open=1 — unfinished ones nobody has turned into an order yet */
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
