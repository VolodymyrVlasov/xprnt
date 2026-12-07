import { http, HttpResponse } from 'msw'

import type { ClientSearchResult, Company, CompanyView, Contact, ContactView } from '@/types/clients'

import { db } from '../db'
import { API, error, handle } from './utils'

// Clients (specs/15-clients, specs/17-mclient). Mock contract — to be confirmed with the backend.

export const phoneOf = (c: Contact) => c.points.find((p) => p.kind === 'phone')?.value ?? null
const digits = (s: string) => s.replace(/\D/g, '')

export function contactView(c: Contact): ContactView {
  const companies = db.members
    .filter((m) => m.contact_id === c.id && !m.until)
    .map((m) => ({ company: db.clientCompanies.find((co) => co.id === m.company_id)!, role: m.role, is_main: m.is_main }))
    .filter((x) => x.company)
    .sort((a, b) => Number(b.is_main) - Number(a.is_main))
  return { ...c, companies }
}

export function companyView(co: Company): CompanyView {
  const members = db.members
    .filter((m) => m.company_id === co.id && !m.until)
    .map((m) => ({ contact: db.contacts.find((c) => c.id === m.contact_id)!, role: m.role, is_main: m.is_main }))
    .filter((x) => x.contact)
  return { ...co, members }
}

const contactHit = (c: Contact) => ({
  id: c.id,
  name: c.name,
  phone: phoneOf(c),
  companies: contactView(c).companies.map((x) => x.company.name),
  duplicate: Boolean(c.duplicate_of),
})
const companyHit = (co: Company) => ({ id: co.id, name: co.name, code: co.code, contacts_count: db.members.filter((m) => m.company_id === co.id && !m.until).length })

export const clientsHandlers = [
  // «Контакт · Платник» search: ПІБ, телефон, назва, ЄДРПОУ → two columns; empty q → recent order clients
  http.get(
    `${API}/clients/search`,
    handle(({ url }) => {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const d = digits(q)
      let contacts: Contact[]
      let companies: Company[]
      if (!q) {
        const recent = [...new Set(db.orders.slice(0, 60).map((o) => o.customer_id))]
        companies = recent.map((id) => db.clientCompanies.find((c) => c.id === id)).filter((c): c is Company => Boolean(c))
        contacts = recent
          .map((id) => db.contacts.find((c) => c.id === id) ?? db.contacts.find((c) => db.members.some((m) => m.company_id === id && m.contact_id === c.id && m.is_main)))
          .filter((c): c is Contact => Boolean(c))
      } else {
        contacts = db.contacts.filter((c) => !c.archived && (c.name.toLowerCase().includes(q) || (d.length >= 3 && c.points.some((p) => digits(p.value).includes(d)))))
        companies = db.clientCompanies.filter((c) => !c.archived && (c.name.toLowerCase().includes(q) || (d.length >= 3 && (c.code ?? '').includes(d))))
      }
      const res: ClientSearchResult = { contacts: [...new Set(contacts)].slice(0, 6).map(contactHit), companies: [...new Set(companies)].slice(0, 6).map(companyHit) }
      return HttpResponse.json(res)
    }),
  ),
  http.get(
    `${API}/contacts/:id`,
    handle(({ params }) => {
      const c = db.contacts.find((x) => x.id === params.id)
      return c ? HttpResponse.json(contactView(c)) : error(404, 'Контакт не знайдено')
    }),
  ),
  http.get(
    `${API}/companies/:id`,
    handle(({ params }) => {
      const co = db.clientCompanies.find((x) => x.id === params.id)
      return co ? HttpResponse.json(companyView(co)) : error(404, 'Компанію не знайдено')
    }),
  ),
]
