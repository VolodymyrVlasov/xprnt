import { getResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { lineDiff, productChanges } from '@/features/constructor/model/history'
import type { Param, ParamOf, ParamType, Product, ProductDetail, ProductEvent } from '@/features/constructor/types'

const BASE = 'http://localhost'
vi.stubGlobal('location', new URL(BASE))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
const mock = await import('../db')
const { makeToken } = await import('../handlers/utils')
const { handlers } = await import('../handlers')

async function raw(role: 'admin' | 'manager', method: string, path: string, body?: unknown) {
  const user = mock.db.users.find((u) => u.role.role === role)!
  const request = new Request(`${BASE}/api/v1${path}`, { method, headers: { Authorization: `Bearer ${makeToken(user.id)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  return (await getResponse(handlers, request))!
}
const call = async <T>(method: string, path: string, body?: unknown) => (await (await raw('admin', method, path, body)).json()) as T
const byName = (name: string) => mock.db.cnstProducts.find((p) => p.name === name)!
const history = (id: string) => call<ProductEvent[]>('GET', `/products/${id}/history`)
/** saves the product with a change and gives what the history says about it */
async function change(name: string, edit: (p: Product) => void) {
  const p = structuredClone(byName(name))
  edit(p)
  await call('PUT', `/products/${p.id}`, p)
  return (await history(p.id))[0]
}
const param = <T extends ParamType>(p: Product, type: T) => p.params.find((x: Param) => x.type === type) as ParamOf<T>

beforeEach(() => mock.resetDb())

describe('«Хронологія змін» of a product', () => {
  it('a seeded product has its creation; managers do not see the history', async () => {
    const { id } = byName('Листівки')
    expect((await history(id)).map((e) => e.text)).toEqual(['Змінено виріб', expect.stringContaining('Створено за шаблоном')])
    expect((await raw('manager', 'GET', `/products/${id}/history`)).status).toBe(403)
  })
  it('a save without changes is not an event', async () => {
    const p = byName('Листівки')
    const n = (await history(p.id)).length
    await call('PUT', `/products/${p.id}`, p)
    expect(await history(p.id)).toHaveLength(n)
  })
  it('fields are shown as they were and as they are', async () => {
    const e = await change('Листівки', (p) => {
      p.name = 'Листівки преміум'
      p.tech.bleedMm = 3
      p.tech.fonts = 'embedded'
      param(p, 'quantity').max += 1000
    })
    expect(e.changes).toContainEqual({ label: 'Назва', from: 'Листівки', to: 'Листівки преміум' })
    expect(e.changes).toContainEqual({ label: 'Тех. вимоги · Виліт, мм', from: '2', to: '3' })
    expect(e.changes).toContainEqual({ label: 'Тех. вимоги · Шрифти', from: expect.any(String), to: 'Вбудовані' })
    expect(e.changes.find((c) => c.label === 'Кількість · до')).toBeTruthy()
    expect(e.changes).toHaveLength(4)
  })
  it('materials are named, switched off ones are «removed»', async () => {
    let name = ''
    const { sourceIndex } = await import('../products')
    const e = await change('Листівки', (p) => {
      const g = param(p, 'material').groups[0]
      const item = sourceIndex().byGroup.get(g.groupId)!.find((i) => !g.excludedItemIds.includes(i.id))!
      name = item.name
      g.excludedItemIds.push(item.id)
    })
    expect(e.changes).toEqual([{ label: expect.stringMatching(/^Матеріал · /), removed: [name] }])
  })
  it('parameters, their order, default size and the code', async () => {
    const e = await change('Візитки', (p) => {
      p.params = p.params.filter((x) => x.type !== 'coating').reverse()
      param(p, 'size').defaultPreset = 0
      p.calculation.code = `// перевірено\n${p.calculation.code}`
    })
    // the code still asks for the removed parameter
    expect(e.text).toBe('Змінено виріб, калькулятор вимкнено через помилки')
    expect(e.changes.map((c) => c.label)).toEqual(['Стан', 'Параметри', 'Розмір · за замовчуванням', 'Порядок параметрів', 'Код розрахунку'])
    expect(e.changes[1].removed).toEqual(['Покриття'])
    expect(e.changes[4]).toEqual({ label: 'Код розрахунку', code: true, added: ['// перевірено'] })
  })
  it('no label is a name of a field', async () => {
    // every number, switch and list of every template is changed once
    const flip = (x: unknown, key = ''): unknown => {
      if (/id$|ids$|^key$|^type$|^name$|preset$/i.test(key)) return x
      if (typeof x === 'number') return x + 1
      if (typeof x === 'boolean') return !x
      if (Array.isArray(x)) return x.map((v) => flip(v))
      return x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, flip(v, k)])) : x
    }
    const ix = (await import('../products')).sourceIndex()
    for (const p of mock.db.cnstProducts) {
      const changes = productChanges(p, { ...p, params: flip(p.params) as Param[], tech: flip(p.tech) as Product['tech'] }, ix, () => '')
      expect(changes.length).toBeGreaterThan(5)
      for (const c of changes) expect(`${p.name}: ${[c.label, c.from, c.to, ...(c.added ?? []), ...(c.removed ?? [])].join(' | ')}`).not.toMatch(/[a-z]+[A-Z]|undefined|NaN|\[object/)
    }
  })
  it('a copy and a switched status', async () => {
    const src = byName('Чашки')
    const copy = await call<ProductDetail>('POST', `/products/${src.id}/duplicate`)
    expect((await history(copy.id)).map((e) => e.text)).toEqual(['Створено копією виробу «Чашки»'])
    await call('PUT', `/products/${src.id}/status`, { status: 'disabled' })
    expect((await history(src.id))[0].changes).toEqual([{ label: 'Стан', from: 'Увімкнено', to: 'Вимкнено' }])
  })
  it('lineDiff keeps the order', () => {
    expect(lineDiff('a\nb\nc', 'a\nx\nc\nd')).toEqual({ added: ['x', 'd'], removed: ['b'] })
  })
})
