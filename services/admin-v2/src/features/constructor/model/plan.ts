/**
 * What the calculator shows besides the price: the layout of every part on its sheet and the values that give no price.
 * Plain TS — the mock backend answers with it (POST /products/{id}/calculate), the screens only draw it.
 */
import { placeGrid, placeOnSheet } from '@/lib/calculation'

import { rollLayout } from '@/features/nomenclature/rollLayout'

import type { Audience, CalculateResponse, CalcValues, PartParam, PartValues, Product, RollPlan, SheetPlan, SheetValue, SourceItem, ValueIssue } from '../types'
import { type Built, buildCalc, defaultValues, runBuilt } from './inputs'
import { getParam, SIZE_LABEL } from './params'
import { bindingOf, pagesRule } from './change'
import { shirtsTotal } from './goods'
import { fitsLimit, limitText, placeName, printLimit } from './places'
import { enabledItems, pickOption, type ResolvedOption, type SourceIndex } from './sources'

type Calculable = Pick<Product, 'params' | 'templateKey' | 'tech' | 'calculation'>
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const n = (v: unknown) => (typeof v === 'number' ? v : 0)

/** die-cut: the backing contour runs this far outside the sticker (rule of 26.12.2026) */
export const BACKING_MM = 1

interface Piece {
  title: string | null
  material: unknown
  w: number
  h: number
  fold: boolean
  result: unknown
}

export function sheetPlans(p: Calculable, b: Built, result: Record<string, unknown> | null): SheetPlan[] {
  const inp = b.inputs as Obj
  const { bleedMm: bleed, gapMm: gap, rotate } = p.tech
  const diameter = n(inp.diameter)
  const radius = n(inp.radius)
  const width = diameter || n(inp.width)
  const height = diameter || n(inp.height)
  const cutType = p.templateKey === 'sticker' && isObj(inp.cut) ? inp.cut.type : ''
  const grid = cutType === 'kiss' && !diameter && !radius
  const r = result ?? {}

  const pieces: Piece[] = []
  if (p.templateKey === 'booklet') {
    // the same pieces as countPart() of the booklet code
    const type = isObj(inp.binding) ? inp.binding.type : ''
    const spread = type === 'staple'
    const coverW = type === 'spring' ? width : width * 2 + n(r.spine)
    if (isObj(inp.cover)) pieces.push({ title: 'Обкладинка', material: inp.cover.material, w: coverW, h: height, fold: spread, result: r.cover })
    const inner = spread ? width * 2 : width
    if (isObj(inp.block)) pieces.push({ title: 'Блок', material: inp.block.material, w: inner, h: height, fold: spread, result: r.block })
    const inserts = Array.isArray(inp.inserts) ? inp.inserts : []
    inserts.forEach((x, i) => pieces.push({ title: inserts.length > 1 ? `Вставка ${i + 1}` : 'Вставка', material: isObj(x) ? x.material : null, w: inner, h: height, fold: spread, result: Array.isArray(r.inserts) ? r.inserts[i] : null }))
  } else pieces.push({ title: null, material: inp.material, w: width, h: height, fold: false, result: r })

  return pieces.flatMap((x) => {
    const m = x.material
    // rolls have no sheet to draw
    if (!isObj(m) || !(n(m.width) > 0) || !(n(m.height) > 0) || !(x.w > 0) || !(x.h > 0)) return []
    const sheetW = n(m.width)
    const sheetH = n(m.height)
    const margin = n(inp.margin)
    const at = grid ? placeGrid(x.w, x.h, sheetW, sheetH, bleed, margin, rotate) : placeOnSheet(x.w + 2 * bleed, x.h + 2 * bleed, sheetW, sheetH, gap, margin, rotate)
    const out = grid ? 0 : 2 * bleed
    const turned = Math.abs(at.w - out - x.w) > 1e-6
    const res = isObj(x.result) ? x.result : {}
    return [
      {
        title: x.title,
        sheetW,
        sheetH,
        cols: at.cols,
        rows: at.rows,
        itemW: at.w - out,
        itemH: at.h - out,
        bleed,
        gap: grid ? 0 : gap,
        shape: diameter ? 'round' : radius ? 'rounded' : 'rect',
        radius,
        grid,
        backing: cutType === 'die' ? BACKING_MM : 0,
        fold: x.fold ? (turned ? 'h' : 'v') : null,
        perSheet: n(res.perSheet) || at.cols * at.rows,
        sheets: n(res.sheets),
      } satisfies SheetPlan,
    ]
  })
}

