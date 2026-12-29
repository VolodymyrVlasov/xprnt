import { check, kindOf, KIND_LABEL, chargedWeight, editScope, shortPoint, valid } from '@/features/shipments/model'
import type { DeliverySettings, NewNpConnection, NpConnection, Quote, Shipment, ShipmentInput, ShipmentState, ShipmentView } from '@/features/shipments/types'
import { shortName } from '@/features/companies/model'
import { normalizePhone, phoneValid } from '@/lib/phone'
import type { Order, OrderStatus } from '@/types'

import { NP_CITIES, NP_WAREHOUSES } from './data/journal'
import type { MockDb } from './db'
import type { Result } from './mergedStore'
import { switchedOff } from './settingsStore'

// ТТН of Nova Poshta. MOCK: the cost, the day of arrival and the keys are invented; the backend asks the API of Nova Poshta.

/** a stored ТТН; `issued` — made in the prototype, its events are in the log of the order */
export type StoredShipment = Omit<Shipment, 'state'> & { issued: boolean }

/** Володимир, 28.12.2026: parcels of all orders go from his ФОП, branch 57 or locker 26373; the key is invented */
export const seedDelivery = (senderId: string): DeliverySettings => ({
  connections: { [senderId]: { keyEnd: '51ca', contact: 'Володимир Власов', phone: '+380730472212', city: 'Київ', point: 'Відділення №57 · вул. Костянтинівська, 24', locker: 'Поштомат №26373' } },
  defaults: { senderId, payer: 'recipient', description: 'Поліграфічна продукція', length: 30, width: 20, height: 10, weight: 1 },
})

const FALLBACK = ['Відділення №1 · центр', 'Відділення №2 · центр', 'Відділення №3 · центр', 'Відділення №4 · центр', 'Поштомат №5001 · центр']
export const pointsOf = (city: string) => NP_WAREHOUSES[city] ?? FALLBACK

const fail = (status: number, detail: string) => ({ ok: false as const, status, detail })
const day = (d: Date) => d.toLocaleDateString('sv-SE')

/** the state of the parcel follows the state of the order; tracking itself is of the backend */
export function stateOf(status: OrderStatus): ShipmentState {
  if (status === 'successful') return 'received'
  if (status === 'returned') return 'refused'
  return status === 'shipped' ? 'transit' : 'created'
}

export function quote(b: Pick<ShipmentInput, 'kind' | 'seats' | 'city' | 'date'>): Quote {
  const eta = new Date(`${b.date}T00:00:00`)
  eta.setDate(eta.getDate() + (b.city === 'Київ' ? 1 : 2))
  return { cost: Math.round(70 + 10 * chargedWeight(b.seats) + (b.kind === 'address' ? 35 : 0)), eta: day(eta) }
}

interface Client {
  phone: string
  onContract: boolean
}

function draftOf(db: MockDb, o: Order, client: Client, at: Date): ShipmentInput {
  const d = db.delivery.defaults
  const sender = db.delivery.connections[d.senderId]
  const np = o.delivery.type === 'np'
  const kind = np ? kindOf(o.delivery.point) : 'branch'
  const n = o.delivery.point?.match(/№\s*\d+/)?.[0]
  // a city that is not in the directory is not sent
  const city = np ? (NP_CITIES.find((c) => c === o.delivery.city) ?? '') : ''
  return {
    recipient: o.contact_name === 'приватна особа' ? o.customer_name : o.contact_name,
    phone: client.phone,
    kind,
    city,
    point: kind === 'address' || !n ? '' : (pointsOf(city).find((p) => p.startsWith(`${KIND_LABEL[kind]} ${n} `)) ?? `${KIND_LABEL[kind]} ${n}`),
    street: '',
    house: '',
    flat: '',
    seats: [{ weight: d.weight, length: d.length, width: d.width, height: d.height }],
    declared: Math.max(1, Math.ceil(Number(o.total_price))),
    payer: d.payer,
    description: d.description,
    senderCity: sender?.city ?? '',
    senderPoint: sender?.point ?? '',
    date: day(at),
  }
}

/** the ТТН of an order; a seeded order has only its number, the rest is filled from the order */
export function shipmentOf(db: MockDb, o: Order, client: Client): Shipment | null {
  if (o.delivery.type !== 'np' || !o.delivery.ttn) return null
  const stored = db.shipments[o.id]
  if (stored) return { ...stored, state: stateOf(o.status) }
  const created = new Date(o.created_at)
  const input = draftOf(db, o, client, created)
  return { ...input, ...quote(input), ttn: o.delivery.ttn, senderName: senderOf(db), createdAt: o.created_at, state: stateOf(o.status) }
}

function blockedOf(db: MockDb, o: Order): string | null {
  if (o.delivery.type !== 'np') return 'Доставка замовлення не Новою Поштою'
  if (o.status === 'canceled') return 'Замовлення скасовано'
  if (o.status === 'returned') return 'Замовлення повернено'
  if (o.status === 'calculation' || o.status === 'remind') return 'Спершу оформіть замовлення'
  if (o.status === 'shipped' || o.status === 'successful') return 'Замовлення вже відправлено'
  if (switchedOff('np')) return 'Нову Пошту вимкнено'
  if (!db.delivery.connections[db.delivery.defaults.senderId]) return `Нову Пошту для ${senderOf(db)} не підключено`
  return null
}
const senderOf = (db: MockDb) => {
  const c = db.ownCompanies.find((x) => x.id === db.delivery.defaults.senderId)
  return c ? shortName(c) : '—'
}

