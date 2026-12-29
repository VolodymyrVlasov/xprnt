/**
 * Mock backend of the plan of the workshop: the catalogue of operations (machine options + groups of works of the
 * nomenclature), the queue of orders, the log of started operations. The logic is in features/production/model.
 */
import { addDays, parseISO } from 'date-fns'

import { itemDry, productDry } from '@/features/nomenclature/drying'
import type { ResultRow } from '@/lib/calculation'
import type { Unit } from '@/features/nomenclature/types'
import type { Calendar } from '@/features/production/model/calendar'
import { buildPlan, isoMinute, opMinutes, PACK_OP, type PlanInput, promise, sortedSteps, standardFrom, standardReady } from '@/features/production/model/plan'
import type { BranchReady, ItemWork, OpKind, PlanItem, PlanOrder, PlanTask, WorkOp } from '@/features/production/types'
import { DEMO_NOW, now } from '@/lib/clock'
import { REAL_ORDERS } from '@/lib/env'
import type { Order, OrderStatus } from '@/types'

import { db, planSettingsOf, saveDb } from './db'
import { equipmentState, withStatus } from './equipmentStore'
import { orderItemsOf } from './handlers/orderDoc'
import { nomState } from './nomenclatureStore'

const UNIT: Record<Unit, string> = { sheet: 'арк', m2: 'м²', mp: 'м', pcs: 'шт', op: 'оп' }
const DEFAULT_NORM = { setupMin: 10, perHour: null, people: {} }

type Machine = (typeof equipmentState.items)[number]
/** a machine of another branch can do the same: the option has the same name and unit */
const sameOption = (a: Machine, option: string, b: Machine, other: string) => option === other && a.unit === b.unit && a.carrier === b.carrier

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
          if (!m || !o || (kind === 'cut' && o.required)) continue
          put(`eq:${m.id}/${o.id}`, kind, o.name, m.unit, m.id)
          for (const x of machines.values()) for (const y of x.options) if (x.branchId !== m.branchId && sameOption(m, o.name, x, y.name)) put(`eq:${x.id}/${y.id}`, kind, y.name, x.unit, x.id)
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

/**
 * The operations as one branch does them: its own machine instead of the one bound in the nomenclature.
 * `keyOf` — what the operation is called here; an operation without a machine here is `absent`.
 */
export function branchOps(branchId: string, all = workOps()) {
  const machines = new Map(equipmentState.items.map((e) => [e.id, e]))
  const here = equipmentState.items.filter((e) => e.branchId === branchId)
  const ops: WorkOp[] = []
  const alias = new Map<string, string>()
  for (const o of all) {
    const m = o.machineId ? machines.get(o.machineId) : undefined
    if (!m || m.branchId === branchId) {
      ops.push(o)
      continue
    }
    // the same model first
    const near = [...here].sort((a, b) => Number(b.name === m.name) - Number(a.name === m.name))
    if (o.key.startsWith('eq:')) {
      const twin = near.flatMap((x) => x.options.filter((y) => sameOption(m, o.name, x, y.name)).map((y) => `eq:${x.id}/${y.id}`)).find((key) => all.some((x) => x.key === key))
      if (twin) alias.set(o.key, twin)
      else ops.push({ ...o, absent: true })
    } else {
      const twin = near.find((x) => m.options.some((a) => x.options.some((b) => sameOption(m, a.name, x, b.name))))
      ops.push(twin ? { ...o, machineId: twin.id, machineName: twin.shortName, broken: withStatus(equipmentState, twin).status === 'repair' } : { ...o, absent: true })
    }
  }
  return { ops, keyOf: (key: string) => alias.get(key) ?? key }
}

/** lines of an order for the plan; what is ready takes no time */
export const planItemsOf = (items: Array<{ id?: string; name: string; ready?: boolean; work?: ItemWork | null }>): PlanItem[] => items.map((i) => ({ id: i.id ?? '', name: i.name, steps: i.ready ? [] : (i.work?.steps ?? []), dryHours: i.work?.dryHours ?? 0 }))

