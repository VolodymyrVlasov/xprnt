import { http, HttpResponse } from 'msw'

import { now } from '@/lib/clock'
import { defaultConfig, paramOf } from '@/lib/catalog'
import type { CalcRequest, CatalogProduct, PreflightResult, ProductListItem, ProductStatus, TemplateId } from '@/types/catalog'
import type { User as AppUser } from '@/types'

import { calculate, CalcError } from '../calc/pricing'
import { validateProduct } from '../calc/validate'
import { CATEGORIES, NOMENCLATURE, newProduct, TEMPLATES } from '../data/catalog'
import { db, saveDb } from '../db'
import { API, error, handle } from './utils'

const by = (u: AppUser) => `${u.name.charAt(0)}. ${u.lastname ?? ''}`.trim()
const adminOnly = (u: AppUser) => (u.role.role === 'admin' ? null : error(403, 'Конструктор виробів доступний лише адміністратору'))
const canCalc = (u: AppUser) => (u.role.role === 'admin' || u.role.role === 'manager' ? null : error(403, 'Калькулятор недоступний для ролі'))

/** «від … ₴/шт» — unit price at the largest quantity preset with default parameters */
function fromPrice(p: CatalogProduct): number | null {
  try {
    const cfg = defaultConfig(p, NOMENCLATURE)
    const q = Math.max(...(paramOf(p, 'qty')?.presets ?? [cfg.quantity]))
    return calculate(p, NOMENCLATURE, { ...cfg, quantity: q }).unitPrice
  } catch {
    return null
  }
}

function listItem(p: CatalogProduct, withPrice = false): ProductListItem {
  return {
    id: p.id,
    name: p.name,
    templateId: p.templateId,
    categoryId: p.categoryId,
    status: p.status,
    calculator: p.calculator,
    updatedAt: p.updatedAt,
    updatedBy: p.updatedBy,
    paramsCount: p.params.length,
    fromPrice: withPrice ? fromPrice(p) : null,
    fromUnit: '₴/шт',
  }
}

const list = (url: URL, k: string) => (url.searchParams.get(k) ?? '').split(',').filter(Boolean)

function filterProducts(url: URL, skip?: 'status') {
  const templates = list(url, 'template')
  const categories = list(url, 'category')
  const statuses = list(url, 'status') as ProductStatus[]
  const calc = url.searchParams.get('calculator')
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')
  return db.catalog.filter((p) => {
    if (templates.length && !templates.includes(p.templateId)) return false
    if (categories.length && !categories.includes(p.categoryId)) return false
    if (skip !== 'status' && statuses.length && !statuses.includes(p.status)) return false
    if (calc === 'on' && !p.calculator) return false
    if (calc === 'off' && p.calculator) return false
    const d = p.updatedAt.slice(0, 10)
    if (from && d < from) return false
    if (to && d > to) return false
    return true
  })
}

function findProduct(id: string) {
  return db.catalog.find((p) => p.id === id)
}

