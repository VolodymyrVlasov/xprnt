import { http, HttpResponse } from 'msw'

import { costUah, tierPrices } from '@/features/nomenclature/pricing'
import type { BulkAssign, EquipmentBinding, Finishing, Group, GroupSave, Item, ItemRow, ItemsPage, Movement, NomNode, PriceVersion, Roll } from '@/features/nomenclature/types'

import { FX, MODE_USAGE, PRICE_HISTORY_STEPS, seedGroups, seedItems, seedMovements, seedRolls, seedTree, SUPPLIERS } from '../data/nomenclature'
import { equipmentState, nomenclatureEquipment, optionUsage, removeOptionEverywhere } from '../equipmentStore'
import { API, cursorPage, error, handle } from './utils'

// Номенклатура (docs/admin-design, specs/25-nomenclature.md). In-memory: edits live until the page is reloaded.
// Mock contract — names invented here are listed in the PR («API contract differences»).
// Dates use the real clock: the section's seed (boards of 16.12.2026) is later than the prototype's DEMO_NOW.
const now = () => new Date()

const N = `${API}/nomenclature`

interface State {
  nodes: NomNode[]
  groups: Group[]
  items: Item[]
  rolls: Record<number, Roll[]>
  movements: Record<number, Movement[]>
}

function seed(): State {
  const items = seedItems()
  const groups = seedGroups()
  // a coating binding without variants = all variants of that coating group
  const fill = (fin: Finishing | null) =>
    fin?.coatings.forEach((c) => {
      if (!c.variants.length) c.variants = items.filter((i) => i.groupId === c.groupId).map((i) => i.id)
    })
  groups.forEach((g) => fill(g.finishing))
  items.forEach((i) => fill(i.finishing))
  return { nodes: seedTree(), groups, items, rolls: seedRolls(), movements: seedMovements() }
}

const s: State = seed()

// ---------------------------------------------------------------- helpers
const groupOf = (id: string) => s.groups.find((g) => g.id === id)
const nodeOf = (id: string) => s.nodes.find((n) => n.id === id)
/** machines come from the «Обладнання» section (one source of truth) */
const eqOf = (id: string) => nomenclatureEquipment(equipmentState).find((e) => e.id === id)
/** bindings with at least one enabled mode (a machine with everything off is not usable) */
const usable = (bs: EquipmentBinding[]) => bs.filter((b) => b.modes.length > 0)
const finishingOf = (i: Item): Finishing => i.finishing ?? groupOf(i.groupId)?.finishing ?? { print: [], cut: [], coatings: [] }
const tiersOf = (i: Item) => i.tiers ?? groupOf(i.groupId)!.tiers
const round2 = (x: number) => Math.round(x * 100) / 100

function descendants(id: string): Set<string> {
  const out = new Set<string>()
  const walk = (p: string) =>
    s.nodes.filter((n) => n.parentId === p).forEach((n) => {
      out.add(n.id)
      walk(n.id)
    })
  walk(id)
  return out
}

function folderPath(folderId: string): string {
  const parts: string[] = []
  for (let n = nodeOf(folderId); n; n = n.parentId ? nodeOf(n.parentId) : undefined) parts.unshift(n.name)
  return parts.join(' / ')
}

function rollsOf(id: number): Roll[] {
  return s.rolls[id] ?? []
}

function withRest(i: Item): Item {
  if (i.carrier !== 'roll') return i
  const rolls = rollsOf(i.id).filter((r) => r.status !== 'closed')
  return { ...i, rollWidths: i.rollWidths.map((w) => ({ ...w, restMp: round2(rolls.filter((r) => r.width === w.width).reduce((a, r) => a + r.restMp, 0)) })) }
}

function stockOf(i: Item): number {
  if (i.carrier === 'roll') return round2(withRest(i).rollWidths.reduce((a, w) => a + w.restMp, 0))
  return i.sizes.reduce((a, x) => a + x.stock, 0)
}

