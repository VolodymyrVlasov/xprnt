import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chargedWeight, check, editScope, merge, recognize, shortPoint, valid } from '@/features/shipments/model'
import type { ShipmentInput } from '@/features/shipments/types'
import { code128 } from '@/lib/code128'

import type { Result } from '../mergedStore'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { db: first, resetDb } = await import('../db')
const store = await import('../shipmentStore')

const at = new Date(2026, 10, 25, 14, 30)
const client = { phone: '+380672145590', onContract: false }
let d: typeof first
const order = (n: string) => d.orders.find((o) => o.number === n)!
const refused = (r: Result<unknown>) => (r.ok ? 'ok' : r.detail)
const seat = { weight: 1.2, length: 30, width: 20, height: 10 }
const input = (p: Partial<ShipmentInput> = {}): ShipmentInput => ({
  recipient: 'Ірина Мельник',
  phone: '067 214 55 90',
  kind: 'branch',
  city: 'Київ',
  point: 'Відділення №12 · вул. Хрещатик, 22',
  street: '',
  house: '',
  flat: '',
  seats: [seat],
  declared: 4860,
  payer: 'recipient',
  description: 'Поліграфічна продукція',
  senderCity: 'Київ',
  senderPoint: 'Відділення №57 · вул. Костянтинівська, 24',
  date: '2026-11-27',
  ...p,
})
/** an accepted order by Nova Poshta without a ТТН, of a connected company */
const fresh = () => d.orders.find((o) => o.delivery.type === 'np' && !o.delivery.ttn && ['paid', 'execution', 'printing'].includes(o.status) && d.delivery.connections[o.company_id])!

beforeEach(async () => {
  resetDb()
  d = (await import('../db')).db
})

describe('form', () => {
  it('charges for the bigger of the real and the volumetric weight, seat by seat', () => {
    expect(chargedWeight([seat])).toBe(1.5)
    expect(chargedWeight([seat, { weight: 9, length: 40, width: 30, height: 20 }])).toBe(10.5)
  })
  it('a parcel locker: the parcel may be turned, but not exceed the cell', () => {
    const locker = (s: Partial<typeof seat>, declared = 100) => check(input({ kind: 'locker', declared, seats: [{ ...seat, ...s }] }))
    expect(valid(locker({ length: 30, width: 60, height: 40, weight: 20 }))).toBe(true)
    expect(locker({ length: 70, weight: 22 }).seats[0]).toEqual({ weight: 'До 20 кг', length: 'До 60 см' })
    expect(locker({ length: 50, width: 50, height: 10 }).seats[0]).toEqual({ width: 'До 40 см' })
    expect(locker({}, 29_001).declared).toBeTruthy()
    expect(valid(check(input({ declared: 29_001, seats: [{ ...seat, length: 70 }] })))).toBe(true)
  })
  it('an address needs a street and a house, a point is not asked for', () => {
    expect([...check(input({ kind: 'address', point: '' })).missing]).toEqual(['street', 'house'])
    expect(valid(check(input({ kind: 'address', point: '', street: 'вул. Шевченка', house: '5' })))).toBe(true)
  })
  it('a landline or a short number is refused', () => {
    expect(check(input({ phone: '0800332042' })).phone).toBeTruthy()
    expect(check(input({ phone: '067 214' })).phone).toBeTruthy()
  })
})

describe('text of a client', () => {
  const cities = ['Київ', 'Львів']
  it('reads the example of the board', () => {
    expect(recognize('Ірина Мельник, 067 214 55 90\nКиїв, НП відділення 12\nоплата доставки за мій рахунок, 1 коробка ~1,2 кг', cities)).toEqual({ recipient: 'Ірина Мельник', phone: '+380672145590', city: 'Київ', kind: 'branch', point: '№12', payer: 'recipient', seat: { weight: 1.2 }, places: 1 })
  })
  it('a city before the name is not the name; locker, sizes and the sender as a payer', () => {
    expect(recognize('Львів Олена Коваль поштомат №3104, 40х30х20, за ваш рахунок', cities)).toMatchObject({ recipient: 'Олена Коваль', city: 'Львів', kind: 'locker', point: '№3104', payer: 'sender', seat: { length: 40, width: 30, height: 20 } })
  })
  it('keeps what the text does not say; a point missing in the directory stays empty', () => {
    const points = ['Відділення №1 · А', 'Відділення №12 · Б']
    expect(merge(input(), recognize('відділення 1', cities), points)).toMatchObject({ recipient: 'Ірина Мельник', city: 'Київ', point: 'Відділення №1 · А', seats: [seat] })
    expect(merge(input(), recognize('відділення 77', cities), points).point).toBe('')
    expect(merge(input(), recognize('місто Львів', cities), points)).toMatchObject({ city: 'Львів', point: '' })
    expect(merge(input(), recognize('3 коробки, 6 кг', cities), points).seats.map((s) => s.weight)).toEqual([2, 2, 2])
  })
})

