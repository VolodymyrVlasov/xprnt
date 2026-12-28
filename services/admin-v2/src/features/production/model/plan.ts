/**
 * The plan of the workshop. Every operation takes one person and, if it has one, one machine.
 * Orders go by urgency and deadline; an operation takes the first free time that fits, so small jobs fill the gaps.
 * An operation does not cross lunch or the end of the day, unless it is longer than any working piece.
 * Print → lamination → pause for drying → the rest; packing — after all items. Drying runs at night too.
 */
import { addDays, addMinutes, format, parseISO } from 'date-fns'

import type { BlockedStep, BranchHours, Employee, OpKind, PlanItem, PlanOrder, PlanResult, PlanSettings, PlanTask, Segment, TaskPin, WorkOp } from '../types'
import { type Calendar, isoDay, toMin, workIntervals, ymd } from './calendar'

export const STEP_MIN = 10
export const PACK_OP = 'pack'
const HORIZON_DAYS = 90
const ORDER: Record<OpKind, number> = { print: 0, coat: 1, cut: 2, post: 3, pack: 4 }

const MIN = 60_000
const iso = (t: number) => format(t, "yyyy-MM-dd'T'HH:mm")
export const ceilTo = (t: number, stepMin: number) => {
  // by the local midnight, so that the step is right in any time zone
  const base = new Date(t)
  base.setHours(0, 0, 0, 0)
  return base.getTime() + Math.ceil((t - base.getTime()) / (stepMin * MIN)) * stepMin * MIN
}

/** norm: preparation + quantity ÷ speed, up to 10 minutes */
export function opMinutes(op: Pick<WorkOp, 'setupMin' | 'perHour'>, qty: number): number {
  const m = op.setupMin + (op.perHour ? (qty / op.perHour) * 60 : 0)
  return Math.max(STEP_MIN, Math.ceil(m / STEP_MIN - 1e-9) * STEP_MIN)
}

/** the operations of an item in the order of work; the same operation (cover and block) is one */
export function sortedSteps(item: PlanItem, ops: Map<string, WorkOp>) {
  const sum = new Map<string, number>()
  for (const s of item.steps) if (s.qty > 0 && ops.has(s.op)) sum.set(s.op, (sum.get(s.op) ?? 0) + s.qty)
  return [...sum].map(([key, qty]) => ({ op: ops.get(key)!, qty })).sort((a, b) => ORDER[a.op.kind] - ORDER[b.op.kind])
}

export interface PlanInput {
  now: Date
  orders: PlanOrder[]
  ops: WorkOp[]
  people: Employee[]
  calendar: Calendar
  /** the plan of one branch: only its shifts count */
  branchId?: string
  settings: PlanSettings
  pins?: Record<string, TaskPin>
  /** already started or done: keep their time and are not planned again */
  started?: PlanTask[]
}

type Busy = [number, number][]

export class Planner {
  private free = new Map<string, Busy>()
  private load = new Map<string, number>()
  private machines = new Map<string, Busy>()
  private ops: Map<string, WorkOp>
  private started: Map<string, PlanTask>
  private from: number
  private input: PlanInput

  constructor(input: PlanInput) {
    this.input = input
    this.ops = new Map(input.ops.map((o) => [o.key, o]))
    this.started = new Map((input.started ?? []).map((t) => [t.id, t]))
    this.from = ceilTo(input.now.getTime(), STEP_MIN)
    for (const e of input.people) {
      const list: Busy = []
      for (let i = 0; i <= HORIZON_DAYS; i++) {
        const day = ymd(addDays(input.now, i))
        const at = parseISO(day)
        for (const [a, b] of workIntervals(e, day, input.calendar, input.branchId)) {
          const x = Math.max(addMinutes(at, a).getTime(), this.from)
          const y = addMinutes(at, b).getTime()
          if (y > x) list.push([x, y])
        }
      }
      this.free.set(e.id, list)
    }
    for (const t of this.started.values()) this.take(t.employeeId, t.machineId, t.segments.map((s): [number, number] => [parseISO(s.start).getTime(), parseISO(s.end).getTime()]))
  }

