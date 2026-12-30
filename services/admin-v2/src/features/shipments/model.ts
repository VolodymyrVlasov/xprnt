import { normalizePhone } from '@/lib/phone'

import type { Payer, PointKind, Seat, ShipmentInput, ShipmentState } from './types'

/** limits of a parcel locker: novaposhta.ua, checked 28.12.2026 */
export const LOCKER = { weight: 20, sides: [60, 40, 30], declared: 29_000 } as const

export const KIND_LABEL: Record<PointKind, string> = { branch: 'Відділення', locker: 'Поштомат', address: 'Адреса' }
export const PAYER_LABEL: Record<Payer, string> = { recipient: 'Отримувач', sender: 'Відправник' }
export const STATE_LABEL: Record<ShipmentState, string> = { created: 'Очікує відправлення', sent: 'Відправлено', transit: 'У дорозі', arrived: 'Прибуло', courier: 'У курʼєра', received: 'Отримано', refused: 'Відмова' }

export const ttnText = (t: string) => t.replace(/^(\d{5})(\d{4})(\d+)$/, '$1 $2 $3')

/** weight Nova Poshta charges for: the bigger of the real and the volumetric one */
export const chargedWeight = (seats: Seat[]) => Math.round(seats.reduce((n, s) => n + Math.max(s.weight, (s.length * s.width * s.height) / 4000), 0) * 100) / 100

/** what may still change: Nova Poshta allows it until the parcel is received or given to a courier */
export function editScope(state: ShipmentState): 'all' | 'recipient' | 'none' {
  if (state === 'created') return 'all'
  return state === 'sent' || state === 'transit' || state === 'arrived' ? 'recipient' : 'none'
}

export type SeatErrors = Partial<Record<keyof Seat, string>>
export interface ShipmentErrors {
  /** a locker cannot take the seat */
  seats: SeatErrors[]
  declared?: string
  phone?: string
  /** required and empty */
  missing: Set<string>
}

const SIDES = ['length', 'width', 'height'] as const

function lockerErrors(s: Seat): SeatErrors {
  const e: SeatErrors = {}
  if (s.weight > LOCKER.weight) e.weight = `До ${LOCKER.weight} кг`
  // the parcel can be turned: its longest side is compared with the longest side of the cell
  ;[...SIDES].sort((a, b) => s[b] - s[a]).forEach((side, i) => {
    if (s[side] > LOCKER.sides[i]) e[side] = `До ${LOCKER.sides[i]} см`
  })
  return e
}

export function check(f: ShipmentInput): ShipmentErrors {
  const missing = new Set<string>()
  const need = (key: string, ok: unknown) => !ok && missing.add(key)
  need('recipient', f.recipient.trim().split(/\s+/).length >= 2)
  need('phone', f.phone.trim())
  need('city', f.city)
  if (f.kind === 'address') {
    need('street', f.street.trim())
    need('house', f.house.trim())
  } else need('point', f.point)
  if (!f.seats.length) missing.add('seats')
  f.seats.forEach((s, i) => (['weight', ...SIDES] as const).forEach((k) => need(`${i}.${k}`, s[k] > 0)))
  need('declared', f.declared > 0)
  need('description', f.description.trim())
  need('senderPoint', f.senderPoint)
  need('date', f.date)
  // a parcel handed in at a locker has the same limits
  const locker = f.kind === 'locker' || kindOf(f.senderPoint) === 'locker'
  return {
    seats: f.seats.map((s) => (locker ? lockerErrors(s) : {})),
    declared: locker && f.declared > LOCKER.declared ? 'До 29 000 ₴' : undefined,
    phone: f.phone.trim() && !/^\+380\d{9}$/.test(normalizePhone(f.phone)) ? 'Невірний номер' : undefined,
    missing,
  }
}
export const valid = (e: ShipmentErrors) => !e.missing.size && !e.phone && !e.declared && e.seats.every((s) => !Object.keys(s).length)

/** «відд. №12» of the journal of orders */
export function shortPoint(f: Pick<ShipmentInput, 'kind' | 'point'>) {
  if (f.kind === 'address') return 'адресна'
  const n = f.point.match(/№\s*\d+/)?.[0] ?? f.point
  return f.kind === 'locker' ? `поштомат ${n}` : `відд. ${n}`
}
/** «№12 · вул. Хрещатик, 22»: the kind is already chosen above the field */
export const pointText = (p: string) => p.replace(/^(Відділення|Поштомат|Пункт)\s+/u, '')
/** «відділення №57»: where the parcel goes from, without the address */
export const fromPoint = (p: string) => p.split(' · ')[0].toLowerCase()
export const placeOf = (f: ShipmentInput) => (f.kind === 'address' ? `${f.street}, ${f.house}${f.flat ? `, кв. ${f.flat}` : ''}` : f.point)
export const kindOf = (point: string | null): PointKind => (point === 'адресна' ? 'address' : /^поштомат/iu.test(point ?? '') ? 'locker' : 'branch')

