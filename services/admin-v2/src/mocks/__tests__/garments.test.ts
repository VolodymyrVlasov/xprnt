/** Templates of T-shirts: outlines, the 3D mesh, sizes and the link to the nomenclature. */
import { describe, expect, it } from 'vitest'

import { PART, quarterOval, shirtMesh } from '@/features/garments/model/mesh'
import { BACK_NECK_DEPTH, shirtPaths, shirtPoints, STANDARD_SHIRT as M } from '@/features/garments/model/shirt'
import { addSize, garmentLinks, hasGarments, linkFromQuery, linkKeys, newGarmentQuery, rowError, shapeFor, sizeRange, templateError } from '@/features/garments/model/template'

import { seedGarments } from '../data/garments'

const all = seedGarments(new Date())
const [legacy, men, women] = all

/** every number pair of a path */
const pairs = (d: string) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])

describe('drawing', () => {
  it('has the measured width, length and neck', () => {
    const p = shirtPaths(M)
    const pts = pairs(p.front)
    expect(Math.max(...pts.filter(([, y]) => y > 500).map(([x]) => x))).toBeCloseTo(261, 0)
    expect(pts.some(([x, y]) => x === 0.5 * M.width * 0.5 && y === M.length + 5)).toBe(true)
    expect(p.front.startsWith('M-90 0')).toBe(true)
    // the lowest point of a curve whose handles are on one level is 3/4 of the way to them
    const handle = pairs(p.collar.split('L')[1])[1][1]
    expect(6 + (handle - 6) * 0.75).toBeCloseTo(M.neckDepth, 0)
    expect(BACK_NECK_DEPTH).toBe(41)
  })
  it('is symmetric and has no broken numbers for every template and size', () => {
    for (const t of all)
      for (const s of t.sizes) {
        const p = shirtPaths({ ...s, neck: t.neck, fit: t.fit })
        const d = [p.front, p.back, p.collar, p.backCollar, p.hole, p.seams, p.stitch, ...p.folds.map((f) => f.d)].join('')
        expect(d).not.toMatch(/NaN|Infinity|undefined/)
        const xs = pairs(p.front).map(([x]) => x)
        expect(Math.max(...xs)).toBeCloseTo(-Math.min(...xs))
      }
  })
  it('a fitted shirt is narrower only in the waist', () => {
    expect(shirtPoints({ ...M, fit: 'waist' })).toEqual({ ...shirtPoints(M), waist: 26 })
  })
})

describe('3D', () => {
  const mesh = shirtMesh(M)
  const count = mesh.part.length
  const p = (i: number) => [0, 1, 2].map((k) => mesh.position[i * 3 + k])
  const of = (part: number) => [...Array(count).keys()].filter((i) => mesh.part[i] === part)
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

  it('is whole: indices inside, unit normals, 16-bit index is enough', () => {
    expect(count).toBeLessThan(65536)
    expect(Math.max(...mesh.index)).toBe(count - 1)
    expect([...mesh.position, ...mesh.uv, ...mesh.normal].every(Number.isFinite)).toBe(true)
    for (let i = 0; i < count; i += 97) expect(Math.hypot(...[0, 1, 2].map((k) => mesh.normal[i * 3 + k]))).toBeCloseTo(1, 3)
  })
  it('girth under the arms is two widths', () => {
    const { armY } = mesh.points
    const row = of(PART.front).filter((i) => Math.abs(mesh.uv[i * 2 + 1] - armY) < 0.01)
    let half = 0
    for (let k = 1; k < row.length; k++) half += dist(p(row[k]), p(row[k - 1]))
    expect(half / M.width).toBeCloseTo(1, 2)
    expect(quarterOval(1, 2).total).toBeCloseTo(Math.PI / 2, 3)
  })
  it('a print on the chest is not stretched: millimetres of the drawing are millimetres of the surface', () => {
    const chest = of(PART.front).filter((i) => Math.abs(mesh.uv[i * 2]) < 105 && mesh.uv[i * 2 + 1] > 230 && mesh.uv[i * 2 + 1] < 420)
    const at = (x: number, y: number) => chest.reduce((a, i) => (Math.hypot(mesh.uv[i * 2] - x, mesh.uv[i * 2 + 1] - y) < Math.hypot(mesh.uv[a * 2] - x, mesh.uv[a * 2 + 1] - y) ? i : a))
    const [a, b, c] = [at(-90, 250), at(90, 250), at(-90, 400)]
    const flat = (i: number, j: number) => Math.hypot(mesh.uv[i * 2] - mesh.uv[j * 2], mesh.uv[i * 2 + 1] - mesh.uv[j * 2 + 1])
    expect(dist(p(a), p(b)) / flat(a, b)).toBeGreaterThan(0.93)
    expect(dist(p(a), p(c)) / flat(a, c)).toBeCloseTo(1, 1)
  })
  it('the hem of a sleeve is at its length, the left one is to the right of the viewer', () => {
    const left = of(PART.sleeveLeft)
    expect(Math.max(...left.map((i) => mesh.uv[i * 2 + 1]))).toBeCloseTo(M.sleeveLength)
    expect(left.reduce((s, i) => s + p(i)[0], 0)).toBeGreaterThan(0)
  })
  it('front faces look outside', () => {
    const i = of(PART.front).find((k) => mesh.uv[k * 2] === 0 && mesh.uv[k * 2 + 1] > 400)!
    expect(mesh.normal[i * 3 + 2]).toBeGreaterThan(0.9)
  })
})

