import { beforeEach, describe, expect, it, vi } from 'vitest'

import { basisOf } from '@/features/print-forms/model'
import { buildSheet, DEFAULT_PAY, diffSections, nextNumber, places, plainText, serviceWords, stateOn, termsError, termsOn, termValues, toClauses } from '@/features/contracts/model'
import type { Contract, PayTerms, Terms } from '@/features/contracts/types'
import type { Result } from '../mergedStore'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { resetDb } = await import('../db')
const store = await import('../contractStore')
const merged = await import('../mergedStore')
const { orderDoc, sellersOf } = await import('../printStore')
const texts = await import('../data/contractTexts')
const live = () => import('../db').then((m) => m.db)
let db: Awaited<ReturnType<typeof live>>

const at = new Date(2026, 10, 25, 14, 20)
const today = '2026-11-25'
const terms = (pay: Partial<PayTerms> = {}, limit = 40_000): Terms => ({ pay: { ...DEFAULT_PAY, ...pay }, limit, until: '2027-12-31' })
const must = <T,>(r: Result<T>): T => {
  if (!r.ok) throw new Error(r.detail)
  return r.value
}
const company = (name: string) => db.clientCompanies.find((c) => c.name === name)!
const byNumber = (n: string) => db.contractBook.contracts.find((c) => c.number === n)!
/** everything a contract needs to be sent */
function fill() {
  for (const c of db.ownCompanies) Object.assign(c, { code: '1', vatCode: '1', address: 'адреса', director: 'Директор', accounts: [{ id: 'a', iban: 'UA1', isMain: true }] })
  Object.assign(db.contractBook.settings, { site: 'site.ua', email: 'a@site.ua' })
  for (const t of db.contractBook.templates) t.sections = t.sections.map((s) => ({ ...s, clauses: s.clauses.map((c) => c.replace(/\[[^\]]+\]/g, '10')) }))
}
function newContract(buyer = 'ФОП Кравчук М. П.', t = terms()) {
  return must(store.create(db, { buyerId: company(buyer).id, sellerId: db.ownCompanies[0].id, templateId: 'sale', terms: t, prolong: false }, at, 'Олена'))
}
function signed(buyer?: string, t?: Terms) {
  const c = newContract(buyer, t)
  must(store.send(db, c, undefined, { channel: 'paper' }, at, ''))
  return must(store.sign(db, c, undefined, { date: today }, at, ''))
}

beforeEach(async () => {
  resetDb()
  db = await live()
  store.syncAll(db, at)
})

