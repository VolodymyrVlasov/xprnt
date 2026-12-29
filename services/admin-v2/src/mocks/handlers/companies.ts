import { http, HttpResponse } from 'msw'

import { branchError, fullAddress, hoursText } from '@/features/branches/model'
import type { Branch, BranchRow } from '@/features/branches/types'
import { cleanIban, companyErrors, firstError, incomeLimit, limitLeft, limitState, normalize, shortName, taxText } from '@/features/companies/model'
import type { CompaniesState, Organization, OwnCompany } from '@/features/companies/types'
import { now } from '@/lib/clock'
import type { OrderStatus, User } from '@/types'

import { mayOpen } from '../access'
import { myBranches } from '../branchScope'
import { db, planSettingsOf, saveDb } from '../db'
import { equipmentState } from '../equipmentStore'
import { incomeOf, openShift } from '../moneyStore'
import { API, error, handle } from './utils'

const denied = (u: User, key: 'companies' | 'branches') => (mayOpen(u, key) ? null : error(403, 'Немає доступу до розділу'))

/** short name of an own company by id */
export const shortNameOf = (id: string) => {
  const c = db.ownCompanies.find((x) => x.id === id)
  return c && shortName(c)
}

const thisYear = () => now().getFullYear()

function state(): CompaniesState {
  return { companies: db.ownCompanies, income: Object.fromEntries(db.ownCompanies.map((c) => [c.id, incomeOf(db, c, thisYear())])) }
}

/** the income itself is shown to the admin, a manager sees only that the limit is close */
function organization(c: OwnCompany, user: User): Organization {
  const income = incomeOf(db, c, thisYear())
  const admin = user.role.role === 'admin'
  return { id: c.id, name: shortName(c), sub: taxText(c), tax: c.tax, vat: c.vat, retail: c.retail, isDefault: c.isDefault, limit: limitState(income, incomeLimit(c.tax, thisYear())), ...(admin && { limitLeft: limitLeft(c.tax, thisYear(), income) }) }
}

export const companyHandlers = [
  http.get(`${API}/own-companies`, handle(({ user }) => denied(user, 'companies') ?? HttpResponse.json(state()))),
  http.put(
    `${API}/own-companies/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user, 'companies')
      if (no) return no
      const isNew = params.id === 'new'
      const c = normalize({ ...((await request.json()) as OwnCompany), id: isNew ? crypto.randomUUID() : String(params.id) })
      c.name = c.name.trim()
      c.accounts = c.accounts.map((a) => ({ ...a, iban: cleanIban(a.iban) }))
      const wrong = firstError(companyErrors(c))
      if (wrong) return error(422, wrong)
      const i = db.ownCompanies.findIndex((x) => x.id === c.id)
      if (!isNew && i < 0) return error(404, 'Компанію не знайдено')
      if (c.code && db.ownCompanies.some((x) => x.id !== c.id && x.code === c.code)) return error(409, 'Компанія з таким кодом уже є')
      if (!c.retail && db.branches.some((b) => openShift(db, { companyId: c.id, branchId: b.id }))) return error(409, 'Спершу закрийте зміну в «Касі»')
      if (!c.isDefault && !db.ownCompanies.some((x) => x.id !== c.id && x.isDefault)) return error(422, 'Одна компанія має бути за замовчуванням')
      if (c.isDefault) for (const x of db.ownCompanies) x.isDefault = false
      if (isNew) db.ownCompanies.push(c)
      else db.ownCompanies[i] = c
      saveDb()
      return HttpResponse.json(c)
    }),
  ),
  http.get(`${API}/references/organizations`, handle(({ user }) => HttpResponse.json(db.ownCompanies.map((c) => organization(c, user))))),
]

/** the workshop still has work to do on these */
const MAKING: OrderStatus[] = ['pending', 'paid', 'execution', 'printing', 'printed', 'postprint']

export const branchHandlers = [
  // the branches the person sees: the choice in the header
  http.get(`${API}/branches/mine`, handle(({ user }) => HttpResponse.json(myBranches(user)), { failable: false })),
  http.get(`${API}/branches`, handle(
      ({ user }) =>
        denied(user, 'branches') ??
        HttpResponse.json(
          db.branches.map((b): BranchRow => ({ ...b, employees: db.employees.filter((e) => e.branchId === b.id).length, equipment: equipmentState.items.filter((m) => m.branchId === b.id).length })),
        ),
    ),
  ),
  http.put(
    `${API}/branches/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user, 'branches')
      if (no) return no
      const isNew = params.id === 'new'
      const b: Branch = { ...((await request.json()) as Branch), id: isNew ? crypto.randomUUID() : String(params.id) }
      const wrong = branchError(b, db.branches)
      if (wrong) return error(422, wrong)
      const i = db.branches.findIndex((x) => x.id === b.id)
      if (!isNew && i < 0) return error(404, 'Філію не знайдено')
      if (!isNew && db.branches[i].workshop && !b.workshop) {
        const machines = equipmentState.items.filter((m) => m.branchId === b.id).length
        const work = db.orders.filter((o) => o.production_branch_id === b.id && MAKING.includes(o.status)).length
        if (machines || work) return error(409, `Цех не можна вимкнути: ${[machines && `обладнання — ${machines}`, work && `незавершені замовлення — ${work}`].filter(Boolean).join(', ')}`)
      }
      // «Готово о» of the plan has to stay inside of the working day
      const ready = planSettingsOf(b.id).standardReady
      if (b.workshop && !(ready > b.hours.start && ready <= b.hours.end)) return error(422, `Замовлення готові о ${ready}: це поза робочим днем. Змініть «Готово о» в «Графіку робіт»`)
      if (isNew) db.branches.push(b)
      else {
        // orders keep the name of the branch
        const was = db.branches[i].name
        if (was !== b.name) for (const o of db.orders) if (o.delivery.type === 'pickup' && o.delivery.point === was) o.delivery.point = b.name
        db.branches[i] = b
      }
      saveDb()
      return HttpResponse.json(b)
    }),
  ),
  // the branches as an order needs them
  http.get(
    `${API}/references/branches`,
    handle(() => HttpResponse.json(db.branches.map((b) => ({ id: b.id, name: b.name, address: b.address && fullAddress(b), hours: hoursText(b.hours), phone: b.phone, shelf: b.shelf, pickup: b.pickup, workshop: b.workshop })))),
  ),
]
