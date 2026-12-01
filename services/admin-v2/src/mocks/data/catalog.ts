/**
 * Mock nomenclature, templates and constructor products (screens/12-constructor, 11-calculator).
 * Prices are placeholders for the fake but deterministic pricing in mocks/calc.
 */
import type {
  CatalogCategory,
  CatalogProduct,
  CatalogTemplate,
  Nomenclature,
  ProductCustomization,
  ProductParam,
  ProductStatus,
  ProductTech,
  TemplateId,
} from '@/types/catalog'

export const CATEGORIES: CatalogCategory[] = [
  { id: 'cat-sheet', name: 'Поліграфія листова', template: 'sheet' },
  { id: 'cat-multi', name: 'Багатосторінкова', template: 'multipage' },
  { id: 'cat-sticker', name: 'Наліпки', template: 'sticker' },
  { id: 'cat-wide', name: 'Широкоформат', template: 'wide' },
  { id: 'cat-textile', name: 'Текстиль', template: 'tshirt' },
  { id: 'cat-souvenir', name: 'Сувенірка', template: 'mug' },
]

/** The 7 templates of Cnst-New (engine with a formula in code; a new one is added only by a developer). */
export const TEMPLATES: CatalogTemplate[] = [
  { id: 'sheet', name: 'Листовий', examples: 'листівки, візитки, флаєри', params: ['size', 'material', 'print', 'chroma', 'coating', 'cut', 'post', 'qty', 'sets'], required: ['size', 'material', 'print', 'qty'] },
  { id: 'multipage', name: 'Багатосторінковий', examples: 'буклети, брошури, книги', params: ['size', 'pages', 'material', 'print', 'chroma', 'coating', 'post', 'qty'], required: ['size', 'pages', 'material', 'qty'] },
  { id: 'sticker', name: 'Наліпки', examples: 'наліпки, етикетки, kiss-cut / die-cut', params: ['size', 'material', 'print', 'chroma', 'coating', 'cut', 'post', 'qty', 'sets'], required: ['size', 'material', 'print', 'cut', 'qty'] },
  { id: 'wide', name: 'Широкоформат', examples: 'постери, банери', params: ['size', 'material', 'print', 'coating', 'cut', 'post', 'qty'], required: ['size', 'material', 'qty'] },
  { id: 'tshirt', name: 'Футболка', examples: 'текстиль, DTF / DTG', params: ['size', 'material', 'print', 'chroma', 'qty', 'sets'], required: ['material', 'print', 'qty'] },
  { id: 'mug', name: 'Чашка', examples: 'сублімація', params: ['material', 'print', 'qty', 'sets'], required: ['material', 'qty'] },
  { id: 'canvas', name: 'Полотно', examples: 'друк на холсті з підрамником', params: ['size', 'material', 'print', 'coating', 'post', 'qty', 'sets'], required: ['size', 'material', 'qty'] },
]

const T = (tech: string, chromas: string[], def = false) => ({ tech, chromas, default: def || undefined })