/** operations of the items a branch has no machine for */
export function missingAt(branchId: string, items: PlanItem[], all = workOps()): string[] {
  const { ops, keyOf } = branchOps(branchId, all)
  const absent = new Map(ops.filter((o) => o.absent).map((o) => [o.key, o.name]))
  return [...new Set(items.flatMap((i) => i.steps.flatMap((s) => absent.get(keyOf(s.op)) ?? [])))]
}

/** «Виготовляє» by default: the branch that accepts if it can, else the first one that can */
export function productionBranch(branchId: string, items: PlanItem[]): string {
  const able = workshops().filter((id) => !missingAt(id, items).length)
  return able.includes(branchId) ? branchId : (able[0] ?? (workshops().includes(branchId) ? branchId : workshops()[0]))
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

export const workshops = () => db.branches.filter((b) => b.workshop).map((b) => b.id)
/** the way of a ready order to another branch, ms */
export const transferMs = (o: { branch_id: string; production_branch_id: string }) => (o.branch_id === o.production_branch_id ? 0 : (db.branches.find((b) => b.id === o.branch_id)?.transferHours ?? 0) * 3_600_000)

type BranchOps = ReturnType<typeof branchOps>
const toPlan = (o: Order, keep: (kind: OpKind) => boolean, { ops, keyOf }: BranchOps): PlanOrder => ({
  number: o.number,
  client: o.customer_name,
  // another branch hands it over: ready earlier by the way
  deadline: o.finish_at && transferMs(o) ? isoMinute(new Date(o.finish_at).getTime() - transferMs(o)) : o.finish_at,
  createdAt: o.created_at,
  urgent: o.is_urgent,
  items: orderItemsOf(o.number).map((i) => ({ id: i.id, name: i.name, dryHours: i.work?.dryHours ?? 0, steps: i.ready ? [] : (i.work?.steps ?? []).map((s) => ({ ...s, op: keyOf(s.op) })).filter((s) => keep(ops.find((x) => x.key === s.op)?.kind ?? 'post')) })),
})

export const calendarBranches = () => db.branches.map(({ id, name, workshop, hours }) => ({ id, name, workshop, hours }))
export const calendar = (): Calendar => ({ branches: calendarBranches(), schedules: db.schedules, shifts: db.shifts })

const input = (branchId: string, at: Date, orders: PlanOrder[], ops: WorkOp[]): PlanInput => ({ now: at, orders, ops, people: db.employees, calendar: calendar(), branchId, settings: planSettingsOf(branchId) })

/** the first days of the demo week: finished orders and the finished part of the orders in work */
function seedLog(branchId: string): PlanTask[] {
  const own = branchOps(branchId)
  const past = db.orders.filter((o) => o.production_branch_id === branchId).flatMap((o) => {
    if (ACTIVE.includes(o.status)) return o.status === 'paid' || o.status === 'execution' ? [] : [toPlan(o, (k) => k !== 'pack' && !(LEFT[o.status] ?? ['coat', 'cut', 'post']).includes(k), own)]
    const finished = ['done', 'waiting_delivery', 'shipped', 'successful'].includes(o.status) && new Date(o.created_at) > addDays(DEMO_NOW, -12)
    return finished ? [toPlan(o, () => true, own)] : []
  })
  // repairs are of today, in the past days every machine worked
  const plan = buildPlan({ ...input(branchId, new Date(2026, 10, 23, 10), past, own.ops.map((o) => ({ ...o, broken: false }))), calendar: { ...calendar(), shifts: {} } })
  const active = new Set(db.orders.filter((o) => ACTIVE.includes(o.status)).map((o) => o.number))
  return plan.tasks.filter((t) => parseISO(t.segments.at(-1)!.end) <= DEMO_NOW && !(t.op === PACK_OP && active.has(t.order)))
}

/** the plan of one branch: its people, machines, hours and the orders it makes */
export function currentPlan(branchId: string, queue = db.orders) {
  const own = branchOps(branchId)
  const at = now()
  db.workLog ??= workshops().flatMap(seedLog)
  const mine = new Set(db.orders.filter((o) => o.production_branch_id === branchId).map((o) => o.number))
  const log = db.workLog.filter((t) => mine.has(t.order))
  const orders = queue.filter((o) => mine.has(o.number) && ACTIVE.includes(o.status)).map((o) => toPlan(o, (k) => (LEFT[o.status] ? LEFT[o.status]!.includes(k) : true), own))
  const plan = buildPlan({ ...input(branchId, at, orders, own.ops), pins: db.workPins, started: log })
  // what has started by now stays where it is: the plan moves only the rest
  const known = new Set(log.map((t) => t.id))
  const begun = plan.tasks.filter((t) => !known.has(t.id) && parseISO(t.segments[0].start) <= at)
  if (begun.length) db.workLog.push(...begun)
  saveDb()
  const planned = new Set(plan.tasks.map((t) => t.id))
  return { ...plan, tasks: [...log.filter((t) => !planned.has(t.id)), ...plan.tasks], ops: own.ops }
}

/** when each branch with a workshop would have the items ready for the branch that hands them over; the queues do not move */
export function branchesReady(branchId: string, items: PlanItem[], order?: string) {
  const handover = db.branches.find((b) => b.id === branchId) ?? db.branches[0]
  const paidAt = now()
  return workshops().map((id) => {
    const missing = missingAt(id, items)
    // real orders do not stand in the queue of the samples
    const plan = currentPlan(id, REAL_ORDERS ? [] : undefined)
    const { keyOf } = branchOps(id)
    // an order in the queue already has its own time there, a new one goes after everything
    const queued = order !== undefined && [...plan.orders, ...plan.blocked].some((x) => x.order === order)
    const own = queued ? null : plan.planner.add({ number: 'new', client: '', deadline: null, createdAt: '', urgent: false, items: items.map((i) => ({ ...i, steps: i.steps.map((s) => ({ ...s, op: keyOf(s.op) })) })) })
    const found = plan.orders.find((o) => o.order === order)?.readyAt
    const end = own ? own.readyAt : found ? new Date(found).getTime() : null
    const s = planSettingsOf(id)
    const there = end === null ? null : end + transferMs({ branch_id: handover.id, production_branch_id: id })
    const readyAt = there === null ? null : isoMinute((own ? promise(paidAt, there, s, handover.hours) : standardFrom(new Date(there + s.bufferMin * 60_000), s, handover.hours)).getTime())
    return { ready: { branchId: id, readyAt, missing } satisfies BranchReady, end, tasks: own?.tasks ?? plan.tasks.filter((t) => t.order === order), blocked: own?.blocked ?? plan.blocked.filter((b) => b.order === order) }
  })
}

/**
 * When an order not in work yet can be ready if it is paid now: the time to make it and the free machines and people.
 * A later day chosen by the manager stays. `standard` — the workshop makes it by the standard time, today or tomorrow.
 */
export function readyBySchedule(o: Order): { at: string | null; standard: boolean } {
  const { status } = o
  // the payment has already put it into the queue, it must not wait for itself
  o.status = 'pending'
  const nearest = branchesReady(o.branch_id, planItemsOf(orderItemsOf(o.number))).find((x) => x.ready.branchId === o.production_branch_id)?.ready.readyAt ?? null
  o.status = status
  const chosen = o.finish_at && !o.deadline_has_time ? `${o.finish_at.slice(0, 10)}T${nearest?.slice(11) ?? '18:00:00'}` : (o.finish_at ?? null)
  const hours = (db.branches.find((b) => b.id === o.branch_id) ?? db.branches[0]).hours
  return {
    at: nearest && (!chosen || new Date(chosen) < new Date(nearest)) ? nearest : chosen,
    standard: !nearest || new Date(nearest) <= standardReady(now(), planSettingsOf(o.production_branch_id), hours),
  }
}