  private take(who: string, machine: string | null, parts: Busy) {
    const cut = (list: Busy): Busy => parts.reduce((l, [a, b]) => l.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y] as [number, number]] : ([[x, a], [b, y]] as Busy).filter(([p, q]) => q > p))), list)
    this.free.set(who, cut(this.free.get(who) ?? []))
    this.load.set(who, (this.load.get(who) ?? 0) + parts.reduce((s, [a, b]) => s + b - a, 0))
    if (machine) this.machines.set(machine, [...(this.machines.get(machine) ?? []), ...parts])
  }

  /** the first time the person and the machine are both free */
  private slot(who: string, machine: string | null, minutes: number, after: number): Busy | null {
    const need = minutes * MIN
    let list = (this.free.get(who) ?? []).flatMap(([a, b]): Busy => (b > after ? [[Math.max(a, after), b]] : []))
    const longest = list.reduce((m, [a, b]) => Math.max(m, b - a), 0)
    for (const [a, b] of (machine && this.machines.get(machine)) || []) list = list.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y] as [number, number]] : ([[x, a], [b, y]] as Busy).filter(([p, q]) => q > p)))
    if (need <= longest) {
      const fit = list.find(([a, b]) => b - a >= need)
      return fit ? [[fit[0], fit[0] + need]] : null
    }
    const parts: Busy = []
    let left = need
    for (const [a, b] of list) {
      const take = Math.min(left, b - a)
      parts.push([a, a + take])
      left -= take
      if (!left) return parts
    }
    return null
  }

  private candidates(op: WorkOp): { main: Employee[]; backup: Employee[] } {
    const { people, settings } = this.input
    const active = people.filter((e) => e.plan === 'main' || (e.plan === 'reserve' && settings.useReserve))
    return { main: active.filter((e) => op.people[e.id] === 'main'), backup: active.filter((e) => op.people[e.id] === 'backup') }
  }

  /** who does it and when; null — nobody can */
  private assign(op: WorkOp, minutes: number, after: number, pin?: TaskPin) {
    const from = Math.max(after, pin?.start ? parseISO(pin.start).getTime() : 0)
    const best = (list: Employee[]) => {
      let out: { who: string; parts: Busy } | null = null
      // of two who finish at the same time — the one with less work
      for (const e of [...list].sort((x, y) => (this.load.get(x.id) ?? 0) - (this.load.get(y.id) ?? 0))) {
        const parts = this.slot(e.id, op.machineId, minutes, from)
        if (parts && (!out || parts.at(-1)![1] < out.parts.at(-1)![1])) out = { who: e.id, parts }
      }
      return out
    }
    const pinned = pin?.employeeId && this.input.people.find((e) => e.id === pin.employeeId)
    if (pinned) return best([pinned])
    const { main, backup } = this.candidates(op)
    const a = best(main)
    const b = best(backup)
    if (!a || !b) return a ?? b
    return a.parts.at(-1)![1] - b.parts.at(-1)![1] >= this.input.settings.backupGainMin * MIN ? b : a
  }

  /** places the operations of one order, returns its ready time */
  add(order: PlanOrder): { tasks: PlanTask[]; blocked: BlockedStep[]; readyAt: number | null } {
    const tasks: PlanTask[] = []
    const blocked: BlockedStep[] = []
    const { pins } = this.input
    let ready = this.from

    const place = (id: string, itemName: string, op: WorkOp, qty: number, after: number): number | null => {
      const was = this.started.get(id)
      if (was) {
        tasks.push(was)
        return Math.max(after, parseISO(was.segments.at(-1)!.end).getTime())
      }
      const minutes = opMinutes(op, qty)
      const pin = pins?.[id]
      const got = op.broken || op.absent ? null : this.assign(op, minutes, after, pin)
      if (!got) {
        blocked.push({ order: order.number, item: itemName, opName: op.name, reason: op.absent ? 'Немає обладнання у філії' : op.broken ? `${op.machineName} у ремонті` : 'Немає виконавця' })
        return null
      }
      this.take(got.who, op.machineId, got.parts)
      tasks.push({
        id,
        order: order.number,
        client: order.client,
        deadline: order.deadline,
        item: itemName,
        op: op.key,
        opName: op.name,
        kind: op.kind,
        machineId: op.machineId,
        machineName: op.machineName,
        qty,
        unit: op.unit,
        employeeId: got.who,
        segments: got.parts.map(([a, b]): Segment => ({ start: iso(a), end: iso(b) })),
        minutes,
        pinned: Boolean(pin),
      })
      return got.parts.at(-1)![1]
    }

    order.items.forEach((item, n) => {
      let at: number | null = this.from
      let wet = false
      for (const { op, qty } of sortedSteps(item, this.ops)) {
        if (at === null) break
        const first = ORDER[op.kind] <= ORDER.coat
        if (!first && wet) {
          at += item.dryHours * 60 * MIN
          wet = false
        }
        at = place(`${order.number}:${n}:${op.key}`, item.name, op, qty, at)
        if (first) wet = true
      }
      // nothing to do after drying, but it cannot be packed wet
      if (at !== null && wet) at += item.dryHours * 60 * MIN
      if (at !== null) ready = Math.max(ready, at)
    })
    if (blocked.length) return { tasks, blocked, readyAt: null }
    const pack = this.ops.get(PACK_OP)
    const end = pack && order.items.some((i) => i.steps.length) ? place(`${order.number}:${PACK_OP}`, '', pack, 1, ready) : ready
    return { tasks, blocked, readyAt: end }
  }
}

