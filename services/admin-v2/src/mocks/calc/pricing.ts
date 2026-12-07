/**
 * FAKE but deterministic pricing — one function per template. Placeholder formulas only:
 * the real calculator-service will replace POST /calculator/calculate with the same contract.
 *
 * Common pieces:
 *   material  = consumed area (m²) or sheets × material price
 *   print     = printed area × technology rate × chromaticity factor
 *   coating   = area × coating rate;   cut = sheets / pieces × cut rate;   post = pieces × operation rate
 *   + VDP personalisation (0,35 ₴/шт) and manual imposition rework (45 ₴/шт) from «Кастомізація»
 *   volume tiers by quantity 1 / 10 / 20 / 50 / 100+ → multipliers 1 / 0,97 / 0,95 / 0,93 / 0,92 (autodiscount)
 *   total ≥ «Мін. сума позиції», rounded to «Округлення ціни».
 */
import { now } from '@/lib/clock'
import { COAT_NONE, CUT_NONE, sizeText } from '@/lib/catalog'
import { formatInt } from '@/lib/format'
import type { BreakdownLine, CalcConfig, CalcResponse, CatalogProduct, Nomenclature } from '@/types/catalog'

const SRA3_M2 = 0.32 * 0.45 // printable sheet for sheet / multipage templates
const A3_M2 = 0.297 * 0.42 // kiss-cut sheet A3
const A4_M2 = 0.21 * 0.297
const VDP_RATE = 0.35
const IMPOSE_RATE = 45

const TIERS: Array<[number, number]> = [
  [100, 0.92],
  [50, 0.93],
  [20, 0.95],
  [10, 0.97],
  [1, 1],
]

/** 1-colour printing is cheaper, white underprint costs extra */
const CHROMA_FACTOR: Record<string, number> = { '4+0': 1, '4+4': 2, '1+0': 0.45, '1+1': 0.9, 'W+4+0': 1.4 }

const m2 = (v: number) => `${v.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} м²`
const sheetsTxt = (n: number, fmt: string) => `${formatInt(n)} арк. ${fmt}`

export class CalcError extends Error {}

/** Item dimensions in mm (circle → bounding square). */
function dims(cfg: CalcConfig): [number, number] {
  const s = cfg.size
  if (s.diameter) return [s.diameter, s.diameter]
  if (s.radius) return [s.radius * 2, s.radius * 2]
  if (s.width && s.height) return [s.width, s.height]
  return [0, 0]
}

/** How many items fit on a sheet (both orientations). */
function perSheet(w: number, h: number, sw: number, sh: number) {
  const a = Math.floor(sw / w) * Math.floor(sh / h)
  const b = Math.floor(sw / h) * Math.floor(sh / w)
  return Math.max(a, b)
}