function row(i: Item): ItemRow {
  const g = groupOf(i.groupId)!
  const cu = costUah(i.cost, FX)
  const fin = finishingOf(i)
  const sz = i.sizes[0]
  const rw = withRest(i).rollWidths
  return {
    id: i.id,
    article: i.article,
    name: i.name,
    shortName: i.shortName,
    groupId: i.groupId,
    groupName: g.name,
    supplierId: i.supplierId,
    supplierName: SUPPLIERS.find((x) => x.id === i.supplierId)?.name ?? null,
    carrier: i.carrier,
    cost: i.cost,
    costUah: cu,
    prices: tierPrices(cu, tiersOf(i)),
    individual: i.tiers !== null,
    equipment: usable([...fin.print, ...fin.cut]).map((b) => eqOf(b.equipmentId)?.short ?? b.equipmentId),
    printDefaults: Object.fromEntries(usable(fin.print).map((b) => [b.equipmentId, b.modes[0] ?? null])),
    stock: stockOf(i),
    stockByWidth: rw.map((w) => ({ width: w.width, restMp: w.restMp })),
    format: i.carrier === 'roll' ? rw.map((w) => `${w.width} мм`).join(', ') : sz && sz.w ? `${sz.w} × ${sz.h}` : '',
    underOrder: i.underOrder,
    scheduled: g.priceFrom > now().toISOString().slice(0, 10),
  }
}

function tree(): NomNode[] {
  return s.nodes
    .map((n) => (n.kind === 'group' ? { ...n, count: s.items.filter((i) => i.groupId === n.id).length } : n))
    .sort((a, b) => a.order - b.order)
}

/** put `id` at `order` among its siblings and renumber them */
function reorder(id: string, parentId: string | null, order: number | undefined) {
  const node = nodeOf(id)!
  const siblings = s.nodes.filter((n) => n.parentId === parentId && n.id !== id).sort((a, b) => a.order - b.order)
  const at = order === undefined ? siblings.length : Math.max(0, Math.min(siblings.length, order))
  siblings.splice(at, 0, node)
  siblings.forEach((n, i) => (n.order = i))
}

function priceHistory(i: Item): PriceVersion[] {
  const g = groupOf(i.groupId)!
  const versions = [...PRICE_HISTORY_STEPS.map((st) => ({ from: st.from, cost: { ...i.cost, value: +(i.cost.value * st.factor).toFixed(3) } })), { from: g.priceFrom, cost: i.cost }]
  return versions
    .map((v) => {
      const cu = costUah(v.cost, FX)
      return { from: v.from, cost: v.cost, costUah: cu, prices: tierPrices(cu, tiersOf(i)) }
    })
    .reverse()
}

function individualReason(i: Item, g: Group): string | null {
  if (!i.tiers) return null
  const multDiff = i.tiers.some((t, k) => t.mult !== g.tiers[k]?.mult)
  const roundDiff = i.tiers.findIndex((t, k) => t.round !== g.tiers[k]?.round)
  if (!multDiff && roundDiff >= 0) return `заокруглення ${[1, 5, 10, 20, 40, 50, 100, 200, 400, 500, 1000][roundDiff]}+ — ${i.tiers[roundDiff].round} ₴`
  return 'індивідуальні множники'
}

function groupDetail(g: Group) {
  const items = s.items.filter((i) => i.groupId === g.id)
  return {
    ...g,
    folderPath: folderPath(g.folderId),
    items: items.map((i) => ({ id: i.id, name: i.name, costUah: costUah(i.cost, FX), individual: individualReason(i, g) })),
  }
}

function newGroup(id: string, name: string, folderId: string): Group {
  return {
    id,
    name,
    folderId,
    description: '',
    unit: 'sheet',
    tiers: [4.1, 3.1, 2.1, 1.8, 1.8, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3].map((mult, k) => ({ mult, round: k === 0 ? 5 : 1 })),
    priceFrom: now().toISOString().slice(0, 10),
    finishing: { print: [], cut: [], coatings: [] },
    roll: null,
    dryHours: 0,
  }
}