export const NOMENCLATURE: Nomenclature = {
  groups: ['Плівки самоклейні', 'Папір самоклейний', 'Папір крейдований', 'Банерна тканина', 'Фотопапір', 'Холст', 'Текстиль', 'Кераміка'],
  techs: [
    { id: 'eco', name: 'Екосольвент CMYK', rate: 180 },
    { id: 'toner_cmyk', name: 'Тонерний CMYK', rate: 55 },
    { id: 'toner_wcmy', name: 'Тонерний W+CMY', rate: 85 },
    { id: 'toner_k', name: 'Тонерний K', rate: 22 },
    { id: 'pigment', name: 'Пігментний CMYK', rate: 260 },
    { id: 'dtf', name: 'DTF CMYK+W', rate: 900 },
    { id: 'sublim', name: 'Сублімаційний CMYK', rate: 1200 },
  ],
  chromas: [
    { id: '4+0', name: '4+0', sides: 1 },
    { id: '4+4', name: '4+4', sides: 2 },
    { id: '1+0', name: '1+0', sides: 1 },
    { id: '1+1', name: '1+1', sides: 2 },
    { id: 'W+4+0', name: 'W+4+0', sides: 1 },
  ],
  materials: [
    // Наліпки (Cnst-P-Material, Cnst-P-Print: Тонерний CMYK 5 з 6, W+CMY 3 з 6, K 6 з 6, Екосольвент 2 з 6, Пігментний 1 з 6)
    { id: 'm-vinyl-gloss', name: 'Вініл білий глянцевий · Raflatac', group: 'Плівки самоклейні', unit: 'м²', price: 380, stock: 120, low: 20, thickness: 80, techs: [T('toner_cmyk', ['4+0', '4+4', '1+0'], true), T('toner_k', ['1+0']), T('eco', ['4+0'])], coatings: ['coat_gloss', 'coat_matte', 'coat_soft'] },
    { id: 'm-vinyl-matte', name: 'Вініл білий матовий · Raflatac', group: 'Плівки самоклейні', unit: 'м²', price: 390, stock: 64, low: 20, thickness: 80, techs: [T('toner_cmyk', ['4+0', '4+4', '1+0'], true), T('toner_k', ['1+0']), T('eco', ['4+0'])], coatings: ['coat_gloss', 'coat_matte', 'coat_soft'] },
    { id: 'm-vinyl-clear', name: 'Вініл прозорий · Avery', group: 'Плівки самоклейні', unit: 'м²', price: 420, stock: 6, low: 10, thickness: 70, techs: [T('toner_wcmy', ['W+4+0'], true), T('toner_cmyk', ['4+0']), T('toner_k', ['1+0'])], coatings: ['coat_gloss', 'coat_matte'] },
    { id: 'm-vinyl-silver', name: 'Вініл срібний металізований', group: 'Плівки самоклейні', unit: 'м²', price: 520, stock: 0, low: 10, thickness: 75, techs: [T('toner_wcmy', ['W+4+0'], true), T('toner_cmyk', ['4+0']), T('toner_k', ['1+0'])], coatings: ['coat_gloss'] },
    { id: 'm-label-coated', name: 'Папір самоклейний крейдований', group: 'Папір самоклейний', unit: 'арк.', price: 9.5, stock: 900, low: 100, thickness: 90, techs: [T('toner_cmyk', ['4+0', '1+0'], true), T('toner_k', ['1+0'])], coatings: ['coat_gloss', 'coat_matte'] },
    // no default technology in the nomenclature → validation warning
    { id: 'm-label-design', name: 'Папір самоклейний дизайнерський', group: 'Папір самоклейний', unit: 'арк.', price: 21, stock: 150, low: 50, thickness: 120, techs: [T('pigment', ['4+0']), T('toner_k', ['1+0']), T('toner_wcmy', ['W+4+0'])], coatings: ['coat_matte'] },
    // Листова / багатосторінкова (SRA3)
    { id: 'm-coated-300', name: 'Папір крейдований 300 г/м² · SRA3', group: 'Папір крейдований', unit: 'арк.', price: 6.5, stock: 2000, low: 300, techs: [T('toner_cmyk', ['4+0', '4+4', '1+0', '1+1'], true), T('toner_k', ['1+0', '1+1'])], coatings: ['coat_gloss', 'coat_matte', 'coat_soft', 'coat_uv'] },
    { id: 'm-coated-150', name: 'Папір крейдований 150 г/м² · SRA3', group: 'Папір крейдований', unit: 'арк.', price: 4.2, stock: 3500, low: 300, techs: [T('toner_cmyk', ['4+0', '4+4', '1+0', '1+1'], true), T('toner_k', ['1+0', '1+1'])], coatings: ['coat_gloss', 'coat_matte'] },
    { id: 'm-splendor-300', name: 'Splendorgel 300 г/м² · SRA3', group: 'Папір крейдований', unit: 'арк.', price: 9.8, stock: 420, low: 100, techs: [T('toner_cmyk', ['4+0', '4+4'], true), T('toner_k', ['1+0', '1+1'])], coatings: ['coat_matte', 'coat_soft', 'coat_uv'] },
    // Широкоформат
    { id: 'm-banner-440', name: 'Банер ламінований 440 г/м²', group: 'Банерна тканина', unit: 'м²', price: 120, stock: 300, low: 50, techs: [T('eco', ['4+0'], true)], coatings: [] },
    { id: 'm-banner-510', name: 'Банер литий 510 г/м²', group: 'Банерна тканина', unit: 'м²', price: 160, stock: 140, low: 50, techs: [T('eco', ['4+0'], true)], coatings: [] },
    { id: 'm-mesh', name: 'Сітка банерна', group: 'Банерна тканина', unit: 'м²', price: 95, stock: 80, low: 30, techs: [T('eco', ['4+0'], true)], coatings: [] },
    { id: 'm-photo-satin', name: 'Фотопапір сатин 200 г/м²', group: 'Фотопапір', unit: 'м²', price: 140, stock: 80, low: 20, techs: [T('pigment', ['4+0'], true), T('eco', ['4+0'])], coatings: ['coat_matte'] },
    { id: 'm-canvas', name: 'Холст натуральний 340 г/м²', group: 'Холст', unit: 'м²', price: 420, stock: 40, low: 10, techs: [T('pigment', ['4+0'], true), T('eco', ['4+0'])], coatings: ['coat_matte'] },
    // Футболки / чашки
    { id: 'm-tee-white', name: 'Футболка біла, бавовна 180 г/м²', group: 'Текстиль', unit: 'шт', price: 160, stock: 120, low: 30, techs: [T('dtf', ['W+4+0', '4+0'], true)], coatings: [] },
    { id: 'm-tee-black', name: 'Футболка чорна, бавовна 180 г/м²', group: 'Текстиль', unit: 'шт', price: 175, stock: 60, low: 30, techs: [T('dtf', ['W+4+0'], true)], coatings: [] },
    { id: 'm-mug-330', name: 'Чашка біла 330 мл', group: 'Кераміка', unit: 'шт', price: 85, stock: 200, low: 48, techs: [T('sublim', ['4+0'], true)], coatings: [] },
  ],
  coatings: [
    { id: 'coat_none', name: 'Без покриття', sub: '', rate: 0, per: 'm2' },
    { id: 'coat_gloss', name: 'Глянцева ламінація', sub: '30 мкм', rate: 45, per: 'm2' },
    { id: 'coat_matte', name: 'Матова ламінація', sub: '30 мкм', rate: 50, per: 'm2' },
    { id: 'coat_soft', name: 'Софт-тач', sub: 'ламінація soft-touch', rate: 85, per: 'm2' },
    { id: 'coat_uv', name: 'УФ-лак вибірковий', sub: 'по макету', rate: 25, per: 'm2' },
  ],
  cuts: [
    { id: 'cut_none', name: 'Без порізки', sub: '', rate: 0, per: 'sheet' },
    { id: 'cut_format', name: 'Різка у формат', sub: 'гільйотина / ручний різак · авто', rate: 1.2, per: 'sheet' },
    { id: 'cut_kiss_a3', name: 'Kiss-cut на А3', sub: 'плотер · аркуш А3', rate: 4.8, per: 'sheet' },
    { id: 'cut_kiss_a4', name: 'Kiss-cut на А4', sub: 'плотер · аркуш А4', rate: 3, per: 'sheet' },
    { id: 'cut_die', name: 'Die-cut', sub: 'вирубка штампом · потрібен штамп', rate: 0.15, per: 'pcs', needsStamp: true },
  ],
  posts: [
    { id: 'post_perf', name: 'Перфорація', sub: 'між етикетками', rate: 0.06, per: 'pcs', templates: ['sticker'] },
    { id: 'post_roll', name: 'Намотка в рулон', sub: 'Ø втулки 40 / 76 мм · параметр: Ø втулки', rate: 0.02, per: 'pcs', templates: ['sticker'], qtyParam: { label: 'Ø втулки, мм', min: 40, max: 76, default: 76 } },
    { id: 'post_crease', name: 'Біговка', sub: '1–3 лінії · параметр: к-ть ліній', rate: 0.25, per: 'line', templates: ['sheet', 'multipage'], qtyParam: { label: 'ліній', min: 1, max: 3, default: 1 } },
    { id: 'post_grommet', name: 'Отвір з люверсом', sub: 'кількість, Ø 5 / 10 мм · параметр: к-ть', rate: 4, per: 'hole', templates: ['wide'], qtyParam: { label: 'люверсів', min: 1, max: 40, default: 4 } },
    { id: 'post_round', name: 'Скруглення кутів', sub: 'радіус 3–10 мм · параметр: радіус', rate: 0.05, per: 'pcs', templates: ['sheet'], qtyParam: { label: 'радіус, мм', min: 3, max: 10, default: 5 } },
    { id: 'post_hem', name: 'Проклейка країв', sub: 'по периметру банера', rate: 15, per: 'pcs', templates: ['wide'] },
    { id: 'post_stretch', name: 'Натяжка на підрамник', sub: 'підрамник 2 см', rate: 180, per: 'pcs', templates: ['canvas'] },
  ],
  stamps: [
    { id: 'stamp-round-50', name: 'Штамп «Коло Ø 50 мм»' },
    { id: 'stamp-rect-90x50', name: 'Штамп «90 × 50 мм, R 4»' },
  ],
}

