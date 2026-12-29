/**
 * Rules of contracts and the public offer over the mock data, without HTTP (docs/admin-design/specs/43-contracts-offer.md).
 * The other sections read `contract` of the client: `syncBuyer` writes there the terms valid today, and nothing until
 * the contract is signed.
 */
import { addDays, format, parseISO } from 'date-fns'

import { fullAddress } from '@/features/branches/model'
import { codeLabel, missing, shortName } from '@/features/companies/model'
import type { OwnCompany } from '@/features/companies/types'
import { bareNumber, buildSheet, dayOf, END_REASON, nextNumber, parseNumber, payText, places, ruleOf, serviceWords, type SheetSource, stateOn, termsError, termsOn, termValues, unknownVars, type Values, VARS_OF } from '@/features/contracts/model'
import type { Addendum, Contract, ContractBuyer, ContractDraft, ContractFile, ContractPatch, ContractRow, ContractSettings, ContractState, ContractTemplate, ContractTemplateRow, ContractView, EndReason, OfferAcceptance, OfferDraft, OfferRow, OfferState, OfferVersion, Problem, SendChannel, Settlement, Signable, Terms, TextSection, TextView } from '@/features/contracts/types'
import { cents, MERGED_STATE_LABEL } from '@/features/merged/model'
import { formatDate, formatMoney, plural } from '@/lib/format'
import { ORDER_STATUS_LABEL } from '@/lib/status'
import type { Order } from '@/types'

import { ADDENDUM_PREAMBLE, PREAMBLE } from './data/contractTexts'
import { type MockDb, workshop } from './db'
import { patch as patchMerged, type Result, rowOf as mergedRow } from './mergedStore'
import { moneyOf } from './moneyStore'
import { keyedOn } from './settingsStore'

export interface ContractBook {
  contracts: Contract[]
  templates: ContractTemplate[]
  settings: ContractSettings
  /** the newest first */
  versions: OfferVersion[]
  draft: OfferDraft | null
}
export type ContractDb = Pick<MockDb, 'orders' | 'superOrders' | 'superOrderNo' | 'ownCompanies' | 'clientCompanies' | 'contacts' | 'members' | 'money' | 'history' | 'contractBook'>

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = (status: number, detail: string): Result<never> => ({ ok: false, status, detail })
const SYSTEM = 'Система'

function event(c: Contract, at: Date, author: string, text: string, sub?: string) {
  c.history.push({ id: crypto.randomUUID(), at: at.toISOString(), author, text, sub })
}

// ---------------------------------------------------------------- parties

export const find = (db: ContractDb, id: string) => db.contractBook.contracts.find((c) => c.id === id)
const stateAt = (db: ContractDb, c: Contract, at: Date): ContractState => stateOn(c, dayOf(at), db.contractBook.settings.remindDays)
/** a draft, a sent or a signed contract: a buyer has one at most */
export const liveOf = (db: ContractDb, buyerId: string, at: Date) => db.contractBook.contracts.find((c) => c.buyerId === buyerId && stateAt(db, c, at) !== 'ended')
/** the contract that gives its terms today */
export const validOf = (db: ContractDb, buyerId: string, at: Date) => db.contractBook.contracts.find((c) => c.buyerId === buyerId && ['signed', 'soon'].includes(stateAt(db, c, at)))

function buyerOf(db: ContractDb, id: string) {
  const company = db.clientCompanies.find((c) => c.id === id)
  const own = company ? null : db.contacts.find((c) => c.id === id)
  if (!company && !own) return null
  const people = company ? db.members.filter((m) => m.company_id === id && !m.until).sort((a, b) => Number(b.is_main) - Number(a.is_main)).flatMap((m) => db.contacts.find((c) => c.id === m.contact_id) ?? []) : [own!]
  const email = company?.email || people[0]?.points.find((p) => p.kind === 'email')?.value || null
  return { company, contact: people[0] ?? null, people, email, name: (company ?? own)!.name }
}
type Buyer = NonNullable<ReturnType<typeof buyerOf>>

/** a payer of VAT buys from a payer of VAT — ASSUMPTION; the others from the default company */
function sellerFor(db: ContractDb, b: Buyer): OwnCompany {
  const vat = b.company?.vat === 'Платник ПДВ'
  return (vat && db.ownCompanies.find((c) => c.vat)) || (db.ownCompanies.find((c) => c.isDefault) ?? db.ownCompanies[0])
}
const seller = (db: ContractDb, id: string) => db.ownCompanies.find((c) => c.id === id)

