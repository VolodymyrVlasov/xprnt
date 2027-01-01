import { format } from 'date-fns'

import { fullAddress } from '@/features/branches/model'
import { byPreference, codeLabel, currencyOf, missing, shortName } from '@/features/companies/model'
import type { OwnCompany } from '@/features/companies/types'
import { bareNumber } from '@/features/contracts/model'
import { cents } from '@/features/merged/model'
import type { SuperOrder } from '@/features/merged/types'
import { splitSum } from '@/features/money/model'
import { goodsName, labelName } from '@/features/print-forms/model'
import type { IssuedForm, PrintBranch, PrintBuyer, PrintDoc, PrintLine, PrintSeller, ReconRow } from '@/features/print-forms/types'
import type { Order, PaymentMethod } from '@/types'
import type { Contract } from '@/types/clients'
import type { DocItem } from '@/types/orderDoc'

import { workshop, type MockDb } from './db'

// «Друковані форми» (docs/admin-design/specs/34-print-forms.md): what the sheets are filled with.

export type PrintDb = Pick<MockDb, 'orders' | 'superOrders' | 'ownCompanies' | 'clientCompanies' | 'contacts' | 'members' | 'money' | 'printForms' | 'branches' | 'contractBook'>
export interface ClientRef {
  contact_id: string | null
  payer_company_id: string | null
}

const day = (d: Date | string) => format(new Date(d), 'yyyy-MM-dd')

const TAX_PAYER: Record<OwnCompany['tax'], string> = { single2: 'Платник єдиного податку 2 групи', single3: 'Платник єдиного податку 3 групи', general: 'Загальна система оподаткування' }

/** the branch of a document; without one — the first */
export function branchOf(db: Pick<PrintDb, 'branches'>, id?: string): PrintBranch {
  const b = db.branches.find((x) => x.id === id) ?? db.branches[0]
  return { name: b.name, city: b.city, address: `м. ${fullAddress(b)}`, phone: b.phone }
}

export function sellerOf(c: OwnCompany, offer: string[]): PrintSeller {
  const fop = c.form === 'fop'
  return {
    id: c.id,
    shortName: shortName(c),
    fullName: fop ? `Фізична особа-підприємець ${c.name}` : `Товариство з обмеженою відповідальністю «${c.name}»`,
    codeLabel: codeLabel(c.form),
    code: c.code,
    vatCode: c.vatCode,
    vat: c.vat,
    taxText: `${TAX_PAYER[c.tax]}, ${c.vat ? 'платник ПДВ' : 'не є платником ПДВ'}`,
    address: c.address,
    phone: workshop().phone,
    signerPost: fop ? 'ФОП' : 'Директор',
    signer: fop ? c.name.split(/\s+/).slice(0, 2).reverse().join(' ') : c.director,
    offer: offer.includes(c.id),
    accounts: [...new Set(byPreference(c.accounts).map((a) => a.iban))],
    currencies: Object.fromEntries(c.accounts.filter((a) => currencyOf(a) !== 'UAH').map((a) => [a.iban, byPreference(c.accounts).filter((x) => x.iban === a.iban).map(currencyOf)])),
    missing: missing(c),
  }
}
export const sellersOf = (db: PrintDb) => db.ownCompanies.map((c) => sellerOf(c, db.contractBook.settings.offerSellers))

function contractOf(c: Contract | null | undefined): Pick<PrintBuyer, 'contract' | 'contractSeller'> {
  if (!c || c.type === 'offer') return { contract: null, contractSeller: null }
  return { contract: `${bareNumber(c.number)}${c.sellerId ? ` від ${c.date}` : ''}`, contractSeller: c.sellerId ?? null }
}

export function buyerOf(db: PrintDb, client: ClientRef, fallback: string): PrintBuyer {
  const company = db.clientCompanies.find((c) => c.id === client.payer_company_id)
  const contact = db.contacts.find((c) => c.id === client.contact_id)
  const phone = contact?.points.find((p) => p.kind === 'phone')?.value ?? null
  if (company) return { name: company.fullName || company.name, shortName: company.name, code: company.code, address: company.address, phone: company.phone ?? phone, ...contractOf(company.contract) }
  const name = contact?.name ?? fallback
  return { name, shortName: name, code: null, address: null, phone, ...contractOf(contact?.contract) }
}

/** the lines add up to the total: discounts of the order are spread over them */
export function linesOf(items: DocItem[], total: number, order?: string): PrintLine[] {
  const sums = splitSum(total, items.map((i) => i.price - i.discount))
  return items.map((i, n) => ({ name: goodsName(i.name, i.params), label: labelName(i.name, i.params), quantity: i.qty, unit: i.unit, sum: sums[n], ...(order && { order }) }))
}

const issuedOf = (db: PrintDb, ref: string) => db.printForms.filter((f) => f.ref === ref)

/** orders of a super-order are sold by the company that has issued its invoice */
const sellerIdOf = (db: PrintDb, o: Order) => db.superOrders.find((s) => s.number === o.super_order_id)?.invoice?.companyId ?? o.company_id

export function orderDoc(db: PrintDb, o: Order, client: ClientRef, items: DocItem[]): Omit<PrintDoc, 'receipts'> {
  const buyer = buyerOf(db, client, o.customer_name)
  const total = Number(o.total_price)
  const { type, city, point } = o.delivery
  return {
    ref: o.number,
    merged: false,
    superOrder: o.super_order_id ?? null,
    branch: branchOf(db, o.branch_id),
    companyId: sellerIdOf(db, o),
    buyer,
    lines: linesOf(items, total),
    total,
    ttn: o.delivery.ttn,
    deliveryAddress: (type === 'taxi' && [city, point].filter(Boolean).join(', ')) || buyer.address || '',
    invoice: null,
    issued: issuedOf(db, o.number),
  }
}

