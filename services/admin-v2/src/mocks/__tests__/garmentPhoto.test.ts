/** A photo of a shirt fitted to the size table: every measurement of the table is met on the picture. */
import { describe, expect, it } from 'vitest'

import { inset, insideField, seamOutline } from '@/features/garments/model/outline'
import { fillMarks, fromPhoto, guessMarks, MAIN_MARKS, photoBox, photoMeasures, photoWarp, SAMPLE_MARKS } from '@/features/garments/model/photo'
import type { Point } from '@/features/garments/model/shirt'
import { columnsOf, garmentShape, photosOf, syncWithPhoto } from '@/features/garments/model/template'

import { seedGarments } from '../data/garments'

const [legacy, men] = seedGarments(new Date())
const photo = photosOf(legacy)!.front!
const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

describe('photo of Legacy', () => {
  it('the photographed size L is close to its row; the neck of the table wins', () => {
    const own = photoMeasures(photo)
    expect(own.width).toBeCloseTo(610)
    expect(own.length).toBeCloseTo(710, -1)
    expect(own.neckWidth).toBeCloseTo(148, 0)
    const { marks } = photoWarp(photo, legacy.sizes[3])
    expect(-2 * marks.tip[0]).toBeCloseTo(170)
  })
  it('every size has the measurements of its row', () => {
    for (const r of legacy.sizes) {
      const { at } = photoWarp(photo, r)
      const q = (k: keyof typeof SAMPLE_MARKS) => at(photo.marks[k])
      expect(-2 * q('b1')[0]).toBeCloseTo(r.width, 0)
      expect(q('H')[1] - q('N')[1]).toBeCloseTo(r.length, 0)
      expect(-2 * q('tip')[0]).toBeCloseTo(r.neckWidth, 0)
      expect(far(q('S'), q('K1'))).toBeCloseTo(r.sleeveLength, 0)
      expect(far(q('K1'), q('K2'))).toBeCloseTo(r.sleeveWidth, 0)
    }
  })
  it('does not fold in any size', () => {
    for (const r of legacy.sizes) {
      const { at } = photoWarp(photo, r)
      for (let x = 20; x < photo.pxW; x += 90)
        for (let y = 10; y < photo.pxH; y += 90) {
          const [a, b, c] = [at([x, y]), at([x + 1, y]), at([x, y + 1])]
          expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeGreaterThan(0)
        }
    }
  })
  it('shoulders and the depth of the neck come from the photo and are not asked', () => {
    expect(fromPhoto(photo, legacy.sizes[3])).toEqual({ shoulder: 585, neckDepth: 113 })
    expect(legacy.sizes[0].shoulder).toBe(509)
    expect(columnsOf(legacy).map((c) => c.key)).toEqual(['width', 'length', 'neckWidth', 'sleeveLength', 'sleeveWidth'])
    expect(columnsOf(men)).toHaveLength(7)
  })
  it('without the row of the photographed size there is no scale: the drawing is shown', () => {
    const t = { ...legacy, sizes: legacy.sizes.filter((r) => r.size !== 'L') }
    expect(photosOf(t)).toBeUndefined()
    expect(syncWithPhoto(t)).toBe(t)
  })
  it('the frame holds the sleeves of every size', () => {
    for (const r of legacy.sizes) {
      const w = photoWarp(photo, r)
      expect(photoBox(w).w / 2).toBeGreaterThan(-w.marks.K1[0])
    }
  })
})

describe('marks of a new photo', () => {
  it('moving nothing changes nothing', () => {
    const all = fillMarks(SAMPLE_MARKS)
    for (const [k, p] of Object.entries(SAMPLE_MARKS)) expect(far(all[k as keyof typeof all], p)).toBeLessThan(0.2)
  })
  it('the first marks follow the frame of the shirt, the others follow the main ones', () => {
    const twice = guessMarks({ x: 100 + 21, y: 12, w: 2826, h: 2048 })
    expect(far(twice.S, [100 + 605, 194])).toBeLessThan(2)
    const moved = fillMarks({ ...twice, K1: [twice.K1[0] - 40, twice.K1[1]] })
    expect(moved.K1[0]).toBeCloseTo(twice.K1[0] - 40, 0)
    expect(moved.cs1[0]).toBeLessThan(twice.cs1[0] - 25)
    expect(far(moved.P, twice.P)).toBeLessThan(0.2)
    expect(MAIN_MARKS).toHaveLength(9)
  })
})

describe('field of a print on the photo', () => {
  const field = inset(seamOutline(garmentShape(legacy, legacy.sizes[3]), 'front'), 10)
  const rect = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  it('follows the seams of the real shirt', () => {
    expect(Math.min(...field.filter(([x]) => Math.abs(x) < 2).map(([, y]) => y))).toBeCloseTo(123, 0)
    expect(insideField(rect(-240, 130, 480, 540), field)).toBe(true)
    expect(insideField(rect(-240, 110, 480, 540), field)).toBe(false)
    expect(insideField(rect(-305, 400, 200, 100), field)).toBe(false)
  })
  it('the back without a photo keeps the drawn line', () => {
    expect(seamOutline(garmentShape(legacy, legacy.sizes[3]), 'back')[0]).toEqual([0, 41])
  })
})