const phoneText = (p: string) => p.replace(/\D/g, '').replace(/^38(?=0\d{9}$)/, '').replace(/^(0800)(\d{3})(\d{3})$/, '$1 $2 $3')
/** what is the same in every text; an empty value leaves a yellow place */
function officeValues(db: ContractDb): Values {
  const b = workshop()
  const { site, email } = db.contractBook.settings
  return { branch_address: `м. ${fullAddress(b)}`, phone: phoneText(b.phone), site: site || '[адреса сайту]', email: email || '[e-mail]' }
}
const fullName = (c: OwnCompany) => (c.form === 'fop' ? `Фізична особа-підприємець ${c.name}` : `ТОВ «${c.name}», від імені якого діє директор ${c.director || '[директор]'}`)
const details = (c: OwnCompany) => {
  const iban = (c.accounts.find((a) => a.isMain) ?? c.accounts[0])?.iban
  return [shortName(c), `${codeLabel(c.form)} ${c.code || '[код]'}`, c.vat && `ІПН ${c.vatCode || '[ІПН]'}`, c.address || '[адреса]', `IBAN ${iban || '[рахунок]'}`].filter(Boolean).join(', ')
}
const buyerDetails = (b: Buyer) => {
  const { company: c } = b
  const phone = c?.phone || b.contact?.points.find((p) => p.kind === 'phone')?.value
  if (!c) return [b.name, phone].filter(Boolean).join(', ')
  return [c.name, `${c.code?.length === 10 ? 'РНОКПП' : 'ЄДРПОУ'} ${c.code || '[код]'}`, c.address || '[адреса]', c.iban && `IBAN ${c.iban}`, phone].filter(Boolean).join(', ')
}

// ---------------------------------------------------------------- debt

const NOT_SOLD: Order['status'][] = ['calculation', 'remind', 'canceled', 'returned']
/** what the buyer owes: super-orders and orders on their own */
export function settlements(db: ContractDb, buyerId: string, at: Date): Settlement[] {
  const merged = db.superOrders
    .filter((s) => s.payerId === buyerId)
    .map((s) => mergedRow(db, s, at))
    .filter((r) => r.due > 0)
    .map((r) => ({ number: r.number, merged: true, text: `${MERGED_STATE_LABEL[r.state].toLowerCase()} · ${r.ordersCount} ${plural(r.ordersCount, ['замовлення', 'замовлення', 'замовлень'])}`, due: r.due }))
  const orders = db.orders
    .filter((o) => o.customer_id === buyerId && !o.super_order_id && !NOT_SOLD.includes(o.status))
    .map((o) => ({ number: o.number, merged: false, text: ORDER_STATUS_LABEL[o.status].toLowerCase(), due: moneyOf(db, o).due }))
    .filter((o) => o.due > 0)
  return [...merged, ...orders]
}
export const debtOf = (db: ContractDb, buyerId: string, at: Date) => cents(settlements(db, buyerId, at).reduce((n, s) => n + s.due, 0))

/**
 * May an unpaid order start? null — yes. A signed contract lets it, except for the prepayment; parts — after the
 * first one; a debt above the limit — only the admin lets it go.
 */
export function startBlock(db: ContractDb, o: Order, at: Date): { text: string; adminMay: boolean } | null {
  if (o.payment_status === 'paid' || Number(o.total_price) <= 0) return null
  const c = validOf(db, o.customer_id, at)
  if (!c) return { text: 'Немає оплати (публічна оферта)', adminMay: false }
  const t = termsOn(c, dayOf(at))
  if (t.pay.kind === 'prepay') return { text: 'Немає оплати (за договором передоплата 100 %)', adminMay: false }
  if (t.pay.kind === 'parts') {
    const need = cents((Number(o.total_price) * t.pay.advance) / 100)
    if (moneyOf(db, o).received < need) return { text: `Наперед потрібно ${formatMoney(need)} (${t.pay.advance} %)`, adminMay: false }
  }
  const debt = debtOf(db, o.customer_id, at)
  return debt > t.limit ? { text: `Борг ${formatMoney(debt)} понад ліміт ${formatMoney(t.limit, 0)}`, adminMay: true } : null
}

// ---------------------------------------------------------------- terms for the other sections

