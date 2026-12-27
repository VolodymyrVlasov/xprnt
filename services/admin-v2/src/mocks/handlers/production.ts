import { http, HttpResponse } from 'msw'

import { hoursError } from '@/features/branches/model'
import { daysBetween, toHHMM, workIntervals, ymd } from '@/features/production/model/calendar'
import { isoMinute, promise, standardFrom, standardReady } from '@/features/production/model/plan'
import type { BranchHours, PlanItem, PlanResponse, PlanSettings, ReadyResponse, TaskPin } from '@/features/production/types'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import { db, saveDb, workshop } from '../db'
import { equipmentState } from '../equipmentStore'
import { calendar, currentPlan } from '../production'
import { API, error, handle } from './utils'

const denied = (u: User) => (u.role.role === 'admin' ? null : error(403, 'Доступно лише адміністратору'))

export const productionHandlers = [
  http.get(
    `${API}/production/plan`,
    handle(({ url }) => {
      const from = url.searchParams.get('from') ?? ymd(now())
      const to = url.searchParams.get('to') ?? from
      const { tasks, orders, blocked } = currentPlan()
      const c = calendar()
      const inside = (t: (typeof tasks)[number]) => t.segments.some((s) => s.end.slice(0, 10) >= from && s.start.slice(0, 10) <= to)
      const res: PlanResponse = {
        branch: workshop().hours,
        from,
        to,
        tasks: tasks.filter(inside),
        orders,
        blocked,
        people: db.employees
          .filter((e) => e.plan !== 'none')
          .map((e) => ({
            id: e.id,
            name: `${e.name} ${e.lastname}`,
            title: e.title,
            plan: e.plan,
            days: Object.fromEntries(daysBetween(from, to).map((d) => [d, workIntervals(e, d, c).map(([a, b]) => ({ start: `${d}T${toHHMM(a)}`, end: `${d}T${toHHMM(b)}` }))])),
          })),
        machines: equipmentState.items.map((m) => ({ id: m.id, name: m.shortName })),
      }
      return HttpResponse.json(res)
    }),
  ),

  // «Найближчий час готовності» of a new order after everything already in the queue; the queue does not move
  http.post(
    `${API}/production/ready`,
    handle(
      async ({ request }) => {
        const { items, order } = (await request.json()) as { items: PlanItem[]; order?: string }
        const plan = currentPlan()
        const s = db.planSettings
        const branch = workshop().hours
        const paidAt = now()
        // an order in the queue already has its own time there, a new one goes after everything
        const queued = order && [...plan.orders, ...plan.blocked].some((x) => x.order === order)
        const own = queued ? null : plan.planner.add({ number: 'new', client: '', deadline: null, createdAt: '', urgent: false, items })
        const tasks = own?.tasks ?? plan.tasks.filter((t) => t.order === order)
        const found = plan.orders.find((o) => o.order === order)?.readyAt
        const end = own ? own.readyAt : found ? new Date(found).getTime() : null
        return HttpResponse.json({
          readyAt: end === null ? null : isoMinute((own ? promise(paidAt, end, s, branch) : standardFrom(new Date(end + s.bufferMin * 60_000), s, branch)).getTime()),
          workEnd: end === null ? null : isoMinute(end),
          standardAt: isoMinute(standardReady(paidAt, s, branch).getTime()),
          workMin: tasks.reduce((a, t) => a + t.minutes, 0),
          dryHours: Math.max(0, ...items.map((i) => i.dryHours)),
          tasks,
          blocked: own?.blocked ?? plan.blocked.filter((b) => b.order === order),
        } satisfies ReadyResponse)
      },
      { failable: false },
    ),
  ),

  // a change by hand: another person or a later start; empty — back to the automatic plan
  http.put(
    `${API}/production/tasks/:id`,
    handle(async ({ params, request, user }) => {
      const id = decodeURIComponent(String(params.id))
      const pin = (await request.json()) as TaskPin
      if (user.role.role === 'manager') return error(403, 'Недоступно для вашої ролі')
      if (db.workLog?.some((t) => t.id === id)) return error(409, 'Операція вже почалася')
      if (pin.employeeId && !db.employees.some((e) => e.id === pin.employeeId && e.plan !== 'none')) return error(422, 'Виберіть виконавця')
      if (pin.employeeId || pin.start) db.workPins[id] = pin
      else delete db.workPins[id]
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  http.get(`${API}/production/settings`, handle(() => HttpResponse.json({ ...db.planSettings, branch: workshop().hours }))),
  http.put(
    `${API}/production/settings`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const { branch, ...s } = (await request.json()) as PlanSettings & { branch: BranchHours }
      if (!(s.bufferMin >= 0 && s.backupGainMin >= 0)) return error(422, 'Перевірте запас часу')
      if (!(s.standardReady > branch.start && s.standardReady <= branch.end)) return error(422, 'Час готовності має бути в межах робочого дня')
      const wrong = hoursError(branch)
      if (wrong) return error(422, wrong)
      db.planSettings = s
      workshop().hours = branch
      saveDb()
      return HttpResponse.json({ ...s, branch })
    }),
  ),
]
