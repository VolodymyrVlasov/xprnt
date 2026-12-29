import { http, HttpResponse, type RequestHandler } from 'msw'

import { STATUS_LABEL } from '@/features/constructor/labels'
import { productChanges } from '@/features/constructor/model/history'
import { checkExample, validateProduct } from '@/features/constructor/model/validate'
import { defaultValues, runProduct } from '@/features/constructor/model/inputs'
import { getParam } from '@/features/constructor/model/params'
import { respond } from '@/features/constructor/model/plan'
import type { Audience, CalcValues, Preview, Product, ProductDetail, ProductRow, ProductStatus, TemplateKey, ValidationResult } from '@/features/constructor/types'
import type { User } from '@/types'

import { CATEGORIES } from '../data/catalog'
import { PRODUCT_AUTHOR, productTemplates } from '../data/products'
import { db, saveDb } from '../db'
import { workMinutes, workOf } from '../production'
import { createdText, logProduct, productHistory, productSources, sourceIndex } from '../products'
import { API, cursorPage, error, handle } from './utils'

// Конструктор виробів (docs/admin-design/specs/16-cnst.md). Mock contract — names invented here are listed in the PR.
// Products persist in localStorage (db.cnstProducts); uploaded photos live only as object URLs until reload.

const files = new Map<string, string>()
const now = () => new Date().toISOString()

const denied = (user: User) => (user.role.role === 'admin' ? null : error(403, 'Конструктор виробів доступний лише адміністратору'))
/** managers read the enabled products: the calculator of an order is built from them */
const readable = (user: User, p: Pick<Product, 'status'>) => user.role.role === 'admin' || p.status === 'enabled'
const list = (url: URL, k: string) => (url.searchParams.get(k) ?? '').split(',').filter(Boolean)
const author = (user: User) => (user.lastname ? `${user.name.slice(0, 1)}. ${user.lastname}` : user.name) || PRODUCT_AUTHOR

const fullName = (user: User) => `${user.name} ${user.lastname ?? ''}`.trim()
const categoryName = (id: string | null) => CATEGORIES.find((c) => c.id === id)?.name ?? ''
/** a product made now starts its own history */
const born = (p: Product, user: User, text: string) => {
  ;(db.cnstHistory ??= {})[p.id] = []
  logProduct(p, fullName(user), text)
}

function detail(p: Product): ProductDetail {
  return { ...p, imageUrl: p.imageId ? (files.get(p.imageId) ?? null) : null }
}

function row(p: Product): ProductRow {
  return {
    id: p.id,
    name: p.name,
    templateKey: p.templateKey ?? 'sheet',
    categoryId: p.categoryId,
    status: p.status,
    icon: p.icon,
    imageUrl: p.imageId ? (files.get(p.imageId) ?? null) : null,
    paramsCount: p.params.length,
    updatedAt: p.updatedAt,
    updatedBy: p.updatedBy,
  }
}

/** «від … ₴/шт»: the default values at the largest quantity of the multi-run */
function fromPrice(p: Product): number | null {
  const ix = sourceIndex()
  const values = defaultValues(p, ix)
  const top = (r: { multiRun: { presets: number[] }; default: number } | undefined) => (r ? Math.max(r.default, ...r.multiRun.presets) : undefined)
  return respond(p, { ...values, quantity: top(getParam(p, 'quantity')), sets: p.templateKey === 'booklet' ? top(getParam(p, 'sets')) : values.sets }, ix, 'site', () => 0).perItem
}

function filtered(url: URL, skip?: 'status') {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
  const templates = list(url, 'template')
  const categories = list(url, 'category')
  const statuses = list(url, 'status') as ProductStatus[]
  const calc = url.searchParams.get('calculator')
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')
  return db.cnstProducts.filter((p) => {
    if (q && !p.name.toLowerCase().includes(q)) return false
    if (templates.length && !templates.includes(p.templateKey ?? '')) return false
    if (categories.length && !categories.includes(p.categoryId ?? '')) return false
    if (skip !== 'status' && statuses.length && !statuses.includes(p.status)) return false
    if (calc === 'on' && p.status !== 'enabled') return false
    if (calc === 'off' && p.status === 'enabled') return false
    const d = p.updatedAt.slice(0, 10)
    if (from && d < from) return false
    if (to && d > to) return false
    return true
  })
}

const SORTS: Record<string, (a: Product, b: Product) => number> = {
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  name: (a, b) => a.name.localeCompare(b.name, 'uk'),
}

/** name is required and unique within the category */
function checkMain(p: Pick<Product, 'id' | 'name' | 'categoryId' | 'templateKey'>): Response | null {
  if (!p.name.trim()) return error(422, 'Вкажіть назву')
  if (!p.categoryId) return error(422, 'Виберіть категорію')
  if (!p.templateKey) return error(422, 'Виберіть шаблон')
  if (db.cnstProducts.some((x) => x.id !== p.id && x.categoryId === p.categoryId && x.name.trim().toLowerCase() === p.name.trim().toLowerCase())) return error(409, 'Виріб з такою назвою вже є в цій категорії')
  return null
}

