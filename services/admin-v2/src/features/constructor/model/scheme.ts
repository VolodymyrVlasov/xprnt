/** Geometry of the product scheme (the site look): bleed, trim, safe field, binding and the schemes of the group options. Plain TS. */
import { formatInt } from '@/lib/format'

import type { CalcValues, Product } from '../types'
import { bindingOf } from './change'
import { askedOptions } from './inputs'
import { getParam } from './params'
import { BACKING_MM } from './plan'
import { cutTypeOf, sizeText } from './requirements'
import type { SourceIndex } from './sources'

export type SchemeKind = 'item' | 'pack' | 'staple' | 'spring'
export interface Rect {
  x: number
  y: number
  w: number
  h: number
  r: number
}
export type LegendMark = 'bleed' | 'trim' | 'backing' | 'safe' | 'fold' | 'hole' | 'kiss' | 'staple' | 'zone'
export interface ProductSchemeModel {
  kind: SchemeKind
  width: number
  height: number
  /** px per mm */
  scale: number
  round: boolean
  /** one page; two for a booklet */
  pages: { bleed: Rect; trim: Rect; safe: Rect }[]
  backing: Rect | null
  /** rounded corners by the finishing: all, top or bottom */
  corners: { r: number; top: boolean; bottom: boolean } | null
  folds: string[]
  holes: { x: number; y: number; r: number }[]
  legend: { mark: LegendMark; name: string; value: string }[]
}

const MAX_W = 426
/** strips of bleed and safe field stay visible on big items */
const MIN_STRIP = 5
const MIN_STRIP_BOOK = 6
const SPRING_GAP = 26
const SPRING_ZONE = 16

const mmIn = (name: string) => Number(/(\d+(?:[.,]\d+)?)\s*мм/.exec(name)?.[1].replace(',', '.') ?? 0)
const countIn = (name: string) => Number(/^\D{0,2}(\d+)/.exec(name)?.[1] ?? 1)

