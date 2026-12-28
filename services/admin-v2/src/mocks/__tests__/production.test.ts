/** The plan of the workshop on the seed data: working time, equal shifts, the queue and the nearest ready time. */
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { ruleHours, toMin, workIntervals } from '@/features/production/model/calendar'
import { buildPlan, opMinutes, promise, type PlanInput } from '@/features/production/model/plan'
import { distribute } from '@/features/production/model/shifts'
import type { PlanOrder, WorkOp } from '@/features/production/types'

import { SEED_BRANCHES } from '../data/companies'
import { EMPLOYEE_ID as ID, PLAN_SETTINGS, SCHEDULES, seedEmployees } from '../data/employees'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

const people = seedEmployees()
const sasha = people.find((e) => e.id === ID.sasha)!
const BRANCH = SEED_BRANCHES[0].hours
const calendar = { branches: SEED_BRANCHES, schedules: SCHEDULES, shifts: {} }
const op = (key: string, kind: WorkOp['kind'], who: WorkOp['people'], more: Partial<WorkOp> = {}): WorkOp => ({ key, kind, name: key, machineId: null, machineName: null, broken: false, unit: 'арк', setupMin: 0, perHour: 60, isDefault: false, people: who, ...more })
const order = (number: string, steps: [string, number][], more: Partial<PlanOrder> = {}, dryHours = 0): PlanOrder => ({ number, client: '', deadline: '2026-12-01T18:00:00', createdAt: number, urgent: false, items: [{ id: number, name: number, steps: steps.map(([o, qty]) => ({ op: o, qty })), dryHours }], ...more })
const S = { [ID.sasha]: 'main' } as const
const D = { [ID.diana]: 'main' } as const
const run = (orders: PlanOrder[], ops: WorkOp[], more: Partial<PlanInput> = {}) => buildPlan({ now: new Date(2026, 10, 25, 10), orders, ops, people, calendar, settings: PLAN_SETTINGS, ...more })
const at = (r: ReturnType<typeof run>, id: string) => r.tasks.find((t) => t.id === id)?.segments.map((s) => [s.start.slice(8), s.end.slice(8)])

describe('working time', () => {
  it('lunch is cut out, an absence and a shift by hand win over the schedule', () => {
    expect(workIntervals(sasha, '2026-11-25', calendar)).toEqual([[600, 780], [820, 1140]])
    expect(workIntervals(sasha, '2026-11-28', calendar)).toEqual([])
    expect(workIntervals({ ...sasha, absences: [{ id: 'a', type: 'sick', from: '2026-11-25', to: '2026-11-25' }] }, '2026-11-25', calendar)).toEqual([])
    expect(workIntervals(sasha, '2026-11-25', { ...calendar, shifts: { [ID.sasha]: { '2026-11-25': { start: '15:00', end: '19:00' } } } })).toEqual([[900, 1140]])
  })
  it('two weeks that follow each other', () => {
    const pavlo = people.find((e) => e.id === ID.pavlo)!
    expect(['2026-11-27', '2026-11-28', '2026-11-30', '2026-12-07', '2026-11-20'].map((d) => ruleHours(pavlo.otherJob!.rule, d)?.start ?? null)).toEqual(['07:00', null, '12:00', '07:00', '12:00'])
  })
  it('a cycle runs in both directions from its first day', () => {
    const rule = { type: 'cycle' as const, from: '2026-11-23', on: 2, off: 2, start: '08:00', end: '20:00' }
    expect(['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27'].map((d) => ruleHours(rule, d) !== null)).toEqual([false, false, true, true, false, true])
  })
})