const validate = (p: Product): ValidationResult => validateProduct(p, sourceIndex())

function nextId() {
  const n = db.cnstProducts.reduce((m, p) => Math.max(m, Number(p.id.replace(/\D/g, '')) || 0), 0) + 1
  return `pr-${String(n).padStart(3, '0')}`
}

/** `base`: with the products of the server the samples answer beside them (lib/env.ts) */
export const productHandlers = (base = API): RequestHandler[] => [
  http.get(
    `${base}/product-templates`,
    handle(({ user }) => denied(user) ?? HttpResponse.json(productTemplates())),
  ),
  http.get(
    `${base}/products`,
    handle(({ url, user }) => {
      const sort = SORTS[url.searchParams.get('sort') ?? 'updated'] ?? SORTS.updated
      return HttpResponse.json(cursorPage(url, filtered(url).filter((p) => readable(user, p)).sort(sort).map((p) => (url.searchParams.get('calculator') === 'on' ? { ...row(p), fromPrice: fromPrice(p) } : row(p)))))
    }),
  ),
  http.get(
    `${base}/products/facets`,
    handle(({ url, user }) => {
      const no = denied(user)
      if (no) return no
      const rows = filtered(url, 'status')
      const status = { draft: 0, enabled: 0, disabled: 0 } as Record<ProductStatus, number>
      for (const p of rows) status[p.status]++
      return HttpResponse.json({ status, total: db.cnstProducts.length })
    }),
  ),
  // the nomenclature + equipment snapshot the editor derives its lists from (invented: GET /products/sources)
  http.get(
    `${base}/products/sources`,
    handle(() => HttpResponse.json(productSources())),
  ),
  http.post(
    `${base}/products/files`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const form = await request.formData()
      const file = form.get('file')
      if (!(file instanceof File)) return error(422, 'Файл не передано')
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return error(422, 'Лише JPG, PNG або WebP')
      if (file.size > 5 * 1024 * 1024) return error(422, 'Файл більший за 5 МБ')
      const id = `img-${crypto.randomUUID()}`
      const url = URL.createObjectURL(file)
      files.set(id, url)
      return HttpResponse.json({ id, url }, { status: 201 })
    }),
  ),
  http.post(
    `${base}/products`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const b = (await request.json()) as Omit<Product, 'id' | 'updatedAt' | 'updatedBy'>
      const t = productTemplates().find((x) => x.key === b.templateKey)
      const p: Product = {
        id: nextId(),
        name: (b.name ?? '').trim(),
        categoryId: b.categoryId ?? null,
        templateKey: (b.templateKey ?? null) as TemplateKey | null,
        description: (b.description ?? '').slice(0, 1000),
        // a new product is always a draft: it is enabled after the first save
        status: 'draft',
        imageId: b.imageId ?? null,
        icon: b.icon ?? null,
        params: b.params ?? t?.params ?? [],
        calculation: b.calculation ?? t?.calculation ?? { code: '', isDefault: true, extras: [], examples: [] },
        tech: b.tech ?? t!.tech,
        view: b.view ?? t!.view,
        updatedAt: now(),
        updatedBy: author(user),
      }
      const bad = checkMain(p)
      if (bad) return bad
      db.cnstProducts.unshift(p)
      born(p, user, createdText(p))
      saveDb()
      return HttpResponse.json({ product: detail(p), validation: null }, { status: 201 })
    }),
  ),
  http.get(
    `${base}/products/:id`,
    handle(({ params, user }) => {
      const p = db.cnstProducts.find((x) => x.id === params.id && readable(user, x))
      return p ? HttpResponse.json(detail(p)) : error(404, 'Виріб не знайдено')
    }),
  ),
  http.get(
    `${base}/products/:id/history`,
    handle(({ params, user }) => {
      const no = denied(user)
      if (no) return no
      const p = db.cnstProducts.find((x) => x.id === params.id)
      return p ? HttpResponse.json([...productHistory(p)].reverse()) : error(404, 'Виріб не знайдено')
    }),
  ),
  // save everything; enabling goes through validation — with errors the changes are saved, the status stays
  http.put(
    `${base}/products/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const i = db.cnstProducts.findIndex((x) => x.id === params.id)
      if (i < 0) return error(404, 'Виріб не знайдено')
      const old = db.cnstProducts[i]
      const b = (await request.json()) as Product
      const next: Product = { ...b, id: old.id, templateKey: old.templateKey ?? b.templateKey, description: (b.description ?? '').slice(0, 1000), updatedAt: now(), updatedBy: author(user) }
      const bad = checkMain(next)
      if (bad) return bad
      let validation: ValidationResult | null = null
      if (next.status === 'enabled') {
        validation = validate(next)
        if (validation.errors.length) next.status = old.status === 'enabled' ? 'disabled' : old.status
      }
      const changes = productChanges(old, next, sourceIndex(), categoryName)
      const failed = b.status === 'enabled' && next.status !== 'enabled'
      if (changes.length) logProduct(old, fullName(user), failed ? 'Змінено виріб, калькулятор вимкнено через помилки' : 'Змінено виріб', changes)
      db.cnstProducts[i] = next
      saveDb()
      return HttpResponse.json({ product: detail(next), validation })
    }),
  ),
  http.post(
    `${base}/products/:id/duplicate`,
    handle(({ params, user }) => {
      const no = denied(user)
      if (no) return no
      const src = db.cnstProducts.find((x) => x.id === params.id)
      if (!src) return error(404, 'Виріб не знайдено')
      const taken = (n: string) => db.cnstProducts.some((x) => x.categoryId === src.categoryId && x.name === n)
      let name = `${src.name} (копія)`
      for (let k = 2; taken(name); k++) name = `${src.name} (копія ${k})`
      const p: Product = { ...structuredClone(src), id: nextId(), name, status: 'draft', updatedAt: now(), updatedBy: author(user) }
      db.cnstProducts.unshift(p)
      born(p, user, `Створено копією виробу «${src.name}»`)
      saveDb()
      return HttpResponse.json(detail(p), { status: 201 })
    }),
  ),
  // the journal switch «Калькулятор»: on = enabled (validated), off = disabled
  http.put(
    `${base}/products/:id/status`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const p = db.cnstProducts.find((x) => x.id === params.id)
      if (!p) return error(404, 'Виріб не знайдено')
      const { status } = (await request.json()) as { status: ProductStatus }
      if (status === 'enabled') {
        const v = validate(p)
        if (v.errors.length) return HttpResponse.json({ detail: `Виріб не можна ввімкнути — ${v.errors.length} ${v.errors.length === 1 ? 'помилка' : v.errors.length < 5 ? 'помилки' : 'помилок'}`, ...v }, { status: 422 })
      }
      if (p.status !== status) logProduct(p, fullName(user), 'Змінено виріб', [{ label: 'Стан', from: STATUS_LABEL[p.status], to: STATUS_LABEL[status] }])
      p.status = status
      p.updatedAt = now()
      p.updatedBy = author(user)
      saveDb()
      return HttpResponse.json(detail(p))
    }),
  ),
  // validation of the stored product, or of the draft sent in the body
  http.post(
    `${base}/products/:id/validate`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json().catch(() => null)) as { product?: Product } | null
      const p = body?.product ?? db.cnstProducts.find((x) => x.id === params.id)
      if (!p) return error(404, 'Виріб не знайдено')
      return HttpResponse.json(validate(p))
    }),
  ),
  // the calculator: price, layouts and wrong values. An admin may send the unsaved product of the constructor in the body.
  // audience=site — the answer of the public site: no rows of the price and no result fields
  http.post(
    `${base}/products/:id/calculate`,
    handle(
      async ({ params, request, user }) => {
        const body = (await request.json()) as { values: CalcValues; audience?: Audience; product?: Product }
        const no = body.product ? denied(user) : null
        if (no) return no
        const p = body.product ?? db.cnstProducts.find((x) => x.id === params.id && readable(user, x))
        if (!p) return error(404, 'Виріб не знайдено')
        const r = respond(p, body.values, sourceIndex(), 'admin', () => 0)
        const work = workOf(r.rows)
        r.minutes = r.total === null ? 0 : workMinutes(work)
        // the public site gets neither the parts of the price nor the operations
        return HttpResponse.json(body.audience === 'site' ? { ...r, rows: [], result: null } : { ...r, work })
      },
      { failable: false },
    ),
  ),
  // the code on the test values; works for /products/new — the draft product comes in the body
  http.post(
    `${base}/products/:id/calculation/preview`,
    handle(
      async ({ request, user }) => {
        const no = denied(user)
        if (no) return no
        const { product, values } = (await request.json()) as { product: Product; values: CalcValues }
        const ix = sourceIndex()
        const out = runProduct(product, values, ix)
        const preview: Preview = {
          result: out.error ? null : out.result,
          lines: out.lines,
          rows: out.rows,
          total: out.total,
          perItem: out.perItem,
          errors: out.error ? [out.error] : [],
          examples: out.error ? [] : product.calculation.examples.map((ex) => checkExample(product, ex, ix)),
          units: out.units,
        }
        return HttpResponse.json(preview)
      },
      { failable: false },
    ),
  ),
]