/** goods of every order of the super-order that is not canceled */
export function mergedDoc(db: PrintDb, s: SuperOrder, itemsOf: (o: Order) => DocItem[]): PrintDoc {
  const orders = db.orders.filter((o) => o.super_order_id === s.number && !['canceled', 'returned'].includes(o.status)).sort((a, b) => a.created_at.localeCompare(b.created_at))
  const company = db.clientCompanies.some((c) => c.id === s.payerId)
  const contact = company ? (db.members.find((m) => m.companyId === s.payerId && m.isMain) ?? db.members.find((m) => m.companyId === s.payerId))?.contactId : s.payerId
  const buyer = buyerOf(db, { contact_id: contact ?? null, payer_company_id: company ? s.payerId : null }, s.payerName)
  // an order paid on its own is not in the invoice
  const billed = s.invoice ? orders.filter((o) => o.payment_status !== 'paid' || s.covered.includes(o.id)) : orders
  return {
    ref: s.number,
    merged: true,
    superOrder: null,
    branch: branchOf(db, orders[0]?.branch_id),
    companyId: s.invoice?.companyId ?? orders[0]?.company_id ?? '',
    buyer,
    lines: billed.flatMap((o) => linesOf(itemsOf(o), Number(o.total_price), o.number)),
    total: cents(billed.reduce((n, o) => n + Number(o.total_price), 0)),
    ttn: null,
    deliveryAddress: buyer.address ?? '',
    invoice: s.invoice && { number: s.invoice.number, date: s.invoice.date, dueDate: s.invoice.dueDate, companyId: s.invoice.companyId },
    issued: issuedOf(db, s.number),
    receipts: [],
  }
}

/** workers print only labels: no money and no client for them */
export const withoutPrices = (d: PrintDoc): PrintDoc => ({ ...d, total: null, receipts: [], issued: [], invoice: null, lines: d.lines.map((l) => ({ ...l, sum: null })), buyer: { name: '', shortName: '', code: null, address: null, phone: null, contract: null, contractSeller: null } })

// ---------------------------------------------------------------- act of reconciliation

/** the client has the goods */
const HANDED: Order['status'][] = ['shipped', 'successful']
const PAID_BY: Record<PaymentMethod, string> = { bank: 'Оплата на рахунок', cash: 'Оплата готівкою', card: 'Оплата карткою', liqpay: 'Оплата карткою', monopay: 'Оплата карткою' }

interface Entry extends ReconRow {
  companyId: string
}

/** everything between the print shop and the client: goods handed over — debit, money — credit */
export function entriesOf(db: PrintDb, clientId: string, clientOf: (o: Order) => ClientRef): Entry[] {
  const mine = db.orders.filter((o) => {
    const c = clientOf(o)
    return c.payer_company_id === clientId || (!c.payer_company_id && c.contact_id === clientId)
  })
  const ids = new Set(mine.map((o) => o.id))
  const out: Entry[] = []
  for (const o of mine.filter((x) => HANDED.includes(x.status) && Number(x.total_price) > 0)) {
    const doc = issuedOf(db, o.number).findLast((f) => f.kind === 'waybill')
    out.push({ date: doc?.date ?? day(o.done_at ?? o.finish_at ?? o.created_at), text: `Видаткова накладна № ${doc?.number ?? o.number}`, debit: Number(o.total_price), credit: 0, companyId: doc?.companyId ?? sellerIdOf(db, o) })
  }
  for (const p of db.money.payments.filter((x) => ids.has(x.orderId) && !x.canceled)) {
    out.push({ date: day(p.at), text: `${PAID_BY[p.method]}, ${p.number}`, debit: 0, credit: p.amount, companyId: p.companyId })
    for (const r of p.refunds) out.push({ date: day(r.posting.at), text: `Повернення оплати, ${r.number}`, debit: 0, credit: -r.amount, companyId: p.companyId })
  }
  for (const s of db.superOrders.filter((x) => x.payerId === clientId)) {
    const companyId = s.invoice?.companyId ?? db.orders.find((o) => o.super_order_id === s.number)?.company_id ?? ''
    for (const p of s.payments) out.push({ date: day(p.at), text: `${PAID_BY[p.method]}, ${p.number}`, debit: 0, credit: p.amount, companyId })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export function reconcile(entries: Entry[], companyId: string, from: string, to: string): { opening: number; rows: ReconRow[] } {
  const own = entries.filter((e) => e.companyId === companyId)
  return {
    opening: cents(own.filter((e) => e.date < from).reduce((n, e) => n + e.debit - e.credit, 0)),
    rows: own.filter((e) => e.date >= from && e.date <= to).map(({ date, text, debit, credit }) => ({ date, text, debit, credit })),
  }
}

/** the company the client works with: the largest turnover */
export function mainCompany(db: PrintDb, entries: Entry[]): string {
  const turnover = (id: string) => entries.reduce((n, e) => (e.companyId === id ? n + e.debit + Math.abs(e.credit) : n), 0)
  return [...db.ownCompanies].sort((a, b) => turnover(b.id) - turnover(a.id) || Number(b.isDefault) - Number(a.isDefault))[0].id
}

// ---------------------------------------------------------------- journal of the forms

/** the same number of the same form is one document, however many times it is printed; false — printed again */
export function issue(db: PrintDb, f: IssuedForm): boolean {
  const i = db.printForms.findIndex((x) => x.kind === f.kind && x.ref === f.ref && x.number === f.number)
  if (i < 0) db.printForms.push(f)
  else db.printForms[i] = { ...f, at: db.printForms[i].at, author: db.printForms[i].author, sent: f.sent ?? db.printForms[i].sent }
  return i < 0
}
