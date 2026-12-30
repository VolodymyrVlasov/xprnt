/** Prints on goods: names, the largest single print by the machines, what the design editor draws. Plain TS. */
import type { CalcValues, DesignScene, PlaceKey, PlaceValue, PrintLimit, Product, SourceItem, SourceMachine } from '../types'
import { colorKeyOf, shirtFill, shirtItem, singleShirt, swatchesOf, valuesOf } from './goods'
import { getParam, PLACE_LABEL } from './params'
import { cutTypeOf, sizeText, techValue } from './requirements'
import { machineOptions, pickOption, type SourceIndex, variantItems } from './sources'

type P = Pick<Product, 'params'>

/** a side may hold several prints: «front», «front-2» */
export const placeId = (p: Pick<PlaceValue, 'key' | 'part'>) => (p.part ? `${p.key}-${p.part}` : p.key)
/** «Перед», or «Перед 2» when the side has more than one print */
export function placeName(p: Pick<PlaceValue, 'key' | 'part'>, all: Pick<PlaceValue, 'key'>[]): string {
  return all.filter((x) => x.key === p.key).length > 1 ? `${PLACE_LABEL[p.key]} ${p.part ?? 1}` : PLACE_LABEL[p.key]
}

// ---------------------------------------------------------------- one print at a time
const machineSides = (m: SourceMachine): PrintLimit => {
  const side = m.margins.left + m.margins.right
  if (m.carrier === 'roll') return { short: m.rollMaxW === null ? Infinity : m.rollMaxW - side, long: Infinity }
  const [w, h] = [(m.maxW ?? Infinity) - side, (m.maxH ?? Infinity) - m.margins.top - m.margins.bottom]
  return { short: Math.min(w, h), long: Math.max(w, h) }
}
/** the print may be turned by 90° on every machine, so the short sides and the long sides are compared apart */
const both = (a: PrintLimit, b: PrintLimit): PrintLimit => {
  const [x, y] = [Math.min(a.short, b.short), Math.min(a.long, b.long)]
  return { short: Math.min(x, y), long: Math.max(x, y) }
}
const EPS = 0.05
export const fitsLimit = (w: number, h: number, l: PrintLimit | null | undefined) => !l || (Math.min(w, h) <= l.short + EPS && Math.max(w, h) <= l.long + EPS)
/** how much a print has to be made smaller; 1 — it fits */
export const limitScale = (w: number, h: number, l: PrintLimit | null | undefined) => (l ? Math.min(1, l.short / Math.min(w, h), l.long / Math.max(w, h)) : 1)
export const limitText = (l: PrintLimit) => (Number.isFinite(l.long) ? `${l.short} × ${l.long} мм` : `${l.short} мм завширшки`)

const pressOf = (ix: SourceIndex, p: P) => ix.machines.get(getParam(p, 'places')?.pressId ?? '')
const known = (l: PrintLimit) => (Number.isFinite(l.short) ? l : null)

/** the largest single print: the chosen printer and the heat press, whichever is smaller */
export function printLimit(p: P, v: CalcValues, ix: SourceIndex): PrintLimit | null {
  const cfg = getParam(p, 'print')
  const param = getParam(p, 'shirt')
  if (!cfg || !param || !getParam(p, 'places')) return null
  const printer = pickOption(ix, 'print', singleShirt(ix, param, v.shirt).item, cfg, v.printKey, v.machineId)?.machine
  const press = pressOf(ix, p)
  const all = [printer, press].flatMap((m) => (m ? [machineSides(m)] : []))
  return all.length ? known(all.reduce(both)) : null
}

/** «Найбільше нанесення» of the constructor: a row for every way of printing with the reason of the number */
export function printLimits(p: P, ix: SourceIndex): { key: string; name: string; reason: string; limit: PrintLimit | null }[] {
  const cfg = getParam(p, 'print')
  const param = getParam(p, 'shirt')
  const item = param && variantItems(ix, param)[0]
  if (!cfg || !item) return []
  const press = pressOf(ix, p)
  const size = (m: SourceMachine) => {
    const s = machineSides(m)
    return Number.isFinite(s.long) ? `${s.short} × ${s.long}` : `${s.short}`
  }
  return machineOptions(ix, 'print', item, cfg).map((o) => {
    const own = machineSides(o.machine)
    const reason = [o.machine.carrier === 'roll' ? `рулон ${size(o.machine)}` : `стіл ${size(o.machine)}`, ...(press ? [`термопрес ${size(press)}`] : [])].join(', ')
    return { key: `${o.key}|${o.machine.id}`, name: o.name, reason, limit: known(press ? both(own, machineSides(press)) : own) }
  })
}

