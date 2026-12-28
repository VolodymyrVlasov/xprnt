import { describe, expect, it } from 'vitest'

import type { Product, QuantityParam } from '@/features/constructor/types'

import { currentRun, type Run, runError, runList, runParam, runsText, uniqueRuns, withRun } from '../multiRun'

const quantity: QuantityParam = { type: 'quantity', min: 10, max: 10_000, step: 10, default: 100, multiRun: { enabled: true, presets: [100, 200, 500, 1000] } }
const run = (n: number, qty: number | null = n, total: number | null = 100): Run => ({ n, qty, total, perItem: total })
const product = (params: unknown[]) => ({ params }) as Pick<Product, 'params'>
const plain = (s: string) => s.replace(/\u00a0|\u202f/g, ' ')

describe('«Кілька тиражів»', () => {
  it('the run is the quantity, in a booklet — the sets; off in the constructor — no comparison', () => {
    const sets = { ...quantity, type: 'sets' }
    const off = { ...quantity, multiRun: { enabled: false, presets: [] } }
    expect(runParam(product([quantity, { ...off, type: 'sets' }]))?.type).toBe('quantity')
    expect(runParam(product([sets]))?.type).toBe('sets')
    expect(runParam(product([off]))).toBeNull()
    expect(currentRun(quantity, {})).toBe(100)
    expect(withRun(quantity, { quantity: 100, sets: 2 }, 500)).toEqual({ quantity: 500, sets: 2 })
  })

  it('usual runs, own ones and the current one, ascending; the current one cannot be removed', () => {
    expect(runList(quantity, 250, [300], [200])).toEqual([100, 250, 300, 500, 1000])
    expect(runList(quantity, 100, [], [100])).toEqual([100, 200, 500, 1000])
  })

  it('runs rounded to the same whole sheets are one row, the current one stays', () => {
    expect(uniqueRuns([run(1000, 1015), run(1010, 1015), run(2000, 2030)], 1010).map((r) => r.n)).toEqual([1010, 2000])
    expect(uniqueRuns([run(1000, 1015), run(1010, 1015)], 500).map((r) => r.n)).toEqual([1000])
    expect(uniqueRuns([run(1000, null), run(2000, null)], 500)).toHaveLength(2)
  })

  it('an own run: limits, step, no repeats', () => {
    expect(plain(runError(quantity, 15, [])!)).toBe('Від 10 до 10 000, крок 10')
    expect(runError(quantity, 10_010, [])).not.toBeNull()
    expect(runError(quantity, null, [])).not.toBeNull()
    expect(runError(quantity, 300, [run(100)])).toBeNull()
    expect(runError(quantity, 100, [run(100)])).toBe('Такий тираж уже є')
    expect(runError({ ...quantity, step: 0.1, min: 0 }, 0.3, [])).toBeNull()
  })

  it('text for the customer without the runs that have no price', () => {
    const text = runsText('Листівки, Mondi ColorCopy 250 г/м²', '148 × 105 мм', [{ n: 100, qty: 100, total: 500, perItem: 5 }, run(200, null, null), { n: 1000, qty: 1000, total: 2665.6, perItem: 2.67 }])
    expect(plain(text)).toBe('Листівки, Mondi ColorCopy 250 г/м²\n148 × 105 мм\n100 шт — 500,00 ₴ (5,00 ₴/шт)\n1 000 шт — 2 665,60 ₴ (2,67 ₴/шт)')
  })
})