/** writes the terms valid today into the client; open super-orders follow a new condition */
export function syncBuyer(db: ContractDb, buyerId: string, at: Date) {
  const b = buyerOf(db, buyerId)
  const client = b?.company ?? b?.contact
  if (!client) return
  const was = client.contract
  const c = validOf(db, buyerId, at)
  if (!c) {
    if (was && was.type !== 'offer') client.contract = null
    return
  }
  const t = termsOn(c, dayOf(at))
  const billing = ruleOf(t.pay)
  client.contract = { id: c.id, type: 'standard', number: `№ ${c.number}`, date: formatDate(c.date), terms: payText(t.pay), limit: t.limit, billing, pay: t.pay, sellerId: c.sellerId }
  if (!was || was.type === 'offer' || JSON.stringify(was.billing) === JSON.stringify(billing)) return
  for (const s of db.superOrders) if (s.payerId === buyerId && !s.invoice && JSON.stringify(s.rule) === JSON.stringify(was.billing ?? { kind: 'manual' })) patchMerged(s, { rule: billing ?? { kind: 'manual' } }, at, SYSTEM)
}
/** contracts end and addenda come into force with the day, not with a click */
export const syncAll = (db: ContractDb, at: Date) => {
  for (const id of new Set(db.contractBook.contracts.map((c) => c.buyerId))) syncBuyer(db, id, at)
}

// ---------------------------------------------------------------- text

const template = (db: ContractDb, id: string) => db.contractBook.templates.find((t) => t.id === id)
const ofKind = (db: ContractDb, kind: ContractTemplate['kind']) => db.contractBook.templates.find((t) => t.kind === kind)!
const sectionsOf = (db: ContractDb, c: Contract) => c.sections ?? template(db, c.templateId)?.sections ?? []

function partyValues(db: ContractDb, c: Contract): Values {
  const own = seller(db, c.sellerId)!
  const b = buyerOf(db, c.buyerId)!
  return {
    ...officeValues(db),
    contract_no: c.number,
    contract_date: formatDate(c.date),
    seller: fullName(own),
    buyer: b.company ? `${b.name}, від імені якого діє ${c.signer || '[підписує покупець]'}` : b.name,
    vat_text: own.vat ? 'з урахуванням ПДВ' : 'без ПДВ',
    seller_details: `Продавець: ${details(own)}.`,
    buyer_details: `Покупець: ${buyerDetails(b)}.`,
  }
}
const signersOf = (db: ContractDb, c: Contract): [string, string] => {
  const own = seller(db, c.sellerId)!
  return [own.form === 'tov' ? own.director : own.name, c.signer || c.buyerName]
}

const contractSource = (db: ContractDb, c: Contract, sections = sectionsOf(db, c)): SheetSource => ({
  title: template(db, c.templateId)?.title ?? 'Договір № {contract_no}',
  preamble: PREAMBLE,
  sections,
  values: { ...partyValues(db, c), ...termValues(c.terms, c.prolong) },
  pay: c.terms.pay,
  city: `м. ${workshop().city}`,
  date: formatDate(c.date),
  signers: signersOf(db, c),
})
function addendumSource(db: ContractDb, c: Contract, a: Addendum): SheetSource {
  const t = ofKind(db, 'addendum')
  return {
    title: t.title,
    preamble: ADDENDUM_PREAMBLE,
    sections: t.sections,
    values: { ...partyValues(db, c), ...termValues(a.terms, c.prolong), addendum_no: String(a.number), from_date: formatDate(a.from) },
    pay: a.terms.pay,
    city: `м. ${workshop().city}`,
    date: formatDate(a.date),
    signers: signersOf(db, c),
  }
}

const placesText = (n: number) => `Не заповнено місць: ${n}`
export function textProblems(sections: TextSection[], title: string, kind: keyof typeof VARS_OF): Problem[] {
  const words = serviceWords(sections, title)
  const unknown = unknownVars(sections, VARS_OF[kind])
  const open = places(sections).length
  return [
    ...(open ? [{ kind: 'places' as const, text: placesText(open) }] : []),
    ...(words.length ? [{ kind: 'words' as const, text: `У тексті є слова: ${words.join(', ')}. Усе є продажем товару` }] : []),
    ...(unknown.length ? [{ kind: 'places' as const, text: `Невідоме поле {${unknown[0]}}` }] : []),
  ]
}
/** why the text cannot be sent */
function officeProblem(db: ContractDb, sections: TextSection[]): Problem[] {
  const { site, email } = db.contractBook.settings
  const uses = (v: string) => sections.some((s) => s.clauses.some((c) => c.includes(`{${v}}`)))
  const names = [!site && uses('site') && 'адреса сайту', !email && uses('email') && 'e-mail для звернень'].filter(Boolean)
  return names.length ? [{ kind: 'office', text: `Не вказано: ${names.join(', ')}` }] : []
}
function partyProblems(db: ContractDb, c: Contract): Problem[] {
  const own = seller(db, c.sellerId)!
  const b = buyerOf(db, c.buyerId)
  const lost = missing(own)
  const buyer = !b ? ['картка клієнта'] : b.company ? [!b.company.code && 'ЄДРПОУ / ІПН', !b.company.address && 'адреса', !c.signer && 'хто підписує'].filter(Boolean) : []
  return [...(lost.length ? [{ kind: 'seller' as const, text: `Бракує реквізитів ${shortName(own)}: ${lost.join(', ')}` }] : []), ...(buyer.length ? [{ kind: 'buyer' as const, text: `Бракує реквізитів ${c.buyerName}: ${buyer.join(', ')}` }] : [])]
}
const contractProblems = (db: ContractDb, c: Contract) => [...partyProblems(db, c), ...officeProblem(db, sectionsOf(db, c)), ...textProblems(sectionsOf(db, c), '', 'contract')]
const addendumProblems = (db: ContractDb, c: Contract) => [...partyProblems(db, c), ...officeProblem(db, ofKind(db, 'addendum').sections), ...textProblems(ofKind(db, 'addendum').sections, '', 'addendum')]

