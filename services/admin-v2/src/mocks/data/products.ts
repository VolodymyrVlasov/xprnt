/**
 * Seed of the product constructor (docs/admin-design/specs/16-cnst.md, boards Cnst-* of 23.12.2026).
 * Templates give the starting params, code and tech of a new product; products copy them.
 * Group and item ids are the nomenclature seed's (mocks/data/nomenclature.ts).
 */
import { templateView } from './calcViews'
import { TEMPLATE_CODE } from '@/lib/calculation/templates'
import type {
  Calculation,
  CoatingConfig,
  Extra,
  MaterialConfig,
  OptionsConfig,
  Param,
  PartParam,
  Product,
  ProductTemplate,
  SizeField,
  SizeParam,
  SizePreset,
  Tech,
  TemplateKey,
  WorkGroup,
  WorkOption,
} from '@/features/constructor/types'

export const TEMPLATE_NAME: Record<TemplateKey, string> = {
  sheet: 'Листовий',
  booklet: 'Багатосторінковий',
  sticker: 'Наліпки',
  wide: 'Широкоформат',
  tshirt: 'Футболка',
  cup: 'Чашка',
  canvas: 'Полотно',
}

// ---------------------------------------------------------------- builders
const field = (enabled: boolean, min: number, max: number, step = 1): SizeField => ({ enabled, min, max, step })
const preset = (name: string, width: number, height: number, diameter = 0, radius = 0): SizePreset => ({ name, width, height, diameter, radius })
const mat = (groupIds: string[], defaultItemId: number | null): MaterialConfig => ({ groups: groupIds.map((groupId) => ({ groupId, excludedItemIds: [] })), defaultItemId, onlyInStock: false, showStock: true })
const opts = (defaultOptionKey: string | null, required = true): OptionsConfig => ({ disabledOptionKeys: [], order: [], defaultOptionKey, required })
const coat = (allowDifferentSides = true): CoatingConfig => ({ disabledItemIds: [], order: [], allowDifferentSides, defaultItemId: null })
const work = (groupId: string, w: Partial<WorkGroup> = {}): WorkGroup => ({ groupId, excludedItemIds: [], defaultItemId: null, per: 'item', askCount: false, maxCount: 10, defaultCount: 1, dataFile: false, repeatable: false, options: [], ...w })
const ask = (optionId: string, paramIds: string[], w: Partial<WorkOption> = {}): WorkOption => ({ optionId, enabled: true, paramIds, defaultParamId: paramIds[0] ?? null, ...w })
const qty = (min: number, max: number, step: number, def: number, presets: number[] = []) => ({ min, max, step, default: def, multiRun: { enabled: presets.length > 0, presets } })

function size(presets: SizePreset[], f: Partial<SizeParam['fields']>, min = 50, max = 440): SizeParam {
  return {
    type: 'size',
    fields: { width: field(true, min, max), height: field(true, min, max), diameter: field(false, 20, 300), radius: field(false, 0, 20), ...f },
    presets,
    defaultPreset: presets.length ? 0 : null,
    allowCustom: true,
  }
}

const part = (type: PartParam['type'], p: Omit<PartParam, 'type'>): PartParam => ({ type, ...p })

function tech(t: Partial<Tech> = {}): Tech {
  return {
    bleedMm: 2,
    gapMm: 2,
    makeready: 2,
    rotate: true,
    safeMm: 2,
    sizeToleranceMm: 1,
    minDpi: 300,
    tacMax: 300,
    fonts: 'outlinedOrEmbedded',
    orientation: 'any',
    colorModels: ['cmyk', 'rgbToCmyk'],
    formats: ['pdf', 'tiff', 'jpg', 'png'],
    springZoneMm: 10,
    rules: [],
    ...t,
  }
}

// ---------------------------------------------------------------- template params
const SHEET_PRESETS = [preset('A6', 148, 105), preset('A5', 210, 148), preset('Єврофлаєр', 210, 99), preset('Візитка', 90, 50)]
const POST = () => ({ type: 'post' as const, groups: [
    work('g-crease', { options: [ask('op-fold', ['v'])] }),
    work('g-perf'),
    work('g-round', { options: [ask('op-corners', ['all'])] }),
    // each hole is a separate row with its own place (26.12.2026)
    work('g-drill', { repeatable: true, options: [ask('op-place', ['tl', 't', 'tr', 'r', 'b', 'l'], { defaultParamId: 'l', edgeMm: 10 })] }),
  ],
})
const CUSTOM = () => ({ type: 'custom' as const, groups: [work('g-personal', { dataFile: true }), work('g-numbering', { dataFile: true }), work('g-handwork', { per: 'order', askCount: true, maxCount: 8, defaultCount: 1 })] })

