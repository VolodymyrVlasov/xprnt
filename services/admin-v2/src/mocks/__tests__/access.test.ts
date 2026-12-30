/** «Вхід у систему»: the link, the reset and the switch in the prototype; which mocks give way to the server. */
import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { EmployeesState } from '@/features/employees/api'
import type { Employee } from '@/features/production/types'
import type { User } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const { isCatalog, isDelivery, isMoney, isOrders, isPeople, isProducts, roleOfJwt } = await import('../real')
const { resetDb, userByRole } = await import('../db')
const { makeToken } = await import('../handlers/utils')

async function ask<T>(token: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const as = (role: 'admin' | 'manager') => makeToken(userByRole(role).id)
const add = async () =>
  (await ask<Employee>(as('admin'), 'PUT', '/employees/new', { name: 'Тест', lastname: 'Тестовий', title: 'Друкар', phone: '', email: 'test@xprnt.example', role: 'prepress', plan: 'main', scheduleId: null, otherJob: null, absences: [], branchId: '', extraBranchIds: [], access: { enabled: true } })).body
beforeEach(() => resetDb())

describe('access of an employee', () => {
  it('a link, a password, the switch', async () => {
    const e = await add()
    expect(e.access).toMatchObject({ enabled: true, state: 'new', linkUntil: null })
    const { token } = (await ask<{ token: string }>(as('admin'), 'POST', `/employees/${e.id}/link`)).body
    expect((await ask<{ token: string }>(as('admin'), 'POST', `/employees/${e.id}/link`)).body.token).toBe(token)
    expect((await ask(null, 'POST', '/auth/link/check', { token })).body).toEqual({ name: 'Тест Тестовий', email: 'test@xprnt.example' })
    const his = (await ask<{ access_token: string }>(null, 'POST', '/auth/link/accept', { token, password: '12345678' })).body.access_token
    expect((await ask<User>(his, 'GET', '/users/me')).body).toMatchObject({ id: e.id, role: { role: 'prepress' } })
    expect((await ask(null, 'POST', '/auth/link/accept', { token, password: '12345678' })).status).toBe(410)

    const off = await ask<Employee>(as('admin'), 'PUT', `/employees/${e.id}`, { ...e, access: { enabled: false } })
    expect(off.body.access).toMatchObject({ enabled: false, state: 'active' })
    expect((await ask(his, 'GET', '/users/me')).status).toBe(401)
    expect((await ask(null, 'POST', '/auth/login', { email: e.email, password: 'x' })).status).toBe(403)
  })
  it('the reset gives a new link', async () => {
    const list = (await ask<EmployeesState>(as('admin'), 'GET', '/employees')).body.employees
    const e = list.find((x) => x.role === 'manager')!
    const r = await ask<{ token: string; employee: Employee }>(as('admin'), 'POST', `/employees/${e.id}/reset`)
    expect(r.body.employee.access).toMatchObject({ state: 'reset' })
    expect((await ask(null, 'POST', '/auth/link/check', { token: r.body.token })).status).toBe(200)
  })
  it('only the admin sees and changes it, not his own', async () => {
    const list = (await ask<EmployeesState>(as('manager'), 'GET', '/employees')).body.employees
    expect(list.every((e) => e.access === null)).toBe(true)
    expect((await ask(as('manager'), 'POST', `/employees/${userByRole('manager').id}/reset`)).status).toBe(403)
    const me = list.find((e) => e.id === userByRole('admin').id)!
    expect((await ask(as('admin'), 'PUT', `/employees/${me.id}`, { ...me, access: { enabled: false } })).status).toBe(409)
  })
})

it('sections of VITE_REAL_API give way to the server, the rest stays', () => {
  const path = (h: (typeof handlers)[number]) => `${(h.info as { method?: string }).method} ${String((h.info as { path?: unknown }).path).replace('/api/v1', '')}`
  expect(handlers.filter(isPeople).map(path).sort()).toMatchSnapshot()
  expect(handlers.filter(isCatalog).map(path).sort()).toMatchSnapshot('catalog')
  expect(handlers.filter(isProducts).map(path).sort()).toMatchSnapshot('products')
  expect(handlers.filter(isOrders).map(path).sort()).toMatchSnapshot('orders')
  expect(handlers.filter(isDelivery).map(path).sort()).toMatchSnapshot('delivery')
  expect(handlers.filter(isMoney).map(path).sort()).toMatchSnapshot('money')
  expect(roleOfJwt(`Bearer a.${btoa(JSON.stringify({ sub: '1', role: 'manager' }))}.c`.replace(/=/g, ''))).toBe('manager')
  expect(roleOfJwt('Bearer mock')).toBeNull()
})