// ---------------------------------------------------------------- views

export function rowOf(db: ContractDb, c: Contract, at: Date): ContractRow {
  const t = termsOn(c, dayOf(at))
  const debt = debtOf(db, c.buyerId, at)
  const b = buyerOf(db, c.buyerId)
  const own = seller(db, c.sellerId)
  const state = stateAt(db, c, at)
  return {
    id: c.id,
    number: c.number,
    date: c.date,
    buyerId: c.buyerId,
    buyerName: b?.name ?? c.buyerName,
    contactName: b?.company ? (b.contact?.name ?? null) : null,
    sellerId: c.sellerId,
    sellerName: own ? shortName(own) : '—',
    terms: t,
    prolong: c.prolong,
    debt,
    // the limit counts from the signature
    over: (state === 'signed' || state === 'soon') && t.pay.kind !== 'prepay' && debt > t.limit,
    state,
    managerName: c.managerName,
  }
}
export function viewOf(db: ContractDb, c: Contract, at: Date): ContractView {
  const b = buyerOf(db, c.buyerId)
  return {
    ...rowOf(db, c, at),
    buyerKind: b?.company ? 'companies' : 'contacts',
    buyerEmail: b?.email ?? null,
    signers: b?.people.map((p) => p.name) ?? [],
    signer: c.signer,
    templateId: c.templateId,
    ownTerms: c.terms,
    ownText: c.sections !== null,
    sheet: c.frozen ?? buildSheet(contractSource(db, c)),
    problems: c.state === 'draft' ? contractProblems(db, c) : [],
    sent: c.sent,
    signedAt: c.signedAt,
    scan: c.scan,
    end: c.end,
    addenda: c.addenda.map((a) => ({ ...a, sheet: a.frozen ?? buildSheet(addendumSource(db, c, a)), problems: a.state === 'draft' ? addendumProblems(db, c) : [] })),
    files: c.files,
    settlements: settlements(db, c.buyerId, at),
  }
}

export function buyers(db: ContractDb, q: string, at: Date, id?: string): ContractBuyer[] {
  const need = q.trim().toLowerCase()
  const digits = need.replace(/\D/g, '')
  const all = [...db.clientCompanies.map((c) => ({ c, kind: 'companies' as const, code: c.code ?? '' })), ...db.contacts.map((c) => ({ c, kind: 'contacts' as const, code: '' }))]
  return all
    .filter(({ c, code }) => (id ? c.id === id : !c.archived && (c.name.toLowerCase().includes(need) || (digits.length > 3 && code.includes(digits)))))
    .slice(0, 20)
    .map(({ c, kind, code }) => {
      const b = buyerOf(db, c.id)!
      const live = liveOf(db, c.id, at)
      return { id: c.id, kind, name: c.name, sub: kind === 'contacts' ? 'контакт' : [code, b.contact?.name].filter(Boolean).join(' · '), sellerId: sellerFor(db, b).id, contract: live ? { id: live.id, number: live.number } : null }
    })
}

// ---------------------------------------------------------------- a contract from a draft to its end

const numbersOf = (db: ContractDb) => db.contractBook.contracts.map((c) => c.number)
export const freeNumber = (db: ContractDb, at: Date) => nextNumber(numbersOf(db), at.getFullYear())

