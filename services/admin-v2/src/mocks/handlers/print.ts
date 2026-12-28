import { http, HttpResponse } from 'msw'

import { FORM_LABEL } from '@/features/print-forms/model'
import type { IssuedForm, PrintDoc, PrintPack, PrintReceipts, Reconciliation } from '@/features/print-forms/types'
import { now } from '@/lib/clock'
import { CAPABILITIES } from '@/lib/permissions'
import type { Order, User } from '@/types'

import { db, saveDb } from '../db'
import { find as findMerged } from '../mergedStore'
import * as store from '../printStore'
import { receiptView } from './money'
import { clientOf, logMerged, orderItemsOf } from './orderDoc'
import { API, error, handle } from './utils'

// «Друковані форми» (docs/admin-design/specs/34-print-forms.md). Mock contract, ours until order-service has one.

const P = `${API}/print-forms`
const list = (url: URL, name: string) => (url.searchParams.get(name) ?? '').split(',').filter(Boolean)
const prices = (u: User) => CAPABILITIES[u.role.role].canSeePrices
const denied = () => error(403, 'Немає доступу до цін')
const orderBy = (ref: string) => db.orders.find((o) => o.number === ref)

const receiptsOf = (o: Order) =>
  db.money.receipts
    .filter((r) => r.orderId === o.id && r.state === 'done' && (r.kind === 'sale' || r.kind === 'return'))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(receiptView)

export const printHandlers = [
  /** `refs` — numbers of orders, `merged` — number of a super-order */
  http.get(
    `${P}/documents`,
    handle(({ url, user }) => {
      const merged = url.searchParams.get('merged')
      const s = merged ? findMerged(db, merged) : undefined
      const orders = list(url, 'refs').map(orderBy)
      if ((merged && !s) || orders.some((o) => !o) || (!merged && !orders.length)) return error(404, 'Замовлення не знайдено')
      const docs: PrintDoc[] = s ? [store.mergedDoc(db, s, (o) => orderItemsOf(o.id))] : orders.map((o) => ({ ...store.orderDoc(db, o!, clientOf(o!), orderItemsOf(o!.id)), receipts: receiptsOf(o!) }))
      const all = prices(user)
      if (s && !all) return denied()
      return HttpResponse.json({ sellers: all ? store.sellersOf(db) : [], branch: store.branchOf(), docs: all ? docs : docs.map(store.withoutPrices) } satisfies PrintPack)
    }),
  ),
  http.get(
    `${P}/receipts/:id`,
    handle(({ params, user }) => {
      if (!prices(user)) return denied()
      const r = db.money.receipts.find((x) => x.id === params.id)
      if (!r) return error(404, 'Чек не знайдено')
      if (r.state !== 'done') return error(409, 'Чек ще не фіскалізовано')
      return HttpResponse.json({ sellers: store.sellersOf(db), branch: store.branchOf(), receipts: [receiptView(r)] } satisfies PrintReceipts)
    }),
  ),
  http.get(
    `${P}/reconciliation`,
    handle(({ url, user }) => {
      if (!prices(user)) return denied()
      const q = (k: string) => url.searchParams.get(k) ?? ''
      const clientId = q('clientId')
      const company = db.clientCompanies.find((c) => c.id === clientId)
      if (!company && !db.contacts.some((c) => c.id === clientId)) return error(404, 'Клієнта не знайдено')
      const [from, to] = [q('from'), q('to')]
      if (!from || !to || from > to) return error(422, 'Перевірте період')
      const entries = store.entriesOf(db, clientId, clientOf)
      const companyId = q('companyId') || store.mainCompany(db, entries)
      const member = db.members.find((m) => m.company_id === clientId && m.is_main)
      const buyer = store.buyerOf(db, company ? { payer_company_id: clientId, contact_id: member?.contact_id ?? null } : { payer_company_id: null, contact_id: clientId }, '')
      return HttpResponse.json({ sellers: store.sellersOf(db), branch: store.branchOf(), companyId, buyer, from, to, ...store.reconcile(entries, companyId, from, to) } satisfies Reconciliation)
    }),
  ),
  /** forms that were sent to the printer: writes the history and keeps the numbers */
  http.post(
    `${P}/issued`,
    handle(async ({ request, user }) => {
      const forms = (await request.json()) as Array<Omit<IssuedForm, 'at' | 'author'>>
      if (!prices(user) && forms.some((f) => f.kind !== 'label')) return denied()
      if (forms.some((f) => !f.number.trim())) return error(422, 'Вкажіть номер')
      const author = `${user.name} ${user.lastname ?? ''}`.trim()
      const at = now().toISOString()
      for (const f of forms) {
        const first = store.issue(db, { ...f, number: f.number.trim(), at, author })
        const text = `${first ? 'Створено друковану форму' : 'Повторно надруковано форму'} «${FORM_LABEL[f.kind]}» № ${f.number.trim()}`
        const o = orderBy(f.ref)
        if (o) logMerged(o, user, text)
        else findMerged(db, f.ref)?.history.push({ id: crypto.randomUUID(), at, author, text })
      }
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),
]
