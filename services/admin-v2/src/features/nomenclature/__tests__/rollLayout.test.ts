import { describe, expect, it } from 'vitest'

import { chooseRoll, rollLayout } from '../rollLayout'

const params = { sideMarginMm: 5, layoutMarginMm: 20, loadMm: 70 }
const A2 = { w: 594, h: 420 }
const A3 = { w: 297, h: 420 }
const SRA3P = { w: 330, h: 487 }

describe('rollLayout — roll 610', () => {
  const roll = { width: 610 }
  it.each([
    [A2, 1, 440],
    [A3, 1, 317],
    [A3, 2, 440],
    [A3, 3, 737],
  ])('%o × %i → %i mm', (size, qty, expected) => {
    const r = rollLayout(roll, params, size, qty)
    expect(r.fits).toBe(true)
    expect(r.layoutLengthMm).toBe(expected)
    expect(r.sessionLengthMm).toBe(expected + params.loadMm)
  })
})

describe('rollLayout — roll 1000', () => {
  const roll = { width: 1000 }
  it.each([
    [1, 350],
    [2, 350],
    [3, 507],
    [5, 837],
    [9, 1481],
  ])('SRA3+ × %i → %i mm', (qty, expected) => {
    expect(rollLayout(roll, params, SRA3P, qty).layoutLengthMm).toBe(expected)
  })

  it('counts items per row in both orientations', () => {
    const r = rollLayout(roll, params, SRA3P, 5)
    expect(r.perRowA).toBe(2)
    expect(r.perRowB).toBe(3)
    expect(r.nA + r.nB).toBe(2)
  })
})

describe('rollLayout — edge cases', () => {
  it('item wider than the roll in both orientations → fits = false', () => {
    const r = rollLayout({ width: 610 }, params, { w: 700, h: 650 }, 1)
    expect(r.fits).toBe(false)
    expect(r.perRowA).toBe(0)
    expect(r.perRowB).toBe(0)
  })

  it('applies the roll waste coefficient to the area', () => {
    const r = rollLayout({ width: 610, lengthM: 30 }, { ...params, rollWasteMm: 750 }, A2, 1)
    // 610 × (440 + 70) × 30000 / 29250 / 1e6
    expect(r.areaM2).toBeCloseTo((610 * 510 * (30000 / 29250)) / 1e6, 6)
  })
})

describe('chooseRoll', () => {
  const rolls = [
    { id: '610', width: 610, restMp: 0.3 },
    { id: '914', width: 914, restMp: 18 },
  ]

  it('skips 610 when its stock is too small and picks 914', () => {
    const r = chooseRoll(rolls, params, A2, 1)
    expect('roll' in r && r.roll.id).toBe('914')
  })

  it('takes the first roll by priority when it has stock', () => {
    const r = chooseRoll([{ ...rolls[0], restMp: 30 }, rolls[1]], params, A2, 1)
    expect('roll' in r && r.roll.id).toBe('610')
  })

  it('reports «не вміщається» when no roll is wide enough', () => {
    expect(chooseRoll(rolls, params, { w: 1200, h: 1000 }, 1)).toEqual({ error: 'не вміщається' })
  })

  it('reports «немає залишку» when it fits but there is no stock', () => {
    expect(chooseRoll(rolls.map((r) => ({ ...r, restMp: 0 })), params, A2, 1)).toEqual({ error: 'немає залишку' })
  })
})
