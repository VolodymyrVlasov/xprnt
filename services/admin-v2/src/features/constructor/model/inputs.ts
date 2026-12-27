/**
 * From a product + the values a manager picks (or the «Тестові значення») to one calculation:
 * the variables of the code, the price map of the system, the forbidden names. Plain TS — the mock
 * backend runs it for preview and validation, the editor uses the default values.
 */
import { calculate, realMethods, type CalcOutput, type Meta, type PriceGroup, type PriceMap, type Priceable, type Value } from '@/lib/calculation'
import { METHOD_NAMES } from '@/lib/calculation/methods'

import type { CalcValues, InsertValues, PartKey, PartParam, PartValues, Product, SheetValue, SourceItem, VariantsParam, WorkGroup, WorkValue } from '../types'
import { ALL_VARS, getParam, PARAM_LABEL, PARAM_VARS, SIZE_LABEL } from './params'
import {
  attributeValues,
  availableCoatings,
  availableOptions,
  coatingSides,
  defaultOption,
  enabledItems,
  pickOption,
  type ResolvedOption,
  type SourceIndex,
  unitOf,
  variantItems,
} from './sources'

const NO_ROLL = { sideMarginMm: 0, layoutMarginMm: 0, loadMm: 0, rollWasteMm: 0 }

// ---------------------------------------------------------------- default values

const pick = <T>(list: T[], ok: (x: T) => boolean): T | undefined => list.find(ok) ?? list[0]

/** options of the group the product asks for, with the allowed parameters in the group order */
export function askedOptions(ix: SourceIndex, g: WorkGroup) {
  return (ix.groups.get(g.groupId)?.options ?? []).flatMap((option) => {
    const cfg = g.options.find((o) => o.optionId === option.id && o.enabled)
    const params = cfg ? option.params.filter((p) => cfg.paramIds.includes(p.id)) : []
    return cfg && params.length ? [{ option, cfg, params }] : []
  })
}

/** a new row of «Постобробка»: the item with the default count and options; a taken place gives the next free one */
export function newWork(ix: SourceIndex, g: WorkGroup, itemId: number, others: WorkValue[] = []): WorkValue {
  return {
    groupId: g.groupId,
    itemId,
    count: g.askCount ? Math.max(1, g.defaultCount) : 1,
    options: askedOptions(ix, g).map(({ option, cfg, params }) => {
      const taken = option.scheme === 'point' ? others.filter((o) => o.groupId === g.groupId).flatMap((o) => o.options.filter((x) => x.optionId === option.id).map((x) => x.paramId)) : []
      const free = params.filter((p) => !taken.includes(p.id))
      return { optionId: option.id, paramId: (free.find((p) => p.id === cfg.defaultParamId) ?? free[0] ?? params[0]).id }
    }),
  }
}

const defaultWork = (groups: WorkGroup[], ix: SourceIndex): WorkValue[] =>
  groups.flatMap((g) => (g.defaultItemId != null && enabledItems(ix, [g]).some((i) => i.id === g.defaultItemId) ? [newWork(ix, g, g.defaultItemId)] : []))

export function defaultPart(pp: PartParam, ix: SourceIndex): PartValues {
  const items = enabledItems(ix, pp.material.groups)
  const mat = pick(items, (i) => i.id === pp.material.defaultItemId)
  const coat = pp.coating && mat ? availableCoatings(ix, mat, pp.coating).find((c) => c.id === pp.coating!.defaultItemId) : undefined
  return {
    enabled: !pp.optional,
    pages: pp.pages.default,
    materialId: mat?.id ?? null,
    printKey: defaultOption(ix, 'print', mat, pp.print)?.key ?? null,
    coatingFrontId: coat?.id ?? null,
    coatingBackId: coat?.id ?? null,
  }
}

