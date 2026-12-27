/** Rows of the day timeline: people or machines. */
import { formatMinutes } from '@/lib/format'

import type { PlanResponse, PlanTask, Segment, Ymd } from './types'
import { loadOf, minuteOf, percent, piecesOn, rowsOf } from './view'

export interface TimelineRow {
  id: string
  title: string
  sub: string
  /** when the row can work; null — the whole day (a machine) */
  open: Segment[] | null
  tasks: PlanTask[]
}

export function peopleRows(plan: PlanResponse, day: Ymd): TimelineRow[] {
  return rowsOf(plan.people, plan.tasks, [day]).map((p) => {
    const { busy, work } = loadOf(p, plan.tasks, day)
    return { id: p.id, title: p.name, sub: work ? `${percent(busy, work)} % · вільно ${formatMinutes(Math.max(0, work - busy))}` : 'не працює', open: p.days[day] ?? [], tasks: plan.tasks.filter((t) => t.employeeId === p.id) }
  })
}

export function machineRows(plan: PlanResponse, day: Ymd): TimelineRow[] {
  const rows = plan.machines.map((m) => ({ id: m.id, title: m.name, open: null, tasks: plan.tasks.filter((t) => t.machineId === m.id) }))
  return [...rows, { id: 'hands', title: 'Без машини', open: null, tasks: plan.tasks.filter((t) => t.machineId === null) }]
    .map((r) => ({ ...r, pieces: piecesOn(r.tasks, day) }))
    .filter((r) => r.pieces.length > 0)
    .map(({ pieces, ...r }) => ({ ...r, sub: formatMinutes(pieces.reduce((s, x) => s + minuteOf(x.segment.end) - minuteOf(x.segment.start), 0)) }))
}
