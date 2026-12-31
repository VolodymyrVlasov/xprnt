import { http, HttpResponse } from 'msw'

import type { OpNormInput, Skill } from '@/features/employees/api'
import { canWorkAt } from '@/features/employees/view'
import { distribute } from '@/features/production/model/shifts'
import { branchHours, shiftOf, toMin, ymd } from '@/features/production/model/calendar'
import type { DistributeInput, Employee, Hours, ShiftHours, WorkSchedule, Ymd } from '@/features/production/types'
import { now } from '@/lib/clock'
import { sortRoles } from '@/lib/permissions'
import type { User } from '@/types'

import { accessOf, dropPassword, makeLink, mayOpen, nextAccess, syncUser } from '../access'
import { homeBranch, oneBranch, scopeOf } from '../branchScope'
import { db, saveDb } from '../db'
import { dropEmployee, employeeOf, makeMissingCards, writeCard } from '../people'
import { branchOps, calendar, workOps, workshops } from '../production'
import { API, error, handle } from './utils'

const denied = (u: User) => (mayOpen(u, 'employees') ? null : error(403, 'Немає доступу до розділу'))
/** sign-in and rights of people stay with the admin, whoever has the section */
const notAdmin = (u: User) => (u.role.role === 'admin' ? null : error(403, 'Доступно лише адміністратору'))
const wrongHours = (h: Hours | null | undefined) => Boolean(h && !(toMin(h.end) > toMin(h.start)))
type Ctx = Parameters<typeof scopeOf>[0]
/** people of the chosen branch: its own and those who also work there; every branch is in the calendar */
function state(ctx: Ctx) {
  makeMissingCards()
  const scope = scopeOf(ctx)
  const admin = ctx.user.role.role === 'admin'
  const employees = db.employees.filter((e) => [e.branchId, ...e.extraBranchIds].some((id) => scope.includes(id)))
  return { employees: employees.map((e) => ({ ...e, access: admin ? accessOf(e) : null })), ...calendar() }
}
function skillsOf(id: string): Skill[] {
  const e = db.employees.find((x) => x.id === id)
  if (!e) return []
  const own = new Set(workshops().filter((b) => canWorkAt(e, b)).flatMap((b) => branchOps(b).ops.filter((o) => !o.absent).map((o) => o.key)))
  return workOps().filter((o) => own.has(o.key)).map(({ key, kind, name, machineName, people }) => ({ key, kind, name, machineName, level: people[id] ?? 'none' }))
}
const branchName = (id: string) => db.branches.find((b) => b.id === id)?.name ?? ''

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

/** a shift without a branch is of the main one: it stays there when the main branch changes */
function keepBranch(e: Employee) {
  for (const h of Object.values(db.shifts[e.id] ?? {})) if (h) h.branchId ??= e.branchId
}

