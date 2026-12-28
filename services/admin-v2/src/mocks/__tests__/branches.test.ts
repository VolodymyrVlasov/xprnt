/** Several branches: who sees what, which branch a request works with. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

const store = await import('../db')
const { findUser, resetDb, userByRole } = store
const { BRANCHES_KEY, inBranches, myBranches, oneBranch, scopeOf, visibleBranches } = await import('../branchScope')
const { addDemoBranch, DEMO_BRANCH_ID, DEMO_MANAGER_ID, removeDemoBranch } = await import('../demoBranch')

const ask = (user: ReturnType<typeof userByRole>, branch?: string, query = '') => ({ user, url: new URL(`http://x/api${query}`), request: new Request('http://x/api', { headers: branch ? { 'X-Branch-Id': branch } : {} }) })

describe('branches', () => {
  beforeEach(resetDb)

  it('one branch: nothing to choose, every order is its own', () => {
    expect(myBranches(userByRole('manager')).branches).toHaveLength(1)
    expect(oneBranch(ask(userByRole('admin')))).toBe('podil')
    expect(store.db.orders.every((o) => o.branch_id === 'podil' && o.production_branch_id === 'podil')).toBe(true)
  })

  it('the admin sees all, the others their own', () => {
    addDemoBranch()
    expect(visibleBranches(userByRole('admin'))).toEqual(['podil', DEMO_BRANCH_ID])
    expect(visibleBranches(userByRole('manager'))).toEqual(['podil'])
    expect(visibleBranches(userByRole('postpress'))).toEqual(['podil', DEMO_BRANCH_ID])
    expect(visibleBranches(findUser(DEMO_MANAGER_ID)!)).toEqual([DEMO_BRANCH_ID])
    store.db.permissions = { [`${BRANCHES_KEY}:manager`]: true }
    expect(visibleBranches(userByRole('manager'))).toHaveLength(2)
  })

  it('a request never gets a branch the person may not see', () => {
    addDemoBranch()
    const manager = userByRole('manager')
    expect(scopeOf(ask(manager, DEMO_BRANCH_ID))).toEqual(['podil'])
    expect(scopeOf(ask(manager, 'all'))).toEqual(['podil'])
    expect(scopeOf(ask(userByRole('admin')))).toHaveLength(2)
    expect(scopeOf(ask(userByRole('admin'), DEMO_BRANCH_ID))).toEqual([DEMO_BRANCH_ID])
    expect(scopeOf(ask(userByRole('admin'), 'all', '?branchId=podil'))).toEqual(['podil'])
    expect(scopeOf(ask(userByRole('postpress')))).toEqual(['podil'])
  })

  it('an order is visible to the branch that hands it over and to the one that makes it', () => {
    const o = { branch_id: DEMO_BRANCH_ID, production_branch_id: 'podil' }
    expect([inBranches(o, ['podil']), inBranches(o, [DEMO_BRANCH_ID]), inBranches(o, ['x'])]).toEqual([true, true, false])
  })

  it('the example goes away without a trace', () => {
    const before = [store.db.employees.length, store.db.users.length]
    addDemoBranch()
    expect(store.db.orders.some((o) => o.branch_id === DEMO_BRANCH_ID)).toBe(true)
    removeDemoBranch()
    expect([store.db.employees.length, store.db.users.length]).toEqual(before)
    expect(store.db.branches).toHaveLength(1)
    expect(store.db.orders.every((o) => o.branch_id === 'podil' && o.production_branch_id === 'podil')).toBe(true)
  })
})