function templateParams(key: TemplateKey): Param[] {
  switch (key) {
    case 'sheet':
      return [
        size(SHEET_PRESETS, {}),
        { type: 'material', ...mat(['g-mondi', 'g-design', 'g-client'], 1843) },
        { type: 'print', ...opts('CMYK 4+4') },
        { type: 'cut', ...opts('Різка у формат') },
        { type: 'coating', ...coat() },
        POST(),
        CUSTOM(),
        { type: 'quantity', ...qty(10, 10000, 10, 100, [100, 200, 500, 1000]) },
        { type: 'sets', min: 1, max: 1000, step: 1, default: 1, multiRun: { enabled: false, presets: [] } },
      ]
    case 'sticker':
      return [
        size([preset('Ø 50', 0, 0, 50), preset('Ø 70', 0, 0, 70), preset('Ø 100', 0, 0, 100)], { width: field(false, 20, 300), height: field(false, 20, 300), diameter: field(true, 20, 300) }, 20, 300),
        { type: 'material', ...mat(['g-vinyl', 'g-raflatac', 'g-oracal'], 3301) },
        { type: 'print', ...opts('CMYK 4+0') },
        { type: 'cut', ...opts('Kiss-cut'), disabledOptionKeys: ['Стікерпак'] },
        { type: 'coating', ...coat(false) },
        CUSTOM(),
        { type: 'quantity', ...qty(10, 100000, 10, 1000, [500, 1000, 2000]) },
        { type: 'sets', min: 1, max: 1000, step: 1, default: 1, multiRun: { enabled: false, presets: [] } },
      ]
    case 'wide':
      return [
        size([preset('A2', 420, 594), preset('A1', 594, 841), preset('A0', 841, 1189)], {}, 100, 5000),
        { type: 'material', ...mat(['g-poster'], 2210) },
        { type: 'print', ...opts('Пігментний 4+0') },
        { type: 'cut', ...opts('Різка рулону', false) },
        { type: 'coating', ...coat(false) },
        { type: 'quantity', ...qty(1, 1000, 1, 1, [1, 5, 10]) },
        { type: 'sets', min: 1, max: 1000, step: 1, default: 1, multiRun: { enabled: false, presets: [] } },
      ]
    case 'booklet':
      return [
        size([preset('A5', 148, 210), preset('A4', 210, 297), preset('Квадрат', 210, 210)], {}, 100, 320),
        part('cover', { optional: false, pages: { min: 4, max: 4, step: 4, default: 4 }, material: mat(['g-mondi', 'g-design'], 1843), print: opts('CMYK 4+4'), coating: coat() }),
        part('block', { optional: false, pages: { min: 8, max: 300, step: 2, default: 32 }, material: mat(['g-mondi'], 1839), print: opts('CMYK 4+4'), coating: coat() }),
        part('insert', { optional: true, pages: { min: 2, max: 16, step: 2, default: 4 }, material: mat(['g-mondi', 'g-design'], 1842), print: opts('CMYK 4+4'), coating: null }),
        {
          type: 'binding',
          items: [
            { itemId: 3080, enabled: true, type: 'staple', minPages: 8, maxPages: 64, multiple: 4 },
            { itemId: 3081, enabled: true, type: 'spring', minPages: 8, maxPages: 300, multiple: 2 },
            { itemId: 3082, enabled: true, type: 'glue', minPages: 24, maxPages: 400, multiple: 2 },
          ],
          defaultItemId: 3080,
        },
        POST(),
        CUSTOM(),
        { type: 'sets', ...qty(10, 5000, 10, 50, [50, 100, 200]) },
      ]
    case 'tshirt':
      return [
        {
          type: 'shirt',
          groups: [{ groupId: 'g-tshirts', excludedItemIds: [] }],
          attributes: [
            { key: 'Модель', placement: 'choice', disabledValues: [], default: 'Класична' },
            { key: 'Колір', placement: 'choice', disabledValues: [], default: 'Біла' },
            { key: 'Стать', placement: 'rows', disabledValues: [], default: 'Чоловіча' },
            { key: 'Розмір', placement: 'columns', disabledValues: [], default: 'M' },
          ],
          defaultItemId: null,
          groupFieldName: '',
        },
        {
          type: 'places',
          items: [
            { key: 'front', enabled: true, maxWidth: 350, maxHeight: 450 },
            { key: 'back', enabled: true, maxWidth: 350, maxHeight: 450 },
            { key: 'sleeveLeft', enabled: true, maxWidth: 100, maxHeight: 100 },
            { key: 'sleeveRight', enabled: true, maxWidth: 100, maxHeight: 100 },
          ],
          presets: [{ name: 'A4', width: 210, height: 297 }, { name: 'A5', width: 148, height: 210 }, { name: 'A6', width: 105, height: 148 }, { name: 'Логотип', width: 100, height: 100 }],
          defaultKeys: ['front'],
          defaultPreset: 0,
          allowCustom: true,
        },
        { type: 'print', ...opts('DTF') },
        { type: 'quantity', ...qty(1, 1000, 1, 10) },
      ]
    case 'cup':
      return [
        {
          type: 'cup',
          groups: [
            { groupId: 'g-mugs180', excludedItemIds: [] },
            { groupId: 'g-mugs', excludedItemIds: [] },
            { groupId: 'g-mugs425', excludedItemIds: [] },
          ],
          attributes: [{ key: 'Колір', placement: 'choice', disabledValues: [], default: null }],
          defaultItemId: 3418,
          groupFieldName: 'Обʼєм',
        },
        { type: 'quantity', ...qty(1, 1000, 1, 10, [10, 50, 100]) },
      ]
    case 'canvas':
      return [
        { ...size([preset('', 300, 400), preset('', 400, 600), preset('', 600, 900)], {}, 200, 1500), defaultPreset: 1 },
        { type: 'material', ...mat(['g-canvas'], 3089) },
        { type: 'print', ...opts('Пігментний 4+0') },
        { type: 'stretch', default: true, wrapMm: 40, frames: [{ itemId: 3093, enabled: true }, { itemId: 3094, enabled: true }], defaultFrameId: 3093 },
        { type: 'fixing', items: [{ itemId: 3095, enabled: true }, { itemId: 3096, enabled: true }, { itemId: 3097, enabled: false }], defaultItemId: 3096 },
        { type: 'quantity', ...qty(1, 100, 1, 1, [1, 5, 10]) },
        { type: 'sets', min: 1, max: 100, step: 1, default: 1, multiRun: { enabled: false, presets: [] } },
      ]
  }
}