export function create(db: ContractDb, b: ContractDraft, at: Date, author: string): Result<Contract> {
  const buyer = buyerOf(db, b.buyerId)
  if (!buyer) return fail(422, 'Виберіть покупця')
  const live = liveOf(db, b.buyerId, at)
  if (live) return fail(409, `У покупця вже є договір № ${live.number}`)
  if (!seller(db, b.sellerId)) return fail(422, 'Виберіть продавця')
  if (template(db, b.templateId)?.kind !== 'contract') return fail(422, 'Виберіть шаблон')
  const wrong = termsError(b.terms, dayOf(at))
  if (wrong) return fail(422, wrong)
  const c: Contract = {
    ...{ state: 'draft', sent: null, signedAt: null, scan: null, frozen: null },
    id: crypto.randomUUID(),
    number: freeNumber(db, at),
    date: dayOf(at),
    buyerId: b.buyerId,
    buyerName: buyer.name,
    signer: buyer.contact?.name ?? '',
    sellerId: b.sellerId,
    templateId: b.templateId,
    terms: b.terms,
    prolong: b.prolong,
    sections: null,
    end: null,
    addenda: [],
    files: [],
    managerName: author,
    history: [],
  }
  db.contractBook.contracts.unshift(c)
  event(c, at, author, 'Договір створено', payText(b.terms.pay))
  return ok(c)
}

const draftOnly = (c: Contract) => (c.state === 'draft' ? null : fail(409, 'Договір уже надіслано: поверніть його в чернетку'))

export function patch(db: ContractDb, c: Contract, b: ContractPatch, at: Date, author: string): Result<Contract> {
  const closed = draftOnly(c)
  if (closed) return closed
  const next = { ...c, ...b, number: bareNumber(b.number ?? c.number).trim() }
  if (!parseNumber(next.number)) return fail(422, 'Номер договору: 22/2026')
  if (db.contractBook.contracts.some((x) => x !== c && x.number === next.number)) return fail(409, `Договір № ${next.number} вже є`)
  if (!next.date) return fail(422, 'Вкажіть дату договору')
  if (!seller(db, next.sellerId)) return fail(422, 'Виберіть продавця')
  const wrong = termsError(next.terms, next.date)
  if (wrong) return fail(422, wrong)
  if (next.buyerId !== c.buyerId) {
    const buyer = buyerOf(db, next.buyerId)
    const live = liveOf(db, next.buyerId, at)
    if (!buyer) return fail(422, 'Виберіть покупця')
    if (live) return fail(409, `У покупця вже є договір № ${live.number}`)
    next.buyerName = buyer.name
    if (b.signer === undefined || b.signer === c.signer) next.signer = buyer.contact?.name ?? ''
  }
  if (b.sections) {
    const words = serviceWords(b.sections)
    if (words.length) return fail(422, `У тексті є слова: ${words.join(', ')}. Усе є продажем товару`)
    next.sections = JSON.stringify(b.sections) === JSON.stringify(template(db, next.templateId)?.sections) ? null : b.sections
  }
  const text = next.sections !== c.sections
  Object.assign(c, next)
  event(c, at, author, text ? 'Змінено текст договору' : 'Змінено договір')
  return ok(c)
}

export function remove(db: ContractDb, c: Contract): Result<null> {
  const closed = draftOnly(c)
  if (closed) return closed
  db.contractBook.contracts = db.contractBook.contracts.filter((x) => x !== c)
  return ok(null)
}

const CHANNEL: Record<SendChannel, string> = { edo: 'Вчасно.ЕДО', email: 'e-mail', paper: 'на папері' }
const nameOf = (a?: Addendum) => (a ? `Додаткова угода № ${a.number}` : 'Договір')