describe('model', () => {
  it('numbers go on within the year', () => {
    expect(nextNumber(['08/2025', '09/2026', '21/2026'], 2026)).toBe('22/2026')
    expect(nextNumber(['21/2026'], 2027)).toBe('01/2027')
  })
  it('state follows from the dates', () => {
    const c = { state: 'signed', terms: { ...terms(), until: '2026-12-31' }, prolong: false, end: null, addenda: [] } as unknown as Contract
    expect(stateOn(c, '2026-10-01', 60)).toBe('signed')
    expect(stateOn(c, today, 60)).toBe('soon')
    expect(stateOn(c, '2027-01-01', 60)).toBe('ended')
    expect(stateOn({ ...c, prolong: true }, '2028-02-01', 60)).toBe('signed')
    expect(termsOn({ ...c, prolong: true }, '2028-02-01').until).toBe('2028-12-31')
    expect(stateOn({ ...c, end: { date: today, reason: 'agreed' } }, today, 60)).toBe('ended')
  })
  it('wrong terms', () => {
    expect(termsError(terms(), today)).toBeNull()
    expect(termsError(terms({ kind: 'sum', amount: 50_000 }), today)).toBe('Ліміт боргу менший за суму рахунку')
    expect(termsError(terms({ kind: 'parts', advance: 100 }), today)).toMatch('Наперед')
    expect(termsError(terms({ kind: 'prepay' }, 0), today)).toBeNull()
    expect(termsError(terms({ days: 0 }), today)).toMatch('Днів')
  })
  it('the clause about the payment follows the terms', () => {
    const text = (pay: Partial<PayTerms>) => {
      const t = terms(pay)
      return buildSheet({ title: '', sections: texts.contractSections(), values: termValues(t, false), pay: t.pay }).sections[2].clauses.map(plainText).join(' ').replace(/\s/g, ' ')
    }
    expect(text({ kind: 'sum', amount: 40_000 })).toContain('досягне 40 000 грн')
    expect(text({ kind: 'deferral', days: 1 })).toContain('протягом 1 календарного дня')
    expect(text({ kind: 'period', days: 5 })).toContain('за календарний місяць. Покупець сплачує рахунок протягом 5 робочих днів')
    expect(text({ kind: 'prepay' })).not.toContain('не може перевищувати')
  })
  it('texts say nothing of services and keep the open places', () => {
    for (const s of [texts.offerSections(), texts.contractSections(), texts.addendumSections()]) expect(serviceWords(s)).toEqual([])
    expect(serviceWords([{ id: '1', title: 'Надання послуг', clauses: ['Виконані роботи', 'робочих днів, обробляє, роботодавець'] }])).toEqual(['послуг', 'роботи'])
    expect(places(texts.offerSections()).find((p) => p.section === 7)?.text).toBe('[кількість]')
  })
  it('clauses and the difference of two texts', () => {
    expect(toClauses('Один\nрядок\n\n\n Другий ')).toEqual(['Один рядок', 'Другий'])
    const a = [{ id: '1', title: 'A', clauses: ['x', 'y', 'z'] }, { id: '2', title: 'B', clauses: ['b'] }]
    expect(diffSections(a, a)).toEqual([])
    expect(diffSections(a, [{ id: '1', title: 'A', clauses: ['x', 'new', 'z'] }]).map((s) => s.lines.map((l) => `${l.kind[0]}${l.text}`))).toEqual([['sx', 'anew', 'ry', 'sz'], ['rb']])
  })
})

describe('a contract gives its terms only when it is signed', () => {
  it('draft → sent → signed', () => {
    fill()
    const c = newContract()
    const id = c.buyerId
    expect([c.number, company('ФОП Кравчук М. П.').contract]).toEqual(['23/2026', null])
    must(store.send(db, c, undefined, { channel: 'email', email: 'a@b.ua' }, at, ''))
    expect(merged.onContract(db, id)).toBe(false)
    expect(store.patch(db, c, { number: '40/2026' }, at, '')).toMatchObject({ ok: false, status: 409 })
    expect(store.sign(db, c, undefined, { date: '2026-11-26' }, at, '')).toMatchObject({ ok: false, status: 422 })
    must(store.sign(db, c, undefined, { date: today }, at, ''))
    expect(merged.payerOf(db, id)?.rule).toEqual({ kind: 'period', every: 'month' })
    expect(store.recall(c, undefined, at, '')).toMatchObject({ ok: false })
  })
  it('missing requisites and open places stop the sending', () => {
    Object.assign(db.ownCompanies[0], { code: '', address: '' })
    db.contractBook.settings.site = ''
    db.contractBook.templates[0].sections = texts.contractSections()
    const c = newContract()
    expect(store.viewOf(db, c, at).problems.map((p) => p.kind)).toEqual(['seller', 'office', 'places'])
    expect(store.send(db, c, undefined, { channel: 'paper' }, at, '')).toMatchObject({ ok: false, status: 409 })
    fill()
    expect(store.viewOf(db, c, at).problems).toEqual([])
    expect(store.send(db, c, undefined, { channel: 'edo' }, at, '')).toMatchObject({ ok: false, detail: 'Вчасно.ЕДО не підключено' })
  })
  it('the test data is enough to send a contract', () => {
    must(store.send(db, newContract(), undefined, { channel: 'paper' }, at, ''))
    // the return rule is new: the published versions do not have it
    const has = (s: object) => JSON.stringify(s).includes('виготовлення вже почато')
    expect([store.offerDraft(db).sections, ...db.contractBook.versions.map((v) => v.sections)].map(has)).toEqual([true, false, false])
  })
  it('the sent text does not change with the company card', () => {
    fill()
    const c = newContract()
    must(store.send(db, c, undefined, { channel: 'paper' }, at, ''))
    const before = JSON.stringify(store.viewOf(db, c, at).sheet)
    db.ownCompanies[0].address = 'інша'
    db.contractBook.templates[0].sections = []
    expect(JSON.stringify(store.viewOf(db, c, at).sheet)).toBe(before)
  })
  it('one contract for a buyer, unique numbers, only a draft is deleted', () => {
    const c = newContract()
    expect(store.create(db, { buyerId: c.buyerId, sellerId: c.sellerId, templateId: 'sale', terms: terms(), prolong: true }, at, '')).toMatchObject({ ok: false, status: 409 })
    expect(store.patch(db, c, { number: '№ 21/2026' }, at, '')).toMatchObject({ ok: false, status: 409 })
    expect(store.remove(db, byNumber('21/2026'))).toMatchObject({ ok: false })
    must(store.remove(db, c))
    expect(newContract().number).toBe('23/2026')
    // the old one has ended by its date
    expect(store.liveOf(db, byNumber('05/2025').buyerId, at)).toBeUndefined()
  })
  it('own text of the contract; services are refused', () => {
    const c = newContract()
    expect(store.patch(db, c, { sections: [{ id: '1', title: 'Предмет', clauses: ['Надання послуг друку'] }] }, at, '')).toMatchObject({ ok: false, status: 422 })
    must(store.patch(db, c, { sections: [{ id: '1', title: 'Предмет', clauses: ['Товар'] }] }, at, ''))
    expect(store.viewOf(db, c, at)).toMatchObject({ ownText: true })
    must(store.patch(db, c, { sections: db.contractBook.templates[0].sections }, at, ''))
    expect(c.sections).toBeNull()
  })
})