describe('the promised time', () => {
  const p = (paid: [number, number, number], end: [number, number, number]) => {
    const d = promise(new Date(2026, 10, ...paid), new Date(2026, 10, ...end).getTime(), PLAN_SETTINGS, BRANCH)
    return `${d.getDate()} ${d.getHours()}`
  }
  it('paid before 12:00 — today at 18:00, later — the next working day', () => {
    expect(p([25, 12, 0], [25, 15, 0])).toBe('25 18')
    expect(p([25, 12, 1], [25, 15, 0])).toBe('26 18')
    // Friday evening → Monday
    expect(p([27, 15, 0], [27, 16, 0])).toBe('30 18')
  })
  it('at least an hour of reserve, else the next day', () => {
    expect(p([25, 11, 0], [25, 17, 0])).toBe('25 18')
    expect(p([25, 11, 0], [25, 17, 10])).toBe('26 18')
    expect(p([25, 11, 0], [27, 18, 0])).toBe('30 18')
  })
})

describe('equal shifts', () => {
  const input = { branchId: SEED_BRANCHES[0].id, ids: [ID.pavlo, ID.volodymyr], from: '2026-11-30', to: '2026-12-25', minShiftMin: 180, maxWeekMin: null, equalDays: true }
  it('equal hours and days, only when free from the other job, one person at a time', () => {
    const r = distribute(people, BRANCH, input)
    const [a, b] = input.ids.map((id) => r.totals[id])
    expect(Math.abs(a.minutes - b.minutes)).toBeLessThan(30)
    expect(Math.abs(a.days - b.days)).toBeLessThanOrEqual(1)
    expect(a.minutes).toBeGreaterThanOrEqual(25 * 60)
    for (const id of input.ids) {
      const e = people.find((x) => x.id === id)!
      for (const [day, h] of Object.entries(r.shifts[id])) {
        const busy = h && ruleHours(e.otherJob!.rule, day)
        // an hour for the way
        if (h && busy) expect(toMin(h.start) >= toMin(busy.end) + 60 || toMin(h.end) <= toMin(busy.start) - 60).toBe(true)
      }
    }
    for (const day of Object.keys(r.shifts[ID.pavlo])) {
      const [x, y] = input.ids.map((id) => r.shifts[id][day])
      if (x && y) expect(toMin(x.end) <= toMin(y.start) || toMin(y.end) <= toMin(x.start)).toBe(true)
    }
  })
  it('equal hours only: fewer trips for the one with free days', () => {
    const r = distribute(people, BRANCH, { ...input, equalDays: false })
    const [a, b] = input.ids.map((id) => r.totals[id])
    expect(Math.abs(a.minutes - b.minutes)).toBeLessThan(30)
    expect(b.days).toBeLessThan(a.days)
  })
  it('the weekly limit holds', () => {
    const r = distribute(people, BRANCH, { ...input, to: '2026-12-04', maxWeekMin: 8 * 60 })
    for (const id of input.ids) expect(r.totals[id].minutes).toBeLessThanOrEqual(8 * 60)
  })
})