/** canvas: the pictures with their wrap in rows along the roll, as rollLength() counts them */
export function rollPlan(p: Calculable, b: Built, result: Record<string, unknown> | null): RollPlan | null {
  const inp = b.inputs as Obj
  const m = inp.material
  const roll = isObj(m) ? b.meta.get(m)?.roll : undefined
  const items = n(result?.items)
  if (p.templateKey !== 'canvas' || !isObj(m) || !roll || !items) return null
  const wrap = inp.stretch === true ? n(inp.wrap) : 0
  const w = n(inp.width) + 2 * wrap
  const h = n(inp.height) + 2 * wrap
  const rollW = n(m.width)
  const rows: RollPlan['rows'] = []
  if (p.tech.rotate) {
    const l = rollLayout({ width: rollW }, { ...roll, layoutMarginMm: 0, loadMm: 0 }, { w, h }, items)
    if (!l.fits) return null
    if (l.nB) rows.push({ count: l.nB, perRow: l.perRowB, w: Math.min(w, h), h: Math.max(w, h) })
    if (l.nA) rows.push({ count: l.nA, perRow: l.perRowA, w: Math.max(w, h), h: Math.min(w, h) })
  } else {
    const perRow = Math.floor((rollW - 2 * roll.sideMarginMm) / w)
    if (perRow > 0) rows.push({ count: Math.ceil(items / perRow), perRow, w, h })
  }
  return rows.length ? { rollW, wrap, rows, items, meters: n(result?.meters) } : null
}

/** own sheet: inside the limits of the machine (either way round) and of the option length */
function sheetIssue(sheet: SheetValue | null | undefined, option: ResolvedOption | null): string | null {
  if (!sheet) return null
  const { widthMm: w, heightMm: h } = sheet
  if (!(w > 0) || !(h > 0)) return 'Вкажіть розмір аркуша'
  const m = option?.machine
  if (!m) return null
  const inside = (a: number, b: number) => (m.minW == null || a >= m.minW) && (m.maxW == null || a <= m.maxW) && (m.minH == null || b >= m.minH) && (m.maxH == null || b <= m.maxH)
  if (!inside(w, h) && !inside(h, w)) return `${m.shortName}: аркуш від ${m.minW ?? 0} × ${m.minH ?? 0} до ${m.maxW ?? '∞'} × ${m.maxH ?? '∞'} мм`
  if (option.option.maxLengthMm != null && Math.max(w, h) > option.option.maxLengthMm) return `${option.name}: довжина аркуша до ${option.option.maxLengthMm} мм`
  return null
}