describe('what the terms do', () => {
  const order = (buyerId: string, sum: number) => Object.assign(structuredClone(db.orders[0]), { id: crypto.randomUUID(), number: 'O-9999', customer_id: buyerId, status: 'pending', payment_status: 'pending', payment_method: 'bank', total_price: sum.toFixed(2), super_order_id: null, is_reprint: false })
  it('period and sum collect the orders, the others pay each on its own', () => {
    fill()
    const c = signed()
    const o = order(c.buyerId, 100)
    db.orders.unshift(o)
    expect(merged.autoCollect(db, o, at)?.rule).toEqual({ kind: 'period', every: 'month' })
    const d = signed('Кондитерська «Мед і Мак»', terms({ kind: 'deferral' }))
    const o2 = order(d.buyerId, 100)
    db.orders.unshift(o2)
    expect(merged.autoCollect(db, o2, at)).toBeNull()
    expect(store.startBlock(db, o2, at)).toBeNull()
  })
  it('without a contract and with the prepayment nothing starts unpaid', () => {
    fill()
    const c = signed(undefined, terms({ kind: 'prepay' }))
    const o = order(c.buyerId, 100)
    db.orders.unshift(o)
    expect(store.startBlock(db, o, at)?.text).toContain('передоплата 100 %')
    expect(merged.onContract(db, c.buyerId)).toBe(false)
    expect(store.startBlock(db, { ...o, customer_id: 'x' }, at)?.text).toBe('Немає оплати (публічна оферта)')
  })
  it('parts wait for the first one', () => {
    fill()
    const c = signed(undefined, terms({ kind: 'parts', advance: 50 }))
    const o = order(c.buyerId, 100)
    db.orders.unshift(o)
    expect(store.startBlock(db, o, at)).toMatchObject({ adminMay: false })
    db.money.payments.push({ ...db.money.payments[0], id: 'p', orderId: o.id, amount: 50, canceled: null, refunds: [] })
    expect(store.startBlock(db, o, at)).toBeNull()
  })
  it('a debt above the limit is for the admin', () => {
    const c = byNumber('19/2026')
    const row = store.rowOf(db, c, at)
    expect(row).toMatchObject({ debt: 9350, over: true })
    const o = db.orders.find((x) => x.customer_id === c.buyerId && x.payment_status === 'pending')!
    expect(store.startBlock(db, o, at)).toMatchObject({ adminMay: true })
  })
  it('a contract is the basis of the documents of its own seller', () => {
    const c = byNumber('08/2025')
    const o = db.orders.find((x) => x.customer_id === c.buyerId)!
    const doc = { ...orderDoc(db, o, { contact_id: null, payer_company_id: c.buyerId }, []), receipts: [] }
    const seller = (id: string) => sellersOf(db).find((s) => s.id === id)!
    expect(basisOf(doc, 'invoice', seller(c.sellerId))).toContain('Договір № 08/2025 від 15.09.2025')
    expect(basisOf(doc, 'invoice', seller(db.ownCompanies[0].id))).toContain('Публічна оферта')
  })
})