export const employeeHandlers = [
  // people with their schedules and shifts; everyone of the workshop sees who works when
  http.get(`${API}/employees`, handle((ctx) => HttpResponse.json(state(ctx)))),

  http.put(
    `${API}/employees/:id`,
    handle(async ({ params, request, url, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as Employee
      body.roles = sortRoles(body.roles ?? [body.role])
      if (!body.roles.length) return error(422, 'Виберіть права доступу')
      body.role = body.roles[0]
      const admin = user.role.role === 'admin'
      const isNew = params.id === 'new'
      const branchId = body.branchId || (oneBranch({ request, url, user }) ?? homeBranch(user))
      const was = isNew ? undefined : db.employees.find((x) => x.id === params.id)
      if (!admin && !was && body.role === 'admin') return error(403, 'Права дає лише адміністратор')
      if (!admin && was) {
        if (accessOf(was).enabled && (body.email !== was.email || body.phone !== was.phone)) return error(403, 'E-mail і телефон людини, яка входить у систему, змінює адміністратор')
        body.role = was.role
        body.roles = was.roles
      }
      const enabled = admin ? (body.access?.enabled ?? true) : was ? accessOf(was).enabled : false
      if (isNew && body.contactId && employeeOf(body.contactId)) return error(409, 'Це вже працівник')
      if (admin && was?.id === user.id && (body.role !== 'admin' || !enabled)) return error(409, 'Не можна забрати доступ адміністратора в себе')
      if (admin && body.access?.enabled && !body.email?.trim()) return error(422, 'Для входу в систему потрібен e-mail')
      const e: Employee = { ...body, access: nextAccess(was, enabled, user), id: isNew ? crypto.randomUUID() : String(params.id), branchId, extraBranchIds: body.extraBranchIds.filter((x) => x !== branchId) }
      const wrong = checkEmployee(e)
      if (wrong) return error(422, wrong)
      const i = db.employees.findIndex((x) => x.id === e.id)
      if (!isNew && i < 0) return error(404, 'Працівника не знайдено')
      if (!isNew && e.branchId !== db.employees[i].branchId) keepBranch(db.employees[i])
      const today = ymd(now())
      const lost = Object.entries(db.shifts[e.id] ?? {}).filter(([day, h]) => h && day >= today && !canWorkAt(e, h.branchId ?? e.branchId))
      if (lost.length) return error(409, `Є зміни у філії «${branchName(lost[0][1]!.branchId!)}»: ${lost.map(([d]) => `${d.slice(8)}.${d.slice(5, 7)}`).sort().join(', ')}. Спершу зніміть їх`)
      if (isNew) db.employees.push(e)
      else db.employees[i] = e
      const card = db.contacts.find((c) => c.id === e.contactId)
      writeCard(e, was ?? (card && { phone: '', email: '' }))
      syncUser(e)
      saveDb()
      return HttpResponse.json({ ...e, access: admin ? accessOf(e) : null })
    }),
  ),

  http.delete(
    `${API}/employees/:id`,
    handle(({ params, user }) => {
      const e = db.employees.find((x) => x.id === params.id)
      const no = notAdmin(user) ?? (e ? null : error(404, 'Працівника не знайдено'))
      if (no) return no
      const why = dropEmployee(user, e!)
      if (why) return error(409, why)
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  // «Уміння»: the operations of the branches of the person
  http.get(`${API}/employees/:id/skills`, handle(({ params, user }) => denied(user) ?? HttpResponse.json(skillsOf(String(params.id))))),
  http.put(
    `${API}/employees/:id/skills`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const id = String(params.id)
      const known = new Set(skillsOf(id).map((s) => s.key))
      const body = (await request.json()) as Record<string, Skill['level']>
      if (Object.keys(body).some((k) => !known.has(k))) return error(422, 'Операції вже немає. Оновіть сторінку')
      for (const [key, level] of Object.entries(body)) {
        const norm = (db.workNorms[key] ??= { setupMin: 10, perHour: null, people: {} })
        // the seed shares one list between several operations
        const { [id]: _, ...others } = norm.people
        db.workNorms[key] = { ...norm, people: level === 'none' ? others : { ...others, [id]: level } }
      }
      saveDb()
      return HttpResponse.json(skillsOf(id))
    }),
  ),

  // the link for the first password; the reset gives a new one
  http.post(
    `${API}/employees/:id/link`,
    handle(({ params, user }) => {
      const e = db.employees.find((x) => x.id === params.id)
      if (!e) return error(404, 'Працівника не знайдено')
      if (!accessOf(e).enabled) return error(409, 'Вхід вимкнено')
      if (accessOf(e).state === 'active') return error(409, 'Працівник уже має пароль')
      return notAdmin(user) ?? HttpResponse.json({ token: makeLink(e), employee: e })
    }),
  ),
  http.post(
    `${API}/employees/:id/reset`,
    handle(({ params, user }) => {
      const no = notAdmin(user)
      if (no) return no
      const e = db.employees.find((x) => x.id === params.id)
      if (!e) return error(404, 'Працівника не знайдено')
      if (e.id === user.id) return error(409, 'Свій пароль можна змінити в профілі')
      if (!accessOf(e).enabled) return error(409, 'Вхід вимкнено')
      dropPassword(e)
      return HttpResponse.json({ token: makeLink(e), employee: e })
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
    handle(async (ctx) => {
      const { params, request, user } = ctx
      const no = denied(user)
      if (no) return no
      const { hours } = (await request.json()) as { hours?: ShiftHours | null }
      const day = String(params.day)
      const e = db.employees.find((x) => x.id === params.employeeId)
      if (!e) return error(404, 'Працівника не знайдено')
      if (wrongHours(hours)) return error(422, 'Кінець зміни має бути пізніше за початок')
      if (hours?.branchId && (!canWorkAt(e, hours.branchId) || !db.branches.some((b) => b.id === hours.branchId))) return error(422, 'Працівник не працює в цій філії')
      const was = shiftOf(e, day, calendar())?.branchId
      const own = (db.shifts[e.id] ??= {})
      if (hours === undefined) delete own[day]
      else own[day] = hours
      // the work put on the person by hand for this day cannot follow to another branch
      const moved = was !== undefined && shiftOf(e, day, calendar())?.branchId !== was
      const unpinned = moved ? Object.entries(db.workPins).filter(([, p]) => p.employeeId === e.id && (!p.start || p.start.startsWith(day))) : []
      for (const [id] of unpinned) delete db.workPins[id]
      saveDb()
      return HttpResponse.json({ unpinned: unpinned.length })
    }),
  ),

  http.post(
    `${API}/shifts/distribute`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as DistributeInput & { apply?: boolean }
      if (!db.branches.some((b) => b.id === body.branchId)) return error(422, 'Виберіть філію')
      if (!body.ids.length) return error(422, 'Виберіть працівників')
      if (body.to < body.from) return error(422, 'Перевірте період')
      const c = calendar()
      const elsewhere = (e: Employee, day: Ymd) => (shiftOf(e, day, c)?.branchId ?? body.branchId) !== body.branchId
      const r = distribute(db.employees, branchHours(c, body.branchId), body, elsewhere)
      if (body.apply) {
        for (const [id, days] of Object.entries(r.shifts)) db.shifts[id] = { ...db.shifts[id], ...Object.fromEntries(Object.entries(days).map(([d, h]) => [d, h && { ...h, branchId: body.branchId }])) }
        saveDb()
      }
      return HttpResponse.json(r)
    }),
  ),

  // ---- operations: norms and who does them
  http.get(
    `${API}/work-ops`,
    handle((ctx) => {
      // the machines of the chosen branch; «Усі філії» — of all of them
      const own = new Set(scopeOf(ctx).filter((id) => workshops().includes(id)).flatMap((id) => branchOps(id).ops.filter((o) => !o.absent).map((o) => o.key)))
      return HttpResponse.json(workOps().filter((o) => own.has(o.key)))
    }),
  ),
  http.put(
    `${API}/work-ops`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as OpNormInput[]
      const ops = new Map(workOps().map((o) => [o.key, o]))
      for (const o of body) {
        if (!ops.has(o.key)) return error(422, 'Операції вже немає')
        if (!(o.setupMin >= 0) || (o.perHour !== null && !(o.perHour > 0))) return error(422, `${ops.get(o.key)!.name}: перевірте норму часу`)
      }
      for (const o of body) db.workNorms[o.key] = { ...db.workNorms[o.key], setupMin: o.setupMin, perHour: o.perHour, people: o.people, ...(o.machineId !== undefined && o.key.startsWith('nom:') ? { machineId: o.machineId ?? undefined } : {}) }
      saveDb()
      return HttpResponse.json(workOps())
    }),
  ),
]