// ---------------------------------------------------------------- what the editor draws
export const cupOf = (v: CalcValues, ix: SourceIndex): SourceItem | undefined => (v.cup?.itemId != null ? ix.items.get(v.cup.itemId) : undefined)

/** colours of a cup: one — the inside; a chameleon has the cold outside first */
export function cupColors(ix: SourceIndex, p: P, item: SourceItem | undefined): string[] {
  const param = getParam(p, 'cup')
  const key = param && item && param.attributes.map((a) => a.key).find((k) => swatchesOf(ix, param, k, [item.attributes[k]]))
  return key ? swatchesOf(ix, param!, key, [item!.attributes[key]])![item!.attributes[key]] : ['#ffffff']
}

type Flat = Pick<Product, 'params' | 'tech' | 'templateKey'>
const isFlat = (p: Pick<Product, 'params' | 'templateKey'>) => (p.templateKey === 'sheet' || p.templateKey === 'sticker') && Boolean(getParam(p, 'size'))
/** between stickers of a pack when «Тех. вимоги» say nothing, mm */
const PACK_GAP = 3

/** «лекало» of a sheet or a sticker: everything is taken from the calculator, nothing is drawn by hand */
function flatScene(p: Flat, v: CalcValues, ix: SourceIndex): DesignScene | null {
  const s = v.size
  const width = s?.diameter || s?.width || 0
  const height = s?.diameter || s?.height || 0
  // several sets are several layouts: they are uploaded as files
  if (!s || !(width > 0) || !(height > 0) || (v.sets ?? 1) > 1) return null
  const cut = cutTypeOf(p, v, ix)
  const sticker = p.templateKey === 'sticker'
  return {
    kind: 'sheet',
    sticker,
    width,
    height,
    round: s.diameter > 0,
    radius: s.diameter ? 0 : s.radius,
    bleedMm: p.tech.bleedMm,
    safeMm: Number(techValue(p, v, 'safe') ?? p.tech.safeMm),
    cut,
    sides: /\d\+[1-9]/.test(v.printKey ?? '') && cut !== 'pack' ? 2 : 1,
    gapMm: Number(techValue(p, v, 'itemGap') ?? PACK_GAP),
    cutLayer: techValue(p, v, 'cutLayer') || 'CutContour',
  }
}

/** the product under the design; null — nothing to draw on yet */
export function designScene(p: Flat, v: CalcValues, ix: SourceIndex): DesignScene | null {
  if (isFlat(p)) return flatScene(p, v, ix)
  const shirt = getParam(p, 'shirt')
  const places = getParam(p, 'places')
  if (shirt && places) {
    const sizeKey = shirt.attributes.find((a) => a.placement === 'columns')?.key
    const ordered = variantItems(ix, shirt).filter((i) => (v.shirt?.cells[String(i.id)] ?? 0) > 0)
    return {
      kind: 'shirt',
      fill: shirtFill(ix, shirt, v.shirt),
      item: shirtItem(ix, shirt, v.shirt),
      size: (sizeKey && singleShirt(ix, shirt, v.shirt).item?.attributes[sizeKey]) || null,
      sizes: sizeKey ? valuesOf(ix, shirt, ordered, sizeKey) : [],
      keys: places.items.filter((i) => i.enabled).map((i) => i.key),
      seamGapMm: places.seamGapMm,
      limit: printLimit(p, v, ix),
    }
  }
  if (getParam(p, 'cup')) {
    const item = cupOf(v, ix)
    if (!item?.cup) return null
    const { heightMm, diameterMm, printWidthMm, printHeightMm, colorHandle } = item.cup
    const colors = cupColors(ix, p, item)
    const inside = colors[1] ?? colors[0]
    return { kind: 'cup', heightMm, diameterMm, printWidthMm, printHeightMm, inside, handle: colorHandle ? colors[0] : '#ffffff' }
  }
  const stretch = getParam(p, 'stretch')
  if (stretch && v.size && v.size.width > 0 && v.size.height > 0) return { kind: 'canvas', width: v.size.width, height: v.size.height, wrapMm: v.stretch ? stretch.wrapMm : 0, safeMm: p.tech.safeMm }
  return null
}

