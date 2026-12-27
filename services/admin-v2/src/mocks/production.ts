/**
 * Mock backend of the plan of the workshop: the catalogue of operations (machine options + groups of works of the
 * nomenclature), the queue of orders, the log of started operations. The logic is in features/production/model.
 */
import { addDays, parseISO } from 'date-fns'

import { itemDry, productDry } from '@/features/nomenclature/drying'
import type { ResultRow } from '@/lib/calculation'
import type { Unit } from '@/features/nomenclature/types'
import type { Calendar } from '@/features/production/model/calendar'
import { buildPlan, opMinutes, PACK_OP, type PlanInput, sortedSteps } from '@/features/production/model/plan'
import type { ItemWork, OpKind, PlanOrder, PlanTask, WorkOp } from '@/features/production/types'
import { DEMO_NOW, now } from '@/lib/clock'
import type { Order, OrderStatus } from '@/types'

import { db, saveDb, workshop } from './db'
import { equipmentState, withStatus } from './equipmentStore'
import { orderItemsOf } from './handlers/orderDoc'
import { nomState } from './nomenclatureStore'

const UNIT: Record<Unit, string> = { sheet: 'арк', m2: 'м²', mp: 'м', pcs: 'шт', op: 'оп' }
const DEFAULT_NORM = { setupMin: 10, perHour: null, people: {} }

/** the operations somebody has to do: options bound to materials, coatings, works, cups; packing */
export function workOps(): WorkOp[] {
  const { groups, items } = nomState
  const machines = new Map(equipmentState.items.map((e) => [e.id, withStatus(equipmentState, e)]))
  const out = new Map<string, WorkOp>()
  const put = (key: string, kind: OpKind, name: string, unit: string, machineId: string | null) => {
    if (out.has(key)) return
    const norm = db.workNorms[key]
    const m = machines.get(norm?.machineId ?? machineId ?? '')
    out.set(key, { key, kind: norm?.kind ?? kind, name, unit, machineId: m?.id ?? null, machineName: m?.shortName ?? null, broken: m?.status === 'repair', isDefault: !norm, ...DEFAULT_NORM, ...(norm ? { setupMin: norm.setupMin, perHour: norm.perHour, people: norm.people } : {}) })
  }
  const finishing = [...groups.map((g) => g.finishing), ...items.flatMap((i) => i.finishing ?? [])]
  for (const kind of ['print', 'cut'] as const)
    for (const f of finishing)
      for (const b of f[kind])
        for (const mode of b.modes) {
          const m = machines.get(b.equipmentId)
          const o = m?.options.find((x) => x.id === mode)
          // «Приводка за мітками» comes with the cut, it is not a separate operation
          if (m && o && !(kind === 'cut' && o.required)) put(`eq:${m.id}/${o.id}`, kind, o.name, m.unit, m.id)
        }
  const coats = new Set(finishing.flatMap((f) => f.coatings.map((c) => c.groupId)))
  for (const g of groups) {
    const own = items.filter((i) => i.groupId === g.id)
    const work = own.length > 0 && !own.some((i) => i.sizes.length > 0 || i.rollWidths.length > 0) && !g.attributes?.length
    if (coats.has(g.id)) put(`nom:${g.id}`, 'coat', g.name, UNIT[g.unit], null)
    else if (own.some((i) => i.cup)) put(`nom:${g.id}`, 'print', g.name, UNIT[g.unit], null)
    else if (work) put(`nom:${g.id}`, 'post', g.name, UNIT[g.unit], null)
  }
  put(PACK_OP, 'pack', 'Пакування', 'замовл', null)
  return [...out.values()]
}

/** rows of a calculation → operations with quantities and the pause for drying */
export function workOf(rows: ResultRow[]): ItemWork {
  const ops = new Set(workOps().map((o) => o.key))
  const used = rows.filter((r) => r.priced && r.op && r.qty)
  const dry = used.flatMap((r) => {
    const item = nomState.items.find((i) => i.id === r.itemId)
    const group = item && nomState.groups.find((g) => g.id === item.groupId)
    return item && group ? [itemDry(item, group)] : []
  })
  return { steps: used.filter((r) => ops.has(r.op!)).map((r) => ({ op: r.op!, qty: r.qty! })), dryHours: productDry(0, dry) }
}

