/** Geometry of the «Розкладка» scheme — the same count as itemsPerSheet() of the calculation. */
import { itemsOnSheet } from '@/lib/calculation'
import { formatInt, plural } from '@/lib/format'

import { buildCalc, defaultValues } from '../model/inputs'
import type { SourceIndex } from '../model/sources'
import type { Product } from '../types'

export interface SheetLayout {
  kind: 'sheet'
  sheetW: number
  sheetH: number
  margin: number
  /** item with bleed, as placed */
  w: number
  h: number
  cols: number
  rows: number
  gap: number
  round: boolean
  count: number
  /** a stapled booklet is laid out in spreads of 4 pages */
  spread: boolean
  /** share of the sheet covered by items (without bleed), 0–1 */
  used: number
}
export interface RollLayout {
  kind: 'roll'
  rollW: number
  w: number
  h: number
  across: number
  gap: number
  round: boolean
}
export interface NoLayout {
  kind: 'none'
  reason: string
}

const fit = (usable: number, size: number, gap: number) => (size > 0 && usable >= size ? Math.floor((usable + gap) / (size + gap)) : 0)
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const n = (v: unknown) => (typeof v === 'number' ? v : 0)

/** the default material and size of the product, the margin of its print machine */
export function productLayout(p: Product, ix: SourceIndex): SheetLayout | RollLayout | NoLayout {
  const b = buildCalc(p, defaultValues(p, ix), ix)
  const inp = b.inputs as Obj
  const part = [inp.block, inp.cover, ...(Array.isArray(inp.inserts) ? inp.inserts : [])].find(isObj)
  const material = isObj(inp.material) ? inp.material : part && isObj(part.material) ? part.material : null
  if (!material) return { kind: 'none', reason: 'Виберіть матеріал у «Параметрах»' }
  const round = n(inp.diameter) > 0
  const bleed = p.tech.bleedMm
  const stretch = p.params.find((x) => x.type === 'stretch')
  const wrap = stretch && stretch.type === 'stretch' && stretch.default ? stretch.wrapMm : 0
  // the same pieces as countPart() of the booklet code: staple — spreads, glue and spring — single leaves
  const spread = isObj(inp.binding) && inp.binding.type === 'staple'
  const netW = n(inp.width) * (spread ? 2 : 1)
  const w = (round ? n(inp.diameter) : netW) + 2 * bleed + 2 * wrap
  const h = (round ? n(inp.diameter) : n(inp.height)) + 2 * bleed + 2 * wrap
  if (w <= 2 * bleed || h <= 2 * bleed) return { kind: 'none', reason: 'Задайте розмір за замовчуванням' }
  const gap = p.tech.gapMm
  const item = ix.items.get(n(material.id))
  if (item?.carrier === 'roll') {
    const rollW = n(material.width)
    const side = item.roll?.sideMarginMm ?? ix.groups.get(item.groupId)?.roll?.sideMarginMm ?? 0
    const a = fit(rollW - 2 * side, w, gap)
    const r = p.tech.rotate ? fit(rollW - 2 * side, h, gap) : 0
    const rotated = r > a
    return { kind: 'roll', rollW, w: rotated ? h : w, h: rotated ? w : h, across: Math.max(a, r), gap, round }
  }
  const sheetW = n(material.width)
  const sheetH = n(material.height)
  const margin = n(inp.margin)
  const uw = sheetW - 2 * margin
  const uh = sheetH - 2 * margin
  const a = { cols: fit(uw, w, gap), rows: fit(uh, h, gap), w, h }
  const r = { cols: fit(uw, h, gap), rows: fit(uh, w, gap), w: h, h: w }
  const best = p.tech.rotate && r.cols * r.rows > a.cols * a.rows ? r : a
  const count = itemsOnSheet(w, h, sheetW, sheetH, gap, margin, p.tech.rotate)
  const net = (round ? Math.PI * (n(inp.diameter) / 2) ** 2 : netW * n(inp.height)) * count
  return { kind: 'sheet', sheetW, sheetH, margin, ...best, gap, round, count, spread, used: sheetW * sheetH > 0 ? net / (sheetW * sheetH) : 0 }
}

/** header of the «Розкладка» card */
export function layoutCaption(layout: SheetLayout | RollLayout | NoLayout): string {
  if (layout.kind === 'sheet') return layout.count ? `${layout.count}${layout.spread ? ` ${plural(layout.count, ['розворот', 'розвороти', 'розворотів'])}` : ''} на аркуші · ${formatInt(layout.sheetW)} × ${formatInt(layout.sheetH)} мм · ${Math.round(layout.used * 100)} % площі` : `Не вміщується на аркуш ${formatInt(layout.sheetW)} × ${formatInt(layout.sheetH)} мм`
  if (layout.kind === 'roll') return `рулон ${formatInt(layout.rollW)} мм · ${layout.across} в ряд`
  return ''
}
