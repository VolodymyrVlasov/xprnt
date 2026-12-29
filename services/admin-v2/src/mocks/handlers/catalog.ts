import { http, HttpResponse } from 'msw'

import type { PreflightResult } from '@/features/calculator/types'
import { getParam } from '@/features/constructor/model/params'

import { CATEGORIES } from '../data/catalog'
import { db } from '../db'
import { API, handle } from './utils'

/** product categories and the fast check of a layout; products and prices are in handlers/products.ts */
export const catalogHandlers = [
  http.get(
    `${API}/catalog/categories`,
    handle(() => HttpResponse.json(CATEGORIES)),
  ),
  // Fake preflight: deterministic by file name (mostly OK; «low», «150» or 1 in 6 names → low DPI)
  http.post(
    `${API}/products/:id/preflight`,
    handle(async ({ params, request }) => {
      const b = (await request.json()) as { fileName: string; sizeBytes?: number; bleedSize?: string; cut?: boolean }
      const p = db.cnstProducts.find((x) => x.id === params.id)
      // a product of the server is not among the samples
      let h = 0
      for (const ch of b.fileName) h = (h * 31 + ch.charCodeAt(0)) | 0
      const bad = /low|150/i.test(b.fileName) || Math.abs(h) % 6 === 0
      const dpi = p?.tech.minDpi ?? 300
      const found = Math.round(dpi / 2)
      const res: PreflightResult = {
        ok: !bad,
        dpi: bad ? found : dpi,
        colorModel: 'CMYK',
        contour: b.cut && p?.templateKey === 'sticker' && getParam(p, 'cut') ? true : null,
        pages: 1,
        sizeMb: Math.round(((b.sizeBytes ?? 1_800_000) / 1_000_000) * 10) / 10 || 1.8,
        dims: b.bleedSize ?? '—',
        warnings: bad ? [`Роздільність ${found} dpi — нижче ${dpi} dpi`] : [],
      }
      return HttpResponse.json(res)
    }),
  ),
]
