import { parseISO } from 'date-fns'
import { http, HttpResponse } from 'msw'

import type { Equipment, EquipmentDetail, EquipmentEvent, EquipmentFolder, EquipmentPage, EquipmentRow, Currency } from '@/features/equipment/types'
import { TIERS } from '@/features/nomenclature/types'
import { now } from '@/lib/clock'
import { plural } from '@/lib/format'

import { oneBranch, scopeOf, visibleBranches } from '../branchScope'
import { FX } from '../data/nomenclature'
import { db } from '../db'
import { addEvent, byName, deleteFolder, equipmentState as st, folderAndDescendants, nomenclatureEquipment, withStatus, type StoredFile } from '../equipmentStore'
import { currentPlan, workshops } from '../production'
import { nomOptionUsage, nomRemoveOption } from './nomenclature'
import { notifyBreakdown } from './notifications'
import { logProduction, orderItemsOf } from './orderDoc'
import { API, cursorPage, error, handle } from './utils'

// Обладнання (docs/admin-design/specs/26-equipment.md). In memory: edits live until the page is reloaded.
// Mock contract — every invented name is listed in the PR («Known issues»).

const E = `${API}/equipment`
const nameOf = (u: { name: string; lastname: string | null }) => `${u.name} ${u.lastname ?? ''}`.trim()
const itemOf = (id: string) => st.items.find((i) => i.id === id)

// seeded training files have no bytes: a small text blob stands in for them
function fileUrl(id: string | null | undefined): string | null {
  if (!id) return null
  const f = st.files.get(id)
  if (f) return f.url
  const url = URL.createObjectURL(new Blob([`Демо-файл ${id} (мок-дані)`], { type: 'text/plain' }))
  st.files.set(id, { id, name: id, size: 0, type: 'text/plain', url })
  return url
}

function detail(i: Omit<Equipment, 'status'>): EquipmentDetail {
  return {
    ...withStatus(st, i),
    imageUrl: fileUrl(i.imageId),
    trainingMaterials: i.trainingMaterials.map((m) => (m.type === 'file' ? { ...m, url: fileUrl(m.fileId) ?? undefined } : m)),
  }
}

function row(i: Omit<Equipment, 'status'>): EquipmentRow {
  return {
    id: i.id,
    name: i.name,
    shortName: i.shortName,
    imageUrl: fileUrl(i.imageId),
    icon: i.icon,
    branchId: i.branchId,
    folderId: i.folderId,
    carrier: i.carrier,
    options: i.options.map((o) => o.name),
    status: withStatus(st, i).status,
  }
}

function folderCount(id: string, scope: string[]) {
  const ids = folderAndDescendants(st.folders, id)
  return st.items.filter((i) => scope.includes(i.branchId) && i.folderId && ids.has(i.folderId)).length
}

// ---------------------------------------------------------------- validation (the same rules as the card)
function validate(b: Partial<Equipment>): string | null {
  if (!b.name?.trim()) return 'Вкажіть назву'
  if (b.carrier !== 'sheet' && b.carrier !== 'roll') return 'Виберіть носій'
  if ((b.shortName ?? '').length > 10) return 'Коротка назва — до 10 символів'
  if ((b.description ?? '').length > 1000) return 'Опис — до 1000 символів'
  if (Boolean(b.amortCost) !== Boolean(b.amortUnits)) return 'Амортизація: заповніть і вартість, і ресурс'
  const lu = b.lengthUnits ?? []
  if (b.carrier === 'sheet' && lu.length) {
    const lens = lu.map((r) => r.maxLengthMm)
    if (new Set(lens).size !== lens.length) return 'Довжини не повинні повторюватися'
    if (lu.some((r) => !(r.units > 0) || !(r.maxLengthMm > 0))) return 'Одиниць має бути більше 0'
    const maxSide = Math.max(b.maxW ?? 0, b.maxH ?? 0)
    if (maxSide && Math.max(...lens) < maxSide) return 'Остання довжина має бути не меншою за макс. формат'
  }
  for (const o of b.options ?? []) {
    if (!o.name?.trim()) return 'Вкажіть назву опції'
    if (o.multipliers?.length !== TIERS.length || o.rounding?.length !== TIERS.length) return 'Опція має 11 порогів'
    if (o.multipliers.some((m) => !(m > 0)) || o.rounding.some((r) => !(r > 0))) return 'Множники й заокруглення мають бути більші за 0'
  }
  return null
}

