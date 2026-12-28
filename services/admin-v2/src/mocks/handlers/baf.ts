import { delay, http, HttpResponse } from 'msw'

import type { ImportBody } from '@/features/baf/types'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import { bafView, importBaf, indexOf } from '../bafStore'
import { SUPPLIERS } from '../data/nomenclature'
import { db, saveDb } from '../db'
import { nomState } from '../nomenclatureStore'
import { API, error, handle } from './utils'

// Import from BAF (docs/admin-design/specs/39-baf-import.md). Mock contract, to be confirmed with the backend.
const B = `${API}/baf`
const nom = { state: nomState, suppliers: SUPPLIERS }

const denied = (user: User) => (user.role.role === 'admin' ? null : error(403, 'Імпорт доступний лише адміністратору'))
const seller = (user: User) => (['admin', 'manager'].includes(user.role.role) ? null : error(403, 'Замовлення з BAF бачать менеджер і адміністратор'))

export const bafHandlers = [
  http.get(`${B}/index`, handle(({ user }) => denied(user) ?? HttpResponse.json(indexOf(db, nom)))),

  http.post(
    `${B}/import`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as ImportBody
      await delay(600)
      const result = importBaf(db, nom, body, now())
      saveDb()
      return HttpResponse.json(result)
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
