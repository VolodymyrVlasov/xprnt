/** «Фінанси» → «Розподіл коштів»: the admin only, a wrong one is not saved, two windows do not overwrite each other. */
import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { makeDraft } from '@/features/distribution/model'
import type { Distribution, DistributionInput, FinanceSetup, Obligation } from '@/features/distribution/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
vi.mock('msw', async (load) => ({ ...(await load<typeof import('msw')>()), delay: async () => undefined }))

const { handlers } = await import('../handlers')
const dbs = await import('../db')
const { fundStore } = await import('../fundStore')
const { makeToken } = await import('../handlers/utils')

async function ask<T>(method: string, path: string, body?: unknown, role: 'admin' | 'manager' = 'admin'): Promise<{ status: number; body: T }> {
  const headers = { Authorization: `Bearer ${makeToken(dbs.userByRole(role).id)}` }
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1/finance${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), { baseUrl: 'http://localhost' })
  return { status: r!.status, body: (await r!.json().catch(() => null)) as T }
}
const draft = async (balance: number): Promise<DistributionInput> => {
  const [setup, prev, obligations] = await Promise.all([ask<FinanceSetup>('GET', '/setup'), ask<Distribution>('GET', '/distributions/latest'), ask<Obligation[]>('GET', '/obligations')])
  const { input } = makeDraft({ setup: setup.body, prev: prev.body, obligations: obligations.body, date: '2026-11-25' })
  return { ...input, accounts: input.accounts.map((a) => ({ ...a, balance })) }
}
beforeEach(() => {
  dbs.resetDb()
  fundStore.reset()
})

describe('розподіл коштів', () => {
  it('a manager sees nothing of it', async () => {
    for (const path of ['/setup', '/chats', '/obligations', '/distributions', '/distributions/latest']) expect((await ask('GET', path, undefined, 'manager')).status, path).toBe(403)
  })

  it('a new one goes on from the last: saved, counted on, sent', async () => {
    const before = (await ask<Obligation[]>('GET', '/obligations')).body
    const saved = await ask<Distribution>('PUT', '/distributions/n1', { version: 0, input: await draft(30000) })
    expect(saved.status).toBe(200)
    expect((await ask<Distribution>('GET', '/distributions/latest')).body.id).toBe('n1')
    const after = (await ask<Obligation[]>('GET', '/obligations')).body
    const loan = (xs: Obligation[]) => xs.find((o) => o.goal.count === 24)!.last!.loan!.n
    expect(loan(after)).toBe(loan(before) + 1)
    expect((await ask<Distribution>('POST', '/distributions/n1/send', { text: 'x' })).body.sentAt).toBeTruthy()
  })

  it('a deficit is not saved; an old version does not overwrite a new one', async () => {
    expect((await ask('PUT', '/distributions/n1', { version: 0, input: await draft(1) })).status).toBe(422)
    const input = await draft(30000)
    await ask('PUT', '/distributions/n1', { version: 0, input })
    expect((await ask('PUT', '/distributions/n1', { version: 1, input })).status).toBe(200)
    expect((await ask('PUT', '/distributions/n1', { version: 1, input })).status).toBe(409)
  })
})