export function calculate(p: CatalogProduct, nom: Nomenclature, cfg: CalcConfig): CalcResponse {
  const t = p.tech
  const qty = Math.max(1, Math.round(cfg.quantity))
  const sets = Math.max(1, Math.round(cfg.sets || 1))
  const bleed = t.bleed ?? 0
  const gap = t.gap ?? 0
  const waste = 1 + (t.waste ?? 0) / 100
  const mat = nom.materials.find((m) => m.id === cfg.materialProductId)
  const tech = nom.techs.find((x) => x.id === cfg.printTechnologyId)
  const chroma = nom.chromas.find((x) => x.id === cfg.chromaticityId)
  const coat = nom.coatings.find((x) => x.id === cfg.coatingProductId)
  const cut = nom.cuts.find((x) => x.id === cfg.cutTypeId)
  if (!mat) throw new CalcError('Не вибрано матеріал')
  const cf = chroma ? (CHROMA_FACTOR[chroma.id] ?? 1) : 1
  const lines: BreakdownLine[] = []
  const add = (label: string, sub: string, amount: number, refId?: string) => amount > 0 && lines.push({ label, sub, amount: Math.round(amount * 100) / 100, refId })
  let minutes = 0
  let [w, h] = dims(cfg)
  if (p.templateId === 'mug') [w, h] = [200, 95] // fixed wrap area of a 330 ml mug

  const techLabel = tech ? `Друк ${tech.name.split(' ')[0].toLowerCase()} ${chroma?.name ?? ''}`.trim() : 'Друк'

  switch (p.templateId) {
    // ---- area templates: наліпки, широкоформат, полотно ------------------------------------
    case 'sticker':
    case 'wide':
    case 'canvas': {
      if (!w || !h) throw new CalcError('Не задано розмір')
      const itemM2 = ((w + 2 * bleed + gap) * (h + 2 * bleed + gap)) / 1e6
      const area = itemM2 * qty * waste
      const a3 = Math.ceil(area / A3_M2) + (t.makeready ?? 0) * sets
      if (mat.unit === 'арк.') add(mat.name, sheetsTxt(a3, 'А3'), a3 * mat.price, mat.id)
      else add(mat.name, m2(area), area * mat.price, mat.id)
      if (tech) add(techLabel, p.templateId === 'sticker' ? sheetsTxt(a3, 'А3') : m2(area), area * tech.rate * cf, tech.id)
      if (coat && coat.id !== COAT_NONE) add(coat.name, m2(area), area * coat.rate, coat.id)
      if (cut && cut.id !== CUT_NONE) {
        if (cut.id === 'cut_kiss_a4') {
          const a4 = Math.ceil(area / A4_M2)
          add(cut.name, sheetsTxt(a4, 'А4'), a4 * cut.rate, cut.id)
        } else if (cut.per === 'pcs') add(cut.name, `${formatInt(qty)} шт`, qty * cut.rate, cut.id)
        else add(cut.name, `${formatInt(a3)} арк.`, a3 * cut.rate, cut.id)
      }
      minutes = (p.templateId === 'sticker' ? 20 : 25) + area * (p.templateId === 'sticker' ? 6 : 10)
      break
    }
    // ---- sheet: листівки, візитки — imposition on SRA3 ------------------------------------
    case 'sheet': {
      if (!w || !h) throw new CalcError('Не задано розмір')
      const n = perSheet(w + 2 * bleed + gap, h + 2 * bleed + gap, 320, 450)
      if (!n) throw new CalcError('Виріб не вміщується на аркуш SRA3')
      const sheets = Math.ceil((qty / n) * waste) + (t.makeready ?? 0) * sets
      add(mat.name, sheetsTxt(sheets, 'SRA3'), sheets * mat.price, mat.id)
      if (tech) add(techLabel, sheetsTxt(sheets, 'SRA3'), sheets * SRA3_M2 * tech.rate * cf, tech.id)
      if (coat && coat.id !== COAT_NONE) add(coat.name, `${formatInt(sheets)} арк.`, sheets * SRA3_M2 * coat.rate * (chroma?.sides ?? 1), coat.id)
      if (cut && cut.id !== CUT_NONE) add(cut.name, `${formatInt(sheets)} арк.`, sheets * cut.rate * 4, cut.id)
      minutes = 15 + sheets * 0.35
      break
    }
    // ---- multipage: буклети, каталоги — spreads on SRA3, 4 pages per spread ----------------
    case 'multipage': {
      if (!w || !h) throw new CalcError('Не задано розмір')
      const pages = Math.max(4, Math.ceil((cfg.pages ?? 8) / 4) * 4)
      const spreads = perSheet(2 * w + 2 * bleed + gap, h + 2 * bleed + gap, 320, 450)
      if (!spreads) throw new CalcError('Розворот не вміщується на аркуш SRA3')
      const sheetsPerCopy = Math.ceil(pages / (spreads * 4))
      const sheets = Math.ceil(qty * sheetsPerCopy * waste) + (t.makeready ?? 0) * sets
      add(mat.name, sheetsTxt(sheets, 'SRA3'), sheets * mat.price, mat.id)
      if (tech) add(`Друк ${tech.name.split(' ')[0].toLowerCase()} 4+4`, sheetsTxt(sheets, 'SRA3'), sheets * SRA3_M2 * tech.rate * 2, tech.id)
      if (coat && coat.id !== COAT_NONE) add(coat.name, `обкладинка · ${formatInt(qty)} шт`, qty * SRA3_M2 * coat.rate, coat.id)
      add('Збирання на скобу', `${formatInt(qty)} шт`, qty * 1.8)
      minutes = 30 + sheets * 0.4 + qty * 0.15
      break
    }
    // ---- pieces: футболки, чашки --------------------------------------------------------------
    case 'tshirt':
    case 'mug': {
      add(mat.name, `${formatInt(qty)} шт`, qty * mat.price, mat.id)
      const printM2 = ((w || 210) * (h || 297)) / 1e6
      if (tech) add(techLabel, `${formatInt(qty)} шт · ${m2(printM2)}`, qty * printM2 * tech.rate * cf, tech.id)
      add('Приладка', `${sets} ${sets === 1 ? 'комплект' : 'комплекти'}`, sets * 60)
      minutes = 10 + qty * (p.templateId === 'tshirt' ? 4 : 3)
      break
    }
  }

  // post-processing (several per item, own quantity parameter)
  for (const po of cfg.postOperations) {
    const op = nom.posts.find((o) => o.id === po.id)
    if (!op) continue
    const k = op.per === 'line' || op.per === 'hole' ? po.qty : 1
    add(op.name, `${formatInt(qty)} шт${op.qtyParam && k !== 1 ? ` × ${po.qty}` : ''}`, qty * k * op.rate, op.id)
    minutes += qty * 0.01 * k
  }
  // customization
  if (cfg.vdp && p.custom.vdp.on) add('Персоналізація (VDP)', `${formatInt(qty)} шт`, qty * VDP_RATE)
  if (cfg.manualImposeQty > 0 && p.custom.manualImpose.on) add('Доробка спуску', `${formatInt(cfg.manualImposeQty)} шт`, cfg.manualImposeQty * IMPOSE_RATE)

  const subtotal = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100
  if (subtotal <= 0) throw new CalcError('Немає цін для вибраних позицій')
  const mult = TIERS.find(([q]) => qty >= q)![1]
  const autoDiscount = Math.round((subtotal * (1 - mult)) / 10) * 10
  const discount = Math.max(0, Math.min(cfg.discount || 0, subtotal - autoDiscount))
  const step = t.rounding ?? 0.1
  const raw = Math.max(t.minSum ?? 0, subtotal - autoDiscount - discount)
  const total = Math.round(Math.round(raw / step) * step * 100) / 100

  const coatTxt = coat && coat.id !== COAT_NONE ? coat.name.toLowerCase().replace('матова ламінація', 'ламінація матова').replace('глянцева ламінація', 'ламінація глянцева') : null
  const cutTxt = cut && cut.id !== CUT_NONE ? (cut.id === 'cut_format' ? 'гільйотина' : cut.name.replace('на ', 'на ').toLowerCase()) : null
  const params = [p.templateId === 'mug' ? '330 мл' : sizeText(cfg), cfg.pages ? `${cfg.pages} с.` : null, chroma?.name, coatTxt, cutTxt, ...cfg.postOperations.map((o) => nom.posts.find((x) => x.id === o.id)?.name.toLowerCase())]
    .filter(Boolean)
    .join(' · ')
  const bw = w + 2 * bleed
  const bh = h + 2 * bleed

  return {
    cartItemDraft: {
      categoryId: p.categoryId,
      cartItemType: 'configured',
      name: [p.name, `· Матеріал: ${mat.name}`, tech && `· Друк: ${tech.name} ${chroma?.name ?? ''}`.trim(), coat && coat.id !== COAT_NONE && `· Покриття: ${coat.name}`, cut && cut.id !== CUT_NONE && `· Порізка: ${cut.name}`]
        .filter(Boolean)
        .join('\n'),
      shortName: p.name,
      amount: qty,
      totalPrice: total.toFixed(2),
      pricedAt: now().toISOString(),
      products: lines.filter((l) => l.refId).map((l) => ({ productId: l.refId!, name: l.label, amount: qty, unit: 'шт', totalPrice: l.amount.toFixed(2) })),
    },
    subtotal,
    autoDiscount,
    discount,
    totalPrice: total,
    unitPrice: Math.round((total / qty) * 100) / 100,
    breakdown: lines,
    minutes: Math.max(5, Math.round(minutes / 5) * 5),
    bleedSize: p.templateId === 'mug' ? '200 × 95 мм' : cfg.size.diameter || cfg.size.radius ? `${bw} × ${bh} мм` : `${bw} × ${bh} мм`,
    params,
    materials: lines.map((l) => ({ name: l.label, qty: l.sub })),
  }
}
