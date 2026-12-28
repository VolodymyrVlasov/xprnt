/** Several branches: who sees what, which branch a request works with. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { workIntervals } from '@/features/production/model/calendar'

import { EMPLOYEE_ID } from '../data/employees'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

const store = await import('../db')
const { findUser, resetDb, userByRole } = store
const { BRANCHES_KEY, inBranches, myBranches, oneBranch, scopeOf, visibleBranches } = await import('../branchScope')
const { addDemoBranch, DEMO_BRANCH_ID, DEMO_MANAGER_ID, removeDemoBranch } = await import('../demoBranch')

const { branchesReady, calendar, currentPlan, missingAt, productionBranch, transferMs, workOps } = await import('../production')
const { equipmentState } = await import('../equipmentStore')

const ask = (user: ReturnType<typeof userByRole>, branch?: string, query = '') => ({ user, url: new URL(`http://x/api${query}`), request: new Request('http://x/api', { headers: branch ? { 'X-Branch-Id': branch } : {} }) })

describe('branches', () => {
  beforeEach(resetDb)

  it('one branch: nothing to choose, every order is its own', () => {
    expect(myBranches(userByRole('manager')).branches).toHaveLength(1)
    expect(oneBranch(ask(userByRole('admin')))).toBe('podil')
    expect(store.db.orders.every((o) => o.branch_id === 'podil' && o.production_branch_id === 'podil')).toBe(true)
  })

  it('the admin and a manager see all, the others their own', () => {
    addDemoBranch()
    expect(visibleBranches(userByRole('admin'))).toEqual(['podil', DEMO_BRANCH_ID])
    expect(visibleBranches(userByRole('manager'))).toHaveLength(2)
    expect(visibleBranches(userByRole('postpress'))).toEqual(['podil', DEMO_BRANCH_ID])
    expect(scopeOf(ask(userByRole('manager')))).toHaveLength(2)
    store.db.permissions = { [`${BRANCHES_KEY}:manager`]: false }
    expect(visibleBranches(userByRole('manager'))).toEqual(['podil'])
    expect(visibleBranches(findUser(DEMO_MANAGER_ID)!)).toEqual([DEMO_BRANCH_ID])
  })

  it('a request never gets a branch the person may not see', () => {
    addDemoBranch()
    store.db.permissions = { [`${BRANCHES_KEY}:manager`]: false }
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

  it('each branch has its own plan; a machine of the same model does the work', () => {
    addDemoBranch()
    const [a, b] = ['podil', DEMO_BRANCH_ID].map((id) => currentPlan(id))
    const own = store.db.orders.filter((o) => o.production_branch_id === DEMO_BRANCH_ID).map((o) => o.number)
    expect(own.length).toBeGreaterThan(0)
    expect(b.tasks.length).toBeGreaterThan(0)
    expect(b.tasks.every((t) => own.includes(t.order))).toBe(true)
    expect(a.tasks.some((t) => own.includes(t.order))).toBe(false)
    expect([...a.blocked, ...b.blocked]).toEqual([])
    const here = equipmentState.items.filter((m) => m.branchId === DEMO_BRANCH_ID).map((m) => m.id)
    expect(b.tasks.every((t) => !t.machineId || here.includes(t.machineId))).toBe(true)
    expect(b.tasks.some((t) => t.machineId?.endsWith('-2'))).toBe(true)
  })

  it('a branch without the machine cannot make it; another one adds the way to the ready time', () => {
    addDemoBranch()
    const item = (op: string) => [{ id: '1', name: '', dryHours: 0, steps: [{ op, qty: 10 }] }]
    expect(missingAt(DEMO_BRANCH_ID, item('eq:eq-4065/cmyk40'))).toEqual([])
    const cut = workOps().find((o) => o.key.startsWith('eq:eq-plotter/'))!
    expect(missingAt(DEMO_BRANCH_ID, item(cut.key))).toEqual([cut.name])
    expect([productionBranch(DEMO_BRANCH_ID, item('eq:eq-4065/cmyk40')), productionBranch(DEMO_BRANCH_ID, item(cut.key))]).toEqual([DEMO_BRANCH_ID, 'podil'])
    const ready = branchesReady(DEMO_BRANCH_ID, item(cut.key))
    expect(ready.map((x) => Boolean(x.ready.readyAt))).toEqual([true, false])
    expect(transferMs({ branch_id: DEMO_BRANCH_ID, production_branch_id: 'podil' })).toBe(2 * 3_600_000)
  })

  it('a shift in another branch takes the person out of this one', () => {
    addDemoBranch()
    const diana = store.db.employees.find((e) => e.id === EMPLOYEE_ID.diana)!
    const c = calendar()
    const day = '2026-11-26'
    expect(workIntervals(diana, day, c, 'podil')).not.toEqual([])
    c.shifts[diana.id] = { ...c.shifts[diana.id], [day]: { start: '10:00', end: '19:00', branchId: DEMO_BRANCH_ID } }
    expect(workIntervals(diana, day, c, 'podil')).toEqual([])
    expect(workIntervals(diana, day, c, DEMO_BRANCH_ID)).not.toEqual([])
    expect(workIntervals(diana, day, c)).not.toEqual([])
  })
})
