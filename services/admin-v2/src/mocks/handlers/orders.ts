import { http, HttpResponse } from 'msw'

import { ATTENTION, READY_ORDERS } from '../data/artboard'
import { db } from '../db'
import { API, error, handle } from './utils'

/**
 * Minimal order endpoints for the dashboard widgets.
 * The full journal (filters, paging, groups) comes with prompt 2.
 */
export const orderHandlers = [
  // «Потребують уваги»: overdue in paid/execution/printing + preflight errors + unpaid
  http.get(`${API}/dashboard/attention`, handle(() => HttpResponse.json({ total: ATTENTION.length, items: ATTENTION }))),

  // «Готові до видачі» (Orders widget)
  http.get(
    `${API}/orders/ready-for-pickup`,
    handle(({ user }) =>
      user.role.role === 'prepress' || user.role.role === 'postpress'
        ? error(403, 'Недоступно для ролі')
        : HttpResponse.json({ total: READY_ORDERS.length, items: READY_ORDERS }),
    ),
  ),

  http.get(
    `${API}/orders/`,
    handle(({ url }) => {
      const limit = Number(url.searchParams.get('limit') ?? 50)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      return HttpResponse.json({ total: db.orders.length, items: db.orders.slice(offset, offset + limit) })
    }),
  ),
]
