import { delay, http, HttpResponse } from 'msw'

import { chargedWeight } from '@/features/shipments/model'
import type { NewNpConnection, ShipmentDefaults, ShipmentInput, ShipmentLabel } from '@/features/shipments/types'
import { now } from '@/lib/clock'
import { normalizePhone } from '@/lib/phone'
import type { Order } from '@/types'

import { db, saveDb } from '../db'
import type { Result } from '../mergedStore'
import * as store from '../shipmentStore'
import { shortNameOf } from './companies'
import { buildDoc, logDelivery } from './orderDoc'
import { API, error, handle } from './utils'

// ТТН of Nova Poshta and its settings (docs/admin-design/specs/36-shipments.md). Mock contract, ours until the backend has one.

type Ctx = Parameters<Parameters<typeof handle>[0]>[0]
type Resolver = (ctx: Ctx) => Response | Promise<Response>
const staff = (f: Resolver) => handle((c) => (c.user.role.role === 'admin' || c.user.role.role === 'manager' ? f(c) : error(403, 'Немає доступу до ТТН')))
const admin = (f: Resolver) => handle((c) => (c.user.role.role === 'admin' ? f(c) : error(403, 'Доступно лише адміністратору')))

const orderBy = (ref: string) => db.orders.find((o) => o.id === ref || o.number === ref)
const onOrder = (f: (o: Order, c: Ctx) => Response | Promise<Response>) =>
  staff((c) => {
    const o = orderBy(decodeURIComponent(String(c.params.ref)))
    return o ? f(o, c) : error(404, 'Замовлення не знайдено')
  })
function clientOf(o: Order) {
  const doc = buildDoc(o)
  const phone = db.contacts.find((c) => c.id === doc.client.contact_id)?.points.find((p) => p.kind === 'phone')?.value
  return { phone: phone ? normalizePhone(phone) : '', onContract: doc.on_contract }
}
const view = (o: Order) => HttpResponse.json(store.viewOf(db, o, clientOf(o), now()))
function done(o: Order, c: Ctx, r: Result<string>, event: string) {
  if (!r.ok) return error(r.status, r.detail)
  logDelivery(o, c.user, `${event} ${r.value}`)
  saveDb()
  return view(o)
}

const onCompany = (f: (companyId: string, c: Ctx) => Response | Promise<Response>) =>
  admin((c) => {
    const id = String(c.params.companyId)
    return shortNameOf(id) ? f(id, c) : error(404, 'Компанію не знайдено')
  })

export const shipmentHandlers = [
  http.get(`${API}/orders/:ref/shipment`, onOrder((o) => view(o))),
  http.post(
    `${API}/orders/:ref/shipment`,
    onOrder(async (o, c) => {
      const b = (await c.request.json()) as ShipmentInput
      await delay(600)
      return done(o, c, store.create(db, o, b, now()), 'Створено ТТН')
    }),
  ),
  http.put(`${API}/orders/:ref/shipment`, onOrder(async (o, c) => done(o, c, store.update(db, o, clientOf(o), (await c.request.json()) as ShipmentInput), 'Змінено ТТН'))),
  http.delete(`${API}/orders/:ref/shipment`, onOrder((o, c) => done(o, c, store.remove(db, o), 'Видалено ТТН'))),
  http.put(`${API}/orders/:ref/shipment/number`, onOrder(async (o, c) => done(o, c, store.setNumber(db, o, ((await c.request.json()) as { ttn: string }).ttn), 'Вписано ТТН'))),
  http.post(
    `${API}/shipments/quote`,
    staff(async ({ request }) => {
      const b = (await request.json()) as ShipmentInput
      return b.city && b.date && chargedWeight(b.seats) > 0 ? HttpResponse.json(store.quote(b)) : error(422, 'Вкажіть місто, вагу й габарити')
    }),
  ),
  http.get(
    `${API}/shipments/labels`,
    staff(({ url }) =>
      HttpResponse.json(
        (url.searchParams.get('orders') ?? '').split(',').flatMap((ref): ShipmentLabel[] => {
          const o = orderBy(ref)
          const shipment = o && store.shipmentOf(db, o, clientOf(o))
          return shipment ? [{ orderNumber: o.number, shipment }] : []
        }),
      ),
    ),
  ),

  http.get(`${API}/delivery-settings`, admin(() => HttpResponse.json(db.delivery))),
  http.put(
    `${API}/delivery-settings`,
    admin(async ({ request }) => {
      const b = (await request.json()) as ShipmentDefaults
      if (![b.length, b.width, b.height, b.weight].every((n) => n > 0)) return error(422, 'Вкажіть вагу й розміри упаковки')
      if (!shortNameOf(b.senderId)) return error(422, 'Виберіть відправника')
      if (!b.description.trim()) return error(422, 'Вкажіть опис вантажу')
      db.delivery.defaults = { ...b, description: b.description.trim() }
      saveDb()
      return HttpResponse.json(db.delivery)
    }),
  ),
  http.post(`${API}/delivery-settings/:companyId/check`, onCompany(async (id, { request }) => HttpResponse.json(store.probe(db.delivery.connections[id], (await request.json()) as NewNpConnection)))),
  http.put(
    `${API}/delivery-settings/:companyId`,
    onCompany(async (id, { request }) => {
      const { key, ...b } = (await request.json()) as NewNpConnection
      const was = db.delivery.connections[id]
      const e = store.probe(was, { ...b, key })
      if (!e.ok) return error(422, e.text)
      db.delivery.connections[id] = { ...b, contact: b.contact.trim(), phone: normalizePhone(b.phone), keyEnd: key.trim() ? key.trim().slice(-4) : was.keyEnd }
      saveDb()
      return HttpResponse.json(db.delivery)
    }),
  ),
  http.delete(
    `${API}/delivery-settings/:companyId`,
    onCompany((id) => {
      delete db.delivery.connections[id]
      saveDb()
      return HttpResponse.json(db.delivery)
    }),
  ),
]
