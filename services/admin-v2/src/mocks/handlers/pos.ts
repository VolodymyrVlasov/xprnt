import { http, HttpResponse } from 'msw'

import type { PosOrder, PosTab } from '@/features/pos/types'
import { now } from '@/lib/clock'

import { scopeOf } from '../branchScope'
import { db } from '../db'
import { find as findMerged } from '../mergedStore'
import { moneyOf } from '../moneyStore'
import { phoneOf, posOrders } from '../posStore'
import { orderItemsOf } from './orderDoc'
import { API, cursorPage, error, handle } from './utils'

// «Каса» → «Оплата» (docs/admin-design/specs/38-pos.md). Reads only: payments, receipts and shifts are written through handlers/money.ts.

const staff = (f: Parameters<typeof handle>[0]) => handle((c) => (c.user.role.role === 'admin' || c.user.role.role === 'manager' ? f(c) : error(403, 'Немає доступу до каси')))

export const posHandlers = [
  http.get(
    `${API}/pos/orders`,
    staff((ctx) => HttpResponse.json(cursorPage(ctx.url, posOrders(db, { branches: scopeOf(ctx), tab: (ctx.url.searchParams.get('tab') ?? 'pay') as PosTab, q: ctx.url.searchParams.get('q') ?? '' }, now())))),
  ),
  http.get(
    `${API}/pos/orders/:ref`,
    staff(({ params }) => {
      const ref = decodeURIComponent(String(params.ref))
      const o = db.orders.find((x) => x.number === ref || x.id === ref)
      if (!o) return error(404, 'Замовлення не знайдено')
      const view: PosOrder = {
        money: moneyOf(db, o),
        status: o.status,
        phone: phoneOf(db, o),
        mergedNumber: o.super_order_id && findMerged(db, o.super_order_id) ? o.super_order_id : null,
        items: orderItemsOf(o.id).map(({ id, name, unit, qty, price, discount }) => ({ id, name, unit, qty, price, discount })),
      }
      return HttpResponse.json(view)
    }),
  ),
]