const TEMPLATE_EXTRAS: Record<TemplateKey, Extra[]> = {
  sheet: [],
  booklet: [],
  sticker: [{ name: 'minCut', itemId: 3087 }],
  wide: [],
  tshirt: [
    { name: 'film', itemId: 3088 },
    { name: 'press', itemId: 3086 },
  ],
  cup: [],
  canvas: [],
}

function templateTech(key: TemplateKey): Tech {
  switch (key) {
    case 'sticker':
      return tech({
        formats: ['pdf'],
        fonts: 'outlined',
        rules: [
          { id: 'r1', optionKey: 'cut:Kiss-cut', requirement: 'cutLayer', value: 'CutContour', level: 'error' },
          { id: 'r2', optionKey: 'cut:Die-cut', requirement: 'cutLayer', value: 'CutContour', level: 'error' },
          { id: 'r3', optionKey: 'cut:Стікерпак', requirement: 'cutLayer', value: 'CutContour', level: 'error' },
          { id: 'r4', optionKey: 'print:W+CMY 4+0', requirement: 'whiteLayer', value: 'White', level: 'error' },
          { id: 'r5', optionKey: 'cut:Стікерпак', requirement: 'itemGap', value: '3', level: 'warning' },
        ],
      })
    case 'wide':
      return tech({ makeready: 0, minDpi: 150, sizeToleranceMm: 2 })
    case 'tshirt':
      return tech({ bleedMm: 0, gapMm: 0, makeready: 0, safeMm: 0, colorModels: ['cmyk'], formats: ['png', 'pdf'] })
    case 'cup':
      return tech({ bleedMm: 0, gapMm: 0, makeready: 0, safeMm: 3, formats: ['pdf', 'jpg'] })
    case 'canvas':
      return tech({ bleedMm: 0, gapMm: 0, makeready: 0, minDpi: 150, safeMm: 10, colorModels: ['cmyk'], formats: ['pdf', 'tiff'] })
    case 'booklet':
      return tech({ formats: ['pdf'], fonts: 'outlined' })
    default:
      return tech({ formats: ['pdf', 'jpg'], fonts: 'outlined' })
  }
}