function normalize(b: Partial<Equipment>, base?: Omit<Equipment, 'status'>): Omit<Equipment, 'status'> {
  const sheet = b.carrier === 'sheet'
  return {
    id: base?.id ?? `eq-${crypto.randomUUID().slice(0, 8)}`,
    name: b.name!.trim(),
    shortName: (b.shortName ?? '').trim().slice(0, 10),
    description: (b.description ?? '').slice(0, 1000),
    branchId: b.branchId || base!.branchId,
    folderId: base ? base.folderId : (b.folderId ?? null),
    imageId: b.imageId ?? null,
    icon: b.imageId ? null : (b.icon ?? 'printer'),
    carrier: b.carrier!,
    minW: sheet ? (b.minW ?? null) : null,
    minH: sheet ? (b.minH ?? null) : null,
    maxW: sheet ? (b.maxW ?? null) : null,
    maxH: sheet ? (b.maxH ?? null) : null,
    rollMinW: sheet ? null : (b.rollMinW ?? null),
    rollMaxW: sheet ? null : (b.rollMaxW ?? null),
    margins: b.margins ?? { top: 0, bottom: 0, left: 0, right: 0 },
    // length units and option max length belong to the sheet carrier only
    lengthUnits: sheet ? [...(b.lengthUnits ?? [])].sort((x, y) => x.maxLengthMm - y.maxLengthMm) : [],
    unit: (b.unit ?? '').trim(),
    amortCost: b.amortCost || null,
    amortCurrency: b.amortCurrency ?? 'EUR',
    amortUnits: b.amortUnits || null,
    options: (b.options ?? []).map((o) => ({ ...o, id: o.id || `opt-${crypto.randomUUID().slice(0, 8)}`, maxLengthMm: sheet ? (o.maxLengthMm ?? null) : null })),
    trainingMaterials: (b.trainingMaterials ?? []).map((m) => ({ id: m.id || crypto.randomUUID(), type: m.type, title: m.title, url: m.type === 'link' ? m.url : undefined, fileId: m.fileId, fileName: m.fileName, size: m.size })),
  }
}

// ---------------------------------------------------------------- list
function list(url: URL, scope: string[]) {
  const p = url.searchParams
  let items = st.items.filter((i) => scope.includes(i.branchId))
  const folderId = p.get('folderId')
  if (folderId) {
    const ids = folderAndDescendants(st.folders, folderId)
    items = items.filter((i) => i.folderId && ids.has(i.folderId))
  }
  const q = (p.get('q') ?? '').trim().toLowerCase()
  if (q.length >= 2) items = items.filter((i) => [i.name, i.shortName, ...i.options.map((o) => o.name)].some((x) => x.toLowerCase().includes(q)))
  const carriers = (p.get('carrier') ?? '').split(',').filter(Boolean)
  if (carriers.length) items = items.filter((i) => carriers.includes(i.carrier))
  // «Стан» of the filters sidebar narrows the base (tab counters follow it)
  const states = (p.get('states') ?? '').split(',').filter(Boolean)
  if (states.length) items = items.filter((i) => states.includes(withStatus(st, i).status))
  const base = items
  const status = p.get('status')
  if (status === 'working' || status === 'repair') items = items.filter((i) => withStatus(st, i).status === status)
  const [key, dir] = (p.get('sort') ?? 'name_asc').split('_')
  const sign = dir === 'desc' ? -1 : 1
  items.sort((a, b) => {
    const s = key === 'status' ? withStatus(st, a).status.localeCompare(withStatus(st, b).status) : 0
    return sign * (s || byName(a.name, b.name))
  })
  const counts = {
    all: base.length,
    working: base.filter((i) => withStatus(st, i).status === 'working').length,
    repair: base.filter((i) => withStatus(st, i).status === 'repair').length,
  }
  const res: EquipmentPage = { ...cursorPage(url, items.map(row)), counts }
  return res
}