export const catalogHandlers = [
  // ---- reference data ----
  http.get(`${API}/catalog/templates`, handle(() => HttpResponse.json(TEMPLATES))),
  http.get(`${API}/catalog/categories`, handle(() => HttpResponse.json(CATEGORIES))),
  http.get(`${API}/catalog/nomenclature`, handle(() => HttpResponse.json(NOMENCLATURE))),
  http.get(
    `${API}/catalog/nomenclature/:kind`,
    handle(({ params }) => {
      const kind = String(params.kind) as keyof typeof NOMENCLATURE
      const map: Record<string, keyof typeof NOMENCLATURE> = { materials: 'materials', 'material-groups': 'groups', 'print-technologies': 'techs', chromaticities: 'chromas', coatings: 'coatings', cuts: 'cuts', 'post-operations': 'posts', stamps: 'stamps' }
      const key = map[kind] ?? kind
      return key in NOMENCLATURE ? HttpResponse.json(NOMENCLATURE[key]) : error(404, 'Невідомий розділ номенклатури')
    }),
  ),

  // ---- constructor products (admin) ----
  http.get(
    `${API}/catalog/products/facets`,
    handle(({ url, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const base = filterProducts(url, 'status')
      const statuses: ProductStatus[] = ['draft', 'enabled', 'disabled', 'archived']
      const want = list(url, 'status')
      return HttpResponse.json({
        status: Object.fromEntries(statuses.map((s) => [s, base.filter((p) => p.status === s).length])),
        total: base.filter((p) => !want.length || want.includes(p.status)).length,
      })
    }),
  ),
  http.get(
    `${API}/catalog/products`,
    handle(({ url, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
      const size = Math.max(1, Number(url.searchParams.get('page_size') ?? 20))
      const items = filterProducts(url).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return HttpResponse.json({ total: items.length, all_total: db.catalog.length, page, page_size: size, items: items.slice((page - 1) * size, page * size).map((p) => listItem(p)) })
    }),
  ),
  http.get(
    `${API}/catalog/products/:id`,
    handle(({ params, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const p = findProduct(String(params.id))
      return p ? HttpResponse.json(p) : error(404, 'Виріб не знайдено')
    }),
  ),
  http.post(
    `${API}/catalog/products`,
    handle(async ({ request, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const b = (await request.json()) as { name: string; templateId: TemplateId; categoryId: string; copyFromId?: string | null }
      const name = b.name?.trim()
      if (!name) return error(422, 'Вкажіть назву виробу')
      if (db.catalog.some((p) => p.categoryId === b.categoryId && p.name.toLowerCase() === name.toLowerCase())) return error(409, 'Виріб з такою назвою вже є в цій категорії')
      const from = b.copyFromId ? findProduct(b.copyFromId) : undefined
      const p = newProduct({ id: `p-${crypto.randomUUID().slice(0, 8)}`, name, templateId: b.templateId, categoryId: b.categoryId, by: by(user), at: now().toISOString(), from })
      db.catalog.unshift(p)
      saveDb()
      return HttpResponse.json(p, { status: 201 })
    }),
  ),
  http.put(
    `${API}/catalog/products/:id`,
    handle(async ({ request, params, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const i = db.catalog.findIndex((p) => p.id === params.id)
      if (i < 0) return error(404, 'Виріб не знайдено')
      const body = (await request.json()) as CatalogProduct
      if (db.catalog.some((p) => p.id !== body.id && p.categoryId === body.categoryId && p.name.toLowerCase() === body.name.trim().toLowerCase()))
        return error(409, 'Виріб з такою назвою вже є в цій категорії')
      // an enabled product that no longer passes validation is switched off
      const next: CatalogProduct = { ...body, id: db.catalog[i].id, updatedAt: now().toISOString(), updatedBy: by(user) }
      if (next.status === 'enabled' && validateProduct(next, NOMENCLATURE).errors.length) {
        next.status = 'disabled'
        next.calculator = false
      }
      db.catalog[i] = next
      saveDb()
      return HttpResponse.json(next)
    }),
  ),
  http.post(
    `${API}/catalog/products/:id/validate`,
    handle(async ({ request, params, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const draft = (await request.json().catch(() => null)) as CatalogProduct | null
      const p = draft ?? findProduct(String(params.id))
      return p ? HttpResponse.json(validateProduct(p, NOMENCLATURE)) : error(404, 'Виріб не знайдено')
    }),
  ),
  // «Калькулятор» switch: enabling runs the validation; the request carries the editor state
  http.put(
    `${API}/catalog/products/:id/calculator`,
    handle(async ({ request, params, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const i = db.catalog.findIndex((p) => p.id === params.id)
      if (i < 0) return error(404, 'Виріб не знайдено')
      const b = (await request.json()) as { enabled: boolean; product?: CatalogProduct }
      const base = b.product ?? db.catalog[i]
      if (b.enabled) {
        const v = validateProduct(base, NOMENCLATURE)
        if (v.errors.length) return HttpResponse.json({ detail: 'Калькулятор не можна ввімкнути', ...v }, { status: 422 })
        db.catalog[i] = { ...base, id: db.catalog[i].id, status: 'enabled', calculator: true, updatedAt: now().toISOString(), updatedBy: by(user) }
        saveDb()
        return HttpResponse.json({ product: db.catalog[i], warnings: v.warnings })
      }
      db.catalog[i] = { ...base, id: db.catalog[i].id, status: base.status === 'draft' ? 'draft' : 'disabled', calculator: false, updatedAt: now().toISOString(), updatedBy: by(user) }
      saveDb()
      return HttpResponse.json({ product: db.catalog[i], warnings: [] })
    }),
  ),
  http.post(
    `${API}/catalog/products/:id/duplicate`,
    handle(({ params, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const src = findProduct(String(params.id))
      if (!src) return error(404, 'Виріб не знайдено')
      let name = `${src.name} (копія)`
      for (let n = 2; db.catalog.some((p) => p.categoryId === src.categoryId && p.name === name); n++) name = `${src.name} (копія ${n})`
      const p = newProduct({ id: `p-${crypto.randomUUID().slice(0, 8)}`, name, templateId: src.templateId, categoryId: src.categoryId, by: by(user), at: now().toISOString(), from: src })
      db.catalog.unshift(p)
      saveDb()
      return HttpResponse.json(p, { status: 201 })
    }),
  ),
  http.post(
    `${API}/catalog/products/:id/archive`,
    handle(({ params, user }) => {
      const denied = adminOnly(user)
      if (denied) return denied
      const p = findProduct(String(params.id))
      if (!p) return error(404, 'Виріб не знайдено')
      p.status = 'archived'
      p.calculator = false
      p.updatedAt = now().toISOString()
      p.updatedBy = by(user)
      saveDb()
      return HttpResponse.json(p)
    }),
  ),

  // ---- calculator (calculator-service) ----
  http.get(
    `${API}/calculator/products`,
    handle(({ user }) => {
      const denied = canCalc(user)
      if (denied) return denied
      const items = db.catalog.filter((p) => p.calculator && p.status === 'enabled')
      return HttpResponse.json({
        categories: CATEGORIES.map((c) => ({ ...c, count: items.filter((p) => p.categoryId === c.id).length })),
        items: items.map((p) => listItem(p, true)),
      })
    }),
  ),
  http.get(
    `${API}/calculator/products/:id`,
    handle(({ params, user }) => {
      const denied = canCalc(user)
      if (denied) return denied
      const p = findProduct(String(params.id))
      return p ? HttpResponse.json(p) : error(404, 'Виріб не знайдено')
    }),
  ),
  // Contract: PROJECT_MAP_calculator-service.md (POST /calculate → { cartItemDraft }) + UI extensions
  http.post(
    `${API}/calculator/calculate`,
    handle(async ({ request, user }) => {
      const b = (await request.json()) as CalcRequest
      const p = b.product && user.role.role === 'admin' ? b.product : findProduct(b.productId)
      if (!p) return error(404, 'Виріб не знайдено')
      try {
        return HttpResponse.json(calculate(p, NOMENCLATURE, b))
      } catch (e) {
        if (e instanceof CalcError) return error(422, e.message)
        throw e
      }
    }),
  ),
  // Fake preflight: deterministic by file name (mostly OK; «low», «150» or 1 in 6 names → low DPI)
  http.post(
    `${API}/calculator/preflight`,
    handle(async ({ request }) => {
      const b = (await request.json()) as { fileName: string; sizeBytes?: number; productId: string; bleedSize?: string }
      const p = findProduct(b.productId)
      let h = 0
      for (const ch of b.fileName) h = (h * 31 + ch.charCodeAt(0)) | 0
      const bad = /low|150/i.test(b.fileName) || Math.abs(h) % 6 === 0
      const needsContour = Boolean(p && paramOf(p, 'cut')?.allowed.some((c) => c.startsWith('cut_kiss') || c === 'cut_die'))
      const res: PreflightResult = {
        ok: !bad,
        dpi: bad ? 150 : (p?.tech.dpi ?? 300),
        colorModel: 'CMYK',
        contour: needsContour ? true : null,
        pages: 1,
        sizeMb: Math.round(((b.sizeBytes ?? 1_800_000) / 1_000_000) * 10) / 10 || 1.8,
        dims: b.bleedSize ?? '—',
        warnings: bad ? [`Роздільність ${150} dpi — нижче ${p?.tech.dpi ?? 300} dpi`] : [],
      }
      return HttpResponse.json(res)
    }),
  ),
]

