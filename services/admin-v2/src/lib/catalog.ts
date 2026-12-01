/**
 * Shared catalog logic: dependent option lists and calculator defaults, used by the
 * constructor (chips, preview), the calculator (step ②) and the mock pricing / validation.
 * Material → print technologies → chromaticity; material → coatings (logic/12, compatibility fields).
 */
import type {
  CalcConfig,
  CatalogProduct,
  ChoiceParam,
  ChromaParam,
  Material,
  MaterialParam,
  Nomenclature,
  Operation,
  PagesParam,
  ParamType,
  PostParam,
  PrintParam,
  ProductParam,
  QtyParam,
  SetsParam,
  SizeParam,
} from '@/types/catalog'

import { formatInt } from './format'

export const COAT_NONE = 'coat_none'
export const CUT_NONE = 'cut_none'

type ByType = {
  size: SizeParam
  material: MaterialParam
  print: PrintParam
  chroma: ChromaParam
  coating: ChoiceParam
  cut: ChoiceParam
  post: PostParam
  qty: QtyParam
  sets: SetsParam
  pages: PagesParam
}

export function paramOf<K extends ParamType>(p: Pick<CatalogProduct, 'params'>, type: K): ByType[K] | undefined {
  return p.params.find((x: ProductParam) => x.type === type) as ByType[K] | undefined
}

export const PARAM_LABEL: Record<ParamType, string> = {
  size: 'Розмір',
  material: 'Матеріал',
  print: 'Технологія друку',
  chroma: 'Колірність',
  coating: 'Покриття',
  cut: 'Порізка',
  post: 'Постобробка',
  qty: 'Кількість',
  sets: 'Комплекти',
  pages: 'Кількість сторінок',
}

// ---------------------------------------------------------------- materials

export function stockLabel(m: Material): { text: string; tone: 'ok' | 'low' | 'none' } {
  if (m.stock <= 0) return { text: 'немає', tone: 'none' }
  const qty = `${formatInt(m.stock)} ${m.unit}`
  return m.stock < m.low ? { text: `мало · ${qty}`, tone: 'low' } : { text: `є · ${qty}`, tone: 'ok' }
}

/** Materials selected by the parameter (groups + conditions). `visible` = shown in the calculator. */
export function materialOptions(p: Pick<CatalogProduct, 'params'>, nom: Nomenclature) {
  const mp = paramOf(p, 'material')
  if (!mp) return []
  return nom.materials
    .filter((m) => mp.groups.includes(m.group))
    .filter((m) => mp.conditions.every((c) => (m.thickness === undefined ? true : c.op === '>=' ? m.thickness >= c.value : m.thickness <= c.value)))
    .map((m) => ({ material: m, visible: !(mp.inStockOnly && m.stock <= 0) }))
}

export function techOptions(p: Pick<CatalogProduct, 'params'>, nom: Nomenclature, materialId: string | null) {
  const m = nom.materials.find((x) => x.id === materialId)
  const disabled = paramOf(p, 'print')?.disabled ?? []
  if (!m) return []
  return m.techs.filter((t) => !disabled.includes(t.tech)).map((t) => ({ tech: nom.techs.find((x) => x.id === t.tech)!, isDefault: Boolean(t.default), chromas: t.chromas }))
}

export function chromaOptions(p: Pick<CatalogProduct, 'params'>, nom: Nomenclature, materialId: string | null, techId: string | null) {
  const t = techOptions(p, nom, materialId).find((x) => x.tech.id === techId)
  const disabled = paramOf(p, 'chroma')?.disabled ?? []
  if (!t) return []
  return t.chromas.filter((c) => !disabled.includes(`${techId}:${c}`)).map((c) => nom.chromas.find((x) => x.id === c)!)
}

export function coatingOptions(p: Pick<CatalogProduct, 'params'>, nom: Nomenclature, materialId: string | null): Operation[] {
  const cp = paramOf(p, 'coating')
  const m = nom.materials.find((x) => x.id === materialId)
  const none = nom.coatings.find((c) => c.id === COAT_NONE)!
  if (!cp) return [none]
  return [none, ...nom.coatings.filter((c) => c.id !== COAT_NONE && cp.allowed.includes(c.id) && (!m || m.coatings.includes(c.id)))]
}

export function cutOptions(p: Pick<CatalogProduct, 'params'>, nom: Nomenclature): Operation[] {
  const cp = paramOf(p, 'cut')
  if (!cp) return []
  return nom.cuts.filter((c) => cp.allowed.includes(c.id))
}

export function postOptions(p: Pick<CatalogProduct, 'params' | 'templateId'>, nom: Nomenclature): Operation[] {
  const pp = paramOf(p, 'post')
  if (!pp) return []
  return nom.posts.filter((o) => pp.allowed.includes(o.id) && (!o.templates || o.templates.includes(p.templateId)))
}

/** All technologies met in the selected materials, with «у скількох матеріалах» (Cnst-P-Print). */
export function techsInMaterials(p: Pick<CatalogProduct, 'params'>, nom: Nomenclature) {
  const mats = materialOptions(p, nom).map((x) => x.material)
  return nom.techs
    .map((t) => {
      const inMats = mats.filter((m) => m.techs.some((x) => x.tech === t.id))
      const chromas = [...new Set(inMats.flatMap((m) => m.techs.filter((x) => x.tech === t.id).flatMap((x) => x.chromas)))]
      const defaultIn = inMats.filter((m) => m.techs.some((x) => x.tech === t.id && x.default)).length
      return { tech: t, count: inMats.length, total: mats.length, chromas, defaultIn }
    })
    .filter((x) => x.count > 0)
}