// ---------------------------------------------------------------- filters
function filterItems(url: URL): { list: Item[]; base: Item[] } {
  const p = url.searchParams
  /** comma-separated list params */
  const many = (k: string) => (p.get(k) ?? '').split(',').filter(Boolean)
  const groupId = p.get('groupId')
  const folderId = p.get('folderId')
  let list = s.items
  if (groupId) list = list.filter((i) => i.groupId === groupId)
  else if (folderId) {
    const sub = descendants(folderId)
    list = list.filter((i) => sub.has(i.groupId))
  }
  const q = (p.get('q') ?? '').trim().toLowerCase()
  if (q.length >= 2) list = list.filter((i) => [i.name, i.shortName, i.article, String(i.id)].some((x) => x.toLowerCase().includes(q)))
  const eq = many('equipment')
  if (eq.length) {
    list = list.filter((i) => {
      const f = finishingOf(i)
      const ids = usable([...f.print, ...f.cut]).map((b) => b.equipmentId)
      return eq.some((e) => (e === 'none' ? ids.length === 0 : ids.includes(e)))
    })
  }
  const sup = many('supplier')
  if (sup.length) list = list.filter((i) => i.supplierId && sup.includes(i.supplierId))
  const carrier = many('carrier')
  if (carrier.length) list = list.filter((i) => carrier.includes(i.carrier))
  const stock = p.get('stock')
  if (stock === 'some') list = list.filter((i) => stockOf(i) > 0)
  else if (stock === 'zero') list = list.filter((i) => stockOf(i) === 0)
  const below = Number(p.get('stockBelow'))
  if (below > 0) list = list.filter((i) => stockOf(i) < below)
  if (p.get('indiv') === 'true') list = list.filter((i) => i.tiers !== null)
  const mb = Number(p.get('marginBelow'))
  if (mb > 0)
    list = list.filter((i) => {
      const r = row(i)
      return r.prices[0] > 0 && ((r.prices[0] - r.costUah) / r.prices[0]) * 100 < mb
    })
  if (p.get('scheduled') === 'true') list = list.filter((i) => row(i).scheduled)

  const base = list
  const tab = p.get('tab') ?? 'all'
  if (tab === 'in_stock') list = list.filter((i) => stockOf(i) > 0)
  else if (tab === 'none') list = list.filter((i) => stockOf(i) === 0 && !i.underOrder)
  else if (tab === 'under_order') list = list.filter((i) => i.underOrder)
  return { list, base }
}

// ---------------------------------------------------------------- bulk assign
function applyBindings(cur: EquipmentBinding[], action: string, next: EquipmentBinding[]): EquipmentBinding[] {
  if (action === 'replace') return structuredClone(next)
  if (action === 'remove') return cur.filter((b) => !next.some((n) => n.equipmentId === b.equipmentId))
  if (action === 'add') {
    const out = structuredClone(cur)
    for (const n of next) {
      const b = out.find((x) => x.equipmentId === n.equipmentId)
      if (b) b.modes = [...new Set([...b.modes, ...n.modes])]
      else out.push(structuredClone(n))
    }
    return out
  }
  return cur
}