export const TEMPLATE_KEYS: TemplateKey[] = ['sheet', 'booklet', 'sticker', 'wide', 'tshirt', 'cup', 'canvas']

export function templateCalculation(key: TemplateKey): Calculation {
  return { code: TEMPLATE_CODE[key], isDefault: true, extras: structuredClone(TEMPLATE_EXTRAS[key]), examples: [] }
}

export function productTemplates(): ProductTemplate[] {
  return TEMPLATE_KEYS.map((key) => ({ key, name: TEMPLATE_NAME[key], params: templateParams(key), calculation: templateCalculation(key), tech: templateTech(key), view: templateView(key) }))
}

// ---------------------------------------------------------------- products of Cnst-List
interface Seed {
  name: string
  key: TemplateKey
  categoryId: string
  status: Product['status']
  /** days before today */
  ago: number
  tweak?: (p: Product) => void
}

const STICKER_RECT = [preset('70 × 50', 70, 50), preset('50 × 50', 50, 50), preset('90 × 50', 90, 50), preset('100 × 70', 100, 70)]
/** a sticker shape is a separate product: width × height instead of the diameter of the template */
function stickerShape(p: Product, presets: SizePreset[], quantity: number, rounded = false) {
  p.params = p.params.map((x) => {
    if (x.type === 'size') return size(presets, { radius: field(rounded, 1, 50) }, 20, 420)
    if (x.type === 'quantity') return { ...x, default: quantity, multiRun: { enabled: true, presets: [100, 500, 1000] } }
    return x
  })
}