export function workMinutes(work: ItemWork): number {
  const ops = new Map(workOps().map((o) => [o.key, o]))
  return sortedSteps({ id: '', name: '', ...work }, ops).reduce((s, x) => s + opMinutes(x.op, x.qty), 0)
}

// ---------------------------------------------------------------- the queue

/** paid and in work: what takes the time of the workshop */
const ACTIVE: OrderStatus[] = ['paid', 'execution', 'printing', 'printed', 'postprint']
const LEFT: Partial<Record<OrderStatus, OpKind[]>> = { printed: ['coat', 'cut', 'post', 'pack'], postprint: ['cut', 'post', 'pack'] }

const toPlan = (o: Order, keep: (kind: OpKind) => boolean, ops: Map<string, WorkOp>): PlanOrder => ({
  number: o.number,
  client: o.customer_name,
  deadline: o.finish_at,
  createdAt: o.created_at,
  urgent: o.is_urgent,
  items: orderItemsOf(o.number).map((i) => ({ id: i.id, name: i.name, dryHours: i.work?.dryHours ?? 0, steps: i.ready ? [] : (i.work?.steps ?? []).filter((s) => keep(ops.get(s.op)?.kind ?? 'post')) })),
})

export const calendar = (): Calendar => ({ branch: workshop().hours, schedules: db.schedules, shifts: db.shifts })

const input = (at: Date, orders: PlanOrder[], ops: WorkOp[]): PlanInput => ({ now: at, orders, ops, people: db.employees, calendar: calendar(), settings: db.planSettings })

/** the first days of the demo week: finished orders and the finished part of the orders in work */
function seedLog(ops: WorkOp[]): PlanTask[] {
  const byKey = new Map(ops.map((o) => [o.key, o]))
  const past = db.orders.flatMap((o) => {
    if (ACTIVE.includes(o.status)) return o.status === 'paid' || o.status === 'execution' ? [] : [toPlan(o, (k) => k !== 'pack' && !(LEFT[o.status] ?? ['coat', 'cut', 'post']).includes(k), byKey)]
    const finished = ['done', 'waiting_delivery', 'shipped', 'successful'].includes(o.status) && new Date(o.created_at) > addDays(DEMO_NOW, -12)
    return finished ? [toPlan(o, () => true, byKey)] : []
  })
  // repairs are of today, in the past days every machine worked
  const plan = buildPlan({ ...input(new Date(2026, 10, 23, 10), past, ops.map((o) => ({ ...o, broken: false }))), calendar: { ...calendar(), shifts: {} } })
  const active = new Set(db.orders.filter((o) => ACTIVE.includes(o.status)).map((o) => o.number))
  return plan.tasks.filter((t) => parseISO(t.segments.at(-1)!.end) <= DEMO_NOW && !(t.op === PACK_OP && active.has(t.order)))
}

export function currentPlan() {
  const ops = workOps()
  const byKey = new Map(ops.map((o) => [o.key, o]))
  const at = now()
  db.workLog ??= seedLog(ops)
  const orders = db.orders.filter((o) => ACTIVE.includes(o.status)).map((o) => toPlan(o, (k) => (LEFT[o.status] ? LEFT[o.status]!.includes(k) : true), byKey))
  const plan = buildPlan({ ...input(at, orders, ops), pins: db.workPins, started: db.workLog })
  // what has started by now stays where it is: the plan moves only the rest
  const known = new Set(db.workLog.map((t) => t.id))
  const begun = plan.tasks.filter((t) => !known.has(t.id) && parseISO(t.segments[0].start) <= at)
  if (begun.length) db.workLog.push(...begun)
  saveDb()
  const planned = new Set(plan.tasks.map((t) => t.id))
  return { ...plan, tasks: [...db.workLog.filter((t) => !planned.has(t.id)), ...plan.tasks], ops }
}
