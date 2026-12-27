/** The line a print keeps its distance from, and the check of a print against it. */
import { describe, expect, it } from 'vitest'

import { inset, insideField, seamOutline } from '@/features/garments/model/outline'
import { type Point, STANDARD_SHIRT as M } from '@/features/garments/model/shirt'

const front = seamOutline({ shape: M }, 'front')
const field = inset(front, 10)
const rect = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]

describe('seams of a shirt', () => {
  it('starts under the collar, is symmetric and ends at the stitch of the hem', () => {
    expect(front[0]).toEqual([0, 103])
    const xs = front.map(([x]) => x)
    expect(Math.max(...xs)).toBeCloseTo(260)
    expect(Math.min(...xs)).toBeCloseTo(-260)
    expect(Math.max(...front.map(([, y]) => y))).toBe(720 - 23)
    expect(Math.min(...front.map(([, y]) => y))).toBeCloseTo(6)
  })
  it('works for every cut and side', () => {
    for (const shape of [M, { ...M, neck: 'v' as const, fit: 'waist' as const }, { ...M, width: 380, shoulder: 330, length: 500 }])
      for (const side of ['front', 'back'] as const) {
        const line = seamOutline({ shape }, side)
        expect(line.flat().every(Number.isFinite)).toBe(true)
        expect(inset(line, 10).length).toBeGreaterThan(line.length * 0.7)
      }
  })
})

describe('field of a print', () => {
  it('is 10 mm from the collar, the sides and the hem', () => {
    expect(Math.min(...field.filter(([x]) => Math.abs(x) < 1).map(([, y]) => y))).toBeCloseTo(113, 0)
    expect(Math.max(...field.map(([x]) => x))).toBeCloseTo(250, 0)
    expect(Math.max(...field.map(([, y]) => y))).toBeCloseTo(687, 0)
  })
  it('takes a print up to the line and not over it', () => {
    expect(insideField(rect(-200, 113.1, 400, 500), field)).toBe(true)
    expect(insideField(rect(-200, 100, 400, 500), field)).toBe(false)
    expect(insideField(rect(-255, 400, 400, 200), field)).toBe(false)
    expect(insideField(rect(-200, 300, 400, 386.9), field)).toBe(true)
  })
  it('sees a band over the neck though its corners are on the fabric', () => {
    const band = rect(-150, 60, 300, 12)
    expect(band.every((p) => insideField([p, [p[0], p[1] + 1], [p[0] + 1, p[1]]], field))).toBe(true)
    expect(insideField(band, field)).toBe(false)
  })
  it('counts the real corners of a rotated print', () => {
    const turned: Point[] = [[0, 250], [240, 490], [0, 680], [-240, 490]]
    expect(insideField(turned, field)).toBe(true)
    expect(insideField(rect(-240, 250, 480, 430), field)).toBe(false)
  })
})