/** the same for the contract and for an addendum */
export function send(db: ContractDb, c: Contract, a: Addendum | undefined, b: { channel: SendChannel; email?: string | null }, at: Date, author: string): Result<Contract> {
  const doc: Signable = a ?? c
  if (doc.state !== 'draft') return fail(409, `${nameOf(a)}: уже надіслано`)
  if (b.channel === 'edo' && !keyedOn('edo')) return fail(409, 'Вчасно.ЕДО не підключено')
  const email = b.email?.trim() || null
  if (b.channel === 'email' && !/^\S+@\S+\.\S+$/.test(email ?? '')) return fail(422, 'Вкажіть e-mail покупця')
  const problem = (a ? addendumProblems(db, c) : contractProblems(db, c))[0]
  if (problem) return fail(409, problem.text)
  doc.frozen = buildSheet(a ? addendumSource(db, c, a) : contractSource(db, c))
  doc.state = 'sent'
  doc.sent = { channel: b.channel, email: b.channel === 'email' ? email : null, at: at.toISOString() }
  event(c, at, author, `${nameOf(a)}: надіслано на підпис`, [CHANNEL[b.channel], doc.sent.email].filter(Boolean).join(' · '))
  return ok(c)
}
export function recall(c: Contract, a: Addendum | undefined, at: Date, author: string): Result<Contract> {
  const doc: Signable = a ?? c
  if (doc.state !== 'sent') return fail(409, doc.state === 'signed' ? `${nameOf(a)}: уже підписано` : `${nameOf(a)}: ще не надіслано`)
  Object.assign(doc, { state: 'draft', sent: null, frozen: null } satisfies Partial<Signable>)
  event(c, at, author, `${nameOf(a)}: повернуто в чернетку`)
  return ok(c)
}
export function sign(db: ContractDb, c: Contract, a: Addendum | undefined, b: { date: string; file?: ContractFile | null }, at: Date, author: string): Result<Contract> {
  const doc: Signable = a ?? c
  if (doc.state !== 'sent') return fail(409, `${nameOf(a)}: спершу надішліть на підпис`)
  if (!b.date || b.date < (a ?? c).date) return fail(422, 'Дата підписання раніша за дату документа')
  if (b.date > dayOf(at)) return fail(422, 'Дата підписання ще не настала')
  Object.assign(doc, { state: 'signed', signedAt: b.date, scan: b.file ?? null } satisfies Partial<Signable>)
  // the terms cannot be older than the signature under them
  if (a && a.from < b.date) a.from = b.date
  event(c, at, author, `${nameOf(a)}: підписано ${formatDate(b.date)}`, b.file?.name)
  syncBuyer(db, c.buyerId, at)
  return ok(c)
}

const signedNow = (db: ContractDb, c: Contract, at: Date) => (['signed', 'soon'].includes(stateAt(db, c, at)) ? null : fail(409, 'Договір не діє'))

export function addAddendum(db: ContractDb, c: Contract, b: { from: string; terms: Terms }, at: Date, author: string): Result<Contract> {
  const off = signedNow(db, c, at)
  if (off) return off
  const open = c.addenda.find((a) => a.state !== 'signed')
  if (open) return fail(409, `Додаткова угода № ${open.number} ще не підписана`)
  const today = dayOf(at)
  if (!b.from || b.from < today) return fail(422, 'Умови діють від сьогодні або пізніше')
  const wrong = termsError(b.terms, b.from)
  if (wrong) return fail(422, wrong)
  if (JSON.stringify(b.terms) === JSON.stringify(termsOn(c, b.from))) return fail(422, 'Умови не змінилися')
  const a: Addendum = { id: crypto.randomUUID(), number: Math.max(0, ...c.addenda.map((x) => x.number)) + 1, date: today, from: b.from, terms: b.terms, state: 'draft', sent: null, signedAt: null, scan: null, frozen: null }
  c.addenda.push(a)
  event(c, at, author, `Створено додаткову угоду № ${a.number}`, `${payText(a.terms.pay)} · з ${formatDate(a.from)}`)
  return ok(c)
}
export function removeAddendum(c: Contract, a: Addendum, at: Date, author: string): Result<Contract> {
  if (a.state !== 'draft') return fail(409, `Додаткова угода № ${a.number}: видалити можна лише чернетку`)
  c.addenda = c.addenda.filter((x) => x !== a)
  event(c, at, author, `Видалено чернетку додаткової угоди № ${a.number}`)
  return ok(c)
}

/** the debt stays; new orders go by the offer from this day */
export function end(db: ContractDb, c: Contract, b: { date: string; reason: EndReason }, at: Date, author: string): Result<Contract> {
  const off = signedNow(db, c, at)
  if (off) return off
  if (!b.date || b.date < (c.signedAt ?? c.date)) return fail(422, 'Дата завершення раніша за підписання')
  if (!Object.hasOwn(END_REASON, b.reason)) return fail(422, 'Виберіть причину')
  c.end = { date: b.date, reason: b.reason }
  event(c, at, author, `Договір завершується ${formatDate(b.date)}`, END_REASON[b.reason])
  syncBuyer(db, c.buyerId, at)
  return ok(c)
}

export const MAX_FILE = 20_000_000
export function addFile(c: Contract, f: ContractFile, at: Date, author: string): Result<Contract> {
  if (f.size > MAX_FILE) return fail(422, 'Файл більший за 20 МБ')
  c.files.push(f)
  event(c, at, author, `Додано файл ${f.name}`)
  return ok(c)
}

// ---------------------------------------------------------------- templates and settings

