import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
const { db, resetDb } = await import('../db')
const p = await import('../prepressStore')
const { checksOf, defaultParams, baseTech, layoutOf, sizeOf } = await import('../data/prepress')
const { orderItemsOf } = await import('../handlers/orderDoc')

/** the line as a write gets it: from the stored items */
const line = (id: string) => {
  const l = p.findLine(id)!
  return { ...l, item: orderItemsOf(l.order.id)[l.n - 1] }
}
beforeEach(() => resetDb())

describe('layout of a sheet', () => {
  const card = { name: 'Візитки 90 × 50 мм', params: '4+0', qty: 1000 }
  const t = baseTech()
  it('takes the gap and the bleeds, spare sheets are added', () => {
    const d = defaultParams(t)
    expect(layoutOf(card, t, d)).toMatchObject({ per_sheet: 21, sheets: 50, overs: 2, layout: { cols: 3, rows: 7, rotated: false } })
    expect(layoutOf(card, t, { ...d, gapMm: 0 })).toMatchObject({ per_sheet: 24, sheets: 44, utilization: 89.3 })
    expect(layoutOf(card, t, { ...d, gapMm: 0, turn: 'turned' })).toMatchObject({ per_sheet: 20, layout: { rotated: true } })
  })
  it('an item larger than the sheet gives no layout', () => {
    expect(layoutOf({ ...card, name: 'Плакат А2' }, t, defaultParams(t))).toBeNull()
  })
  it('sizes by the text of the line', () => {
    expect(sizeOf({ name: 'Наліпки круглі Ø 50 мм', params: '' })).toMatchObject({ w: 50, h: 50, round: true })
    expect(sizeOf({ name: 'Постер 50 × 70 см', params: '' })).toMatchObject({ w: 500, h: 700 })
    expect(sizeOf({ name: 'Каталог А5 на скобі, 16 с.', params: '' })).toMatchObject({ w: 296, h: 210, parts: 4 })
  })
})

describe('preflight', () => {
  it('compares the file with the requirements of the product', () => {
    const [l] = p.preflightRows().filter((r) => r.item.startsWith('Візитки'))
    const item = p.findLine(l.id)!.item
    const bad = checksOf(item, baseTech(), 'noBleed', 150).filter((c) => c.status === 'error')
    expect(bad).toMatchObject([{ name: 'Розмір сторінки', expected: '94 × 54 мм, з вильотами', actual: '90 × 50 мм' }])
    expect(checksOf(item, { ...baseTech(), minDpi: 90 }, 'dpiLow', 72)[0].status).toBe('ok')
  })
  it('there are errors to solve and none of them is printed', () => {
    const errors = p.preflightRows().filter((r) => r.state === 'error')
    expect(errors.length).toBeGreaterThan(0)
    expect(errors.every((r) => r.open)).toBe(true)
  })
  it('an error stops imposition until it is approved; a new check asks again', () => {
    const l = line(p.impositionRows().find((r) => r.queued && r.state === 'ready')!.id)
    p.setCheck(l, 'dpiLow', 'Т')
    expect(l.item).toMatchObject({ preflightOk: false, imposeOk: false })
    expect(p.impositionRow(l)).toMatchObject({ state: 'waiting', layout: null })
    p.approve(l, 'Т', 'проба погоджена')
    expect(l.item).toMatchObject({ preflightOk: true, imposeOk: true })
    expect(p.preflightRow(l)).toMatchObject({ state: 'approved', approved: { reason: 'проба погоджена' } })
    expect(p.setCheck(l, p.currentFinding(l), 'Т').state).toBe('error')
    expect(l.item.imposeOk).toBe(false)
  })
})

describe('imposition', () => {
  it('the queue is the orders in production, what needs a person comes first', () => {
    const rows = p.impositionRows()
    const queue = rows.filter((r) => r.queued)
    expect(queue.length).toBeGreaterThan(0)
    expect(queue.every((r) => db.orders.find((o) => o.number === r.order)!.status === 'execution')).toBe(true)
    const states = rows.map((r) => r.queued && r.state !== 'ready')
    expect(states.lastIndexOf(true)).toBe(states.filter(Boolean).length - 1)
    expect(rows.some((r) => /^(банер|постер)/i.test(r.item))).toBe(false)
  })
  it('new parameters rename the file and stay in the report', () => {
    const l = line(p.impositionRows().find((r) => r.queued && r.state === 'ready')!.id)
    const { params, calcSheets } = p.setupOf(l)
    p.setParams(l, { ...params, overs: params.overs + 10 }, 'Т')
    const r = p.impositionReport(l)!
    expect(r.sheets).toBe(calcSheets + 10)
    expect(r.files[0].name).toBe(l.item.files.imposition)
    expect(l.item.files.imposition).toContain(`${r.sheets} арк`)
  })
})
