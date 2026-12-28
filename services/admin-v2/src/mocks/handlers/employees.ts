import { http, HttpResponse } from 'msw'

import { distribute } from '@/features/production/model/shifts'
import { toMin } from '@/features/production/model/calendar'
import type { DistributeInput, Employee, Hours, SkillLevel, WorkSchedule, Ymd } from '@/features/production/types'
import type { User } from '@/types'

import { homeBranch, oneBranch } from '../branchScope'
import { db, saveDb, workshop } from '../db'
import { workOps } from '../production'
import { API, error, handle } from './utils'

const denied = (u: User) => (u.role.role === 'admin' ? null : error(403, 'Доступно лише адміністратору'))
const wrongHours = (h: Hours | null | undefined) => Boolean(h && !(toMin(h.end) > toMin(h.start)))
const state = () => ({ employees: db.employees, schedules: db.schedules, branch: workshop().hours, shifts: db.shifts })

function checkEmployee(e: Employee): string | null {
  if (!e.name?.trim() || !e.lastname?.trim()) return 'Вкажіть імʼя й прізвище'
  if (!e.title?.trim()) return 'Вкажіть посаду'
  if (db.employees.some((x) => x.id !== e.id && x.email && x.email.toLowerCase() === e.email?.trim().toLowerCase())) return 'Такий e-mail уже є в іншого працівника'
  if (e.absences.some((a) => a.to < a.from)) return 'Відсутність: дата «по» раніша за дату «з»'
  return null
}

function checkSchedule(s: WorkSchedule): string | null {
  if (!s.name?.trim()) return 'Вкажіть назву графіка'
  const r = s.rule
  if (r.type === 'cycle') return wrongHours(r) ? 'Кінець зміни має бути пізніше за початок' : r.on < 1 || r.off < 0 ? 'Вкажіть кількість робочих і вихідних днів' : null
  const days = r.weeks.flatMap((w) => Object.values(w))
  return !days.length ? 'Виберіть хоча б один робочий день' : days.some(wrongHours) ? 'Кінець зміни має бути пізніше за початок' : null
}

export const employeeHandlers = [
  // people with their schedules and shifts; everyone of the workshop sees who works when
  http.get(`${API}/employees`, handle(() => HttpResponse.json(state()))),

  http.put(
    `${API}/employees/:id`,
    handle(async ({ params, request, url, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as Employee
      const isNew = params.id === 'new'
      const branchId = body.branchId || (oneBranch({ request, url, user }) ?? homeBranch(user))
      const e = { ...body, id: isNew ? crypto.randomUUID() : String(params.id), branchId, extraBranchIds: body.extraBranchIds.filter((x) => x !== branchId) }
      const wrong = checkEmployee(e)
      if (wrong) return error(422, wrong)
      const i = db.employees.findIndex((x) => x.id === e.id)
      if (!isNew && i < 0) return error(404, 'Працівника не знайдено')
      if (isNew) db.employees.push(e)
      else db.employees[i] = e
      saveDb()
      return HttpResponse.json(e)
    }),
  ),

  http.put(
    `${API}/work-schedules/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const s = (await request.json()) as WorkSchedule
      const wrong = checkSchedule(s)
      if (wrong) return error(422, wrong)
      if (db.schedules.some((x) => x.id !== params.id && x.name.trim() === s.name.trim())) return error(409, 'Графік з такою назвою вже є')
      const i = db.schedules.findIndex((x) => x.id === params.id)
      const saved = { ...s, id: i < 0 ? crypto.randomUUID() : String(params.id) }
      if (i < 0) db.schedules.push(saved)
      else db.schedules[i] = saved
      saveDb()
      return HttpResponse.json(saved)
    }),
  ),
  http.delete(
    `${API}/work-schedules/:id`,
    handle(({ params, user }) => {
      const no = denied(user)
      if (no) return no
      const used = db.employees.filter((e) => e.scheduleId === params.id)
      if (used.length) return error(409, `За цим графіком працюють: ${used.map((e) => `${e.name} ${e.lastname}`).join(', ')}`)
      db.schedules = db.schedules.filter((s) => s.id !== params.id)
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  // one day: hours, a day off (null) or back to the schedule (undefined)
  http.put(
    `${API}/shifts/:employeeId/:day`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const { hours } = (await request.json()) as { hours?: Hours | null }
      if (wrongHours(hours)) return error(422, 'Кінець зміни має бути пізніше за початок')
      const own = (db.shifts[String(params.employeeId)] ??= {})
      if (hours === undefined) delete own[String(params.day)]
      else own[String(params.day)] = hours
      saveDb()
      return HttpResponse.json(state())
    }),
  ),

  http.post(
    `${API}/shifts/distribute`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as DistributeInput & { apply?: boolean }
      if (!body.ids.length) return error(422, 'Виберіть працівників')
      if (body.to < body.from) return error(422, 'Перевірте період')
      const r = distribute(db.employees, workshop().hours, body)
      if (body.apply) {
        for (const [id, days] of Object.entries(r.shifts)) db.shifts[id] = { ...db.shifts[id], ...(days as Record<Ymd, Hours | null>) }
        saveDb()
      }
      return HttpResponse.json(r)
    }),
  ),

  // ---- operations: norms and who does them
  http.get(`${API}/work-ops`, handle(() => HttpResponse.json(workOps()))),
  http.put(
    `${API}/work-ops`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as { key: string; setupMin: number; perHour: number | null; people: Record<string, SkillLevel> }[]
      const ops = new Map(workOps().map((o) => [o.key, o]))
      for (const o of body) {
        if (!ops.has(o.key)) return error(422, 'Операції вже немає')
        if (!(o.setupMin >= 0) || (o.perHour !== null && !(o.perHour > 0))) return error(422, `${ops.get(o.key)!.name}: перевірте норму часу`)
      }
      for (const o of body) db.workNorms[o.key] = { ...db.workNorms[o.key], setupMin: o.setupMin, perHour: o.perHour, people: o.people }
      saveDb()
      return HttpResponse.json(workOps())
    }),
  ),
]
