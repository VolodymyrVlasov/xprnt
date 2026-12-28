import { addDays, addHours, format } from 'date-fns'

import { addWorkdays, ruleEnd } from '@/features/merged/model'
import { DEMO_NOW } from '@/lib/clock'
import type { Order } from '@/types'

import { addPayment, create, issueInvoice, type MergedDb } from '../mergedStore'

/** how far the document of a payer got: the last one is what the journal should show */
type Stage = 'open' | 'invoiced' | 'overdue' | 'partial' | 'paid'
const PLAN: Array<{ payer: string; current: Stage }> = [
  { payer: 'ТОВ «Кавова гільдія»', current: 'open' },
  { payer: 'ГО «Відкрите місто»', current: 'open' },
  { payer: 'ТОВ «Сінергія Мед»', current: 'open' },
  { payer: 'ТОВ «Агро-Схід»', current: 'partial' },
  { payer: 'Studio Brava', current: 'invoiced' },
  { payer: 'ФОП Шевчук Р. В.', current: 'overdue' },
  { payer: 'ТОВ «Будмаркет Захід»', current: 'invoiced' },
]
const SKIP_STATUS = ['canceled', 'returned', 'calculation', 'remind']

/**
 * Documents of the past months are paid, those of November stand at the stage of the plan. Built by the same
 * rules as in the app; hand-written artboard orders are not touched.
 */
export function seedSuperOrders(src: Pick<MergedDb, 'orders' | 'clientCompanies' | 'contacts' | 'members'> & { companies: { id: string; name: string }[]; skip: Set<string> }): Pick<MergedDb, 'superOrders' | 'superOrderNo'> {
  const db: MergedDb = { ...src, superOrders: [], superOrderNo: 0 }
  const seller = src.companies[0]
  const groups = PLAN.flatMap(({ payer, current }) => {
    const company = db.clientCompanies.find((c) => c.name === payer)
    const byMonth = new Map<string, Order[]>()
    for (const o of [...db.orders].reverse()) {
      if (o.customer_id !== company?.id || src.skip.has(o.number) || SKIP_STATUS.includes(o.status)) continue
      const month = o.created_at.slice(0, 7)
      byMonth.set(month, [...(byMonth.get(month) ?? []), o])
    }
    const thisMonth = format(DEMO_NOW, 'yyyy-MM')
    return [...byMonth].filter(([, os]) => os.length > 1 || company!.contract).map(([month, orders]) => ({ company: company!, orders, stage: month === thisMonth ? current : ('paid' as Stage) }))
  }).map((g) => (g.stage === 'overdue' ? { ...g, orders: g.orders.filter((o) => new Date(o.created_at) < addDays(DEMO_NOW, -9)) } : g)).filter((g) => g.orders.length).sort((a, b) => a.orders[0].created_at.localeCompare(b.orders[0].created_at))

  for (const { company, orders, stage } of groups) {
    for (const o of orders) {
      o.payment_status = 'pending'
      o.payment_method = 'bank'
    }
    const first = new Date(orders[0].created_at)
    const last = new Date(orders.at(-1)!.created_at)
    const made = create(db, { payerId: company.id, title: null, managerName: orders[0].manager_name ?? '—', orderIds: orders.map((o) => o.id) }, addHours(first, 1), orders[0].manager_name ?? 'Система')
    if (!made.ok || stage === 'open') continue
    const s = made.value
    const end = ruleEnd(s.rule, s.createdAt)
    const planned = stage === 'paid' && end && end < DEMO_NOW ? end : addDays(last, 1)
    // the overdue invoice was issued so early that its term is over
    const at = stage === 'paid' ? planned : stage === 'overdue' ? addDays(DEMO_NOW, -8) : addHours(DEMO_NOW, -3)
    const due = addWorkdays(at, 5)
    const issued = issueInvoice(db, s, { companyId: seller.id, companyName: seller.name, date: format(at, 'yyyy-MM-dd'), dueDate: format(due, 'yyyy-MM-dd'), channels: ['email'] }, at, s.managerName)
    if (!issued.ok || stage === 'invoiced' || stage === 'overdue') continue
    const paidAt = stage === 'paid' ? addDays(at, 2) : addHours(DEMO_NOW, -1)
    addPayment(db, s, { method: 'bank', amount: stage === 'paid' ? s.invoice!.amount : Math.floor(s.invoice!.amount * 0.6), at: paidAt }, paidAt, 'Банк')
  }
  return { superOrders: db.superOrders, superOrderNo: db.superOrderNo }
}
