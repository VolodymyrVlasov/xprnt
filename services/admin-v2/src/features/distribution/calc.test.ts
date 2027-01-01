import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { calculate } from './calc'
import type { DistributionInput, Result } from './types'

/** the cases of Володимир's specification and random ones, counted by the server (order-service, tests/test_distribution.py) */
const VECTORS = JSON.parse(readFileSync('../order-service/tests/data/distribution_vectors.json', 'utf8')) as Array<{ name: string; input: DistributionInput; result: Result }>

describe('the panel counts as the server does', () => {
  it.each(VECTORS.map((c) => [c.name, c] as const))('%s', (_, c) => expect(calculate(c.input)).toEqual(c.result))
})

it('the cases of the specification', () => {
  const of = (name: string) => {
    const r = calculate(VECTORS.find((c) => c.name === name)!.input)
    return { total: r.total, free: r.free, payouts: r.payouts.map((p) => p.amount), rest: r.rest, transfers: r.transfers.map((t) => `${t.from}→${t.to} ${t.amount}`), internal: r.internal.map((t) => `${t.from}→${t.to} ${t.amount}`), ok: !r.errors.length }
  }
  expect(of('Кейс 1')).toEqual({ total: 94000, free: 26175, payouts: [15500, 10000], rest: 675, transfers: ['B→A 43700'], internal: ['B2→B1 2000'], ok: true })
  expect(of('Кейс 2')).toEqual({ total: 95000, free: 27675, payouts: [16500, 11000], rest: 175, transfers: ['B→A 58700'], internal: [], ok: true })
  expect(of('Кейс 3')).toEqual({ total: 120300, free: 51105, payouts: [22000, 15000], rest: 0, transfers: ['B→A 29270'], internal: [], ok: true })
  expect(of('Кейс 4')).toMatchObject({ total: 61000, free: -5700, payouts: [0, 0], ok: false })
  expect(of('Кейс 4, зарплати по 10000')).toEqual({ total: 61000, free: 300, payouts: [0, 0], rest: 300, transfers: ['B→A 48700'], internal: [], ok: true })
  const third = calculate(VECTORS.find((c) => c.name === 'Кейс 3')!.input).payments.at(-1)!
  expect([third.amount, third.remaining]).toEqual([14105, 35895])
  const fourth = calculate(VECTORS.find((c) => c.name === 'Кейс 4')!.input)
  expect([fourth.errors, fourth.reserve]).toEqual([['Не вистачає: 5\u00a0700\u00a0₴'], { amount: 5800, covers: true }])
})
