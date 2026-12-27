import { http, HttpResponse } from 'msw'

import { branchError, fullAddress, hoursText } from '@/features/branches/model'
import type { Branch } from '@/features/branches/types'
import { cleanIban, companyErrors, firstError, normalize, shortName, taxText } from '@/features/companies/model'
import type { CompaniesState, Organization, OwnCompany } from '@/features/companies/types'
import { now } from '@/lib/clock'
import type { User } from '@/types'

import { db, saveDb } from '../db'
import { API, error, handle } from './utils'

const denied = (u: User) => (u.role.role === 'admin' ? null : error(403, 'Доступно лише адміністратору'))

/** short name of an own company by id */
export const shortNameOf = (id: string) => {
  const c = db.ownCompanies.find((x) => x.id === id)
  return c && shortName(c)
}

function state(): CompaniesState {
  const year = String(now().getFullYear())
  const income: Record<string, number> = {}
  for (const o of db.orders) if (o.payment_status === 'paid' && o.created_at.startsWith(year)) income[o.company_id] = (income[o.company_id] ?? 0) + Number(o.total_price)
  return { companies: db.ownCompanies, income }
}

export const companyHandlers = [
  http.get(`${API}/own-companies`, handle(({ user }) => denied(user) ?? HttpResponse.json(state()))),
  http.put(
    `${API}/own-companies/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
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
      if (!c.isDefault && !db.ownCompanies.some((x) => x.id !== c.id && x.isDefault)) return error(422, 'Одна компанія має бути за замовчуванням')
      if (c.isDefault) for (const x of db.ownCompanies) x.isDefault = false
      if (isNew) db.ownCompanies.push(c)
      else db.ownCompanies[i] = c
      saveDb()
      return HttpResponse.json(c)
    }),
  ),
  http.get(`${API}/references/organizations`, handle(() => HttpResponse.json(db.ownCompanies.map((c): Organization => ({ id: c.id, name: shortName(c), sub: taxText(c), tax: c.tax, vat: c.vat, isDefault: c.isDefault }))))),
]

export const branchHandlers = [
  http.get(`${API}/branches`, handle(({ user }) => denied(user) ?? HttpResponse.json(db.branches))),
  http.put(
    `${API}/branches/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const isNew = params.id === 'new'
      const b: Branch = { ...((await request.json()) as Branch), id: isNew ? crypto.randomUUID() : String(params.id) }
      const wrong = branchError(b, db.branches)
      if (wrong) return error(422, wrong)
      const i = db.branches.findIndex((x) => x.id === b.id)
      if (!isNew && i < 0) return error(404, 'Філію не знайдено')
      // «Готово о» of the plan has to stay inside of the working day
      const ready = db.planSettings.standardReady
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
    handle(() => HttpResponse.json(db.branches.map((b) => ({ id: b.id, name: b.name, address: fullAddress(b), hours: hoursText(b.hours), phone: b.phone, shelf: b.shelf, pickup: b.pickup, workshop: b.workshop })))),
  ),
]
