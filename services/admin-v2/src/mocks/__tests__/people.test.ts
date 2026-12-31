/** One card with several roles in the prototype: a client, an employee, a supplier; several rights; handing work over. */
import { getResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EmployeesState, Skill } from '@/features/employees/api'
import type { Employee, PlanResponse } from '@/features/production/types'
import { applyRights, NAV_ACCESS } from '@/lib/permissions'
import { canTransition } from '@/lib/status'
import type { Role, User } from '@/types'
import type { ClientPage, CompanyView, ContactRow, ContactView, SupplierRow } from '@/types/clients'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const { resetDb, userByRole } = await import('../db')
const { officeStore } = await import('../officeStore')
const { makeToken } = await import('../handlers/utils')

async function ask<T>(role: Role, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(userByRole(role).id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const employees = async () => (await ask<EmployeesState>('admin', 'GET', '/employees')).body.employees
beforeEach(() => {
  resetDb()
  officeStore.reset()
})
afterEach(() => applyRights(null))

describe('one card with roles', () => {
  it('several rights work together', async () => {
    const e = (await employees()).find((x) => x.role === 'postpress')!
    const saved = (await ask<Employee>('admin', 'PUT', `/employees/${e.id}`, { ...e, roles: ['postpress', 'prepress'] })).body
    expect([saved.role, saved.roles]).toEqual(['prepress', ['prepress', 'postpress']])
    const me = (await ask<User>('postpress', 'GET', '/users/me')).body
    expect(me.roles).toEqual(['prepress', 'postpress'])
    applyRights(me)
    expect(NAV_ACCESS.prepress).toEqual(expect.arrayContaining(['preflight', 'schedule']))
    expect([canTransition(me.roles!, 'printing', 'printed'), canTransition(me.roles!, 'postprint', 'done'), canTransition(['prepress'], 'postprint', 'done')]).toEqual([true, true, false])
    expect((await ask('admin', 'PUT', `/employees/${e.id}`, { ...e, roles: [] })).status).toBe(422)
  })

  it('an employee has a card, it is not in the list of clients until the role is given', async () => {
    const e = (await employees()).find((x) => x.role === 'postpress')!
    const url = `/contacts/${e.contactId}`
    const listed = async () => (await ask<ClientPage<ContactRow>>('admin', 'GET', `/contacts?q=${encodeURIComponent(e.lastname)}`)).body.items.some((x) => x.id === e.contactId)
    const card = (await ask<ContactView>('admin', 'GET', url)).body
    expect(card).toMatchObject({ name: `${e.name} ${e.lastname}`, roles: ['employee'], employeeId: e.id, lastname: e.lastname, locked: [] })
    expect(await listed()).toBe(false)
    expect((await ask<ContactView>('admin', 'PUT', `${url}/roles`, { client: true })).body.roles).toEqual(['client', 'employee'])
    expect(await listed()).toBe(true)
    // the manager does not change the name of an employee
    expect((await ask<ContactView>('manager', 'GET', url)).body.locked).toEqual(['name', 'phone', 'email'])
    expect((await ask('manager', 'PUT', url, { name: 'Інша Людина' })).status).toBe(403)
    // the card and «Працівники» have the same name
    await ask('admin', 'PUT', url, { name: 'Діана Марія Нова', lastname: 'Нова' })
    expect((await employees()).find((x) => x.id === e.id)).toMatchObject({ name: 'Діана Марія', lastname: 'Нова' })
  })

  it('a client becomes an employee and back', async () => {
    const client = (await ask<ClientPage<ContactRow>>('admin', 'GET', '/contacts')).body.items[0]
    const body = { ...(await employees())[0], name: 'Анна', lastname: 'Тестова', email: 'anna@test.example', phone: '', contactId: client.id }
    const e = (await ask<Employee>('admin', 'PUT', '/employees/new', body)).body
    expect(e.contactId).toBe(client.id)
    expect((await ask('admin', 'PUT', '/employees/new', { ...body, email: 'b@test.example' })).status).toBe(409)
    expect((await ask<ContactView>('admin', 'GET', `/contacts/${client.id}`)).body.roles).toEqual(['client', 'employee'])
    const skills = (await ask<Skill[]>('admin', 'GET', `/employees/${e.id}/skills`)).body
    expect(skills.every((s) => s.level === 'none')).toBe(true)
    const after = (await ask<Skill[]>('admin', 'PUT', `/employees/${e.id}/skills`, { [skills[0].key]: 'main' })).body
    expect(after.filter((s) => s.level === 'main').map((s) => s.key)).toEqual([skills[0].key])
    expect((await ask('admin', 'DELETE', `/employees/${e.id}`)).status).toBe(204)
    expect((await ask<ContactView>('admin', 'GET', `/contacts/${client.id}`)).body.roles).toEqual(['client'])
  })

  it('suppliers are cards, one of their own is made without a contact', async () => {
    const rows = (await ask<SupplierRow[]>('admin', 'GET', '/clients/suppliers')).body
    expect(rows.length).toBe(officeStore.get().suppliers.length)
    const used = rows.find((s) => s.items > 0)!
    const card = (await ask<CompanyView>('admin', 'GET', `/companies/${used.clientId}`)).body
    expect([card.roles, card.supplier?.items]).toEqual([['supplier'], used.items])
    expect((await ask('admin', 'PUT', `/companies/${used.clientId}/roles`, { client: true, supplier: false })).status).toBe(409)
    const made = (await ask<{ companyId: string }>('admin', 'POST', '/clients', { company: { name: 'Папір Тест' }, supplier: 'companies', client: false })).body
    expect((await ask<CompanyView>('admin', 'GET', `/companies/${made.companyId}`)).body.roles).toEqual(['supplier'])
    expect((await ask('admin', 'PUT', `/companies/${made.companyId}/roles`, { supplier: false })).status).toBe(409)
  })

  it('anybody hands work over, the task remembers it', async () => {
    const plan = async () => (await ask<PlanResponse>('manager', 'GET', '/production/plan?from=2026-11-25&to=2026-12-04')).body.plans[0]
    const { tasks, people } = await plan()
    const task = tasks.filter((t) => !t.pinned).at(-1)!
    const other = people.find((p) => p.id !== task.employeeId && p.plan === 'main')!
    expect((await ask('manager', 'PUT', `/production/tasks/${encodeURIComponent(task.id)}`, { employeeId: other.id })).status).toBe(204)
    const after = (await plan()).tasks.find((t) => t.id === task.id)!
    expect(after.employeeId).toBe(other.id)
    expect(after.moved).toMatchObject({ by: `${userByRole('manager').name} ${userByRole('manager').lastname}`, was: people.find((p) => p.id === task.employeeId)!.name })
  })
})
