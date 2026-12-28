/** Who sees what in «Банк»: a manager checks and posts transfers, the balances and the keys are for the admin only. */
import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BankAccount, OperationRow, OperationView, Target } from '@/features/money/types'
import type { Role } from '@/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })
vi.stubGlobal('sessionStorage', localStorage)
vi.stubGlobal('location', new URL('http://localhost'))

const { resetDb, userByRole } = await import('../db')
const { handlers } = await import('../handlers')
const { makeToken } = await import('../handlers/utils')

async function call<T>(role: Role, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const r = await getResponse(handlers, new Request(`http://localhost/api/v1${path}`, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, headers: { Authorization: `Bearer ${makeToken(userByRole(role).id)}` } }))
  return { status: r!.status, data: (await r!.json()) as T }
}
const fresh = async () => (await call<{ items: OperationRow[] }>('manager', '/bank/operations?tab=new&limit=100')).data.items

beforeEach(() => resetDb())

describe('«Банк» by role', () => {
  it('the balances come only to the admin', async () => {
    const admin = (await call<BankAccount[]>('admin', '/bank/accounts')).data
    const manager = (await call<BankAccount[]>('manager', '/bank/accounts')).data
    expect(admin.length).toBeGreaterThan(0)
    expect(admin.every((a) => typeof a.sums?.balance === 'number')).toBe(true)
    expect(manager.map((a) => a.id)).toEqual(admin.map((a) => a.id))
    expect(manager.some((a) => 'sums' in a)).toBe(false)
  })

  it('a manager posts a transfer by hand, and it is written who did it', async () => {
    const op = (await fresh()).find((o) => o.kind === 'income' && o.left > 0)!
    const target = (await call<Target[]>('manager', `/bank/targets?operationId=${op.id}`)).data[0]
    const r = await call<OperationView>('manager', `/bank/operations/${op.id}/allocate`, { items: [{ id: target.id, amount: Math.min(op.left, target.due) }] })
    expect(r.status).toBe(200)
    expect(r.data.allocations[0]).toMatchObject({ number: target.number, posting: { manual: true } })
    expect(r.data.allocations[0].posting.author).toContain(userByRole('manager').name)
  })

  it('the keys stay with the admin, the workshop has no bank', async () => {
    expect((await call('manager', '/payment-settings')).status).toBe(403)
    expect((await call('prepress', '/bank/operations')).status).toBe(403)
  })
})
