/** «Клієнти» of the prototype: links, merging, history; which mocks give way to the server. */
import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HistoryEvent } from '@/components/shared/HistorySheet'
import type { CompanyView, ContactView } from '@/types/clients'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const { clientsHandlers } = await import('../handlers/clients')
const { isClients } = await import('../real')
const { db, resetDb, userByRole } = await import('../db')
const { makeToken } = await import('../handlers/utils')

async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(userByRole('manager').id)}` }, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return (await r!.json()) as T
}
const add = (b: object) => ask<{ contactId: string; companyId: string }>('POST', '/clients', b)
beforeEach(() => resetDb())

describe('clients', () => {
  it('a company added to a contact, the main contact of a company', async () => {
    const { contactId } = await add({ contact: { name: 'Тест Перший' } })
    const { companyId } = await add({ company: { name: 'ТОВ «Проба»', vat: false }, linkContactId: contactId })
    await add({ contact: { name: 'Тест Другий' }, linkCompanyId: companyId })
    const co = await ask<CompanyView>('GET', `/companies/${companyId}`)
    expect(co.members.map((m) => [m.contact.name, m.isMain])).toEqual([['Тест Перший', true], ['Тест Другий', false]])
    await ask('PUT', '/members', { contactId: co.members[1].contact.id, companyId, isMainContact: true })
    expect((await ask<CompanyView>('GET', `/companies/${companyId}`)).members[0].contact.name).toBe('Тест Другий')
    expect((await ask<HistoryEvent[]>('GET', `/clients/contacts/${contactId}/history`)).map((e) => e.text)).toEqual(['Привʼязано до компанії «ТОВ «Проба»»', 'Контакт створено'])
  })

  it('merging takes the chosen values and moves the links', async () => {
    const a = await add({ contact: { name: 'Тест Перший', points: [{ kind: 'phone', value: '+380500000001' }] } })
    const b = await add({ contact: { name: 'Тест П.', points: [{ kind: 'phone', value: '+380500000002' }] }, company: { name: 'ТОВ «Проба»' } })
    const kept = await ask<ContactView>('POST', '/contacts/merge', { keepId: a.contactId, mergeId: b.contactId, fields: ['phone'] })
    expect([kept.name, kept.points.map((p) => p.value), kept.companies.map((x) => x.company.id)]).toEqual(['Тест Перший', ['+380500000002', '+380500000001'], [b.companyId]])
    expect(db.contacts.some((c) => c.id === b.contactId)).toBe(false)

    const other = await add({ company: { name: 'ФОП Проба', code: '00000000' }, linkContactId: a.contactId })
    const co = await ask<CompanyView>('POST', '/companies/merge', { keepId: b.companyId, mergeId: other.companyId, fields: ['code'] })
    expect([co.name, co.code, co.members.length]).toEqual(['ТОВ «Проба»', '00000000', 1])
  })

  it('every mock of the section gives way to the server, except the state register', () => {
    const own = new Set(clientsHandlers().map((h) => String(h.info.path)))
    expect([...own].filter((p) => !clientsHandlers().some((h) => h.info.path === p && isClients(h)))).toEqual(['/api/v1/edr/:code'])
    expect(handlers.filter((h) => isClients(h) && !own.has(String((h.info as { path?: unknown }).path)))).toEqual([])
  })
})
