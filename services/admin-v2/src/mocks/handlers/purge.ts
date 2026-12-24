import { delay, http, HttpResponse } from 'msw'

import { now } from '@/lib/clock'
import type { Order } from '@/types'
import type { Product, ProductStatus } from '@/features/constructor/types'
import type { PurgeRow, PurgeType } from '@/types/purge'

import { db, saveDb } from '../db'
import { API, error, handle } from './utils'

// System → Видалення обʼєктів (specs/22-purge) — admin only. Mock contract — to be confirmed with the backend.

const PRODUCT_STATUS: Record<ProductStatus, string> = { draft: 'Чернетка', enabled: 'Увімкнено', disabled: 'Вимкнено' }

const admin = (role: string) => (role === 'admin' ? null : error(403, 'Лише для адміністратора'))

function orderRow(o: Order): PurgeRow {
  const comments = db.comments.filter((c) => c.order_id === o.id && !c.system).length
  const layouts = (db.items[o.id] ?? []).filter((i) => i.files.layout).length
  const links = [comments && `${comments} ${comments === 1 ? 'коментар' : 'коментарі'}`, layouts && `${layouts} ${layouts === 1 ? 'макет' : 'макети'}`].filter(Boolean).join(', ')
  let blocked: string | null = null
  let linkText = links || '—'
  if (o.super_order_id) {
    blocked = 'Входить у зведене замовлення'
    linkText = `Входить у ${o.super_order_id}`
  } else if (o.payment_status === 'paid' && o.payment_method !== 'bank') {
    blocked = 'Є фіскальні документи — лише архів'
    linkText = 'Фіскальний чек'
  } else if (o.payment_status === 'paid') {
    blocked = 'Є проведене надходження'
    linkText = o.delivery.ttn ? 'Надходження, ТТН' : 'Надходження'
  } else if (o.delivery.ttn && o.status === 'shipped') {
    blocked = 'ТТН у русі'
    linkText = 'ТТН'
  }
  return { id: o.id, number: o.number, title: o.customer_name, created_at: o.created_at, status: o.status, links: linkText, blocked, removes: [comments && `${comments} ${comments === 1 ? 'коментар' : 'коментарі'}`, ...(db.items[o.id] ?? []).filter((i) => i.files.layout).map((i) => `макет — ${i.files.layout}, ${((i.qty % 30) / 10 + 1).toFixed(1).replace('.', ',')} МБ`), 'чернетка «Рахунок-фактура»'].filter((x): x is string => Boolean(x)) }
}

function rows(type: PurgeType): PurgeRow[] {
  switch (type) {
    case 'orders':
      // deletable candidates first (duplicates / tests), then blocked examples
      return [...db.orders].sort((a, b) => Number(Boolean(orderRow(a).blocked)) - Number(Boolean(orderRow(b).blocked)) || b.created_at.localeCompare(a.created_at)).map(orderRow)
    case 'products':
      return db.cnstProducts.map((p) => ({ id: p.id, number: p.name, title: PRODUCT_STATUS[p.status], created_at: p.updatedAt, status: null, links: p.status === 'enabled' ? 'увімкнено в калькуляторі' : '—', blocked: p.status === 'enabled' ? 'Використовується в калькуляторі' : null, removes: ['параметри виробу', 'код розрахунку', 'тех. вимоги'] }))
    case 'clients':
      return db.contacts.map((c) => ({ id: c.id, number: c.name, title: c.points.find((p) => p.kind === 'phone')?.value ?? '', created_at: new Date(2025, 0, 1).toISOString(), status: null, links: c.orders_count ? `${c.orders_count} замовлень` : '—', blocked: c.orders_count ? 'Клієнт із замовленнями' : null, removes: ['контактні дані', 'адреси доставки'] }))
    case 'employees':
      return db.staff.map((s) => ({ id: s.id, number: s.name, title: s.title, created_at: new Date(2024, 5, 1).toISOString(), status: null, links: 'дії в замовленнях', blocked: 'Є дії в хронології — лише деактивація', removes: [] }))
    default:
      return []
  }
}