export const templateRows = (db: ContractDb): ContractTemplateRow[] =>
  db.contractBook.templates.map(({ id, kind, name, updatedAt }) => ({
    id,
    kind,
    name,
    updatedAt,
    used: kind === 'contract' ? db.contractBook.contracts.filter((c) => c.templateId === id).length : db.contractBook.contracts.reduce((n, c) => n + c.addenda.length, 0),
  }))

export function saveSettings(db: ContractDb, s: ContractSettings): Result<ContractSettings> {
  if (!s.offerSellers.length || s.offerSellers.some((id) => !seller(db, id))) return fail(422, 'Виберіть продавців оферти')
  if (s.email && !/^\S+@\S+\.\S+$/.test(s.email)) return fail(422, 'Перевірте e-mail')
  if (!(Number.isInteger(s.remindDays) && s.remindDays >= 1 && s.remindDays <= 365)) return fail(422, 'Нагадати за: від 1 до 365 днів')
  const wrong = termsError({ pay: s.defaults.pay, limit: s.defaults.limit, until: '9999-12-31' }, '')
  if (wrong) return fail(422, wrong)
  db.contractBook.settings = { ...s, site: s.site.trim().replace(/^https?:\/\//, '').replace(/\/$/, ''), email: s.email.trim() }
  return ok(db.contractBook.settings)
}

/** a sample contract shows how the template looks */
export function templateText(db: ContractDb, t: ContractTemplate, sections = t.sections): TextView {
  return {
    title: t.name,
    sections,
    sheet: buildSheet({ title: t.title, preamble: t.kind === 'contract' ? PREAMBLE : ADDENDUM_PREAMBLE, sections, values: officeValues(db) }),
    problems: textProblems(sections, t.title, t.kind),
    before: null,
  }
}
const textError = (sections: TextSection[], title: string): Result<never> | null => {
  if (!sections.length) return fail(422, 'Текст порожній')
  const empty = sections.findIndex((s) => !s.title.trim() || !s.clauses.length)
  if (empty >= 0) return fail(422, `Розділ ${empty + 1}: вкажіть назву й текст`)
  const words = serviceWords(sections, title)
  return words.length ? fail(422, `У тексті є слова: ${words.join(', ')}. Усе є продажем товару`) : null
}
export function saveTemplate(t: ContractTemplate, sections: TextSection[], at: Date): Result<ContractTemplate> {
  const wrong = textError(sections, t.title)
  if (wrong) return wrong
  Object.assign(t, { sections, updatedAt: at.toISOString() })
  return ok(t)
}
export function copyTemplate(db: ContractDb, name: string, at: Date): Result<ContractTemplate> {
  const title = name.trim()
  if (!title) return fail(422, 'Вкажіть назву шаблону')
  if (db.contractBook.templates.some((t) => t.name.toLowerCase() === title.toLowerCase())) return fail(409, 'Такий шаблон уже є')
  const t: ContractTemplate = { ...structuredClone(ofKind(db, 'contract')), id: crypto.randomUUID(), name: title, updatedAt: at.toISOString() }
  db.contractBook.templates.push(t)
  return ok(t)
}
export const contractText = (db: ContractDb, c: Contract, sections = sectionsOf(db, c)): TextView => ({ title: `Договір № ${c.number}`, sections, sheet: buildSheet(contractSource(db, c, sections)), problems: [...officeProblem(db, sections), ...textProblems(sections, '', 'contract')], before: null })

// ---------------------------------------------------------------- public offer

/** the version valid on this day */
export const offerOn = (db: ContractDb, day: string) => db.contractBook.versions.filter((v) => v.from <= day).sort((a, b) => b.from.localeCompare(a.from))[0] ?? null
const newest = (db: ContractDb) => [...db.contractBook.versions].sort((a, b) => b.version - a.version)

export function offerRows(db: ContractDb, at: Date): OfferRow[] {
  const day = dayOf(at)
  const valid = offerOn(db, day)
  const list = newest(db)
  const { draft } = db.contractBook
  const under = new Set(db.contractBook.contracts.filter((c) => c.state === 'signed').map((c) => c.buyerId))
  const orders = db.orders.filter((o) => !NOT_SOLD.includes(o.status) && !under.has(o.customer_id)).map((o) => dayOf(new Date(o.created_at)))
  const rows = list.map((v, i): OfferRow => {
    const to = i ? format(addDays(parseISO(list[i - 1].from), -1), 'yyyy-MM-dd') : null
    const state: OfferState = v === valid ? 'valid' : v.from > day ? 'planned' : 'old'
    return { version: v.version, from: v.from, to, state, publishedBy: v.publishedBy, reviewedBy: v.reviewedBy, orders: orders.filter((d) => d >= v.from && (!to || d <= to)).length }
  })
  return draft ? [{ version: draft.version, from: null, to: null, state: 'draft', publishedBy: null, reviewedBy: null, orders: null }, ...rows] : rows
}

function offerSheet(db: ContractDb, title: string, sections: TextSection[], from: string | null) {
  const sellers = db.contractBook.settings.offerSellers.flatMap((id) => seller(db, id) ?? [])
  const names = sellers.map((c) => (c.form === 'fop' ? `ФОП ${c.name}` : `ТОВ «${c.name}»`))
  const values: Values = { ...officeValues(db), sellers: names.join(names.length > 2 ? ', ' : ' і '), sellers_details: `${sellers.map(details).join('; ')}.`, ...(from && { offer_date: formatDate(from) }) }
  return buildSheet({ title, sections, values })
}
/** the draft of the next version; the first reading copies the newest text */
export function offerDraft(db: ContractDb): OfferDraft {
  const last = newest(db)[0]
  return (db.contractBook.draft ??= { version: (last?.version ?? 0) + 1, title: last?.title ?? '', sections: structuredClone(last?.sections ?? []), updatedAt: null })
}
export function offerText(db: ContractDb, at: Date, sections = offerDraft(db).sections): TextView {
  const d = offerDraft(db)
  const valid = offerOn(db, dayOf(at))
  const lost = db.contractBook.settings.offerSellers.flatMap((id) => seller(db, id) ?? []).filter((c) => missing(c).length)
  return {
    title: `Публічна оферта: версія ${d.version}`,
    sections,
    sheet: offerSheet(db, d.title, sections, null),
    problems: [...textProblems(sections, d.title, 'offer'), ...officeProblem(db, sections), ...(lost.length ? [{ kind: 'seller' as const, text: `Бракує реквізитів: ${lost.map(shortName).join(', ')}` }] : [])],
    before: valid && { version: valid.version, sections: valid.sections },
  }
}
export function saveOffer(db: ContractDb, sections: TextSection[], at: Date): Result<OfferDraft> {
  const d = offerDraft(db)
  const wrong = textError(sections, d.title)
  if (wrong) return wrong
  Object.assign(d, { sections, updatedAt: at.toISOString() })
  return ok(d)
}
export function publishOffer(db: ContractDb, b: { from: string; reviewedBy: string; reviewed: boolean }, at: Date, author: string): Result<OfferVersion> {
  const d = offerDraft(db)
  const problem = offerText(db, at).problems[0]
  if (problem) return fail(409, problem.text)
  if (!b.reviewed || !b.reviewedBy.trim()) return fail(422, 'Текст має перевірити юрист: вкажіть, хто перевірив')
  if (!b.from || b.from < dayOf(at)) return fail(422, 'Версія діє від сьогодні або пізніше')
  const last = newest(db)[0]
  if (last && b.from <= last.from) return fail(422, `Версія ${last.version} діє з ${formatDate(last.from)}: вкажіть пізнішу дату`)
  const v: OfferVersion = { version: d.version, from: b.from, title: d.title, sections: d.sections, sheet: offerSheet(db, d.title, d.sections, b.from), publishedBy: author, publishedAt: at.toISOString(), reviewedBy: b.reviewedBy.trim() }
  db.contractBook.versions.unshift(v)
  db.contractBook.draft = null
  return ok(v)
}

/** how a contact has agreed to the offer: every paid order without a contract */
export function acceptances(db: ContractDb, contactId: string): OfferAcceptance[] {
  const under = new Set(db.contractBook.contracts.filter((c) => c.state === 'signed').map((c) => c.buyerId))
  const mine = (o: Order) => o.contact_id === contactId || o.customer_id === contactId || db.members.some((m) => m.contact_id === contactId && m.is_main && m.company_id === o.customer_id)
  return db.orders
    .filter((o) => o.payment_status === 'paid' && !under.has(o.customer_id) && mine(o))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .flatMap((o) => {
      const v = offerOn(db, dayOf(new Date(o.created_at)))
      const way = o.source === 'W' ? 'site' : o.payment_method === 'bank' ? 'bank' : o.payment_method === 'cash' || o.payment_method === 'card' ? 'office' : 'link'
      return v ? [{ version: v.version, at: o.created_at, way: way as OfferAcceptance['way'], orderNumber: o.number }] : []
    })
}
export const isOfferSeller = (db: ContractDb, companyId: string) => db.contractBook.settings.offerSellers.includes(companyId)