const SEEDS: Seed[] = [
  { name: 'Листівки', key: 'sheet', categoryId: 'cat-sheet', status: 'enabled', ago: 0 },
  {
    name: 'Візитки',
    key: 'sheet',
    categoryId: 'cat-sheet',
    status: 'enabled',
    ago: 30,
    tweak: (p) => {
      const s = p.params.find((x) => x.type === 'size') as SizeParam
      s.defaultPreset = 3
    },
  },
  { name: 'Наліпки круглі', key: 'sticker', categoryId: 'cat-sticker', status: 'enabled', ago: 31 },
  { name: 'Етикетки в рулоні', key: 'sticker', categoryId: 'cat-sticker', status: 'draft', ago: 0 },
  { name: 'Буклети А4 → А5', key: 'booklet', categoryId: 'cat-multi', status: 'enabled', ago: 34 },
  { name: 'Каталоги на скобі', key: 'booklet', categoryId: 'cat-multi', status: 'disabled', ago: 83 },
  { name: 'Постери', key: 'wide', categoryId: 'cat-wide', status: 'enabled', ago: 36 },
  { name: 'Банери з люверсами', key: 'wide', categoryId: 'cat-wide', status: 'enabled', ago: 39 },
  { name: 'Футболки DTF', key: 'tshirt', categoryId: 'cat-textile', status: 'enabled', ago: 1 },
  { name: 'Чашки', key: 'cup', categoryId: 'cat-souvenir', status: 'enabled', ago: 42 },
  { name: 'Полотно на підрамнику', key: 'canvas', categoryId: 'cat-wide', status: 'enabled', ago: 114 },
  { name: 'Флаєри А5', key: 'sheet', categoryId: 'cat-sheet', status: 'enabled', ago: 44 },
  { name: 'Запрошення', key: 'sheet', categoryId: 'cat-sheet', status: 'enabled', ago: 47 },
  { name: 'Сертифікати', key: 'sheet', categoryId: 'cat-sheet', status: 'disabled', ago: 51 },
  { name: 'Меню', key: 'sheet', categoryId: 'cat-sheet', status: 'draft', ago: 2 },
  { name: 'Бирки', key: 'sheet', categoryId: 'cat-sheet', status: 'enabled', ago: 55 },
  { name: 'Стікери фігурні', key: 'sticker', categoryId: 'cat-sticker', status: 'enabled', ago: 58 },
  {
    name: 'Стікерпаки',
    key: 'sticker',
    categoryId: 'cat-sticker',
    status: 'enabled',
    ago: 62,
    tweak: (p) => {
      stickerShape(p, [preset('A6', 105, 148), preset('A5', 148, 210), preset('A4', 210, 297)], 100)
      const cut = p.params.find((x) => x.type === 'cut')
      if (cut?.type === 'cut') Object.assign(cut, { disabledOptionKeys: ['Kiss-cut', 'Die-cut'], defaultOptionKey: 'Стікерпак' })
      const material = p.params.find((x) => x.type === 'material')
      if (material?.type === 'material') Object.assign(material, mat(['g-raflatac'], 3300))
      // a real order (26.12.2026): A6, 100 pcs → 13 sheets, 146 m, 833 ₴
      p.calculation.examples = [
        {
          id: 'ex-pack-a6',
          label: 'A6 · 100 шт',
          values: { size: { preset: 0, width: 105, height: 148, diameter: 0, radius: 0 }, materialId: 3300, printKey: 'CMYK 4+0', cutKey: 'Стікерпак', coatingFrontId: null, coatingBackId: null, custom: [], quantity: 100, sets: 1 },
          expected: 833,
          prices: {},
        },
      ]
    },
  },
  {
    name: 'Брошури на пружині',
    key: 'booklet',
    categoryId: 'cat-multi',
    status: 'enabled',
    ago: 3,
    tweak: (p) => {
      for (const x of p.params) {
        if (x.type === 'binding') x.defaultItemId = 3081
        if (x.type === 'block') x.pages.default = 48
      }
    },
  },
  { name: 'Плакати А1', key: 'wide', categoryId: 'cat-wide', status: 'enabled', ago: 66 },
  { name: 'Наліпки на авто', key: 'wide', categoryId: 'cat-wide', status: 'draft', ago: 5 },
  { name: 'Футболки DTG', key: 'tshirt', categoryId: 'cat-textile', status: 'disabled', ago: 70 },
  {
    name: 'Чашки 425 мл',
    key: 'cup',
    categoryId: 'cat-souvenir',
    status: 'draft',
    ago: 6,
    tweak: (p) => {
      const cup = p.params.find((x) => x.type === 'cup')
      if (cup?.type === 'cup') Object.assign(cup, { groups: [{ groupId: 'g-mugs425', excludedItemIds: [] }], defaultItemId: 3421, groupFieldName: '' })
    },
  },
  { name: 'Фото на полотні', key: 'canvas', categoryId: 'cat-wide', status: 'enabled', ago: 75 },
  { name: 'Стікери прямокутні', key: 'sticker', categoryId: 'cat-sticker', status: 'enabled', ago: 76, tweak: (p) => stickerShape(p, STICKER_RECT, 500) },
  {
    name: 'Стікери заокруглені',
    key: 'sticker',
    categoryId: 'cat-sticker',
    status: 'enabled',
    ago: 77,
    tweak: (p) =>
      stickerShape(
        p,
        STICKER_RECT.map((x) => ({ ...x, radius: 5 })),
        500,
        true,
      ),
  },
]

export const PRODUCT_AUTHOR = 'О. Литвин'

export function seedConstructorProducts(today: Date): Product[] {
  const templates = productTemplates()
  return SEEDS.map((s, i) => {
    const t = templates.find((x) => x.key === s.key)!
    const at = new Date(today.getTime() - s.ago * 86_400_000 - i * 3_600_000)
    const p: Product = {
      id: `pr-${String(i + 1).padStart(3, '0')}`,
      name: s.name,
      categoryId: s.categoryId,
      templateKey: s.key,
      description: '',
      status: s.status,
      imageId: null,
      icon: null,
      params: structuredClone(t.params),
      calculation: structuredClone(t.calculation),
      tech: structuredClone(t.tech),
      view: structuredClone(t.view),
      updatedAt: at.toISOString(),
      updatedBy: PRODUCT_AUTHOR,
    }
    s.tweak?.(p)
    return p
  })
}