function bulkAssign(body: BulkAssign): number {
  let changed = 0
  for (const id of body.itemIds) {
    const i = s.items.find((x) => x.id === id)
    if (!i) continue
    const before = JSON.stringify(finishingOf(i))
    const fin = structuredClone(finishingOf(i))
    if (body.print.action !== 'keep') {
      const binds = body.print.equipmentIds.map((e) => ({ equipmentId: e, modes: fin.print.find((b) => b.equipmentId === e)?.modes ?? eqOf(e)?.modes.slice(0, 1).map((m) => m.id) ?? [] }))
      fin.print = applyBindings(fin.print, body.print.action, binds)
    }
    if (body.modes.action !== 'keep' && body.modes.equipmentId) {
      const b = fin.print.find((x) => x.equipmentId === body.modes.equipmentId)
      if (b) {
        const sel = body.modes.modes
        if (body.modes.action === 'replace') b.modes = [...sel]
        else if (body.modes.action === 'add') b.modes = [...new Set([...b.modes, ...sel])]
        else if (body.modes.action === 'remove') b.modes = b.modes.filter((m) => !sel.includes(m))
        const d = body.modes.defaultMode
        if (d && b.modes.includes(d)) b.modes = [d, ...b.modes.filter((m) => m !== d)]
      }
    }
    if (body.cut.action !== 'keep') fin.cut = applyBindings(fin.cut, body.cut.action, body.cut.bindings)
    if (body.coatings.action !== 'keep') {
      const binds = body.coatings.groupIds.map((g) => ({ groupId: g, variants: s.items.filter((x) => x.groupId === g).map((x) => x.id) }))
      if (body.coatings.action === 'replace') fin.coatings = binds
      else if (body.coatings.action === 'remove') fin.coatings = fin.coatings.filter((c) => !body.coatings.groupIds.includes(c.groupId))
      else fin.coatings = [...fin.coatings, ...binds.filter((b) => !fin.coatings.some((c) => c.groupId === b.groupId))]
    }
    let touched = false
    if (JSON.stringify(fin) !== before) {
      i.finishing = fin
      touched = true
    }
    if (body.dry?.action === 'replace' && i.dryHours !== body.dry.hours) {
      i.dryHours = Math.max(0, body.dry.hours)
      touched = true
    }
    if (touched) changed++
  }
  return changed
}

// ---------------------------------------------------------------- equipment option usage (used by the equipment mocks)

export const nomOptionUsage = (equipmentId: string, optionId: string) => optionUsage(s.groups, s.items, MODE_USAGE, equipmentId, optionId)
export const nomRemoveOption = (equipmentId: string, optionId: string) => removeOptionEverywhere(s.groups, s.items, MODE_USAGE, equipmentId, optionId)