export function viewOf(db: MockDb, o: Order, client: Client, at: Date): ShipmentView {
  const shipment = shipmentOf(db, o, client)
  const from = db.delivery.connections[db.delivery.defaults.senderId]
  return {
    orderNumber: o.number,
    senderName: shipment?.senderName ?? senderOf(db),
    senderPoints: from ? [from.point, from.locker].filter(Boolean) : [],
    shipment,
    draft: draftOf(db, o, client, at),
    blocked: shipment ? null : blockedOf(db, o),
    unpaid: o.payment_status !== 'paid' && !client.onContract && Number(o.total_price) > 0,
  }
}

const clean = (b: ShipmentInput): ShipmentInput => ({ ...b, recipient: b.recipient.trim(), phone: normalizePhone(b.phone), ...(b.kind === 'address' ? { point: '' } : { street: '', house: '', flat: '' }) })

function put(db: MockDb, o: Order, s: StoredShipment) {
  db.shipments[o.id] = s
  o.delivery = { type: 'np', ttn: s.ttn, city: s.city, point: shortPoint(s) }
}

export function create(db: MockDb, o: Order, input: ShipmentInput, at: Date): Result<string> {
  // a second click or another manager: an order has one ТТН
  if (o.delivery.ttn) return fail(409, `ТТН ${o.delivery.ttn} вже створено`)
  const blocked = blockedOf(db, o)
  if (blocked) return fail(409, blocked)
  if (!valid(check(input))) return fail(422, 'Перевірте дані ТТН')
  if (input.date < day(at)) return fail(422, 'Дата відправки вже минула')
  const used = new Set(db.orders.map((x) => x.delivery.ttn))
  let n = 20450000000000 + (at.getTime() % 9_999_999_999)
  while (used.has(String(n))) n++
  const b = clean(input)
  put(db, o, { ...b, ...quote(b), ttn: String(n), senderName: senderOf(db), createdAt: at.toISOString(), issued: true })
  return { ok: true, value: String(n) }
}

export function update(db: MockDb, o: Order, client: Client, input: ShipmentInput): Result<string> {
  const was = shipmentOf(db, o, client)
  if (!was) return fail(404, 'ТТН немає')
  if (switchedOff('np')) return fail(409, 'Нову Пошту вимкнено')
  if (o.delivery.manual) return fail(409, 'Цю ТТН створено в кабінеті Нової Пошти')
  const scope = editScope(was.state)
  if (scope === 'none') return fail(409, 'Дані ТТН вже не змінюються')
  const { recipient, phone, kind, city, point, street, house, flat, payer } = input
  const b = clean(scope === 'all' ? input : { ...was, recipient, phone, kind, city, point, street, house, flat, payer })
  if (!valid(check(b))) return fail(422, 'Перевірте дані ТТН')
  put(db, o, { ...b, ...quote(b), ttn: was.ttn, senderName: was.senderName, createdAt: was.createdAt, issued: db.shipments[o.id]?.issued ?? false })
  return { ok: true, value: was.ttn }
}

export function remove(db: MockDb, o: Order): Result<string> {
  const ttn = o.delivery.ttn
  if (!ttn) return fail(404, 'ТТН немає')
  if (stateOf(o.status) !== 'created') return fail(409, 'Відправлену ТТН видалити не можна')
  if (switchedOff('np') && !o.delivery.manual) return fail(409, 'Нову Пошту вимкнено')
  delete db.shipments[o.id]
  o.delivery = { ...o.delivery, ttn: null, manual: undefined }
  return { ok: true, value: ttn }
}

/** the number of a ТТН made in the cabinet of Nova Poshta */
export function setNumber(db: MockDb, o: Order, ttn: string): Result<string> {
  if (!switchedOff('np') && Object.keys(db.delivery.connections).length > 0) return fail(409, 'Нова Пошта ввімкнена: створіть ТТН у програмі')
  if (o.delivery.type !== 'np') return fail(409, 'Доставка замовлення не Новою Поштою')
  if (o.delivery.ttn && !o.delivery.manual) return fail(409, `ТТН ${o.delivery.ttn} вже створено`)
  if (!/^\d{14}$/.test(ttn)) return fail(422, 'Номер ТТН має 14 цифр')
  if (db.orders.some((x) => x !== o && x.delivery.ttn === ttn)) return fail(409, 'Цей номер уже має інше замовлення')
  o.delivery = { ...o.delivery, ttn, manual: true }
  return { ok: true, value: ttn }
}

/** MOCK of the check: any new key of a sensible length works */
export function probe(was: NpConnection | undefined, b: NewNpConnection): { ok: boolean; text: string } {
  if (!b.contact.trim() || !phoneValid(normalizePhone(b.phone)) || !b.city || !b.point) return { ok: false, text: 'Заповніть контакт, телефон і відділення' }
  if (!b.key.trim()) return was ? { ok: true, text: 'Звʼязок є' } : { ok: false, text: 'Введіть ключ API' }
  return b.key.trim().length >= 32 ? { ok: true, text: 'Звʼязок є' } : { ok: false, text: 'Ключ закороткий' }
}
