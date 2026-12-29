import { format } from 'date-fns'

import { CAPABILITIES } from '@/lib/permissions'
import type { OrderDocKind, OrderDocRow } from '@/features/print-forms/types'
import { now } from '@/lib/clock'
import { stageIndex } from '@/lib/status'
import type { Order, User } from '@/types'

import { db } from './db'
import { clientOf, orderItemsOf } from './handlers/orderDoc'
import { issue } from './printStore'
import { settingsStore, switchedOff } from './settingsStore'

/** The invoice and the waybill of an order paid by bank transfer. No file is kept, only the number, date and company: a sheet is made again when needed. */

const day = (d: string | Date) => format(new Date(d), 'yyyy-MM-dd')

/** orders of a super-order have its documents; a private person paying by card gets a receipt */
export function hasDocs(o: Order): boolean {
  return o.payment_method === 'bank' && !o.super_order_id && !o.is_reprint && Number(o.total_price) > 0 && stageIndex(o.status) >= stageIndex('pending')
}
/** the invoice has the day of the order, the waybill — the day it was ready; before that it is made today */
export const docDate = (o: Order, kind: OrderDocKind) => day(kind === 'invoice' ? o.created_at : (o.ready_at ?? o.done_at ?? now()))
/** what the documents say; another one — the order has changed since */
export const docState = (o: Order) => JSON.stringify([orderItemsOf(o.number).map((i) => [i.name, i.params, i.qty, i.price, i.discount]), o.total_price, clientOf(o).payer_company_id, clientOf(o).contact_id, o.company_id])

/** through Вчасно: our company has a token, the client takes documents there, and there is an account to pay to */
export function edoFor(o: Order, kind: OrderDocKind): boolean {
  const buyer = db.clientCompanies.find((c) => c.id === clientOf(o).payer_company_id)
  const seller = db.ownCompanies.find((c) => c.id === o.company_id)
  return Boolean(!switchedOff('edo') && settingsStore.get().services.keys.edo[o.company_id] && buyer?.edo && buyer.code && (kind === 'waybill' || seller?.accounts.length))
}

export const lastDoc = (o: Order, kind: OrderDocKind) => db.printForms.findLast((f) => f.ref === o.number && f.kind === kind)

export function rowsOf(o: Order): OrderDocRow[] {
  return (['invoice', 'waybill'] as const).map((kind) => {
    const f = lastDoc(o, kind)
    return {
      kind,
      number: f?.number ?? o.number,
      date: f || kind === 'invoice' || stageIndex(o.status) >= stageIndex('done') ? (f?.date ?? docDate(o, kind)) : null,
      made: f ? { at: f.at, author: f.author } : null,
      sent: f?.sent ?? null,
      changed: Boolean(f?.state && f.state !== docState(o)),
      edo: edoFor(o, kind),
    }
  })
}

export function sendDoc(o: Order, kind: OrderDocKind, author: string) {
  const f = lastDoc(o, kind)
  const at = now().toISOString()
  issue(db, { kind, ref: o.number, number: f?.number ?? o.number, date: f?.date ?? docDate(o, kind), companyId: f?.companyId ?? o.company_id, at, author, state: docState(o), sent: { at, author } })
}

export const seesDocs = (user: User) => CAPABILITIES[user.role.role].canSeePrices