/** what the text says; what it does not say is absent */
export interface Recognized {
  recipient?: string
  phone?: string
  city?: string
  kind?: PointKind
  /** «№12» */
  point?: string
  payer?: Payer
  seat: Partial<Seat>
  places?: number
}

const num = (s: string) => Number(s.replace(',', '.'))

/** stands in for the AI of the backend: patterns over a pasted text */
export function recognize(text: string, cities: string[]): Recognized {
  const r: Recognized = { seat: {} }
  const phone = text.match(/(?:\+?38)?0\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/)?.[0]
  if (phone) r.phone = normalizePhone(phone)
  // «Львів, Львівська обл.» of the directory is just «Львів» for a client
  const nameOf = (c: string) => c.split(',')[0]
  const label = cities.find((c) => new RegExp(`(?<![\\p{L}])${nameOf(c)}(?![\\p{L}])`, 'iu').test(text))
  const city = label && nameOf(label)
  if (label) r.city = label
  // «Львів Олена Коваль»: a city is not a part of the name
  const rest = city ? text.replaceAll(new RegExp(city, 'giu'), ',') : text
  for (const m of rest.matchAll(/(?<!\p{L})\p{Lu}[\p{Ll}ʼ’'-]+[ \t]+\p{Lu}[\p{Ll}ʼ’'-]+(?:[ \t]+\p{Lu}[\p{Ll}ʼ’'-]+)?/gu)) {
    if (/^(вул|просп|нова|пошта|відділення|поштомат)/iu.test(m[0])) continue
    r.recipient = m[0].split(/\s+/).join(' ')
    break
  }
  const locker = text.match(/поштомат\p{L}*\s*№?\s*(\d+)/iu)
  const branch = text.match(/(?:відділення|відд\.?|НП)\s*№?\s*(\d{1,5})/iu)
  if (locker ?? branch) {
    r.kind = locker ? 'locker' : 'branch'
    r.point = `№${(locker ?? branch)![1]}`
  }
  // the client writes: «my» is the recipient, «your» is us
  if (/за\s+(ваш|рахунок відправника)/iu.test(text)) r.payer = 'sender'
  else if (/за\s+(мій|наш|рахунок отримувача)/iu.test(text)) r.payer = 'recipient'
  const kg = text.match(/(\d+(?:[.,]\d+)?)\s*кг/iu)
  if (kg) r.seat.weight = num(kg[1])
  const dims = text.match(/(\d+)\s*[×xх*]\s*(\d+)\s*[×xх*]\s*(\d+)/iu)
  if (dims) Object.assign(r.seat, { length: num(dims[1]), width: num(dims[2]), height: num(dims[3]) })
  const places = text.match(/(\d+)\s*(?:короб|місц|пакет|пакун)/iu)
  if (places) r.places = Math.min(20, Math.max(1, num(places[1])))
  return r
}

/** the draft with what was recognised; `points` are the points of the recognised city */
export function merge(f: ShipmentInput, r: Recognized, points: string[]): ShipmentInput {
  const kind = r.kind ?? f.kind
  const moved = r.city !== undefined && r.city !== f.city
  const found = r.point && points.find((p) => p.split(' · ')[0].split(' ')[1] === r.point && kindOf(p) === kind)
  const count = r.places ?? f.seats.length
  const seats = Array.from({ length: count }, (_, i) => ({ ...(f.seats[i] ?? f.seats[0]), ...r.seat }))
  // «3 коробки, 6 кг» is the weight of all of them
  if (r.seat.weight && count > 1) seats.forEach((s) => (s.weight = Math.round((r.seat.weight! / count) * 100) / 100))
  return {
    ...f,
    recipient: r.recipient ?? f.recipient,
    phone: r.phone ?? f.phone,
    city: r.city ?? f.city,
    kind,
    // a point that is not in the directory is never sent: the field stays empty
    point: r.point || moved || kind !== f.kind ? (found ?? '') : f.point,
    payer: r.payer ?? f.payer,
    seats,
  }
}