function shirtDefaults(p: VariantsParam, ix: SourceIndex, qty: number) {
  const items = variantItems(ix, p)
  const choice: Record<string, string> = {}
  for (const a of p.attributes.filter((x) => x.placement === 'choice')) {
    const values = attributeValues(ix, p.groups, a.key).filter((v) => !a.disabledValues.includes(v))
    const v = a.default && values.includes(a.default) ? a.default : values[0]
    if (v) choice[a.key] = v
  }
  const fixed = (i: SourceItem) => Object.entries(choice).every(([k, v]) => i.attributes[k] === v)
  const axis = (placement: 'rows' | 'columns') => p.attributes.find((a) => a.placement === placement)
  const row = axis('rows')
  const col = axis('columns')
  const cell = items.find((i) => fixed(i) && (!row || i.attributes[row.key] === (row.default ?? i.attributes[row.key])) && (!col || i.attributes[col.key] === (col.default ?? i.attributes[col.key])))
  return { choice, cells: cell ? { [String(cell.id)]: qty } : {} }
}

export function defaultValues(p: Pick<Product, 'params' | 'templateKey'>, ix: SourceIndex): CalcValues {
  const v: CalcValues = {}
  const size = getParam(p, 'size')
  if (size) {
    const pr = size.defaultPreset != null ? size.presets[size.defaultPreset] : size.presets[0]
    const f = size.fields
    v.size = pr
      ? { preset: size.presets.indexOf(pr), width: pr.width, height: pr.height, diameter: pr.diameter, radius: pr.radius }
      : { preset: null, width: f.width.enabled ? f.width.min : 0, height: f.height.enabled ? f.height.min : 0, diameter: f.diameter.enabled ? f.diameter.min : 0, radius: f.radius.enabled ? f.radius.min : 0 }
  }
  const mat = getParam(p, 'material')
  const matItem = mat ? pick(enabledItems(ix, mat.groups), (i) => i.id === mat.defaultItemId) : undefined
  if (mat) v.materialId = matItem?.id ?? null
  const printItem = matItem ?? (getParam(p, 'shirt') ? variantItems(ix, getParam(p, 'shirt')!)[0] : undefined)
  const print = getParam(p, 'print')
  if (print) v.printKey = defaultOption(ix, 'print', printItem, print)?.key ?? null
  const cut = getParam(p, 'cut')
  if (cut) v.cutKey = defaultOption(ix, 'cut', matItem, cut)?.key ?? null
  const coat = getParam(p, 'coating')
  if (coat) {
    const c = availableCoatings(ix, matItem, coat).find((x) => x.id === coat.defaultItemId)
    v.coatingFrontId = c?.id ?? null
    v.coatingBackId = c?.id ?? null
  }
  const post = getParam(p, 'post')
  if (post) v.post = defaultWork(post.groups, ix)
  const custom = getParam(p, 'custom')
  if (custom) v.custom = defaultWork(custom.groups, ix)
  const qty = getParam(p, 'quantity')
  if (qty) v.quantity = qty.default
  const sets = getParam(p, 'sets')
  if (sets) v.sets = sets.default
  for (const k of ['cover', 'block'] as const) {
    const pp = getParam(p, k)
    if (pp) v.parts = { ...v.parts, [k]: defaultPart(pp, ix) }
  }
  const insert = getParam(p, 'insert')
  if (insert) v.inserts = insert.optional ? [] : [{ ...defaultPart(insert, ix), afterPage: 2 }]
  const binding = getParam(p, 'binding')
  if (binding) v.bindingId = pick(binding.items.filter((i) => i.enabled), (i) => i.itemId === binding.defaultItemId)?.itemId ?? null
  const shirt = getParam(p, 'shirt')
  if (shirt) v.shirt = shirtDefaults(shirt, ix, qty?.default ?? 1)
  const cup = getParam(p, 'cup')
  if (cup) {
    const items = enabledItems(ix, cup.groups)
    const item = pick(items, (i) => i.id === cup.defaultItemId)
    v.cup = { groupId: item?.groupId ?? cup.groups[0]?.groupId ?? null, itemId: item?.id ?? null }
  }
  const places = getParam(p, 'places')
  if (places) {
    const pr = places.defaultPreset != null ? places.presets[places.defaultPreset] : undefined
    v.places = places.items
      .filter((i) => i.enabled && places.defaultKeys.includes(i.key))
      .map((i) => ({ key: i.key, width: pr && pr.width <= i.maxWidth && pr.height <= i.maxHeight ? pr.width : i.maxWidth, height: pr && pr.width <= i.maxWidth && pr.height <= i.maxHeight ? pr.height : i.maxHeight }))
  }
  const stretch = getParam(p, 'stretch')
  if (stretch) {
    v.stretch = stretch.default
    v.frameId = pick(stretch.frames.filter((f) => f.enabled), (f) => f.itemId === stretch.defaultFrameId)?.itemId ?? null
  }
  const fixing = getParam(p, 'fixing')
  if (fixing) v.fixingId = fixing.items.some((i) => i.enabled && i.itemId === fixing.defaultItemId) ? fixing.defaultItemId : null
  return v
}