describe('the plan', () => {
  it('norm: preparation + quantity ÷ speed, up to 10 minutes', () => {
    expect(opMinutes({ setupMin: 5, perHour: 1200 }, 500)).toBe(30)
    expect(opMinutes({ setupMin: 10, perHour: null }, 1)).toBe(10)
  })
  it('nearer deadline first; a job that does not fit before lunch gives way to a short one', () => {
    const ops = [op('print', 'print', S)]
    const r = run([order('B', [['print', 120]]), order('A', [['print', 120]], { deadline: '2026-11-26T18:00:00' }), order('C', [['print', 60]], { deadline: '2026-12-05T18:00:00' })], ops)
    expect(at(r, 'A:0:print')).toEqual([['25T10:00', '25T12:00']])
    expect(at(r, 'B:0:print')).toEqual([['25T13:40', '25T15:40']])
    expect(at(r, 'C:0:print')).toEqual([['25T12:00', '25T13:00']])
  })
  it('drying: the cut waits 4 hours after lamination and goes on the next day', () => {
    const r = run([order('A', [['cut', 60], ['lam', 60], ['print', 60]], {}, 4)], [op('print', 'print', S), op('lam', 'coat', S), op('cut', 'cut', S)])
    expect(at(r, 'A:0:lam')).toEqual([['25T11:00', '25T12:00']])
    expect(at(r, 'A:0:cut')).toEqual([['25T16:00', '25T17:00']])
    const long = run([order('A', [['cut', 60], ['print', 60]], {}, 12)], [op('print', 'print', S), op('cut', 'cut', S)])
    expect(at(long, 'A:0:cut')).toEqual([['26T10:00', '26T11:00']])
  })
  it('one machine is not in two places, packing waits for all items', () => {
    const ops = [op('a', 'print', S, { machineId: 'm' }), op('b', 'print', D, { machineId: 'm' }), op('pack', 'pack', D, { setupMin: 10, perHour: null })]
    const o = order('A', [['a', 60]])
    o.items.push({ id: '2', name: '2', steps: [{ op: 'b', qty: 60 }], dryHours: 0 })
    const r = run([o], ops)
    expect(at(r, 'A:1:b')).toEqual([['25T11:00', '25T12:00']])
    expect(r.orders[0].readyAt).toBe('2026-11-25T12:10')
  })
  it('a backup steps in only for a real gain; the reserve only when switched on', () => {
    const both = op('x', 'post', { [ID.sasha]: 'main', [ID.diana]: 'backup', [ID.volodymyr]: 'backup' })
    const who = (r: ReturnType<typeof run>, id: string) => r.tasks.find((t) => t.id === id)?.employeeId
    expect(who(run([order('A', [['x', 60]]), order('B', [['x', 60]])], [both]), 'B:0:x')).toBe(ID.sasha)
    expect(who(run([order('A', [['x', 180]]), order('B', [['x', 60]])], [both]), 'B:0:x')).toBe(ID.diana)
    const only = op('y', 'post', { [ID.volodymyr]: 'main' })
    expect(run([order('A', [['y', 60]])], [only]).blocked[0].reason).toBe('Немає виконавця')
    const shifts = { [ID.volodymyr]: { '2026-11-26': { start: '10:00', end: '14:00' } } }
    expect(at(run([order('A', [['y', 60]])], [only], { settings: { ...PLAN_SETTINGS, useReserve: true }, calendar: { ...calendar, shifts } }), 'A:0:y')).toEqual([['26T10:00', '26T11:00']])
  })
  it('longer than a day: goes on after lunch and on the next day', () => {
    expect(at(run([order('A', [['x', 540]])], [op('x', 'post', S)]), 'A:0:x')).toEqual([['25T10:00', '25T13:00'], ['25T13:40', '25T19:00'], ['26T10:00', '26T10:40']])
  })
  it('a pinned time holds, a started operation does not move', () => {
    const ops = [op('x', 'post', { ...S, ...D })]
    const r = run([order('A', [['x', 60]]), order('B', [['x', 60]])], ops, { pins: { 'B:0:x': { employeeId: ID.sasha, start: '2026-11-25T10:00' } } })
    expect(r.tasks.find((t) => t.id === 'B:0:x')).toMatchObject({ employeeId: ID.sasha, pinned: true })
    expect(r.tasks.find((t) => t.id === 'A:0:x')!.employeeId).toBe(ID.diana)
    const later = run([order('A', [['x', 60]])], ops, { now: new Date(2026, 10, 25, 10, 30), started: r.tasks.filter((t) => t.order === 'A') })
    expect(at(later, 'A:0:x')).toEqual([['25T10:00', '25T11:00']])
  })
})

describe('the seed', () => {
  let m: typeof import('../production')
  beforeAll(async () => {
    m = await import('../production')
  })
  it('every operation of the seeded orders has a norm and a person', () => {
    expect(m.workOps().filter((o) => o.isDefault).map((o) => o.key)).toEqual([])
    const p = m.currentPlan(SEED_BRANCHES[0].id)
    expect(p.blocked).toEqual([])
    // nobody does two things at once
    for (const id of [ID.sasha, ID.diana]) {
      const own = p.tasks.filter((t) => t.employeeId === id).flatMap((t) => t.segments).sort((a, b) => a.start.localeCompare(b.start))
      own.forEach((s, i) => i && expect(s.start >= own[i - 1].end).toBe(true))
    }
  })
})