it('places of the real directory: a town with its region, a point of another kind of name', () => {
  const r = recognize('Олена Коваль, Львів, відділення 7', ['Львів, Львівська обл.'])
  expect(r).toMatchObject({ recipient: 'Олена Коваль', city: 'Львів, Львівська обл.', point: '№7' })
  expect(merge(input(), r, ['Відділення №70 · А', 'Поштомат №7 · Б', 'Пункт №7 · В'])).toMatchObject({ city: 'Львів, Львівська обл.', point: 'Пункт №7 · В' })
})

describe('ТТН of an order', () => {
  it('is created once and shown in the journal', () => {
    const o = fresh()
    expect(store.viewOf(d, o, client, at).blocked).toBeNull()
    expect(refused(store.create(d, o, input(), at))).toBe('ok')
    expect(o.delivery).toMatchObject({ city: 'Київ', point: 'відд. №12' })
    expect(o.delivery.ttn).toMatch(/^\d{14}$/)
    expect(refused(store.create(d, o, input(), at))).toBe(`ТТН ${o.delivery.ttn} вже створено`)
  })
  it('the draft of W-2481 finds its branch in the directory', () => {
    expect(store.viewOf(d, order('W-2481'), client, at)).toMatchObject({ shipment: { ttn: '20450987654321', state: 'created', point: 'Відділення №12 · вул. Хрещатик, 22' }, blocked: null })
  })
  it('is refused without a connection, for a quote and for a cancelled order', () => {
    const o = fresh()
    const connections = d.delivery.connections
    d.delivery.connections = {}
    expect(refused(store.create(d, o, input(), at))).toContain('не підключено')
    d.delivery.connections = connections
    o.status = 'calculation'
    expect(refused(store.create(d, o, input(), at))).toBe('Спершу оформіть замовлення')
    o.status = 'canceled'
    expect(refused(store.create(d, o, input(), at))).toBe('Замовлення скасовано')
  })
  it('goes from the ФОП Власов whatever company the order is for; a locker to send from has its limits', () => {
    const o = fresh()
    for (const c of d.ownCompanies) {
      o.company_id = c.id
      expect(store.viewOf(d, o, client, at)).toMatchObject({ senderName: 'ФОП Власов В. Є.', senderPoints: ['Відділення №57 · вул. Костянтинівська, 24', 'Поштомат №26373'], blocked: null })
    }
    const heavy = { senderPoint: 'Поштомат №26373', seats: [{ ...seat, weight: 21 }] }
    expect(check(input(heavy)).seats[0].weight).toBe('До 20 кг')
    expect(refused(store.create(d, o, input(heavy), at))).toBe('Перевірте дані ТТН')
  })
  it('after dispatch only the recipient, the place and the payer change, the number stays', () => {
    const o = fresh()
    store.create(d, o, input(), at)
    const ttn = o.delivery.ttn
    o.status = 'shipped'
    expect(refused(store.update(d, o, client, input({ recipient: 'Олена Коваль', kind: 'locker', point: 'Поштомат №3104 · вул. Саксаганського, 40', declared: 10, seats: [{ ...seat, weight: 5 }] })))).toBe('ok')
    expect(store.shipmentOf(d, o, client)).toMatchObject({ ttn, recipient: 'Олена Коваль', kind: 'locker', declared: 4860, seats: [seat] })
    expect(o.delivery.point).toBe('поштомат №3104')
    expect(refused(store.remove(d, o))).toBe('Відправлену ТТН видалити не можна')
    o.status = 'successful'
    expect(refused(store.update(d, o, client, input()))).toBe('Дані ТТН вже не змінюються')
  })
  it('is deleted before dispatch, then a new one can be made', () => {
    const o = order('W-2481')
    expect(refused(store.remove(d, o))).toBe('ok')
    expect(o.delivery).toMatchObject({ type: 'np', ttn: null, city: 'Київ' })
    expect(refused(store.create(d, o, input(), at))).toBe('ok')
  })
  it('a parcel with a courier cannot change', () => {
    expect((['created', 'transit', 'arrived', 'courier', 'refused'] as const).map(editScope)).toEqual(['all', 'recipient', 'recipient', 'none', 'none'])
    expect(shortPoint({ kind: 'address', point: '' })).toBe('адресна')
  })
})

it('Code 128 C: start, seven pairs, checksum, stop', () => {
  const w = code128('20450987654321')
  expect(w).toHaveLength(9 * 6 + 7)
  expect(w.reduce((a, b) => a + b, 0)).toBe(9 * 11 + 13)
  expect(code128('123')).toEqual([])
})
