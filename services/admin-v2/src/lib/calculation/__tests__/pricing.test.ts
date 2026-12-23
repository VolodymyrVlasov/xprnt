import { describe, expect, it } from 'vitest'

import type { Priceable } from '../pricing'
import { calculate } from '../run'

/** price falls with the tier: 1+ → 11, 5+ → 10 … 1000+ → 1 */
const tiered = (label: string, unit = 'арк'): Priceable => ({ kind: 'item', label, unit, prices: [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] })

const calc = (code: string, prices: Parameters<typeof calculate>[0]['prices'], inputs = {}, divisor = 1) => calculate({ code, inputs, methods: {}, prices, divisor })

describe('pricing', () => {
  it('tier by the quantity in the item unit; below 1 → the first tier', () => {
    const out = calc('const result = { material: 19, print: 0.5, cut: 1000 };', { material: tiered('Папір'), print: tiered('CMYK', 'клік'), cut: tiered('Різка', 'рез') })
    expect(out.error).toBeNull()
    const [m, p, c] = out.rows
    expect([m.tier, m.price, m.cost]).toEqual([10, 9, 171])
    expect([p.tier, p.price, p.cost]).toEqual([1, 11, 5.5])
    expect([c.tier, c.price, c.cost]).toEqual([1000, 1, 1000])
    expect(out.total).toBe(1176.5)
  })

  it('informational fields have no price; zeros are kept as rows without price', () => {
    const out = calc('const result = { sheets: 19, material: 0, custom: [] };', { material: tiered('Папір'), custom: { kind: 'list', list: [] } })
    expect(out.rows.map((r) => [r.field, r.priced, r.qty])).toEqual([
      ['sheets', false, 19],
      ['material', false, 0],
      ['custom', false, null],
    ])
    expect(out.total).toBe(0)
  })

  it('mixed coating: half the sheets each, each by its own tier (half + half)', () => {
    const code = 'const result = { sheets: 19, coatingFront: 0, coatingBack: 0 };\nresult.coatingFront = result.sheets / 2;\nresult.coatingBack = result.sheets / 2;'
    const out = calc(code, { coatingFront: tiered('Глянець'), coatingBack: { kind: 'item', label: 'Мат', unit: 'арк', prices: [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10] } })
    const front = out.rows.find((r) => r.field === 'coatingFront')!
    const back = out.rows.find((r) => r.field === 'coatingBack')!
    // 9.5 sheets → tier 5, not the tier of 19 (10)
    expect([front.qty, front.tier, front.price]).toEqual([9.5, 5, 10])
    expect([back.qty, back.tier, back.price]).toEqual([9.5, 5, 19])
    expect(out.total).toBe(9.5 * 10 + 9.5 * 19)
  })

  it('shirts of one table share one tier by the table sum', () => {
    const out = calc('const result = { shirts: [5, 10] };', { shirts: { kind: 'list', sharedTier: true, list: [tiered('S', 'шт'), tiered('M', 'шт')] } }, {}, 15)
    expect(out.rows.map((r) => [r.field, r.tier, r.price])).toEqual([
      ['shirts[0]', 10, 9],
      ['shirts[1]', 10, 9],
    ])
    expect(out.total).toBe(135)
    expect(out.perItem).toBe(9)
    // without sharing: 5 → tier 5, 10 → tier 10
    const own = calc('const result = { post: [5, 10] };', { post: { kind: 'list', list: [tiered('a'), tiered('b')] } })
    expect(own.rows.map((r) => r.tier)).toEqual([5, 10])
  })

  it('nested parts are priced by their own items', () => {
    const out = calc('const result = { cover: { sheets: 12, material: 12, print: 24 }, insert: {} };', {
      cover: { kind: 'group', fields: { material: tiered('Крейда'), print: tiered('CMYK', 'клік'), coatingFront: null, coatingBack: null } },
      insert: null,
    })
    expect(out.error).toBeNull()
    expect(out.rows.map((r) => [r.field, r.cost])).toEqual([
      ['cover.sheets', null],
      ['cover.material', 108],
      ['cover.print', 192],
      ['insert', null],
    ])
  })

  it('a quantity for a parameter that is not selected is an error on its line', () => {
    const out = calc('const result = { cut: 0 };\n\nresult.cut = 3;', { cut: null })
    expect(out.error?.message).toMatch(/параметра, який не вибрано: result\.cut/)
    expect(out.error?.line).toBe(3)
    expect(calc('const result = { post: [] };\nresult.post = [1];', { post: { kind: 'list', list: [] } }).error?.message).toMatch(/result\.post\[0\]/)
  })

  it('negative and non-finite values are errors', () => {
    expect(calc('const result = { material: 0 };\nresult.material = -1;', { material: tiered('Папір') }).error).toMatchObject({ line: 2, message: expect.stringMatching(/Відʼємне/) })
    expect(calc('const result = { perSheet: 0 };\nresult.perSheet = 5 / 0;', {}).error?.message).toMatch(/Нечислове/)
    expect(calc('const result = { material: "a" };', { material: tiered('Папір') }).error?.message).toMatch(/має бути числом/)
  })

  it('price per piece = total ÷ divisor', () => {
    expect(calc('const result = { material: 100 };', { material: tiered('Папір') }, {}, 50).perItem).toBe(10)
  })
})