export const byUrgency = (a: PlanOrder, b: PlanOrder) => Number(b.urgent) - Number(a.urgent) || (a.deadline ?? '9').localeCompare(b.deadline ?? '9') || a.createdAt.localeCompare(b.createdAt)

/** pinned orders first: the time chosen by hand must stay free for them */
export function buildPlan(input: PlanInput): PlanResult & { planner: Planner } {
  const planner = new Planner(input)
  const hasPin = (o: PlanOrder) => Object.keys(input.pins ?? {}).some((k) => k.startsWith(`${o.number}:`))
  const out: PlanResult = { tasks: [], orders: [], blocked: [] }
  for (const o of [...input.orders].sort((a, b) => Number(hasPin(b)) - Number(hasPin(a)) || byUrgency(a, b))) {
    const r = planner.add(o)
    out.tasks.push(...r.tasks)
    out.blocked.push(...r.blocked)
    if (r.readyAt !== null) {
      const over = o.deadline ? Math.round((r.readyAt - new Date(o.deadline).getTime()) / MIN) : -Infinity
      out.orders.push({ order: o.number, client: o.client, readyAt: iso(r.readyAt), deadline: o.deadline, lateMin: Math.max(0, over), tight: over <= 0 && over > -input.settings.bufferMin })
    }
  }
  return { ...out, planner }
}

/** «Стандартний час готовності» of the first working day that is not earlier than `after` */
export function standardFrom(after: Date, settings: PlanSettings, branch: BranchHours): Date {
  for (let i = 0; i <= HORIZON_DAYS; i++) {
    const day = ymd(addDays(after, i))
    const at = addMinutes(parseISO(day), toMin(settings.standardReady))
    if (branch.days.includes(isoDay(day)) && at >= after) return at
  }
  return after
}

/** by payment alone: paid before the cut-off — today, later — the next working day */
export function standardReady(paidAt: Date, settings: PlanSettings, branch: BranchHours): Date {
  const today = ymd(paidAt)
  const sameDay = branch.days.includes(isoDay(today)) && paidAt <= addMinutes(parseISO(today), toMin(settings.cutoff))
  return standardFrom(sameDay ? paidAt : addDays(parseISO(today), 1), settings, branch)
}

/** what can be promised: the standard time of the first day by which the work ends with the reserve */
export const promise = (paidAt: Date, workEnd: number, settings: PlanSettings, branch: BranchHours): Date =>
  standardFrom(new Date(Math.max(standardReady(paidAt, settings, branch).getTime(), workEnd + settings.bufferMin * MIN)), settings, branch)

export const isoMinute = iso