describe('addendum and end', () => {
  it('new terms wait for the signature and for their day, the open super-order follows', () => {
    fill()
    const c = signed()
    const s = must(merged.create(db, { payerId: c.buyerId, title: null, managerName: '', orderIds: [] }, at, ''))
    const next = terms({ kind: 'sum', amount: 10_000 })
    must(store.addAddendum(db, c, { from: '2026-12-01', terms: next }, at, ''))
    const a = c.addenda[0]
    expect(store.addAddendum(db, c, { from: '2026-12-01', terms: terms({}, 1) }, at, '')).toMatchObject({ ok: false, status: 409 })
    must(store.send(db, c, a, { channel: 'paper' }, at, ''))
    must(store.sign(db, c, a, { date: today }, at, ''))
    expect(store.viewOf(db, c, at).terms.pay.kind).toBe('period')
    store.syncAll(db, new Date(2026, 11, 1, 9))
    expect(s.rule).toEqual({ kind: 'sum', amount: 10_000 })
    expect(store.viewOf(db, c, new Date(2026, 11, 1)).ownTerms.pay.kind).toBe('period')
  })
  it('the limit counts only under a signed contract', () => {
    const over = (no: string) => store.rowOf(db, db.contractBook.contracts.find((c) => c.number === no)!, at)
    expect(over('19/2026')).toMatchObject({ state: 'signed', over: true })
    const draft = over('22/2026')
    expect(draft.debt).toBeGreaterThan(draft.terms.limit)
    expect(draft).toMatchObject({ state: 'draft', over: false })
  })
  it('after the end the buyer is back on the offer', () => {
    fill()
    const c = signed()
    must(store.end(db, c, { date: today, reason: 'agreed' }, at, ''))
    expect(merged.payerOf(db, c.buyerId)?.contract).toBeNull()
    expect(store.end(db, c, { date: today, reason: 'agreed' }, at, '')).toMatchObject({ ok: false })
    expect(store.addAddendum(db, c, { from: today, terms: terms({}, 1) }, at, '')).toMatchObject({ ok: false })
  })
})

describe('public offer', () => {
  const publish = (p: object = {}) => store.publishOffer(db, { from: '2026-12-01', reviewedBy: 'Юрист', reviewed: true, ...p }, at, 'Володимир')
  it('open places, requisites and the lawyer stop the publication', () => {
    expect(publish()).toMatchObject({ ok: false, status: 409 })
    fill()
    const draft = store.offerDraft(db)
    must(store.saveOffer(db, draft.sections.map((s) => ({ ...s, clauses: s.clauses.map((c) => c.replace(/\[[^\]]+\]/g, '10')) })), at))
    expect(publish({ reviewed: false })).toMatchObject({ ok: false, status: 422 })
    expect(publish({ from: '2026-11-01' })).toMatchObject({ ok: false, status: 422 })
    must(publish())
    expect(store.offerRows(db, at).map((r) => [r.version, r.state])).toEqual([[4, 'planned'], [3, 'valid'], [2, 'old']])
    expect(store.offerOn(db, '2026-12-01')?.version).toBe(4)
    expect(store.offerDraft(db).version).toBe(5)
  })
  it('an order keeps the version of its day', () => {
    const rows = store.offerRows(db, at).filter((r) => r.orders !== null)
    expect(rows.every((r) => r.orders! > 0)).toBe(true)
    const o = db.orders.find((x) => x.payment_status === 'paid' && x.contact_id === null && !db.contractBook.contracts.some((c) => c.buyerId === x.customer_id) && x.created_at > '2026-10-02') ?? db.orders.find((x) => x.payment_status === 'paid')!
    const contact = db.members.find((m) => m.company_id === o.customer_id)?.contact_id ?? o.customer_id
    for (const a of store.acceptances(db, contact)) expect(a.version).toBe(a.at.slice(0, 10) >= '2026-10-01' ? 3 : 2)
  })
})