// ---------------------------------------------------------------- products

let seq = 0
const pid = () => `prm-${(++seq).toString(36)}`

const TECH_FULL: ProductTech = {
  bleed: 2,
  safe: 3,
  dpi: 300,
  colorModel: 'cmyk',
  formats: ['PDF', 'TIFF'],
  pagesPerFile: 'one-per-set',
  cutLayer: 'CutContour',
  whiteLayer: 'White',
  tac: 300,
  fontsOutlined: true,
  gap: 3,
  makeready: 2,
  waste: 5,
  minSum: 150,
  rounding: 0.1,
}

const TECH_EMPTY: ProductTech = { ...TECH_FULL, bleed: null, safe: null, dpi: null, formats: [], cutLayer: '', whiteLayer: '', tac: null }

const CUSTOM_DEFAULT: ProductCustomization = {
  vdp: { on: false, formats: ['csv', 'xlsx'], qtyFromRecords: true },
  manualImpose: { on: false },
  numbering: { on: false },
  multiLayouts: { on: true },
}

/** Fully configured parameters per template (seed products, «копія наявного виробу»). */
function fullParams(t: TemplateId): ProductParam[] {
  const size = {
    sheet: { shape: 'rect', min: 50, max: 450, frequent: [[105, 148], [148, 210], [210, 297], [90, 50], [100, 210]], defaultIdx: 0 },
    multipage: { shape: 'rect', min: 100, max: 297, frequent: [[148, 210], [210, 297]], defaultIdx: 0 },
    sticker: { shape: 'circle', min: 20, max: 300, frequent: [[30], [40], [50], [60]], defaultIdx: 2 },
    wide: { shape: 'rect', min: 200, max: 5000, frequent: [[420, 594], [594, 841], [1000, 2000], [3000, 1000]], defaultIdx: 1 },
    tshirt: { shape: 'rect', min: 50, max: 420, frequent: [[210, 297], [297, 420], [100, 100]], defaultIdx: 0 },
    mug: null,
    canvas: { shape: 'rect', min: 200, max: 1500, frequent: [[300, 400], [400, 600], [600, 900]], defaultIdx: 1 },
  }[t]
  const groups: Record<TemplateId, string[]> = {
    sheet: ['Папір крейдований'],
    multipage: ['Папір крейдований'],
    sticker: ['Плівки самоклейні', 'Папір самоклейний'],
    wide: ['Банерна тканина', 'Фотопапір'],
    tshirt: ['Текстиль'],
    mug: ['Кераміка'],
    canvas: ['Холст'],
  }
  const defaultMat: Record<TemplateId, string> = {
    sheet: 'm-coated-300',
    multipage: 'm-coated-150',
    sticker: 'm-vinyl-gloss',
    wide: 'm-banner-440',
    tshirt: 'm-tee-white',
    mug: 'm-mug-330',
    canvas: 'm-canvas',
  }
  const qty: Record<TemplateId, [number[], number, number, number]> = {
    sheet: [[100, 250, 500, 1000, 2000], 500, 50, 50],
    multipage: [[50, 100, 200, 500], 100, 10, 10],
    sticker: [[100, 500, 1000, 2000, 5000], 1000, 50, 50],
    wide: [[1, 2, 5, 10, 20], 1, 1, 1],
    tshirt: [[1, 5, 10, 20, 50], 10, 1, 1],
    mug: [[1, 6, 12, 36], 6, 1, 1],
    canvas: [[1, 2, 5], 1, 1, 1],
  }
  const coat: Record<TemplateId, string[]> = {
    sheet: ['coat_gloss', 'coat_matte', 'coat_soft', 'coat_uv'],
    multipage: ['coat_gloss', 'coat_matte'],
    sticker: ['coat_gloss', 'coat_matte', 'coat_soft'],
    wide: [],
    tshirt: [],
    mug: [],
    canvas: ['coat_matte'],
  }
  const cuts: Record<TemplateId, [string[], string]> = {
    sheet: [['cut_format'], 'cut_format'],
    multipage: [[], ''],
    sticker: [['cut_none', 'cut_format', 'cut_kiss_a3', 'cut_kiss_a4', 'cut_die'], 'cut_kiss_a3'],
    wide: [['cut_none', 'cut_format'], 'cut_format'],
    tshirt: [[], ''],
    mug: [[], ''],
    canvas: [[], ''],
  }
  const posts: Record<TemplateId, string[]> = {
    sheet: ['post_crease', 'post_round'],
    multipage: ['post_crease'],
    sticker: ['post_perf', 'post_roll'],
    wide: ['post_grommet', 'post_hem'],
    tshirt: [],
    mug: [],
    canvas: ['post_stretch'],
  }
  const tpl = TEMPLATES.find((x) => x.id === t)!
  return tpl.params.map((type): ProductParam => {
    switch (type) {
      case 'size':
        return { id: pid(), type, shape: size!.shape as 'circle' | 'rect', input: 'diameter', min: size!.min, max: size!.max, step: 1, frequent: size!.frequent, defaultIdx: size!.defaultIdx }
      case 'material':
        return { id: pid(), type, groups: groups[t], conditions: [], inStockOnly: true, showStock: true, defaultId: defaultMat[t] }
      case 'print':
        return { id: pid(), type, disabled: t === 'sticker' ? ['pigment'] : [] }
      case 'chroma':
        return { id: pid(), type, disabled: t === 'sticker' ? ['toner_cmyk:4+4'] : [] }
      case 'coating':
        return { id: pid(), type, allowed: coat[t], defaultId: 'coat_none' }
      case 'cut':
        return { id: pid(), type, allowed: cuts[t][0], defaultId: cuts[t][1] || null, stampId: t === 'sticker' ? 'stamp-round-50' : null }
      case 'post':
        return { id: pid(), type, allowed: posts[t], defaults: [] }
      case 'qty':
        return { id: pid(), type, presets: qty[t][0], defaultQty: qty[t][1], min: qty[t][2], step: qty[t][3] }
      case 'sets':
        return { id: pid(), type, min: 1, max: 50 }
      case 'pages':
        return { id: pid(), type, presets: [8, 12, 16, 20, 24, 32], defaultPages: 12 }
    }
  })
}