// ---------------------------------------------------------------- one calculation

export interface Built {
  inputs: Record<string, Value>
  prices: PriceMap
  forbidden: Record<string, string>
  reserved: string[]
  meta: WeakMap<object, Meta>
  divisor: number
  /** field → unit, for the inline values */
  units: Record<string, string>
}

/** identifiers in the code without comments and strings (a cheap scan for the disabled-field rule) */
function codeNames(code: string): Set<string> {
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, ' ')
  return new Set(stripped.match(/[A-Za-z_$][\w$]*/g) ?? [])
}

export function buildCalc(product: Pick<Product, 'params' | 'templateKey' | 'tech' | 'calculation'>, valuesIn: CalcValues, ix: SourceIndex): Built {
  const p = product
  const values: CalcValues = { ...defaultValues(p, ix), ...valuesIn }
  const meta = new WeakMap<object, Meta>()
  const inputs: Record<string, Value> = {}
  const prices: PriceMap = {}
  const units: Record<string, string> = {}
  const forbidden: Record<string, string> = {}
  const tech = p.tech

  const priceable = (label: string, unit: string, list: number[]): Priceable => ({ kind: 'item', label, unit, prices: list })

  /** a nomenclature item as the code sees it; roll material → the first roll by priority that fits the item */
  const itemObj = (item: SourceItem | undefined | null, fitW = 0, fitH = 0, own?: SheetValue | null): Value => {
    if (!item) return null
    const group = ix.groups.get(item.groupId)
    // an own sheet size replaces the size of the material: layout, sheets, clicks and the scheme follow it
    const sheet = item.carrier === 'sheet' ? own : null
    let width = sheet?.widthMm ?? item.sizes[0]?.w ?? 0
    let height = sheet?.heightMm ?? item.sizes[0]?.h ?? 0
    const m: Meta = { prices: item.prices }
    if (item.carrier === 'roll' && item.rollWidths.length) {
      const roll = item.roll ?? group?.roll ?? NO_ROLL
      const short = Math.min(fitW, fitH)
      const w = item.rollWidths.find((r) => r.width - 2 * roll.sideMarginMm >= short) ?? item.rollWidths[item.rollWidths.length - 1]
      width = w.width
      height = 0
      m.roll = { ...roll, lengthM: w.lengthM }
    }
    const o = { id: item.id, name: item.name, width, height, thickness: item.thickness ?? 0 }
    meta.set(o, m)
    return o
  }
  const itemPrice = (item: SourceItem, label = item.name): Priceable => ({ ...priceable(label, unitOf(ix, item), item.prices), key: String(item.id), op: `nom:${item.groupId}` })

  const optionObj = (o: ResolvedOption | null): Value => {
    if (!o) return null
    const obj = { id: o.key, name: o.name, sides: o.option.sides, isRoll: o.machine.carrier === 'roll', minUnits: o.option.minUnits, type: o.option.cutType ?? '' }
    meta.set(obj, { lengthUnits: o.machine.lengthUnits, prices: o.option.prices })
    return obj
  }
  const optionPrice = (o: ResolvedOption) => ({ ...priceable(`${o.name} · ${o.machine.shortName}`, o.machine.unit, o.option.prices), op: `eq:${o.machine.id}/${o.option.id}` })

  // ---- size
  const size = getParam(p, 'size')
  const sz = values.size ?? { preset: null, width: 0, height: 0, diameter: 0, radius: 0 }
  if (size) {
    const f = size.fields
    inputs.width = f.width.enabled ? sz.width : 0
    inputs.height = f.height.enabled ? sz.height : 0
    inputs.diameter = f.diameter.enabled ? sz.diameter : 0
    inputs.radius = f.radius.enabled ? sz.radius : 0
    // a disabled field used by the code is an error — unless the code also uses its enabled alternative
    // (width / height ↔ diameter: the templates handle both shapes); radius 0 means «no rounding»
    const names = codeNames(p.calculation.code)
    const uses = (k: string) => names.has(k)
    const rectOn = f.width.enabled && f.height.enabled && uses('width') && uses('height')
    const roundOn = f.diameter.enabled && uses('diameter')
    for (const k of ['width', 'height', 'diameter'] as const) {
      if (f[k].enabled) continue
      const covered = k === 'diameter' ? rectOn : roundOn
      if (!covered) forbidden[k] = `Поле «${SIZE_LABEL[k]}» (${k}) вимкнено в параметрі «Розмір»`
    }
  }
  const stretchP = getParam(p, 'stretch')
  const stretchOn = Boolean(stretchP && values.stretch)
  const fitW = (inputs.diameter as number) || ((inputs.width as number) ?? 0) + 2 * tech.bleedMm + (stretchOn ? 2 * stretchP!.wrapMm : 0)
  const fitH = (inputs.diameter as number) || ((inputs.height as number) ?? 0) + 2 * tech.bleedMm + (stretchOn ? 2 * stretchP!.wrapMm : 0)

  // ---- material, print, cut, coating
  const matP = getParam(p, 'material')
  const matItem = matP ? enabledItems(ix, matP.groups).find((i) => i.id === values.materialId) : undefined
  if (matP) {
    inputs.material = itemObj(matItem, fitW, fitH, values.sheet)
    prices.material = matItem ? itemPrice(matItem) : null
    if (matItem) units.material = unitOf(ix, matItem)
  }
  const shirtP = getParam(p, 'shirt')
  const printBase = matItem ?? (shirtP ? variantItems(ix, shirtP).find((i) => String(i.id) in (values.shirt?.cells ?? {})) ?? variantItems(ix, shirtP)[0] : undefined)
  const printP = getParam(p, 'print')
  let printOpt: ResolvedOption | null = null
  if (printP) {
    printOpt = pickOption(ix, 'print', printBase, printP, values.printKey, values.machineId)
    inputs.print = optionObj(printOpt)
    prices.print = printOpt ? optionPrice(printOpt) : null
    if (printOpt) units.print = printOpt.machine.unit
  }
  const cutP = getParam(p, 'cut')
  if (cutP) {
    const o = matItem ? (availableOptions(ix, 'cut', matItem, cutP).find((x) => x.key === values.cutKey) ?? null) : null
    inputs.cut = optionObj(o)
    prices.cut = o ? optionPrice(o) : null
    if (o) units.cut = o.machine.unit
  }
  const coatP = getParam(p, 'coating')
  if (coatP) {
    const list = availableCoatings(ix, matItem, coatP)
    const front = list.find((c) => c.id === values.coatingFrontId)
    const sides = coatingSides(ix, front)
    const back = !front || sides < 2 ? undefined : coatP.allowDifferentSides ? (list.find((c) => c.id === values.coatingBackId && c.groupId === front.groupId) ?? front) : front
    inputs.coatingFront = itemObj(front)
    inputs.coatingBack = back === front ? inputs.coatingFront : itemObj(back)
    prices.coatingFront = front ? itemPrice(front) : null
    prices.coatingBack = back ? itemPrice(back) : null
    if (front) units.coatingFront = units.coatingBack = unitOf(ix, front)
  }

  // ---- margin of the selected print machine (the largest of four)
  const mg = printOpt?.machine.margins
  inputs.margin = mg ? Math.max(mg.top, mg.bottom, mg.left, mg.right) : 0
  inputs.bleed = tech.bleedMm
  inputs.gap = tech.gapMm
  inputs.makeready = tech.makeready

  // ---- post, custom
  for (const kind of ['post', 'custom'] as const) {
    const wp = getParam(p, kind)
    if (!wp) continue
    const rows: Value[] = []
    const list: Priceable[] = []
    for (const sel of values[kind] ?? []) {
      const g = wp.groups.find((x) => x.groupId === sel.groupId)
      const item = g ? enabledItems(ix, [g]).find((i) => i.id === sel.itemId) : undefined
      if (!g || !item) continue
      const count = g.askCount ? Math.max(1, Math.min(g.maxCount || Infinity, Math.round(sel.count || 1))) : 1
      rows.push({ id: item.id, name: item.name, count, per: g.per })
      list.push(itemPrice(item, `${ix.groups.get(g.groupId)?.name ?? ''} · ${item.name}`))
      units[kind] ??= unitOf(ix, item)
    }
    inputs[kind] = rows
    prices[kind] = { kind: 'list', list }
  }

  // ---- quantity, sets
  const qtyP = getParam(p, 'quantity')
  const setsP = getParam(p, 'sets')
  const tableSum = Object.values(values.shirt?.cells ?? {}).reduce((a, x) => a + (x || 0), 0)
  if (qtyP) inputs.quantity = shirtP ? tableSum : (values.quantity ?? qtyP.default)
  if (setsP) inputs.sets = Math.max(1, values.sets ?? setsP.default)

  // ---- parts of a booklet
  const part = (path: string, pp: PartParam, pv: PartValues): { input: Value; price: PriceGroup } => {
    const item = enabledItems(ix, pp.material.groups).find((i) => i.id === pv.materialId)
    const opt = pickOption(ix, 'print', item, pp.print, pv.printKey, pv.machineId)
    const coats = pp.coating ? availableCoatings(ix, item, pp.coating) : []
    const front = coats.find((c) => c.id === pv.coatingFrontId)
    const back = !front || coatingSides(ix, front) < 2 ? undefined : pp.coating?.allowDifferentSides ? (coats.find((c) => c.id === pv.coatingBackId && c.groupId === front.groupId) ?? front) : front
    const frontObj = itemObj(front)
    if (item) units[`${path}.material`] = unitOf(ix, item)
    if (opt) units[`${path}.print`] = opt.machine.unit
    if (!printOpt && opt) inputs.margin = Math.max(inputs.margin as number, opt.machine.margins.top, opt.machine.margins.bottom, opt.machine.margins.left, opt.machine.margins.right)
    return {
      input: { pages: pv.pages, material: itemObj(item, 0, 0, pv.sheet), print: optionObj(opt), coatingFront: frontObj, coatingBack: back === front ? frontObj : itemObj(back) },
      price: {
        kind: 'group',
        fields: {
          material: item ? itemPrice(item) : null,
          print: opt ? optionPrice(opt) : null,
          coatingFront: front ? itemPrice(front) : null,
          coatingBack: back ? itemPrice(back) : null,
        },
      },
    }
  }
  for (const k of ['cover', 'block'] as const) {
    const pp = getParam(p, k)
    if (!pp) continue
    const pv = values.parts?.[k]
    if (!pv || (pp.optional && !pv.enabled)) {
      inputs[k] = null
      prices[k] = null
      continue
    }
    const x = part(k, pp, pv)
    inputs[k] = x.input
    prices[k] = x.price
  }
  const insertP = getParam(p, 'insert')
  if (insertP) {
    const list = (values.inserts ?? []).map((v: InsertValues, i) => ({ v, x: part(`inserts[${i}]`, insertP, v) }))
    inputs.inserts = list.map(({ v, x }) => ({ ...(x.input as Record<string, Value>), afterPage: v.afterPage }))
    prices.inserts = { kind: 'groups', list: list.map(({ x }) => x.price) }
  } else if (p.templateKey === 'booklet') inputs.inserts = []

  // ---- binding
  const bindP = getParam(p, 'binding')
  if (bindP) {
    const b = bindP.items.find((i) => i.enabled && i.itemId === values.bindingId)
    const item = b ? ix.items.get(b.itemId) : undefined
    inputs.binding = item && b ? { id: item.id, name: item.name, type: b.type } : null
    prices.binding = item ? itemPrice(item) : null
    if (item) units.binding = unitOf(ix, item)
  }

  // ---- shirts: rows of the size table (one shared tier)
  if (shirtP) {
    const items = variantItems(ix, shirtP)
    const rows: Value[] = []
    const list: Priceable[] = []
    for (const [id, q] of Object.entries(values.shirt?.cells ?? {})) {
      const item = items.find((i) => String(i.id) === id)
      if (!item || !(q > 0)) continue
      rows.push({ id: item.id, name: item.name, quantity: q })
      list.push(itemPrice(item))
    }
    inputs.shirts = rows
    prices.shirts = { kind: 'list', list, sharedTier: true }
    units.shirts = 'шт'
  }

  // ---- places, cup, stretch, fixing
  const placesP = getParam(p, 'places')
  if (placesP) inputs.places = (values.places ?? []).filter((pl) => placesP.items.some((i) => i.enabled && i.key === pl.key)).map((pl) => ({ key: pl.key, width: pl.width, height: pl.height }))
  const cupP = getParam(p, 'cup')
  if (cupP) {
    const item = enabledItems(ix, cupP.groups).find((i) => i.id === values.cup?.itemId)
    inputs.cup = item ? { id: item.id, name: item.name } : null
    prices.cup = item ? itemPrice(item) : null
    if (item) units.cup = unitOf(ix, item)
  }
  if (stretchP) {
    inputs.stretch = stretchOn
    inputs.wrap = stretchP.wrapMm
    const f = stretchP.frames.find((x) => x.enabled && x.itemId === values.frameId)
    const item = f ? ix.items.get(f.itemId) : undefined
    inputs.frame = itemObj(item)
    prices.frame = item ? itemPrice(item) : null
    if (item) units.frame = unitOf(ix, item)
  }
  const fixP = getParam(p, 'fixing')
  if (fixP) {
    const f = stretchP && !stretchOn ? undefined : fixP.items.find((x) => x.enabled && x.itemId === values.fixingId)
    const item = f ? ix.items.get(f.itemId) : undefined
    inputs.fixing = itemObj(item)
    prices.fixing = item ? itemPrice(item) : null
    if (item) units.fixing = unitOf(ix, item)
  }

  // ---- extra nomenclature
  for (const e of p.calculation.extras) {
    if (!e.name || e.name in inputs) continue
    const item = e.itemId != null ? ix.items.get(e.itemId) : undefined
    inputs[e.name] = itemObj(item, fitW, fitH)
    prices[e.name] = item ? itemPrice(item) : null
    if (item) units[e.name] = unitOf(ix, item)
  }

  // ---- parameters the product does not have
  const present = new Set(p.params.map((x) => x.type))
  for (const [type, vars] of Object.entries(PARAM_VARS)) {
    if (present.has(type as keyof typeof PARAM_VARS)) continue
    for (const v of vars) if (!(v in inputs)) forbidden[v] = `Параметр «${PARAM_LABEL[type as keyof typeof PARAM_LABEL]}» прибрано з виробу`
  }

  const divisor = p.templateKey === 'booklet' ? ((inputs.sets as number) ?? 1) : shirtP ? tableSum : ((inputs.quantity as number) ?? 1) * ((inputs.sets as number) ?? 1)
  return { inputs, prices, forbidden, reserved: [...ALL_VARS, ...METHOD_NAMES], meta, divisor, units }
}

