import { http, HttpResponse } from 'msw'

import { linkKeys, templateError } from '@/features/garments/model/template'
import type { GarmentImport, GarmentInput, GarmentTemplate } from '@/features/garments/types'
import type { User } from '@/types'

import { PRODUCT_AUTHOR } from '../data/products'
import { db, saveDb } from '../db'
import { sourceIndex } from '../products'
import { API, error, handle } from './utils'

// «Лекала» of the constructor (docs/admin-design/specs/28-garments.md). Mock contract, ours until product-service has one.
const G = `${API}/garment-templates`

const denied = (user: User) => (user.role.role === 'admin' ? null : error(403, 'Конструктор виробів доступний лише адміністратору'))
const author = (user: User) => (user.lastname ? `${user.name.slice(0, 1)}. ${user.lastname}` : user.name) || PRODUCT_AUTHOR
const sameLink = (a: GarmentInput, b: GarmentInput, keys: string[]) => a.groupId === b.groupId && keys.every((k) => a.attributes[k] === b.attributes[k])

function check(t: GarmentInput, id?: string): Response | null {
  const group = sourceIndex().groups.get(t.groupId)
  const keys = group ? linkKeys(group) : []
  const wrong = templateError(t, keys)
  if (wrong) return error(422, wrong)
  if (!group) return error(422, 'Групу номенклатури не знайдено')
  const others = db.garmentTemplates.filter((x) => x.id !== id)
  if (others.some((x) => x.name.trim().toLowerCase() === t.name.trim().toLowerCase())) return error(409, 'Лекало з такою назвою вже є')
  // an item must find exactly one template
  const twin = others.find((x) => sameLink(x, t, keys))
  return twin ? error(409, `Для цієї моделі вже є «${twin.name}»`) : null
}
const input = ({ name, groupId, attributes, neck, fit, sizes, photos, points }: GarmentInput): GarmentInput => ({ name: name.trim(), groupId, attributes, neck, fit, sizes, ...(photos && Object.keys(photos).length ? { photos } : {}), ...(points && Object.keys(points).length ? { points } : {}) })
const stamp = (user: User) => ({ updatedAt: new Date().toISOString(), updatedBy: author(user) })

export const garmentHandlers = [
  /** everyone reads them: the design editor of a manager and of the site draws the shirt */
  http.get(G, handle(() => HttpResponse.json(db.garmentTemplates))),

  http.post(
    G,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const body = (await request.json()) as GarmentInput
      const bad = check(body)
      if (bad) return bad
      const t: GarmentTemplate = { id: `gt-${crypto.randomUUID().slice(0, 8)}`, ...input(body), ...stamp(user) }
      db.garmentTemplates.push(t)
      saveDb()
      return HttpResponse.json(t, { status: 201 })
    }),
  ),

  /** an import: everything is saved or nothing; `id` — an existing template */
  http.post(
    `${G}/import`,
    handle(async ({ request, user }) => {
      const no = denied(user)
      if (no) return no
      const { items } = (await request.json()) as GarmentImport
      const before = db.garmentTemplates
      const saved: GarmentTemplate[] = []
      // checked against the ones already written: two rows of a file cannot take one model
      db.garmentTemplates = [...before]
      for (const { id, template } of items) {
        const at = db.garmentTemplates.findIndex((x) => x.id === id)
        const bad = id && at < 0 ? error(404, `Лекало «${template.name}» не знайдено`) : check(template, id)
        if (bad) {
          db.garmentTemplates = before
          return bad
        }
        const t: GarmentTemplate = { id: id ?? `gt-${crypto.randomUUID().slice(0, 8)}`, ...input(template), ...stamp(user) }
        if (id) db.garmentTemplates[at] = t
        else db.garmentTemplates.push(t)
        saved.push(t)
      }
      saveDb()
      return HttpResponse.json(saved)
    }),
  ),

  http.put(
    `${G}/:id`,
    handle(async ({ params, request, user }) => {
      const no = denied(user)
      if (no) return no
      const at = db.garmentTemplates.findIndex((x) => x.id === params.id)
      if (at < 0) return error(404, 'Лекало не знайдено')
      const body = (await request.json()) as GarmentInput
      const bad = check(body, String(params.id))
      if (bad) return bad
      db.garmentTemplates[at] = { id: String(params.id), ...input(body), ...stamp(user) }
      saveDb()
      return HttpResponse.json(db.garmentTemplates[at])
    }),
  ),

  http.delete(
    `${G}/:id`,
    handle(({ params, user }) => {
      const no = denied(user)
      if (no) return no
      const at = db.garmentTemplates.findIndex((x) => x.id === params.id)
      if (at < 0) return error(404, 'Лекало не знайдено')
      db.garmentTemplates.splice(at, 1)
      saveDb()
      return new HttpResponse(null, { status: 204 })
    }),
  ),
]