export function valueIssues(p: Calculable, v: CalcValues, ix: SourceIndex): ValueIssue[] {
  const out: ValueIssue[] = []
  const between = (field: ValueIssue['field'], label: string, x: number, min: number, max: number, unit: string) => {
    if (!(x >= min && x <= max)) out.push({ field, message: `${label}: від ${min} до ${max}${unit}` })
  }
  const size = getParam(p, 'size')
  const s = v.size
  if (size && s) {
    for (const k of ['width', 'height', 'diameter'] as const) if (size.fields[k].enabled) between(k, SIZE_LABEL[k], s[k], size.fields[k].min, size.fields[k].max, ' мм')
    if (size.fields.radius.enabled && size.fields.width.enabled) {
      const half = Math.min(s.width, s.height) / 2
      if (s.radius < 0 || s.radius > half) out.push({ field: 'radius', message: `Радіус: не більший за половину меншої сторони (${half} мм)` })
    }
  }
  const qty = getParam(p, 'quantity')
  if (qty && !getParam(p, 'shirt')) between('quantity', 'Кількість', v.quantity ?? 0, qty.min, qty.max, ' шт')
  if (qty && getParam(p, 'shirt')) between('quantity', 'Футболок', shirtsTotal(v), qty.min, qty.max, ' шт')
  const limit = printLimit(p, v, ix)
  for (const x of v.places ?? []) {
    if (!getParam(p, 'places')?.items.some((i) => i.enabled && i.key === x.key)) continue
    if (!(x.width > 0) || !(x.height > 0)) out.push({ field: 'places', message: `${placeName(x, v.places!)}: вкажіть розмір друку` })
    else if (limit && !fitsLimit(x.width, x.height, limit)) out.push({ field: 'places', message: `${placeName(x, v.places!)}: одне нанесення до ${limitText(limit)}` })
  }
  const sets = getParam(p, 'sets')
  if (sets) between('sets', p.templateKey === 'booklet' ? 'Тираж' : 'Комплекти', v.sets ?? 0, sets.min, sets.max, '')

  // ---- pages of the block
  const block = getParam(p, 'block')
  const pages = v.parts?.block?.pages
  const rule = pagesRule(p, bindingOf(p, v))
  if (block && pages !== undefined && rule && (pages < rule.min || pages > rule.max || pages % rule.multiple !== 0)) out.push({ field: 'pages', message: `Сторінок блоку: від ${rule.min} до ${rule.max}, кратно ${rule.multiple}` })

  // ---- own sheets
  const material = getParam(p, 'material')
  const print = getParam(p, 'print')
  const item = (list: SourceItem[], id: number | null | undefined) => list.find((i) => i.id === id)
  if (material && print) {
    const message = sheetIssue(v.sheet, pickOption(ix, 'print', item(enabledItems(ix, material.groups), v.materialId), print, v.printKey, v.machineId))
    if (message) out.push({ field: 'sheet', message })
  }
  const part = (path: string, pp: PartParam | undefined, pv: PartValues | undefined) => {
    if (!pp || !pv) return
    const message = sheetIssue(pv.sheet, pickOption(ix, 'print', item(enabledItems(ix, pp.material.groups), pv.materialId), pp.print, pv.printKey, pv.machineId))
    if (message) out.push({ field: 'sheet', part: path, message })
  }
  part('cover', getParam(p, 'cover'), v.parts?.cover)
  part('block', block, v.parts?.block)
  v.inserts?.forEach((x, i) => part(`inserts[${i}]`, getParam(p, 'insert'), x))

  // ---- a point further from the edge than the middle of the item
  const side = s ? (s.diameter || Math.min(s.width, s.height)) / 2 : 0
  for (const w of v.post ?? []) {
    const g = getParam(p, 'post')?.groups.find((x) => x.groupId === w.groupId)
    const edge = g?.options.find((o) => o.enabled && o.edgeMm != null && w.options.some((x) => x.optionId === o.optionId))?.edgeMm
    if (edge && side && edge > side) out.push({ field: 'layout', message: `${ix.groups.get(w.groupId)?.name ?? 'Постобробка'}: відступ ${edge} мм більший за половину виробу` })
  }
  return out
}

/** the answer of POST /products/{id}/calculate; the site gets no parts of the price */
export function respond(p: Calculable, valuesIn: CalcValues, ix: SourceIndex, audience: Audience, minutes: (result: Record<string, unknown>) => number): CalculateResponse {
  const values = { ...defaultValues(p, ix), ...valuesIn }
  const built = buildCalc(p, values, ix)
  const issues = valueIssues(p, values, ix)
  const out = runBuilt(p, built)
  const sheets = sheetPlans(p, built, out.result)
  if (!issues.length) {
    const bad = sheets.find((x) => x.cols * x.rows === 0)
    if (bad) issues.push({ field: 'layout', message: `${bad.title ?? 'Виріб'}: не вміщується на аркуш ${bad.sheetW} × ${bad.sheetH} мм` })
    else if (out.error) issues.push({ field: 'layout', message: out.error.message })
  }
  const ok = issues.length === 0 && out.result !== null
  const items = n(out.result?.items)
  const sets = p.templateKey === 'booklet' ? 1 : Math.max(1, values.sets ?? 1)
  return {
    total: ok ? out.total : null,
    perItem: ok ? out.perItem : null,
    quantity: ok ? (items ? items / sets : built.divisor / sets) : null,
    minutes: ok ? minutes(out.result!) : 0,
    issues,
    sheets,
    roll: ok ? rollPlan(p, built, out.result) : null,
    rows: ok && audience === 'admin' ? out.rows : [],
    result: ok && audience === 'admin' ? out.result : null,
  }
}