type Calculable = Pick<Product, 'params' | 'templateKey' | 'tech' | 'calculation'>

export function runBuilt(product: Calculable, b: Built, code = product.calculation.code): CalcOutput & { units: Record<string, string> } {
  const out = calculate({
    code,
    inputs: b.inputs,
    methods: realMethods({ rotate: product.tech.rotate, meta: b.meta }),
    prices: b.prices,
    reserved: b.reserved,
    forbidden: b.forbidden,
    divisor: b.divisor,
  })
  // kiss-cut is handed over on whole sheets: the price of 1 pc is by the pieces the customer really gets
  const items = out.result?.items
  const perItem = typeof items === 'number' && items > b.divisor ? Math.round((out.total / items) * 100) / 100 : out.perItem
  return { ...out, perItem, units: b.units }
}

export const runProduct = (product: Calculable, values: CalcValues, ix: SourceIndex, code?: string) => runBuilt(product, buildCalc(product, values, ix), code)

/** unit prices of the priced rows — stored with a control example */
export function rowPrices(out: CalcOutput): Record<string, number> {
  return Object.fromEntries(out.rows.filter((r) => r.priced && r.price != null).map((r) => [r.field, r.price!]))
}

/** total with stored unit prices (a field without a stored price keeps the current one) */
export function totalWithPrices(out: CalcOutput, stored: Record<string, number>): number {
  const t = out.rows.reduce((a, r) => (r.priced && r.qty != null ? a + Math.round(r.qty * (stored[r.field] ?? r.price ?? 0) * 100) / 100 : a), 0)
  return Math.round(t * 100) / 100
}

