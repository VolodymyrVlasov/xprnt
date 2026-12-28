/** Import from BAF: reading the lists, conversion rules, writing, repeated import, the order made from an old one. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { guessKind, lacking, FIELDS } from '@/features/baf/fields'
import { bodyOf, checkAll, type Drafts, draftsOf, type ItemDraft, SAMPLES, skippedRows, type Source, type Whom } from '@/features/baf/model'
import type { BafKind } from '@/features/baf/types'
import { amount, dateOf, documentOf, isClosed, personOf, phonesOf, rollWidthOf, sheetOf } from '@/features/baf/values'
import { bafDiscount, type BafSource } from '@/features/order-new/baf'
import { guessMapping } from '@/features/import/columns'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { resetDb } = await import('../db')
const { importBaf, indexOf, bafView, bafOrdersOf } = await import('../bafStore')
const { SUPPLIERS } = await import('../data/nomenclature')
const { nomState } = await import('../nomenclatureStore')
const { drawerOf, incomeOf, moneyOf, moveCash, orderReturn, returnOrder } = await import('../moneyStore')
const { generateItems } = await import('../data/orderDoc')
const { search } = await import('../searchStore')
const live = () => import('../db').then((m) => m.db)

let db: Awaited<ReturnType<typeof live>>
let nom: { state: typeof nomState; suppliers: typeof SUPPLIERS }
const at = new Date(2026, 11, 28)
const none = new Map<string, boolean>()

beforeEach(async () => {
  resetDb()
  db = await live()
  nom = { state: structuredClone(nomState), suppliers: structuredClone(SUPPLIERS) }
})
const nomIndex = () => indexOf(db, nom)
const source = (rows: string[][]): Source => {
  const kind = guessKind(rows[0])
  const mapping = guessMapping(rows[0], FIELDS[kind])
  expect(lacking(kind, mapping)).toEqual([])
  return { kind, rows: rows.slice(1), mapping }
}
const drafts = (whom: Whom = 'buyers', kinds: BafKind[] = ['clients', 'items', 'orders', 'lines']) => draftsOf(kinds.map((k) => source(SAMPLES[k].rows)), nomIndex(), whom)
const check = (d: Drafts, picks = none) => checkAll(d, indexOf(db, nom), picks)
const run = (d: Drafts) => importBaf(db, nom, bodyOf(check(d)), at)

describe('cells', () => {
  it('numbers, dates, documents', () => {
    expect(['1 120,00 ₴', '1,120.00', '14 пач', '-3', '', '—', '3.906.000,5'].map(amount)).toEqual([1120, 1120, 14, -3, null, null, 3906000.5])
    expect(['22.12.2026 14:05:11', '22.12.2026', '2026-12-22', '46378.5', '31.02.2026', 'вчора'].map(dateOf)).toEqual(['2026-12-22T14:05', '2026-12-22T00:00', '2026-12-22T00:00', '2026-12-22T12:00', null, null])
    expect(documentOf('Замовлення покупця ПФ-004218 від 22.12.2026 14:05')).toEqual({ number: 'ПФ-004218', date: '2026-12-22T14:05' })
    expect(documentOf('ПФ-004218')).toEqual({ number: 'ПФ-004218', date: null })
  })
  it('people, phones, sizes, states', () => {
    expect(personOf('ФОП Гнатюк М.І.')).toEqual({ last: 'Гнатюк', first: 'М.І.', sure: true })
    expect(personOf('Савчук').sure).toBe(false)
    expect(phonesOf('(050) 000-00-12, 0500000034')).toEqual(['+380500000012', '+380500000034'])
    expect(phonesOf('вн. 12')).toEqual(['вн. 12'])
    expect([sheetOf('Папір SRA3'), sheetOf('Картон 700х1000'), sheetOf('Плівка 1,37')]).toEqual([[320, 450], [700, 1000], null])
    expect([rollWidthOf('Плівка біла глянець 1,37'), rollWidthOf('Банер 440 г')]).toEqual([1370, null])
    expect(['Закрито', 'Виконано', 'Виконується', 'Не закрито', 'У роботі'].map(isClosed)).toEqual([true, true, false, false, false])
  })
})

describe('lists', () => {
  it('are told apart by their columns', () => {
    for (const k of ['clients', 'items', 'orders', 'lines'] as const) expect(guessKind(SAMPLES[k].rows[0])).toBe(k)
    expect(guessKind(['Код', 'Найменування'])).toBe('clients')
  })
  it('an order needs a client in one of two columns', () => {
    const rows = [['Номер', 'Дата', 'Сума']]
    expect(lacking('orders', guessMapping(rows[0], FIELDS.orders))).toEqual(['Клієнт'])
  })
})

describe('clients', () => {
  it('become a contact, a company or both', () => {
    const c = check(drafts()).clients
    expect(c.map((x) => [x.d.code, x.make, x.state])).toEqual([
      ['000001204', 'both', 'check'],
      ['000001205', 'contact', 'new'],
      ['000001206', 'company', 'check'],
      ['000001311', 'merge', 'double'],
      ['000000001', 'skip', 'skip'],
      ['000001312', 'contact', 'error'],
    ])
    expect(c[0].d.contact).toMatchObject({ last: 'Гнатюк', first: 'Марія', phones: ['+380500000012'] })
    expect(c[0].d.company.name).toBe('ФОП Гнатюк Марія Іванівна')
    expect(c[5].reason).toBe('Немає телефону')
  })
  it('suppliers go to the directory of the nomenclature', () => {
    const d = drafts('suppliers')
    expect(d.clients.map((x) => x.natural)).toEqual(['supplier'])
    const people = db.contacts.length
    expect(run({ ...d, items: [], orders: [] }).suppliers).toEqual({ created: 1, updated: 0 })
    expect(db.contacts.length).toBe(people)
    expect(nom.suppliers.at(-1)!.name).toBe('Папір-Трейд')
  })
  it('a duplicate in the system is offered for merging and only adds data', () => {
    const known = db.contacts.find((c) => c.points.some((p) => p.kind === 'phone' && /^\+380\d{9}$/.test(p.value)))!
    const phone = known.points.find((p) => p.kind === 'phone')!.value
    const d = draftsOf([source([['Код', 'Найменування', 'Телефон', 'E-mail'], ['77', 'Інша Назва', phone, 'new@example.com']])], nomIndex(), 'buyers')
    const [c] = check(d).clients
    expect([c.state, c.make, c.match?.id]).toEqual(['double', 'merge', known.id])
    const { name } = known
    expect(run(d).clients).toEqual({ created: 0, updated: 1 })
    expect(known.name).toBe(name)
    expect(known.points.some((p) => p.value === 'new@example.com')).toBe(true)
    // the second time it is known by the code
    expect(check(d).clients[0].state).toBe('update')
  })
  it('one phone on two companies keeps both companies', () => {
    const d = draftsOf([source([['Код', 'Найменування', 'Телефон', 'Код за ЄДРПОУ', 'Контактна особа'], ['1', 'ТОВ «Один»', '0500000077', '11111111', 'Петренко Ольга'], ['2', 'ТОВ «Два»', '0500000077', '22222222', 'Петренко Ольга']])], nomIndex(), 'buyers')
    const people = db.contacts.length
    run(d)
    expect(db.contacts.length).toBe(people + 1)
    const id = db.contacts.at(-1)!.id
    expect(db.members.filter((m) => m.contact_id === id).map((m) => db.clientCompanies.find((c) => c.id === m.company_id)!.name)).toEqual(['ТОВ «Один»', 'ТОВ «Два»'])
  })
})

describe('nomenclature', () => {
  const by = (d: Drafts, code: string) => d.items.find((i) => i.code === code)!
  const set = (d: Drafts, code: string, p: Partial<ItemDraft>): Drafts => ({ ...d, items: d.items.map((i) => (i.code === code ? { ...i, ...p } : i)) })
  it('guesses the group, leaves services out, asks for the size of a pack', () => {
    const c = check(drafts()).items
    const row = (code: string) => c.find((x) => x.d.code === code)!
    expect(row('НМ-00121').d.groupId).toBe('g-mondi')
    expect(row('НМ-00121').reason).toBe('Вкажіть кількість у пачці')
    expect(row('НМ-00122')).toMatchObject({ cost: 7.12, stock: 750, state: 'check' })
    // «Плівка» and «Плівка DTF», three groups of cups: a person decides
    expect([row('НМ-00208').d.groupId, row('НМ-00311').d.groupId]).toEqual([null, null])
    expect(row('НМ-00002').state).toBe('skip')
    expect(row('НМ-00415').reason).toBe('Виберіть групу')
  })
  it('counts a roll in square metres when the group does', () => {
    const d = set(drafts(), 'НМ-00208', { groupId: 'g-film' })
    expect(check(d).items.find((x) => x.d.code === 'НМ-00208')).toMatchObject({ cost: 70.07, stock: 38 })
  })
  it('writes no prices; a repeated import changes only cost and stock', () => {
    const d = set(drafts(), 'НМ-00121', { per: 250 })
    run(d)
    const item = nom.state.items.find((i) => i.bafCode === 'НМ-00121')!
    expect(item).toMatchObject({ cost: { value: 4.48, currency: 'UAH' }, tiers: null, finishing: null, sizes: [{ w: 320, h: 450, stock: 3500 }] })
    item.name = 'Моя назва'
    const again = set(d, 'НМ-00121', { bafCost: 1250, bafStock: 2 })
    expect(by(again, 'НМ-00121').bafStock).toBe(2)
    run(again)
    expect(item).toMatchObject({ name: 'Моя назва', cost: { value: 5 }, sizes: [{ stock: 500 }] })
    expect(nom.state.items.filter((i) => i.bafCode === 'НМ-00121')).toHaveLength(1)
  })
})

describe('orders', () => {
  it('closed ones are history, the client comes from the same import', () => {
    const c = check(drafts()).orders
    expect(c.map((x) => [x.d.number, x.how, x.state])).toEqual([
      ['ПФ-004218', 'open', 'new'],
      ['ПФ-004217', 'open', 'new'],
      ['ПФ-004102', 'history', 'new'],
      ['ПФ-004087', 'history', 'new'],
      ['ПФ-003950', 'history', 'error'],
      ['ПФ-003911', 'skip', 'skip'],
    ])
    expect(c[0].d.lines).toHaveLength(2)
    expect(c[4].reason).toBe('Клієнта не знайдено')
  })
  it('an order waits for its client: a client switched off stops it', () => {
    const c = check(drafts(), new Map([['c:000001205', false]])).orders
    expect(c.find((x) => x.d.number === 'ПФ-004217')).toMatchObject({ state: 'error', reason: 'Клієнт не імпортується' })
  })
  it('writes them apart from ours, once, without money', () => {
    const [orders, payments] = [db.orders.length, db.money.payments.length]
    const d = drafts()
    expect(run(d).orders).toEqual({ created: 4, updated: 0 })
    expect(run(d).orders).toEqual({ created: 0, updated: 4 })
    expect(db.bafOrders).toHaveLength(4)
    expect([db.orders.length, db.money.payments.length]).toEqual([orders, payments])
    const maria = db.contacts.find((c) => c.name === 'Марія Гнатюк')!
    expect(bafOrdersOf(db, 'contacts', maria.id).map((o) => o.number)).toEqual(['ПФ-004218'])
    expect(bafView(db, db.bafOrders[0])).toMatchObject({ contactName: 'Марія Гнатюк', companyName: 'ФОП Гнатюк Марія Іванівна', orderNumber: null })
    // the merged client has the order of its second record
    const oleh = db.contacts.find((c) => c.name === 'Олег Кравець')!
    expect(bafOrdersOf(db, 'contacts', oleh.id).map((o) => o.number)).toEqual(['ПФ-004217', 'ПФ-004087'])
  })
  it('the same number in another year is another order; lines without a date are not guessed', () => {
    const head = ['Номер', 'Дата', 'Контрагент', 'Сума', 'Стан']
    const d = draftsOf([source([head, ['1', '01.02.2025', 'Савчук', '10', 'Закрито'], ['1', '01.02.2026', 'Савчук', '10', 'Закрито'], ['1', '01.02.2026', 'Савчук', '10', 'Закрито']]), source([['Замовлення', 'Товар', 'Кількість', 'Сума'], ['1', 'Візитки', '1', '10']])], nomIndex(), 'buyers')
    expect(d.orders.map((o) => [o.repeated, o.lines.length])).toEqual([[false, 0], [false, 0], [true, 0]])
  })
  it('the report names every row left out', () => {
    expect(skippedRows(check(drafts())).map((r) => r[1])).toEqual(['000000001', '000001312', 'НМ-00121', 'НМ-00208', 'НМ-00311', 'НМ-00002', 'НМ-00415', 'ПФ-003950', 'ПФ-003911'])
  })
})

describe('«Сума як у BAF»', () => {
  it('brings a higher total down, leaves a lower one, waits for every line', () => {
    const line = { id: 'l', title: '', qty: 1, unit: 'шт', sum: 1000, itemId: 'i' as string | null }
    const b: BafSource = { id: 'x', number: 'ПФ-1', total: 1000, paid: 0, lines: [line], same: true }
    expect([bafDiscount(b, 1200.5), bafDiscount(b, 900), bafDiscount({ ...b, same: false }, 1200), bafDiscount({ ...b, lines: [{ ...line, itemId: null }] }, 1200)]).toEqual([200.5, 0, 0, 0])
  })
})

describe('money of the order made from an old one', () => {
  it('what was paid in BAF is received, but needs no receipt', () => {
    const o = { ...db.orders[0], id: 'baf-made', super_order_id: null, total_price: '3400.00', baf: { id: 'x', number: 'ПФ-1', paid: 1000 } }
    db.orders.unshift(o)
    expect(moneyOf(db, o)).toMatchObject({ received: 1000, due: 2400, missing: 0, baf: { number: 'ПФ-1', paid: 1000 } })
  })
})

describe('returning what was paid in BAF', () => {
  const made = (method: 'cash' | 'bank', paid = 1000) => {
    const o = { ...db.orders[0], id: 'baf-made', number: 'O-9001', super_order_id: null, status: 'paid' as const, total_price: '1000.00', payment_method: method, baf: { id: 'x', number: 'ПФ-1', paid, method } }
    db.orders.unshift(o)
    return o
  }
  const items = () => [600, 400].map((price, n) => ({ ...generateItems(db.orders[0])[0], id: `i${n}`, name: `Виріб ${n}`, qty: 10, price, discount: 0 }))
  const back = (o: ReturnType<typeof made>, picked: [string, number][], key = 'k') => returnOrder(db, o, items(), { key, items: picked.map(([id, quantity]) => ({ id, quantity })), reason: 'Брак' }, at, { name: 'Ірина', manual: true })

  it('cash leaves the drawer with a receipt that names the BAF order and asks for no other one', () => {
    const o = made('cash')
    db.money.settings.connections[o.company_id] = { ...db.money.settings.connections[o.company_id], prro: { ...db.money.settings.connections[o.company_id].prro!, state: 'on', error: null } }
    moveCash(db, o.company_id, { kind: 'cashIn', amount: 5000, comment: '' }, at, { name: 'Ірина', manual: true })
    const before = drawerOf(db, o.company_id)
    const r = back(o, [['i0', 5]])
    expect(r).toMatchObject({ ok: true, value: [{ kind: 'return', amount: 300, baf: 'ПФ-1', sourceId: null, state: 'done' }] })
    expect(drawerOf(db, o.company_id)).toBe(before - 300)
    expect(moneyOf(db, o)).toMatchObject({ received: 1000, refunded: 300, fiscalized: 0, missing: 0, baf: { refunded: 300 } })
    // the same request again gives nothing twice; the rest closes the order
    back(o, [['i0', 5]])
    expect(moneyOf(db, o).refunded).toBe(300)
    expect(back(o, [['i0', 6]], 'k2')).toMatchObject({ ok: false, status: 422 })
    back(o, [['i0', 5], ['i1', 10]], 'k3')
    expect([moneyOf(db, o).refunded, o.payment_status]).toEqual([1000, 'refunded'])
    expect(back(o, [['i1', 1]], 'k4')).toMatchObject({ ok: false, detail: 'Чек уже повернено' })
  })
  it('a transfer goes back without a receipt and lowers the income of the year', () => {
    const o = made('bank')
    const c = db.ownCompanies.find((x) => x.id === o.company_id)!
    const income = incomeOf(db, c, 2026)
    const receipts = db.money.receipts.length
    expect(back(o, [['i1', 10]])).toEqual({ ok: true, value: [] })
    back(o, [['i1', 10]])
    expect([db.money.receipts.length, moneyOf(db, o).refunded, incomeOf(db, c, 2026)]).toEqual([receipts, 400, income - 400])
    expect(orderReturn(db, o, items()).lines.map((l) => l.left)).toEqual([10, 0])
  })
})

describe('global search', () => {
  it('finds old orders by number, client and phone, only for those who may open them', () => {
    run(drafts())
    const found = (role: 'admin' | 'prepress', q: string) => search(db, role, q, 50)
    expect(found('admin', 'пф-0042').orders.items.map((o) => [o.number, o.status])).toEqual([['ПФ-004218', null], ['ПФ-004217', null]])
    expect(found('admin', 'гнатюк').orders.items.some((o) => o.number === 'ПФ-004218')).toBe(true)
    expect(found('admin', '050 000 00 34').orders.items.map((o) => o.number)).toEqual(['ПФ-004217', 'ПФ-004087'])
    expect(found('prepress', 'пф-0042').orders.total).toBe(0)
    expect(found('admin', 'гнатюк').clients.items.find((c) => c.kind === 'contacts' && c.name === 'Марія Гнатюк')).toMatchObject({ orders: 1, sum: 3400 })
  })
  it('hides clients and sums from the workshop', () => {
    const o = db.orders.find((x) => x.number === 'W-2481')!
    const r = search(db, 'prepress', o.customer_name, 50)
    expect([r.clients.total, r.orders.total > 0, r.orders.items.every((x) => x.total === null)]).toEqual([0, true, true])
    expect(search(db, 'admin', o.customer_name, 1)).toMatchObject({ clients: { total: 1 }, orders: { items: [{ total: expect.any(Number) }] } })
  })
})