/** null while the size is not entered */
export function productScheme(p: Pick<Product, 'params' | 'templateKey' | 'tech'>, v: CalcValues, ix: SourceIndex): ProductSchemeModel | null {
  const s = v.size
  if (!s) return null
  const w = s.diameter || s.width
  const h = s.diameter || s.height
  if (!(w > 0) || !(h > 0)) return null
  const { safeMm, springZoneMm } = p.tech
  const canvas = p.templateKey === 'canvas'
  // a canvas has a wrap instead of the bleed; without stretching there is none
  const bleedMm = canvas ? (v.stretch ? (getParam(p, 'stretch')?.wrapMm ?? 0) : 0) : p.tech.bleedMm
  const cut = cutTypeOf(p, v, ix)
  const binding = p.templateKey === 'booklet' ? bindingOf(p, v)?.type : undefined
  const kind: SchemeKind = binding === 'spring' ? 'spring' : binding ? 'staple' : cut === 'pack' ? 'pack' : 'item'
  const book = kind === 'staple' || kind === 'spring'
  const min = book ? MIN_STRIP_BOOK : MIN_STRIP
  const maxH = p.templateKey === 'sheet' ? 305 : canvas ? 313 : 290
  const across = book ? 2 * w : w
  const gaps = kind === 'spring' ? SPRING_GAP : 0
  // the strips are drawn to scale, but not thinner than `min`
  const fit = (strips: (k: number) => number) => {
    const free = Math.min((MAX_W - gaps) / (across + 2 * bleedMm), maxH / (h + 2 * bleedMm))
    const strip = strips(free)
    const sides = kind === 'spring' ? 4 : 2
    return { strip, k: Math.min((MAX_W + (kind === 'spring' ? 16 : 0) - gaps - sides * strip) / across, (maxH - 2 * strip) / h) }
  }
  const { strip: b, k } = fit((free) => (bleedMm > 0 ? Math.max(min, bleedMm * free) : 0))
  const sf = safeMm > 0 ? Math.max(min, safeMm * k) : 0
  const tw = w * k
  const th = h * k
  const radius = s.radius * k

  const legend: ProductSchemeModel['legend'] = []
  if (bleedMm > 0) legend.push({ mark: 'bleed', name: canvas ? 'Підворот' : 'Вильоти', value: sizeText(s, 2 * bleedMm) })
  const lined = p.templateKey === 'sticker' && cut
  legend.push({ mark: 'trim', name: kind === 'pack' ? 'Край стікерпака' : cut === 'die' ? 'Контур наліпки' : lined ? 'Лінія порізки' : canvas ? 'Лицева сторона' : 'Після обрізки', value: `${sizeText(s)}${s.radius > 0 && !s.diameter ? `, R ${formatInt(s.radius)}` : ''}` })
  if (cut === 'die') legend.push({ mark: 'backing', name: 'Контур підкладки', value: sizeText(s, 2 * BACKING_MM) })
  if (safeMm > 0) {
    const inner = kind === 'spring' ? { width: s.width - Math.max(0, springZoneMm - safeMm), height: s.height, diameter: 0 } : s
    legend.push({ mark: 'safe', name: 'Безпечне поле', value: sizeText(inner, -2 * safeMm) })
  }

  // ---- schemes of the finishing options: point, line, corners
  const folds: string[] = []
  const holes: ProductSchemeModel['holes'] = []
  let corners: ProductSchemeModel['corners'] = null
  if (!book)
    for (const row of v.post ?? []) {
      const g = getParam(p, 'post')?.groups.find((x) => x.groupId === row.groupId)
      const item = ix.items.get(row.itemId)
      if (!g || !item) continue
      for (const { option, cfg, params } of askedOptions(ix, g)) {
        const at = params.find((x) => x.id === row.options.find((o) => o.optionId === option.id)?.paramId)?.anchor ?? params[0]?.anchor
        if (!at) continue
        if (option.scheme === 'line') {
          const n = Math.max(1, Math.min(6, countIn(item.name)))
          for (let i = 1; i <= n; i++) folds.push(at === 'h' ? `M${b} ${b + (th * i) / (n + 1)}H${b + tw}` : `M${b + (tw * i) / (n + 1)} ${b}V${b + th}`)
          legend.push({ mark: 'fold', name: n > 1 ? 'Згини' : 'Згин', value: n > 1 ? `${n}, рівні частини` : 'посередині' })
        } else if (option.scheme === 'corners') corners = { r: (mmIn(item.name) || 5) * k, top: at !== 'bottom', bottom: at !== 'top' }
        else if (option.scheme === 'point') {
          const e = (cfg.edgeMm ?? 10) * k
          const x = at.includes('l') ? e : at.includes('r') ? tw - e : tw / 2
          const y = at.startsWith('t') ? e : at.startsWith('b') ? th - e : th / 2
          const size = mmIn(item.name)
          holes.push({ x: b + x, y: b + y, r: Math.max(3, ((size || 5) / 2) * k) })
          const value = size ? `${formatInt(size)} мм` : ''
          if (!legend.some((l) => l.mark === 'hole' && l.value === value)) legend.push({ mark: 'hole', name: 'Отвір', value })
        }
      }
    }

  const page = (x: number, left: number, right: number) => ({
    trim: { x, y: b, w: tw, h: th, r: radius },
    safe: { x: x + left, y: b + sf, w: Math.max(0, tw - left - right), h: Math.max(0, th - 2 * sf), r: Math.max(0, radius - sf) },
  })
  const H = th + 2 * b
  if (kind === 'spring') {
    const zone = Math.max(SPRING_ZONE, springZoneMm * k)
    const second = tw + 2 * b + SPRING_GAP
    legend.push({ mark: 'zone', name: 'Зона пружини', value: `${springZoneMm} мм` })
    return {
      kind,
      width: second + tw + 2 * b,
      height: H,
      scale: k,
      round: false,
      pages: [
        { bleed: { x: 0, y: 0, w: tw + 2 * b, h: H, r: 0 }, ...page(b, sf, zone) },
        { bleed: { x: second, y: 0, w: tw + 2 * b, h: H, r: 0 }, ...page(second + b, zone, sf) },
      ],
      backing: null,
      corners: null,
      folds,
      holes,
      legend,
    }
  }
  if (kind === 'staple') {
    const W = 2 * tw + 2 * b
    const bleed = { x: 0, y: 0, w: W, h: H, r: 0 }
    legend.push(binding === 'staple' ? { mark: 'staple', name: 'Скоба', value: 'на згині' } : { mark: 'fold', name: 'Корінець', value: 'клей' })
    return { kind, width: W, height: H, scale: k, round: false, pages: [{ bleed, ...page(b, sf, sf) }, { bleed, ...page(b + tw, sf, sf) }], backing: null, corners: null, folds: [`M${b + tw} ${b}V${b + th}`], holes, legend }
  }
  if (kind === 'pack') legend.push({ mark: 'kiss', name: 'Контур стікера', value: 'CutContour' })
  const back = BACKING_MM * k
  return {
    kind,
    width: tw + 2 * b,
    height: H,
    scale: k,
    round: s.diameter > 0,
    pages: [{ bleed: { x: 0, y: 0, w: tw + 2 * b, h: H, r: 0 }, ...page(b, sf, sf) }],
    backing: cut === 'die' ? { x: b - back, y: b - back, w: tw + 2 * back, h: th + 2 * back, r: radius ? radius + back : 0 } : null,
    corners,
    folds,
    holes,
    legend,
  }
}

/** the spine zone of a page of a spring booklet */
export const springZone = (m: ProductSchemeModel, page: 0 | 1): Rect => {
  const { trim, safe } = m.pages[page]
  return page === 0 ? { x: safe.x + safe.w, y: trim.y, w: trim.x + trim.w - safe.x - safe.w, h: trim.h, r: 0 } : { x: trim.x, y: trim.y, w: safe.x - trim.x, h: trim.h, r: 0 }
}