/** «Почати з: порожній виріб» — the template's parameter set without any values. */
export function emptyParams(t: TemplateId): ProductParam[] {
  return fullParams(t).map((p): ProductParam => {
    switch (p.type) {
      case 'size':
        return { ...p, min: null, max: null, frequent: [], defaultIdx: 0 }
      case 'material':
        return { ...p, groups: [], defaultId: null }
      case 'print':
        return { ...p, disabled: [] }
      case 'chroma':
        return { ...p, disabled: [] }
      case 'coating':
        return { ...p, allowed: [], defaultId: 'coat_none' }
      case 'cut':
        return { ...p, allowed: [], defaultId: null, stampId: null }
      case 'post':
        return { ...p, allowed: [], defaults: [] }
      default:
        return p
    }
  })
}

export function newProduct(p: { id: string; name: string; templateId: TemplateId; categoryId: string; by: string; at: string; from?: CatalogProduct }): CatalogProduct {
  const src = p.from
  return {
    id: p.id,
    name: p.name,
    templateId: p.templateId,
    categoryId: p.categoryId,
    status: 'draft',
    calculator: false,
    params: src ? src.params.map((x) => ({ ...structuredClone(x), id: pid() })) : emptyParams(p.templateId),
    custom: structuredClone(src?.custom ?? CUSTOM_DEFAULT),
    tech: structuredClone(src?.tech ?? TECH_EMPTY),
    updatedAt: p.at,
    updatedBy: p.by,
  }
}