export const purgeHandlers = [
  http.get(
    `${API}/admin/purge/objects`,
    handle(({ url, user }) => {
      const denied = admin(user.role.role)
      if (denied) return denied
      const type = (url.searchParams.get('type') ?? 'orders') as PurgeType
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const all = rows(type)
      const items = q ? all.filter((r) => r.number.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)) : all
      return HttpResponse.json({ total: all.length, items: items.slice(0, 200) })
    }),
  ),
  // links check of the chosen rows (GET /admin/purge/check?type&ids)
  http.get(
    `${API}/admin/purge/check`,
    handle(({ url }) => {
      const type = (url.searchParams.get('type') ?? 'orders') as PurgeType
      const ids = (url.searchParams.get('ids') ?? '').split(',')
      return HttpResponse.json(rows(type).filter((r) => ids.includes(r.id)))
    }),
  ),
  http.post(
    `${API}/admin/purge/delete`,
    handle(async ({ request, user }) => {
      const denied = admin(user.role.role)
      if (denied) return denied
      const b = (await request.json()) as { type: PurgeType; ids: string[]; reason: string }
      const rs = rows(b.type).filter((r) => b.ids.includes(r.id))
      if (rs.some((r) => r.blocked)) return error(409, 'Серед вибраних є заблоковані обʼєкти')
      if (!b.reason) return error(422, 'Вкажіть причину')
      await delay(600)
      const by = `${user.name} ${user.lastname ?? ''}`.trim()
      for (const r of rs) {
        const snapshot = b.type === 'orders' ? db.orders.find((o) => o.id === r.id) : b.type === 'products' ? db.cnstProducts.find((p) => p.id === r.id) : null
        if (b.type === 'orders') db.orders = db.orders.filter((o) => o.id !== r.id)
        if (b.type === 'products') db.cnstProducts = db.cnstProducts.filter((p) => p.id !== r.id)
        if (b.type === 'clients') db.contacts = db.contacts.filter((c) => c.id !== r.id)
        db.trash.unshift({ id: r.id, type: b.type, number: r.number, title: r.title, deleted_at: now().toISOString(), by, reason: b.reason, snapshot: snapshot ?? null })
        db.purgeLog.unshift({ at: now().toISOString(), by, action: 'trash', type: b.type, number: r.number, reason: b.reason })
      }
      saveDb()
      return HttpResponse.json({ moved: rs.length })
    }),
  ),
  http.get(`${API}/admin/purge/trash`, handle(() => HttpResponse.json(db.trash.map(({ snapshot: _s, ...t }) => ({ ...t, purge_at: new Date(new Date(t.deleted_at).getTime() + 30 * 86_400_000).toISOString() }))))),
  http.get(`${API}/admin/purge/log`, handle(() => HttpResponse.json(db.purgeLog))),
  http.post(
    `${API}/admin/purge/restore`,
    handle(async ({ request, user }) => {
      const { ids } = (await request.json()) as { ids: string[] }
      const by = `${user.name} ${user.lastname ?? ''}`.trim()
      for (const t of db.trash.filter((x) => ids.includes(x.id))) {
        if (t.type === 'orders' && t.snapshot) db.orders.unshift(t.snapshot as Order)
        if (t.type === 'products' && t.snapshot) db.cnstProducts.unshift(t.snapshot as Product)
        db.purgeLog.unshift({ at: now().toISOString(), by, action: 'restore', type: t.type, number: t.number, reason: '' })
      }
      db.trash = db.trash.filter((x) => !ids.includes(x.id))
      saveDb()
      return HttpResponse.json({ restored: ids.length })
    }),
  ),
  http.post(
    `${API}/admin/purge/destroy`,
    handle(async ({ request, user }) => {
      const { ids } = (await request.json()) as { ids: string[] }
      const by = `${user.name} ${user.lastname ?? ''}`.trim()
      for (const t of db.trash.filter((x) => ids.includes(x.id))) db.purgeLog.unshift({ at: now().toISOString(), by, action: 'destroy', type: t.type, number: t.number, reason: t.reason })
      db.trash = db.trash.filter((x) => !ids.includes(x.id))
      saveDb()
      return HttpResponse.json({ destroyed: ids.length })
    }),
  ),
]

