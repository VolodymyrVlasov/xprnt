import { http, HttpResponse } from 'msw'

import { hoursError } from '@/features/branches/model'
import { daysBetween, toHHMM, workIntervals, ymd } from '@/features/production/model/calendar'
import { isoMinute, standardReady } from '@/features/production/model/plan'
import type { BranchHours, BranchPlan, Employee, OrderBranches, PlanItem, PlanResponse, PlanSettings, ReadyResponse, TaskPin } from '@/features/production/types'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import { homeBranch, oneBranch, scopeOf } from '../branchScope'
import { db, planSettingsOf, saveDb } from '../db'
import { equipmentState } from '../equipmentStore'
import { branchesReady, calendar, currentPlan, productionBranch, workshops } from '../production'
import { API, error, handle } from './utils'

const denied = (u: User) => (u.role.role === 'admin' ? null : error(403, 'Доступно лише адміністратору'))
const settingsBranch = (ctx: Parameters<typeof scopeOf>[0]) => {
  const own = db.branches.filter((b) => b.workshop && scopeOf(ctx).includes(b.id))
  return own[0] ?? db.branches[0]
}

export const productionHandlers = [
  http.get(
    `${API}/production/plan`,
    handle((ctx) => {
      const p = ctx.url.searchParams
      const from = p.get('from') ?? ymd(now())
      const to = p.get('to') ?? from
      const c = calendar()
      const scope = scopeOf(ctx)
      const days = daysBetween(from, to)
      const plans = db.branches
        .filter((b) => b.workshop && scope.includes(b.id))
        .map((b): BranchPlan => {
          const { tasks, orders, blocked } = currentPlan(b.id)
          const inside = tasks.filter((t) => t.segments.some((s) => s.end.slice(0, 10) >= from && s.start.slice(0, 10) <= to))
          const works = (e: Employee) => e.branchId === b.id || inside.some((t) => t.employeeId === e.id) || days.some((d) => workIntervals(e, d, c, b.id).length)
          return {
            branchId: b.id,
            name: b.name,
            branch: b.hours,
            tasks: inside,
            orders,
            blocked,
            people: db.employees
              .filter((e) => e.plan !== 'none' && works(e))
              .map((e) => ({
                id: e.id,
                name: `${e.name} ${e.lastname}`,
                title: e.title,
                plan: e.plan,
                days: Object.fromEntries(days.map((d) => [d, workIntervals(e, d, c, b.id).map(([x, y]) => ({ start: `${d}T${toHHMM(x)}`, end: `${d}T${toHHMM(y)}` }))])),
              })),
            machines: equipmentState.items.filter((m) => m.branchId === b.id).map((m) => ({ id: m.id, name: m.shortName })),
          }
        })
      return HttpResponse.json({ from, to, plans } satisfies PlanResponse)
    }),
  ),

  // «Найближчий час готовності» of a new order after everything already in the queue; the queue does not move
  http.post(
    `${API}/production/ready`,
    handle(
      async (ctx) => {
        const { items, order, ...asked } = (await ctx.request.json()) as { items: PlanItem[]; order?: string } & OrderBranches
        const saved = db.orders.find((o) => o.number === order)
        const branchId = asked.branchId ?? saved?.branch_id ?? oneBranch(ctx) ?? homeBranch(ctx.user)
        const productionBranchId = asked.productionBranchId ?? saved?.production_branch_id ?? productionBranch(branchId, items)
        const all = branchesReady(branchId, items, order)
        const { ready, end, tasks, blocked } = all.find((x) => x.ready.branchId === productionBranchId) ?? all[0]
        return HttpResponse.json({
          readyAt: ready.readyAt,
          workEnd: end === null ? null : isoMinute(end),
          standardAt: isoMinute(standardReady(now(), planSettingsOf(productionBranchId), (db.branches.find((b) => b.id === branchId) ?? db.branches[0]).hours).getTime()),
          workMin: tasks.reduce((a, t) => a + t.minutes, 0),
          dryHours: Math.max(0, ...items.map((i) => i.dryHours)),
          tasks,
          blocked,
          productionBranchId,
          branches: all.map((x) => x.ready),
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
      if (db.workLog?.some((t) => t.id === id)) return error(409, 'Операція вже почалася')
      if (pin.employeeId && !db.employees.some((e) => e.id === pin.employeeId && e.plan !== 'none')) return error(422, 'Виберіть виконавця')
      const task = workshops().flatMap((b) => currentPlan(b).tasks).find((t) => t.id === id)
      const nameOf = (who?: string) => db.employees.filter((e) => e.id === who).map((e) => `${e.name} ${e.lastname}`)[0] ?? null
      const moved = pin.employeeId && pin.employeeId !== task?.employeeId ? { by: `${user.name} ${user.lastname ?? ''}`.trim(), at: isoMinute(now().getTime()), was: nameOf(task?.employeeId) } : pin.employeeId ? db.workPins[id]?.moved : undefined
      if (pin.employeeId || pin.start) db.workPins[id] = { ...pin, ...(moved && { moved }) }
      else delete db.workPins[id]
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  // `?branchId=` or the choice in the header; «Усі філії» — the first one with a workshop
  http.get(
    `${API}/production/settings`,
    handle((ctx) => {
      const b = settingsBranch(ctx)
      return HttpResponse.json({ ...planSettingsOf(b.id), branchId: b.id, branch: b.hours })
    }),
  ),
  http.put(
    `${API}/production/settings`,
    handle(async (ctx) => {
      const no = denied(ctx.user)
      if (no) return no
      const { branch, branchId, ...s } = (await ctx.request.json()) as PlanSettings & { branch: BranchHours; branchId: string }
      const target = db.branches.find((b) => b.id === branchId)
      if (!target) return error(404, 'Філію не знайдено')
      if (!(s.bufferMin >= 0 && s.backupGainMin >= 0)) return error(422, 'Перевірте запас часу')
      if (!(s.standardReady > branch.start && s.standardReady <= branch.end)) return error(422, 'Час готовності має бути в межах робочого дня')
      const wrong = hoursError(branch)
      if (wrong) return error(422, wrong)
      db.planSettings[target.id] = s
      target.hours = branch
      saveDb()
      return HttpResponse.json({ ...s, branchId, branch })
    }),
  ),
]