const day = (d: number, h = 12) => new Date(2026, 10, d, h, 0).toISOString()

function seedProduct(id: string, name: string, t: TemplateId, categoryId: string, status: ProductStatus, at: string, tweak?: (p: CatalogProduct) => void): CatalogProduct {
  const p: CatalogProduct = {
    id,
    name,
    templateId: t,
    categoryId,
    status,
    calculator: status === 'enabled',
    params: fullParams(t),
    custom: structuredClone({ ...CUSTOM_DEFAULT, vdp: { ...CUSTOM_DEFAULT.vdp, on: t === 'sticker' }, manualImpose: { on: t === 'sticker' } }),
    tech: { ...TECH_FULL, cutLayer: t === 'sticker' ? 'CutContour' : '', whiteLayer: t === 'sticker' ? 'White' : '', bleed: t === 'wide' || t === 'canvas' ? 20 : 2 },
    updatedAt: at,
    updatedBy: 'О. Литвин',
  }
  tweak?.(p)
  return p
}

/** Seed: Cnst-List rows + the sticker products of Calc-Pick. */
export function seedProducts(): CatalogProduct[] {
  seq = 0
  return [
    seedProduct('p-postcards', 'Листівки', 'sheet', 'cat-sheet', 'enabled', day(25, 9)),
    seedProduct('p-bizcards', 'Візитки', 'sheet', 'cat-sheet', 'enabled', day(24), (p) => {
      const s = p.params.find((x) => x.type === 'size')
      if (s?.type === 'size') {
        s.frequent = [[90, 50], [85, 55]]
        s.defaultIdx = 0
      }
      const m = p.params.find((x) => x.type === 'material')
      if (m?.type === 'material') m.defaultId = 'm-splendor-300'
    }),
    seedProduct('p-stickers-round', 'Наліпки круглі', 'sticker', 'cat-sticker', 'enabled', day(23)),
    seedProduct('p-stickers-shaped', 'Наліпки фігурні', 'sticker', 'cat-sticker', 'enabled', day(22), (p) => {
      const s = p.params.find((x) => x.type === 'size')
      if (s?.type === 'size') {
        s.shape = 'contour'
        s.frequent = [[50, 50], [70, 50]]
        s.defaultIdx = 0
      }
      const c = p.params.find((x) => x.type === 'cut')
      if (c?.type === 'cut') c.defaultId = 'cut_kiss_a3'
    }),
    seedProduct('p-labels-a4', 'Етикетки на аркуші А4', 'sticker', 'cat-sticker', 'enabled', day(21), (p) => {
      const s = p.params.find((x) => x.type === 'size')
      if (s?.type === 'size') {
        s.shape = 'rect'
        s.frequent = [[70, 37], [105, 74], [210, 297]]
        s.defaultIdx = 0
      }
      const m = p.params.find((x) => x.type === 'material')
      if (m?.type === 'material') {
        m.groups = ['Папір самоклейний']
        m.defaultId = 'm-label-coated'
      }
    }),
    seedProduct('p-stickers-white', 'Наліпки з білилами на прозорому', 'sticker', 'cat-sticker', 'enabled', day(19), (p) => {
      const m = p.params.find((x) => x.type === 'material')
      if (m?.type === 'material') m.defaultId = 'm-vinyl-clear'
    }),
    seedProduct('p-roll-labels', 'Етикетки в рулоні', 'sticker', 'cat-sticker', 'draft', day(25, 14), (p) => {
      p.tech.cutLayer = ''
    }),
    seedProduct('p-booklets', 'Буклети А4 → А5', 'multipage', 'cat-multi', 'enabled', day(20)),
    seedProduct('p-catalogs', 'Каталоги на скобі', 'multipage', 'cat-multi', 'disabled', new Date(2026, 9, 2, 12).toISOString()),
    seedProduct('p-posters', 'Постери', 'wide', 'cat-wide', 'enabled', day(18), (p) => {
      const m = p.params.find((x) => x.type === 'material')
      if (m?.type === 'material') m.defaultId = 'm-photo-satin'
    }),
    seedProduct('p-banners', 'Банери з люверсами', 'wide', 'cat-wide', 'enabled', day(15), (p) => {
      const pp = p.params.find((x) => x.type === 'post')
      if (pp?.type === 'post') pp.defaults = ['post_grommet']
    }),
    seedProduct('p-tees', 'Футболки DTF', 'tshirt', 'cat-textile', 'draft', day(24, 17)),
    seedProduct('p-mugs', 'Чашки 330 мл', 'mug', 'cat-souvenir', 'enabled', day(12)),
    seedProduct('p-canvas', 'Полотно на підрамнику', 'canvas', 'cat-wide', 'disabled', new Date(2026, 8, 1, 12).toISOString()),
    seedProduct('p-newyear', 'Листівки новорічні 2025', 'sheet', 'cat-sheet', 'archived', new Date(2026, 0, 15, 12).toISOString()),
  ]
}