describe('templates', () => {
  const item = (model: string, sex: string) => ({ groupId: 'g-tshirts', attributes: { Модель: model, Стать: sex, Колір: 'Біла', Розмір: 'M' } })

  it('an item takes the template of its model, sex and size', () => {
    expect(shapeFor(all, item('Imperial', 'Чоловіча'), 'XL')).toMatchObject({ measured: true, shape: { width: 610, length: 770, neckWidth: 170, neck: 'round' } })
    expect(shapeFor(all, item('Imperial', 'Жіноча'), 'M').shape).toMatchObject({ width: 420, waist: 400, hem: 430, fit: 'waist' })
    expect(shapeFor(all, item('Imperial', 'Чоловіча'), 'M').photos).toBeUndefined()
    expect(shapeFor(all, item('Legacy', 'Унісекс'), 'S').photos?.front?.size).toBe('L')
  })
  it('no template or no such size — the standard shirt without measured edges', () => {
    expect(shapeFor(all, item('Поло', 'Чоловіча'), 'M')).toEqual({ shape: M, measured: false })
    expect(shapeFor(all, item('Imperial', 'Чоловіча'), '5XL').measured).toBe(false)
    expect(shapeFor(all, null, 'M').measured).toBe(false)
  })
  it('a new size continues the row and stands in its place', () => {
    const order = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']
    const rows = addSize(men.sizes, '3XL', order)
    expect(rows.at(-1)).toMatchObject({ size: '3XL', width: 630, length: 770 })
    expect(rows.at(-1)).not.toHaveProperty('waist')
    expect(addSize(women.sizes, 'XXL', order).at(-1)).toMatchObject({ width: 510, waist: 480, hem: 520 })
    const few = addSize([men.sizes[2]], 'XS', order)
    expect(few.map((r) => r.size)).toEqual(['XS', 'M'])
    expect(few[0]).toMatchObject({ width: 480, length: 660 })
    expect(addSize(rows, 'M', order)).toBe(rows)
  })
  it('checks before saving', () => {
    const { id: _i, updatedAt: _a, updatedBy: _b, ...input } = women
    const linked = linkKeys({ attributes: ['Модель', 'Колір', 'Стать', 'Розмір'], swatches: { Колір: {} } })
    expect(linked).toEqual(['Модель', 'Стать'])
    expect(templateError(input, linked)).toBeNull()
    expect(templateError({ ...input, attributes: { Модель: 'Imperial' } }, linked)).toBe('Заповніть поле «Стать»')
    expect(rowError({ ...men.sizes[2], shoulder: 420, neckWidth: 400 })).toBe('M: горло ширше за плечі')
    expect(rowError({ ...men.sizes[2], width: 20 })).toBe('M, виріб, ширина: від 200 до 1000 мм')
    expect(rowError({ ...women.sizes[1], waist: 450 })).toBe('M: талія ширша за виріб')
    expect(all.every((t) => templateError(t, linked) === null)).toBe(true)
  })
  it('sizes of the list', () => expect([sizeRange(legacy), sizeRange(women)]).toEqual(['XS–XXL', 'S–XL']))
})

describe('templates of a nomenclature group', () => {
  const g = { id: 'g-tshirts', attributes: ['Модель', 'Колір', 'Стать', 'Розмір'], swatches: { Колір: {} } }
  const item = (model: string, sex: string, size: string, color = 'Біла') => ({ attributes: { Модель: model, Колір: color, Стать: sex, Розмір: size } })
  const items = [item('Imperial', 'Чоловіча', 'M'), item('Imperial', 'Чоловіча', 'M', 'Чорна'), item('Imperial', 'Чоловіча', '5XL'), item('Поло', 'Жіноча', 'S')]

  it('gives one row per model, with what is missing', () => {
    const links = garmentLinks([men, legacy], g, items)
    expect(links.map((l) => [l.template?.id, l.missingSizes])).toEqual([[men.id, ['5XL']], [undefined, []], [legacy.id, []]])
    expect(links[1].attributes).toEqual({ Модель: 'Поло', Стать: 'Жіноча' })
  })
  it('is only for clothes', () => {
    const paper = { id: 'g-paper', attributes: [], swatches: {} }
    expect(hasGarments(all, g)).toBe(true)
    expect(hasGarments([], g)).toBe(true)
    expect(hasGarments(all, paper)).toBe(false)
  })
  it('passes the model to a new template through the address', () => {
    const link = { Модель: 'Поло', Стать: 'Жіноча' }
    const search = new URLSearchParams(newGarmentQuery(g.id, link))
    expect(linkFromQuery(search, g, items)).toEqual({ groupId: g.id, attributes: link })
    search.set('Модель', 'Невідома')
    expect(linkFromQuery(search, g, items)).toEqual({ groupId: g.id, attributes: { Стать: 'Жіноча' } })
    expect(linkFromQuery(search, undefined, [])).toBeNull()
  })
})