// ---------------------------------------------------------------- handlers
export const nomenclatureHandlers = [
  http.get(`${API}/settings/fx`, handle(() => HttpResponse.json(FX))),
  http.get(`${API}/suppliers`, handle(() => HttpResponse.json(SUPPLIERS))),
  http.get(`${N}/mode-usage`, handle(() => HttpResponse.json(MODE_USAGE))),

  http.get(`${N}/tree`, handle(() => HttpResponse.json(tree()))),

  http.post(
    `${N}/nodes`,
    handle(async ({ request }) => {
      const b = (await request.json()) as { kind: NomNode['kind']; name: string; parentId: string | null }
      const name = b.name?.trim()
      if (!name) return error(422, 'Вкажіть назву')
      const parent = b.parentId ? nodeOf(b.parentId) : null
      if (b.parentId && parent?.kind !== 'folder') return error(422, 'Батьківським може бути лише папка')
      if (b.kind === 'group' && !parent) return error(422, 'Група може бути лише в папці')
      const id = `${b.kind === 'group' ? 'g' : 'f'}-${Date.now().toString(36)}`
      const node: NomNode = { id, parentId: b.parentId, kind: b.kind, name, description: '', order: 0 }
      s.nodes.push(node)
      reorder(id, b.parentId, undefined)
      if (b.kind === 'group') s.groups.push(newGroup(id, name, b.parentId!))
      return HttpResponse.json(node, { status: 201 })
    }),
  ),

  // rename · move · reorder · folder description
  http.patch(
    `${N}/nodes/:id`,
    handle(async ({ params, request }) => {
      const node = nodeOf(String(params.id))
      if (!node) return error(404, 'Вузол не знайдено')
      const b = (await request.json()) as { name?: string; parentId?: string | null; order?: number; description?: string }
      if (b.name !== undefined) {
        const name = b.name.trim()
        if (!name) return error(422, 'Вкажіть назву')
        node.name = name
        const g = groupOf(node.id)
        if (g) g.name = name
      }
      if (b.description !== undefined) node.description = b.description.slice(0, 500)
      if (b.parentId !== undefined || b.order !== undefined) {
        const parentId = b.parentId === undefined ? node.parentId : b.parentId
        if (parentId !== null) {
          const parent = nodeOf(parentId)
          if (!parent || parent.kind !== 'folder') return error(422, 'Перемістити можна лише в папку')
        }
        if (node.kind === 'group' && parentId === null) return error(422, 'Група може бути лише в папці')
        if (node.kind === 'folder' && parentId && (parentId === node.id || descendants(node.id).has(parentId))) return error(422, 'Папку не можна перемістити в саму себе чи у вкладену')
        node.parentId = parentId
        reorder(node.id, parentId, b.order)
        const g = groupOf(node.id)
        if (g && parentId) g.folderId = parentId
      }
      return HttpResponse.json(node)
    }),
  ),

  http.get(
    `${N}/groups/:id`,
    handle(({ params }) => {
      const g = groupOf(String(params.id))
      return g ? HttpResponse.json(groupDetail(g)) : error(404, 'Групу не знайдено')
    }),
  ),

  http.put(
    `${N}/groups/:id`,
    handle(async ({ params, request }) => {
      const g = groupOf(String(params.id))
      if (!g) return error(404, 'Групу не знайдено')
      const b = (await request.json()) as GroupSave
      if (!b.name?.trim()) return error(422, 'Вкажіть назву групи')
      if (b.tiers?.length !== 11 || b.tiers.some((t) => !(t.mult > 0) || !(t.round > 0))) return error(422, 'Множники й заокруглення мають бути більші за 0')
      const node = nodeOf(g.id)!
      if (b.folderId !== g.folderId) {
        node.parentId = b.folderId
        reorder(node.id, b.folderId, undefined)
      }
      Object.assign(g, {
        name: b.name.trim(),
        folderId: b.folderId,
        description: (b.description ?? '').slice(0, 500),
        unit: b.unit,
        tiers: b.tiers,
        priceFrom: b.priceFrom,
        finishing: b.finishing,
        roll: b.unit === 'm2' ? (b.roll ?? null) : null,
        dryHours: Math.max(0, Number(b.dryHours) || 0),
      })
      node.name = g.name
      node.description = g.description
      for (const i of s.items.filter((x) => x.groupId === g.id)) {
        if (b.applyToItems) i.finishing = null
        if (!b.keepIndividual) i.tiers = null
      }
      return HttpResponse.json(groupDetail(g))
    }),
  ),

  http.get(
    `${N}/items`,
    handle(({ url }) => {
      const { list, base } = filterItems(url)
      const counts = {
        all: base.length,
        in_stock: base.filter((i) => stockOf(i) > 0).length,
        none: base.filter((i) => stockOf(i) === 0 && !i.underOrder).length,
        under_order: base.filter((i) => i.underOrder).length,
      }
      const page = cursorPage(url, list.map(row))
      const res: ItemsPage = { ...page, counts }
      return HttpResponse.json(res)
    }),
  ),

  http.post(
    `${N}/items/bulk-assign`,
    handle(async ({ request }) => {
      const b = (await request.json()) as BulkAssign
      return HttpResponse.json({ changed: bulkAssign(b) })
    }),
  ),

  http.post(
    `${N}/items`,
    handle(async ({ request }) => {
      const b = (await request.json()) as Item
      if (!b.name?.trim()) return error(422, 'Вкажіть назву')
      if (!groupOf(b.groupId)) return error(422, 'Виберіть групу')
      const id = Math.max(...s.items.map((i) => i.id)) + 1
      const created: Item = { ...structuredClone(b), id }
      if (created.carrier === 'roll') {
        // opening stock of a new item → one «new» roll per width
        s.rolls[id] = created.rollWidths
          .filter((w) => w.restMp > 0)
          .map((w, k) => ({ id: `r-${id}-${k}`, no: `R-${String(500 + k + (id % 100)).padStart(4, '0')}`, width: w.width, lengthM: w.lengthM, restMp: w.restMp, openedAt: null, status: 'new' }))
      }
      s.items.push(created)
      return HttpResponse.json(withRest(created), { status: 201 })
    }),
  ),

  http.post(
    `${N}/items/:id/duplicate`,
    handle(({ params }) => {
      const src = s.items.find((i) => i.id === Number(params.id))
      if (!src) return error(404, 'Позицію не знайдено')
      const id = Math.max(...s.items.map((i) => i.id)) + 1
      const copy: Item = { ...structuredClone(src), id, name: `${src.name} (копія)`, sizes: src.sizes.map((x) => ({ ...x, stock: 0 })) }
      s.items.push(copy)
      return HttpResponse.json(copy, { status: 201 })
    }),
  ),

  http.get(
    `${N}/items/:id`,
    handle(({ params }) => {
      const i = s.items.find((x) => x.id === Number(params.id))
      return i ? HttpResponse.json({ ...withRest(i), priceHistory: priceHistory(i) }) : error(404, 'Позицію не знайдено')
    }),
  ),

  http.put(
    `${N}/items/:id`,
    handle(async ({ params, request }) => {
      const i = s.items.find((x) => x.id === Number(params.id))
      if (!i) return error(404, 'Позицію не знайдено')
      const b = (await request.json()) as Item
      if (!b.name?.trim()) return error(422, 'Вкажіть назву')
      if (!groupOf(b.groupId)) return error(422, 'Виберіть групу')
      // id is read-only; stock of existing sizes changes only through documents
      Object.assign(i, {
        ...b,
        id: i.id,
        sizes: b.sizes.map((x) => ({ ...x, stock: i.sizes.find((o) => o.id === x.id)?.stock ?? 0 })),
      })
      return HttpResponse.json({ ...withRest(i), priceHistory: priceHistory(i) })
    }),
  ),

  http.get(`${N}/items/:id/rolls`, handle(({ params }) => HttpResponse.json(rollsOf(Number(params.id))))),
  http.get(`${N}/items/:id/movements`, handle(({ params }) => HttpResponse.json(s.movements[Number(params.id)] ?? []))),

  http.post(
    `${N}/rolls/:id/close`,
    handle(async ({ params, request, user }) => {
      const b = (await request.json()) as { actualCoreMm: number }
      if (!(b.actualCoreMm >= 0)) return error(422, 'Вкажіть фактичний залишок на гільзі')
      for (const [itemId, rolls] of Object.entries(s.rolls)) {
        const r = rolls.find((x) => x.id === params.id)
        if (!r) continue
        if (r.status !== 'open') return error(409, 'Закрити можна лише відкритий рулон')
        const written = r.restMp
        r.restMp = 0
        r.status = 'closed'
        const at = now()
        const mv: Movement = {
          id: `m-${Date.now()}`,
          at: at.toISOString(),
          kind: 'close',
          doc: 'Закриття рулону',
          orderNo: null,
          note: `відхід рулону · на гільзі ${b.actualCoreMm} мм`,
          rollNo: r.no,
          deltaMp: -written,
          rollRestMp: 0,
          who: `${user.name} ${user.lastname ?? ''}`.trim(),
        }
        const key = Number(itemId)
        s.movements[key] = [mv, ...(s.movements[key] ?? [])]
        return HttpResponse.json(r)
      }
      return error(404, 'Рулон не знайдено')
    }),
  ),
]
