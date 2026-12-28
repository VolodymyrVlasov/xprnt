import type { ClientHit, Hits, OrderHit, SearchResult, ShipmentHit } from '@/features/search/types'
import { formatInt } from '@/lib/format'
import { CAPABILITIES, NAV_ACCESS } from '@/lib/permissions'
import type { Role } from '@/types'

import { bafOrdersOf } from './bafStore'
import type { MockDb } from './db'
import { phoneHas, phoneOf } from './posStore'
import { stateOf } from './shipmentStore'

/** Global search over the mock data (docs/admin-design/specs/02-layout.md): number, client, phone, ЄДРПОУ, ТТН. */

const hits = <T>(rows: T[], limit: number): Hits<T> => ({ total: rows.length, items: rows.slice(0, limit) })
const newest = (a: OrderHit, b: OrderHit) => b.date.localeCompare(a.date)

export function search(db: MockDb, role: Role, query: string, limit: number): SearchResult {
  const q = query.trim().toLowerCase()
  const caps = CAPABILITIES[role]
  const sees = (key: 'clients' | 'products') => NAV_ACCESS[role].includes(key)
  const text = (...values: Array<string | null | undefined>) => values.some((v) => v?.toLowerCase().includes(q))

  const contacts = new Map(db.contacts.map((c) => [c.id, c]))
  const companies = new Map(db.clientCompanies.map((c) => [c.id, c]))
  const firstPhone = (id: string | null | undefined) => contacts.get(id ?? '')?.points.find((p) => p.kind === 'phone')?.value ?? null
  const price = (n: number) => (caps.canSeePrices ? n : null)

  /** old orders count too, except those already made into ours */
  const withOld = (kind: ClientHit['kind'], c: { id: string; orders_count: number; orders_sum: number; last_order_at?: string | null }) => {
    const old = bafOrdersOf(db, kind, c.id).filter((o) => !o.orderId)
    const dates = [c.last_order_at, ...old.map((o) => new Date(o.date).toISOString())].filter((d): d is string => Boolean(d))
    return { orders: c.orders_count + old.length, lastOrderAt: dates.sort().at(-1) ?? null, sum: price(c.orders_sum + old.reduce((n, o) => n + o.total, 0)) }
  }

  const clients: ClientHit[] = !sees('clients')
    ? []
    : [
        ...db.clientCompanies
          .filter((c) => !c.archived && text(c.name, c.code))
          .map((c): ClientHit => {
            const main = db.members.filter((m) => m.company_id === c.id && !m.until).sort((a, b) => Number(b.is_main) - Number(a.is_main))[0]
            return { id: c.id, kind: 'companies', name: c.name, sub: [contacts.get(main?.contact_id ?? '')?.name, firstPhone(main?.contact_id), c.code].filter(Boolean).join(' · '), ...withOld('companies', c) }
          }),
        ...db.contacts
          .filter((c) => !c.archived && (text(c.name, ...c.points.map((p) => p.value)) || c.points.some((p) => p.kind === 'phone' && phoneHas(p.value, q))))
          .map((c): ClientHit => ({ id: c.id, kind: 'contacts', name: c.name, sub: firstPhone(c.id) ?? c.points[0]?.value ?? '', ...withOld('contacts', c) })),
      ]

  const ours = db.orders
    .filter((o) => text(o.number, o.customer_name, o.contact_name, o.delivery.ttn) || phoneHas(phoneOf(db, o), q))
    .map((o): OrderHit => ({ id: o.id, number: o.number, date: o.created_at, client: o.customer_name, summary: o.summary, total: price(Number(o.total_price)), status: o.status, payment: o.payment_status, state: '', deadline: o.finish_at }))
  // old orders are for those who may open them
  const old = !caps.canCreateOrder
    ? []
    : db.bafOrders.flatMap((o): OrderHit[] => {
        const names = [companies.get(o.companyId ?? '')?.name, contacts.get(o.contactId ?? '')?.name]
        if (!text(o.number, ...names) && !phoneHas(firstPhone(o.contactId), q)) return []
        const [first] = o.lines
        const summary = first ? `${first.name} · ${formatInt(first.qty)} ${first.unit}${o.lines.length > 1 ? ` · ще ${o.lines.length - 1}` : ''}` : ''
        return [{ id: o.id, number: o.number, date: new Date(o.date).toISOString(), client: names.find(Boolean) ?? '—', summary, total: price(o.total), status: null, payment: null, state: o.state, deadline: o.deadline ? new Date(o.deadline).toISOString() : null }]
      })

  const shipments = db.orders
    .filter((o) => o.delivery.type === 'np' && o.delivery.ttn)
    .flatMap((o): ShipmentHit[] => {
      const s = db.shipments[o.id]
      const recipient = s?.recipient ?? (o.contact_name === 'приватна особа' ? o.customer_name : o.contact_name)
      if (!text(o.delivery.ttn, o.number, recipient, o.customer_name) && !phoneHas(s?.phone ?? phoneOf(db, o), q)) return []
      return [{ ttn: o.delivery.ttn!, order: o.number, recipient, place: s ? [s.city, s.point || `${s.street}, ${s.house}`].filter(Boolean).join(', ') : [o.delivery.city, o.delivery.point].filter(Boolean).join(', '), state: stateOf(o.status) }]
    })

  const products = sees('products') ? db.cnstProducts.filter((p) => p.status === 'enabled' && text(p.name)).map((p) => ({ id: p.id, name: p.name })) : []
  return { clients: hits(clients, limit), orders: hits([...ours, ...old].sort(newest), limit), shipments: hits(shipments, limit), products: hits(products, limit) }
}