/** a short label of test values: «A6 · 300 г/м² · 4+4 · 100 шт» */
export function valuesLabel(p: Pick<Product, 'params'>, v: CalcValues, ix: SourceIndex): string {
  const parts: string[] = []
  const size = getParam(p, 'size')
  if (size && v.size) {
    const pr = v.size.preset != null ? size.presets[v.size.preset] : undefined
    parts.push(pr?.name || (v.size.diameter ? `Ø ${v.size.diameter}` : `${v.size.width} × ${v.size.height}`))
  }
  if (v.materialId != null) parts.push(ix.items.get(v.materialId)?.name ?? '')
  if (v.sheet) parts.push(`аркуш ${v.sheet.widthMm} × ${v.sheet.heightMm}`)
  if (v.printKey) parts.push(v.printKey)
  if (v.shirt) {
    parts.push(...Object.values(v.shirt.choice))
    const cells = Object.entries(v.shirt.cells).filter(([, q]) => q > 0)
    parts.push(cells.map(([id, q]) => `${ix.items.get(Number(id))?.name.split(' ').pop() ?? id} ${q}`).join(', '))
  }
  if (v.cup?.itemId != null) parts.push(ix.items.get(v.cup.itemId)?.name ?? '')
  if (v.quantity != null && !v.shirt) parts.push(`${v.quantity} шт`)
  if (v.sets != null && v.sets > 1) parts.push(`× ${v.sets}`)
  return parts.filter(Boolean).join(' · ')
}

/** all items of the groups (the panels also show excluded ones) */

export type { PartKey }
