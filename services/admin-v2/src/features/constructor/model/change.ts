/** How one choice of the manager changes the others: material → print, cut, coating; binding → pages, inserts. Plain TS. */
import type { BindingItem, CalcValues, CoatingConfig, CutParam, InsertValues, OptionsConfig, PartValues, Product, SourceItem } from '../types'
import { getParam } from './params'
import { availableCoatings, availableOptions, defaultOption, type SourceIndex } from './sources'

type WithParams = Pick<Product, 'params'>
type Paper = Pick<PartValues, 'materialId' | 'printKey' | 'coatingFrontId' | 'coatingBackId' | 'sheet' | 'machineId'>

/** a new material keeps the print and the coating it also has, otherwise takes the defaults of the product */
export function pickPaper(ix: SourceIndex, item: SourceItem, cfg: { print?: OptionsConfig; coating?: CoatingConfig | null }, v: Partial<Paper>): Paper {
  const print = cfg.print ? availableOptions(ix, 'print', item, cfg.print) : []
  const coats = cfg.coating ? availableCoatings(ix, item, cfg.coating) : []
  const keep = (id: number | null | undefined) => (coats.some((c) => c.id === id) ? id! : null)
  const front = keep(v.coatingFrontId)
  return {
    materialId: item.id,
    printKey: print.some((o) => o.key === v.printKey) ? v.printKey! : cfg.print ? (defaultOption(ix, 'print', item, cfg.print)?.key ?? null) : null,
    machineId: v.machineId ?? null,
    coatingFrontId: front,
    coatingBackId: front === null ? null : (keep(v.coatingBackId) ?? front),
    sheet: v.sheet && !(v.sheet.widthMm === item.sizes[0]?.w && v.sheet.heightMm === item.sizes[0]?.h) ? v.sheet : null,
  }
}

export function pickMaterial(p: WithParams, ix: SourceIndex, v: CalcValues, item: SourceItem): CalcValues {
  const cut: CutParam | undefined = getParam(p, 'cut')
  const cuts = cut ? availableOptions(ix, 'cut', item, cut) : []
  return {
    ...v,
    ...pickPaper(ix, item, { print: getParam(p, 'print'), coating: getParam(p, 'coating') }, v),
    ...(cut ? { cutKey: cuts.some((o) => o.key === v.cutKey) ? v.cutKey : (defaultOption(ix, 'cut', item, cut)?.key ?? null) } : {}),
  }
}

// ---------------------------------------------------------------- booklet

export const bindingOf = (p: WithParams, v: CalcValues): BindingItem | undefined => getParam(p, 'binding')?.items.find((i) => i.enabled && i.itemId === v.bindingId)

export interface PagesRule {
  min: number
  max: number
  multiple: number
}

/** pages of the block a binding allows, inside the limits of the «Блок» parameter */
export function pagesRule(p: WithParams, binding: BindingItem | undefined): PagesRule | null {
  const block = getParam(p, 'block')
  if (!block || !binding) return null
  const multiple = Math.max(1, binding.multiple)
  return { min: Math.ceil(Math.max(binding.minPages, block.pages.min) / multiple) * multiple, max: Math.floor(Math.min(binding.maxPages, block.pages.max) / multiple) * multiple, multiple }
}

/** the nearest allowed number of pages, up; null — the binding does not hold that many */
export function nearestPages(pages: number, rule: PagesRule): number | null {
  const x = Math.max(rule.min, Math.ceil(pages / rule.multiple) * rule.multiple)
  return x <= rule.max ? x : null
}

/** an insert is a spread (4 pages) when stapled, otherwise a leaf (2 pages) */
export const insertStep = (binding: BindingItem | undefined) => (binding?.type === 'staple' ? 4 : 2)

/** pages the insert may go after: even; a stapled spread is symmetric, so only up to the middle of the block */
export function insertPlaces(pages: number, binding: BindingItem | undefined): number[] {
  const last = binding?.type === 'staple' ? Math.floor(pages / 2) : pages - 2
  const out: number[] = []
  for (let x = 2; x <= last; x += 2) out.push(x)
  return out
}

function fitInsert(x: InsertValues, pages: number, binding: BindingItem | undefined): InsertValues {
  const step = insertStep(binding)
  const places = insertPlaces(pages, binding)
  return { ...x, pages: Math.max(step, Math.ceil(x.pages / step) * step), afterPage: places.includes(x.afterPage) ? x.afterPage : (places[places.length - 1] ?? 2) }
}

export function setPages(p: WithParams, v: CalcValues, pages: number): CalcValues {
  if (!v.parts?.block) return v
  return { ...v, parts: { ...v.parts, block: { ...v.parts.block, pages } }, inserts: v.inserts?.map((x) => fitInsert(x, pages, bindingOf(p, v))) }
}

/** another binding: pages move to the nearest allowed number, inserts to allowed places */
export function setBinding(p: WithParams, v: CalcValues, itemId: number): CalcValues {
  const next = { ...v, bindingId: itemId }
  const rule = pagesRule(p, bindingOf(p, next))
  const pages = v.parts?.block?.pages
  if (!rule || pages === undefined) return next
  return setPages(p, next, nearestPages(pages, rule) ?? rule.max)
}

export function newInsert(p: WithParams, v: CalcValues, part: PartValues): InsertValues {
  const pages = v.parts?.block?.pages ?? 0
  const binding = bindingOf(p, v)
  const places = insertPlaces(pages, binding)
  // the middle of the block
  const middle = places.filter((x) => x <= pages / 2)
  return fitInsert({ ...part, enabled: true, afterPage: middle[middle.length - 1] ?? 2 }, pages, binding)
}