// ---------------------------------------------------------------- defaults / normalization

export function sizeDefault(sp: SizeParam | undefined) {
  if (!sp) return { diameter: null, radius: null, width: null, height: null }
  const f = sp.frequent[sp.defaultIdx] ?? sp.frequent[0]
  if (sp.shape === 'circle') {
    const d = f?.[0] ?? sp.min ?? 50
    return { diameter: d, radius: null, width: null, height: null }
  }
  return { diameter: null, radius: null, width: f?.[0] ?? sp.min ?? 100, height: f?.[1] ?? f?.[0] ?? sp.min ?? 100 }
}

/** Fix dependent choices after any change (material → technology → chromaticity; material → coating). */
export function normalizeConfig(p: CatalogProduct, nom: Nomenclature, cfg: CalcConfig): CalcConfig {
  const next = { ...cfg }
  const mats = materialOptions(p, nom).filter((x) => x.visible)
  if (!mats.some((x) => x.material.id === next.materialProductId)) {
    const def = paramOf(p, 'material')?.defaultId
    next.materialProductId = (mats.find((x) => x.material.id === def) ?? mats[0])?.material.id ?? null
  }
  const techs = techOptions(p, nom, next.materialProductId)
  if (paramOf(p, 'print') && !techs.some((t) => t.tech.id === next.printTechnologyId)) {
    next.printTechnologyId = (techs.find((t) => t.isDefault) ?? techs[0])?.tech.id ?? null
  }
  const chromas = chromaOptions(p, nom, next.materialProductId, next.printTechnologyId)
  if (paramOf(p, 'chroma') && !chromas.some((c) => c.id === next.chromaticityId)) next.chromaticityId = chromas[0]?.id ?? null
  const coats = coatingOptions(p, nom, next.materialProductId)
  if (!coats.some((c) => c.id === next.coatingProductId)) {
    const def = paramOf(p, 'coating')?.defaultId
    next.coatingProductId = (coats.find((c) => c.id === def) ?? coats[0])?.id ?? null
  }
  const cuts = cutOptions(p, nom)
  if (paramOf(p, 'cut') && !cuts.some((c) => c.id === next.cutTypeId)) {
    const def = paramOf(p, 'cut')?.defaultId
    next.cutTypeId = (cuts.find((c) => c.id === def) ?? cuts[0])?.id ?? null
  }
  const posts = postOptions(p, nom).map((o) => o.id)
  next.postOperations = next.postOperations.filter((o) => posts.includes(o.id))
  return next
}

export function defaultConfig(p: CatalogProduct, nom: Nomenclature): CalcConfig {
  const qp = paramOf(p, 'qty')
  const pp = paramOf(p, 'post')
  const cfg: CalcConfig = {
    size: sizeDefault(paramOf(p, 'size')),
    materialProductId: null,
    printTechnologyId: null,
    chromaticityId: null,
    coatingProductId: null,
    cutTypeId: null,
    postOperations: (pp?.defaults ?? []).map((id) => ({ id, qty: nom.posts.find((o) => o.id === id)?.qtyParam?.default ?? 1 })),
    quantity: qp?.defaultQty ?? 100,
    sets: 1,
    pages: paramOf(p, 'pages')?.defaultPages ?? null,
    vdp: false,
    manualImposeQty: 0,
    discount: 0,
    discountReason: '',
  }
  return normalizeConfig(p, nom, cfg)
}

// ---------------------------------------------------------------- summaries

export function sizeText(cfg: CalcConfig, short = false) {
  const s = cfg.size
  if (s.diameter) return short ? `Ø ${s.diameter}` : `Ø ${s.diameter} мм`
  if (s.radius) return short ? `R ${s.radius}` : `R ${s.radius} мм`
  if (s.width && s.height) return short ? `${s.width} × ${s.height}` : `${s.width} × ${s.height} мм`
  return ''
}

const short = (s: string) => s.toLowerCase().split(/[\s,·]/)[0]

/** Step ② caption: «Ø 50 · вініл · тонер 4+0 · мат · kiss-cut А3 · 1 000 шт · 2 550 ₴» */
export function configSummary(nom: Nomenclature, cfg: CalcConfig, total?: number) {
  const m = nom.materials.find((x) => x.id === cfg.materialProductId)
  const t = nom.techs.find((x) => x.id === cfg.printTechnologyId)
  const c = nom.chromas.find((x) => x.id === cfg.chromaticityId)
  const coat = nom.coatings.find((x) => x.id === cfg.coatingProductId)
  const cut = nom.cuts.find((x) => x.id === cfg.cutTypeId)
  return [
    sizeText(cfg, true),
    m && short(m.name),
    t && `${short(t.name)}${c ? ` ${c.name}` : ''}`,
    coat && coat.id !== COAT_NONE && short(coat.name.replace('Матова ламінація', 'мат').replace('Глянцева ламінація', 'глянець')),
    cut && cut.id !== CUT_NONE && cut.name.replace('Kiss-cut на ', 'kiss-cut ').replace('Різка у формат', 'гільйотина'),
    cfg.pages ? `${cfg.pages} с.` : null,
    `${formatInt(cfg.quantity)} шт`,
    total !== undefined && `${formatInt(Math.round(total))} ₴`,
  ]
    .filter(Boolean)
    .join(' · ')
}
