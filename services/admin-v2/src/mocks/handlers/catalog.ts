import { http, HttpResponse } from 'msw'

import { defaultConfig, paramOf } from '@/lib/catalog'
import type { CalcRequest, CatalogProduct, PreflightResult, ProductListItem } from '@/types/catalog'
import type { User as AppUser } from '@/types'

import { calculate, CalcError } from '../calc/pricing'
import { CATEGORIES, NOMENCLATURE } from '../data/catalog'
import { db } from '../db'
import { API, error, handle } from './utils'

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

function findProduct(id: string) {
  return db.catalog.find((p) => p.id === id)
}

export const catalogHandlers = [
  // ---- reference data (the order calculator; the constructor has its own /products) ----
  http.get(`${API}/catalog/categories`, handle(() => HttpResponse.json(CATEGORIES))),
  http.get(`${API}/catalog/nomenclature`, handle(() => HttpResponse.json(NOMENCLATURE))),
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