/** «Футболка класична біла M», «Чашка 310 мл, синя», «Полотно 400 × 600 мм, з натяжкою» */
export function sceneTitle(p: P, v: CalcValues, ix: SourceIndex, scene: DesignScene): string {
  if (scene.kind === 'shirt') return singleShirt(ix, getParam(p, 'shirt')!, v.shirt).item?.name ?? ''
  if (scene.kind === 'sheet') {
    const size = sizeText({ width: scene.width, height: scene.height, diameter: scene.round ? scene.width : 0 })
    const name = scene.cut === 'pack' ? 'Стікерпак' : scene.sticker ? 'Наліпка' : 'Макет'
    return `${name} ${size}${scene.radius ? `, R ${scene.radius}` : ''}`
  }
  if (scene.kind === 'canvas') return `Полотно ${scene.width} × ${scene.height} мм, ${v.stretch ? 'з натяжкою' : 'без натяжки'}`
  const item = cupOf(v, ix)!
  const color = item.attributes[colorKeyOf(ix, getParam(p, 'cup')!) ?? '']
  const volume = ix.groups.get(item.groupId)?.name.match(/\d+\s*мл/)?.[0]
  return ['Чашка', volume].filter(Boolean).join(' ') + (color ? `, ${color.toLowerCase()}` : '')
}

/** a group of the calculator that is designed as one sheet and has no places of its own */
export const isDesignable = (p: Pick<Product, 'params' | 'templateKey'>) => Boolean((getParam(p, 'shirt') && getParam(p, 'places')) || getParam(p, 'cup') || getParam(p, 'stretch') || isFlat(p))
export const PLACE_KEYS: PlaceKey[] = ['front', 'back', 'sleeveLeft', 'sleeveRight', 'wrap', 'face', 'sheetFront', 'sheetBack']

/** the fields of a cup, a canvas or a sheet: a print always takes its field whole */
const sheetPlaces = (s: DesignScene): PlaceValue[] => {
  if (s.kind === 'cup') return [{ key: 'wrap', width: s.printWidthMm, height: s.printHeightMm }]
  if (s.kind === 'canvas') return [{ key: 'face', width: s.width + 2 * s.wrapMm, height: s.height + 2 * s.wrapMm }]
  if (s.kind !== 'sheet') return []
  const size = { width: s.width + 2 * s.bleedMm, height: s.height + 2 * s.bleedMm }
  return (['sheetFront', 'sheetBack'] as const).slice(0, s.sides).map((key) => ({ key, ...size }))
}

/** what needs a layout from the editor; null — the files are uploaded without it (sheets and stickers not made in the editor, booklets, several sets) */
export function designPlaces(p: Flat, v: CalcValues, ix: SourceIndex): PlaceValue[] | null {
  if (!isDesignable(p) || (v.sets ?? 1) > 1) return null
  if (v.shirt) return v.places ?? []
  // a ready PDF of a flat product is simply uploaded; the editor is one more way
  if (isFlat(p) && !v.design) return null
  const scene = designScene(p, v, ix)
  const places = scene ? sheetPlaces(scene) : []
  return places.length ? places : null
}

/** the size of a cup or a canvas was changed after the design was made: it has to be looked at again */
export function designOutdated(p: Flat, v: CalcValues, ix: SourceIndex): boolean {
  const was = v.design?.scene
  if (!was || was.kind === 'shirt') return false
  const scene = designScene(p, v, ix)
  if (!scene) return true
  const of = (s: DesignScene) => [sheetPlaces(s).map((x) => `${x.width}x${x.height}`), s.kind === 'sheet' ? [s.round, s.radius, s.cut === 'pack'] : []]
  return JSON.stringify(of(scene)) !== JSON.stringify(of(was))
}