export const equipmentHandlers = [
  // nomenclature's view of the same machines (options → modes)
  http.get(E, handle(() => HttpResponse.json(nomenclatureEquipment(st, (id) => db.branches.find((b) => b.id === id)?.name ?? '')))),

  http.get(`${E}/items`, handle((ctx) => HttpResponse.json(list(ctx.url, scopeOf(ctx))))),

  http.post(
    `${E}/items`,
    handle(async (ctx) => {
      const b = (await ctx.request.json()) as Partial<Equipment>
      b.branchId ||= oneBranch(ctx) ?? ''
      const err = validate(b) ?? (db.branches.some((x) => x.id === b.branchId) ? null : 'Виберіть філію')
      if (err) return error(422, err)
      const item = normalize(b)
      if (item.folderId && !st.folders.some((f) => f.id === item.folderId)) item.folderId = null
      st.items.push(item)
      return HttpResponse.json(detail(item), { status: 201 })
    }),
  ),

  http.get(
    `${E}/items/:id`,
    handle(({ params, user }) => {
      const i = itemOf(String(params.id))
      return i && visibleBranches(user).includes(i.branchId) ? HttpResponse.json(detail(i)) : error(404, 'Обладнання не знайдено')
    }),
  ),

  // status is read-only: whatever the body says, it is derived from events
  http.put(
    `${E}/items/:id`,
    handle(async ({ params, request, url, user }) => {
      const i = itemOf(String(params.id))
      if (!i) return error(404, 'Обладнання не знайдено')
      const b = (await request.json()) as Partial<Equipment>
      const err = validate(b)
      if (err) return error(422, err)
      const next = normalize(b, i)
      if (next.branchId !== i.branchId) {
        const to = db.branches.find((x) => x.id === next.branchId)
        if (!to) return error(422, 'Філію не знайдено')
        // unfinished work stays in the old branch without a machine: asked once, then `?move=1`
        const left = workshops().includes(i.branchId) ? currentPlan(i.branchId).tasks.filter((t) => t.machineId === i.id && parseISO(t.segments.at(-1)!.end) > now()).length : 0
        if (left && !url.searchParams.get('move')) return HttpResponse.json({ detail: `На машині ще ${left} ${plural(left, ['робота', 'роботи', 'робіт'])}`, left }, { status: 409 })
        st.events.push({ id: `ev-${crypto.randomUUID()}`, equipmentId: i.id, type: 'moved', comment: `${db.branches.find((x) => x.id === i.branchId)?.name ?? ''} → ${to.name}`, photos: [], at: now().toISOString(), author: nameOf(user) })
      }
      // a deleted option disappears from nomenclature bindings
      for (const o of i.options) if (!next.options.some((x) => x.id === o.id)) nomRemoveOption(i.id, o.id)
      Object.assign(i, next)
      return HttpResponse.json(detail(i))
    }),
  ),

  http.post(
    `${E}/items/:id/duplicate`,
    handle(async ({ params, request }) => {
      const src = itemOf(String(params.id))
      if (!src) return error(404, 'Обладнання не знайдено')
      const { branchId = src.branchId } = (await request.json().catch(() => ({}))) as { branchId?: string }
      if (!db.branches.some((x) => x.id === branchId)) return error(422, 'Філію не знайдено')
      const copy = { ...structuredClone(src), branchId, id: `eq-${crypto.randomUUID().slice(0, 8)}`, name: branchId === src.branchId ? `${src.name} (копія)` : src.name }
      st.items.push(copy)
      return HttpResponse.json(detail(copy), { status: 201 })
    }),
  ),

  http.put(
    `${E}/items/:id/folder`,
    handle(async ({ params, request }) => {
      const i = itemOf(String(params.id))
      if (!i) return error(404, 'Обладнання не знайдено')
      const { folderId } = (await request.json()) as { folderId: string | null }
      if (folderId && !st.folders.some((f) => f.id === folderId)) return error(422, 'Папку не знайдено')
      i.folderId = folderId
      return HttpResponse.json(row(i))
    }),
  ),

  // ---- folders
  http.get(`${E}/folders`, handle((ctx) => HttpResponse.json([...st.folders].sort((a, b) => a.order - b.order).map((f) => ({ ...f, count: folderCount(f.id, scopeOf(ctx)) })) satisfies EquipmentFolder[]))),

  http.post(
    `${E}/folders`,
    handle(async ({ request }) => {
      const b = (await request.json()) as { name: string; parentId: string | null }
      if (!b.name?.trim()) return error(422, 'Вкажіть назву')
      if (b.parentId && !st.folders.some((f) => f.id === b.parentId)) return error(422, 'Папку не знайдено')
      const f: EquipmentFolder = { id: `ef-${crypto.randomUUID().slice(0, 8)}`, parentId: b.parentId ?? null, name: b.name.trim(), order: st.folders.filter((x) => x.parentId === (b.parentId ?? null)).length }
      st.folders.push(f)
      return HttpResponse.json(f, { status: 201 })
    }),
  ),

  http.put(
    `${E}/folders/:id`,
    handle(async ({ params, request }) => {
      const f = st.folders.find((x) => x.id === params.id)
      if (!f) return error(404, 'Папку не знайдено')
      const b = (await request.json()) as { name?: string; parentId?: string | null }
      if (b.name !== undefined) {
        if (!b.name.trim()) return error(422, 'Вкажіть назву')
        f.name = b.name.trim()
      }
      if (b.parentId !== undefined) {
        if (b.parentId && folderAndDescendants(st.folders, f.id).has(b.parentId)) return error(422, 'Папку не можна перемістити в саму себе чи у вкладену')
        f.parentId = b.parentId
      }
      return HttpResponse.json(f)
    }),
  ),

  http.delete(
    `${E}/folders/:id`,
    handle(({ params }) => (deleteFolder(st, String(params.id)) ? new HttpResponse(null, { status: 204 }) : error(404, 'Папку не знайдено'))),
  ),

  // ---- events (status = type of the latest event)
  http.get(
    `${E}/items/:id/events`,
    handle(({ params }) => {
      if (!itemOf(String(params.id))) return error(404, 'Обладнання не знайдено')
      const evs = st.events.filter((e) => e.equipmentId === params.id).sort((a, b) => b.at.localeCompare(a.at))
      return HttpResponse.json(evs)
    }),
  ),

  http.post(
    `${E}/items/:id/events`,
    handle(async ({ params, request, user }) => {
      const b = (await request.json()) as {
        type: EquipmentEvent['type']
        comment: string
        photoIds?: string[]
        repairCost?: number | null
        currency?: Currency
        orderId?: string
        orderItemId?: string
      }
      if (b.type !== 'breakdown' && b.type !== 'restored') return error(422, 'Невідомий тип події')
      const machine = itemOf(String(params.id))
      const items = b.orderId ? orderItemsOf(b.orderId) : []
      const cost = b.type === 'restored' ? (b.repairCost ?? 0) : undefined
      const currency = b.type === 'restored' ? (b.currency ?? 'UAH') : undefined
      const res = addEvent(st, {
        equipmentId: String(params.id),
        type: b.type,
        comment: b.comment ?? '',
        photos: (b.photoIds ?? []).map((id) => st.files.get(id)).filter((f): f is StoredFile => Boolean(f)).map((f) => ({ id: f.id, name: f.name, url: f.url })),
        repairCost: cost,
        currency,
        repairCostUah: cost !== undefined && currency ? cost * (FX[currency] ?? 1) : undefined,
        orderId: b.orderId,
        orderItemId: b.orderItemId,
        orderItemName: items.find((x) => x.id === b.orderItemId)?.name,
        at: now().toISOString(),
        author: nameOf(user),
      })
      if (!res.ok) return error(res.status, res.detail)
      // from an order: the event is in the order history too; the order status does not change
      let orderNumber: string | undefined
      if (b.orderId && machine && b.type === 'breakdown') {
        const order = logProduction(b.orderId, user, `Поломка обладнання «${machine.name}»${res.event.orderItemName ? ` · ${res.event.orderItemName}` : ''}: ${b.comment.trim()}`)
        if (order) {
          orderNumber = order.number
          res.event.orderNumber = order.number
        }
      }
      // every breakdown notifies admins and managers, once
      if (b.type === 'breakdown' && machine) notifyBreakdown({ order: orderNumber, equipmentId: machine.id, machine: machine.name, comment: b.comment.trim(), actor: nameOf(user) })
      return HttpResponse.json({ id: res.event.id, status: res.status, event: res.event }, { status: 201 })
    }),
  ),

  // ---- where an option is used (warning before deleting it)
  http.get(
    `${E}/usage`,
    handle(({ url }) => {
      const equipmentId = url.searchParams.get('equipmentId') ?? ''
      const optionId = url.searchParams.get('optionId') ?? ''
      if (!equipmentId || !optionId) return error(422, 'Вкажіть equipmentId і optionId')
      return HttpResponse.json(nomOptionUsage(equipmentId, optionId))
    }),
  ),

  // ---- uploads: kept in memory as object URLs (pictures ≤ 5 МБ, photos ≤ 10 МБ, training files ≤ 200 МБ — checked in the UI)
  http.post(
    `${E}/files`,
    handle(async ({ request }) => {
      const form = await request.formData()
      const file = form.get('file')
      if (!(file instanceof File)) return error(422, 'Файл не передано')
      const id = `file-${crypto.randomUUID()}`
      const stored: StoredFile = { id, name: file.name, size: file.size, type: file.type, url: URL.createObjectURL(file) }
      st.files.set(id, stored)
      return HttpResponse.json(stored, { status: 201 })
    }),
  ),
]
