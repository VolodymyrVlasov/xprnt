/**
 * Seed of the «Номенклатура» section (docs/admin-design/screens/Nom-* boards, 16.12.2026).
 * Mondi ColorCopy costs are chosen so the tier prices are exactly the ones on Nom-List.
 */
import { SCHEME_PARAMS } from '@/features/nomenclature/options'
import type { Finishing, Group, GroupOption, Item, Movement, NomNode, Roll, RollParams, Supplier, Swatches, Tier, Unit } from '@/features/nomenclature/types'

const tiers = (mult: number[], round: number[] = [5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]): Tier[] => mult.map((m, i) => ({ mult: m, round: round[i] ?? 1 }))

export const FX = { EUR: 55, USD: 50, UAH: 1 }

export const SUPPLIERS: Supplier[] = [
  { id: 'sp-pmu', name: 'ПМУ' },
  { id: 'sp-papirus', name: 'Папірус Україна' },
  { id: 'sp-fedrigoni', name: 'Fedrigoni' },
  { id: 'sp-antalis', name: 'Antalis Україна' },
  { id: 'sp-igepa', name: 'Igepa Україна' },
  { id: 'sp-ritrama', name: 'Ritrama Україна' },
  { id: 'sp-print', name: 'Принт-Сервіс' },
]

// ---------------------------------------------------------------- tree
const f = (id: string, name: string, parentId: string | null, order: number, description = ''): NomNode => ({ id, parentId, kind: 'folder', name, description, order })

export const FOLDERS: NomNode[] = [
  f('f-materials', 'Матеріали', null, 0, 'Папір, картон, самоклейка й рулонні матеріали.'),
  f('f-paper', 'Папір', 'f-materials', 0),
  f('f-carton', 'Картон', 'f-materials', 1),
  f('f-selfadh', 'Самоклейка', 'f-materials', 2),
  f('f-wide', 'Широкоформат', 'f-materials', 3),
  f('f-coat', 'Покриття', null, 1),
  f('f-cut', 'Порізка', null, 2),
  f('f-post', 'Постдрук', null, 3),
  f('f-goods', 'Товари', null, 4),
  f('f-custom', 'Кастомізація', null, 5),
  f('f-canvas', 'Полотно й оформлення', null, 6),
]

const SHEET_STD = [4.1, 3.1, 2.1, 1.8, 1.8, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3]
const WIDE = [3.6, 3.2, 2.8, 2.6, 2.4, 2.3, 2.2, 2.1, 2.0, 2.0, 1.9]
const POST = [3, 2.6, 2.2, 2, 1.9, 1.8, 1.7, 1.6, 1.5, 1.5, 1.4]
const NO_FINISH: Finishing = { print: [], cut: [], coatings: [] }

export const POSTER_ROLL: RollParams = { loadMm: 70, layoutMarginMm: 20, sideMarginMm: 5, rollWasteMm: 750 }
const RITRAMA_ROLL: RollParams = { loadMm: 350, layoutMarginMm: 20, sideMarginMm: 5, rollWasteMm: 750 }

interface GroupSeed {
  id: string
  name: string
  folderId: string
  unit: Unit
  mult?: number[]
  round?: number[]
  description?: string
  finishing?: Finishing
  roll?: RollParams
  priceFrom?: string
  /** DRY_LABEL, h */
  dry?: number
  /** characteristics of the items (constructor: shirts, cups) */
  attributes?: string[]
  swatches?: Swatches
  /** coating groups: 2 = 1+1, 1 = 1+0 */
  sides?: number
  options?: GroupOption[]
}

// ---- goods (boards Cnst-Desk-Cup, Cnst-Desk-Shirt, 26.12.2026): cup colours, print fields and prices are of paperfox.com.ua/mug-print
const CUP_COLORS: Record<string, string[]> = {
  Біла: ['#ffffff'],
  Жовта: ['#f6c915'],
  Рожева: ['#ee7fae'],
  Чорна: ['#1f1f22'],
  Бордо: ['#6b1530'],
  Помаранчева: ['#f07f1a'],
  Блакитна: ['#5fb8e6'],
  Зелена: ['#1d7a3e'],
  Червона: ['#cf1f2b'],
  Синя: ['#1b2a78'],
  Салатова: ['#77bd2b'],
  Хамелеон: ['#1f1f22', '#ffffff'],
}
const SHIRT_COLORS: Record<string, string[]> = { Біла: ['#ffffff'], Чорна: ['#1f1f22'], Кольорова: ['#cf1f2b', '#f6c915', '#1d7a3e', '#1b2a78'] }
const cups = (id: string, ml: number): GroupSeed => ({ id, name: `Чашки ${ml} мл`, folderId: 'f-goods', unit: 'pcs', attributes: ['Колір'], swatches: { Колір: CUP_COLORS } })
const FLAT = Array(11).fill(1.5) as number[]

// ---- group options (Nom-Group-Options, 26.12.2026)
const option = (id: string, name: string, scheme: GroupOption['scheme']): GroupOption => ({ id, name, scheme, params: structuredClone(SCHEME_PARAMS[scheme]) })
const PLACE = option('op-place', 'Місце', 'point')
const FOLD = option('op-fold', 'Напрямок', 'line')
const CORNERS = option('op-corners', 'Кути', 'corners')

const SHEET_PRINT: Finishing = {
  print: [{ equipmentId: 'eq-4065', modes: ['cmyk40', 'cmyk44', 'k10'] }],
  cut: [{ equipmentId: 'eq-6560', modes: ['format'] }],
  coatings: [],
}

const GROUP_SEEDS: GroupSeed[] = [
  {
    id: 'g-mondi',
    name: 'Mondi ColorCopy',
    folderId: 'f-paper',
    unit: 'sheet',
    mult: SHEET_STD,
    description: 'Білий папір Mondi Color Copy для цифрового друку, аркуші SRA3, 90–350 г/м². Ціна — за аркуш, поріг — за кількістю аркушів у замовленні.',
    finishing: {
      print: [{ equipmentId: 'eq-4065', modes: ['cmyk40', 'cmyk44', 'k10'] }],
      cut: [
        { equipmentId: 'eq-6560', modes: ['format'] },
        { equipmentId: 'eq-plotter', modes: ['die'] },
      ],
      coatings: [
        { groupId: 'g-hot', variants: [] },
        { groupId: 'g-foil', variants: [] },
      ],
    },
  },
  { id: 'g-dns', name: 'DNS Color Print', folderId: 'f-paper', unit: 'sheet', mult: SHEET_STD, finishing: SHEET_PRINT },
  { id: 'g-upm', name: 'UPM Finesse', folderId: 'f-paper', unit: 'sheet', mult: SHEET_STD, finishing: SHEET_PRINT },
  {
    id: 'g-colorplan',
    name: 'Colorplan',
    folderId: 'f-paper',
    unit: 'sheet',
    mult: [3.4, 2.8, 2.2, 1.9, 1.8, 1.7, 1.6, 1.5, 1.5, 1.4, 1.4],
    description: 'Дизайнерський кольоровий папір Fedrigoni Colorplan, SRA3.',
    finishing: { ...SHEET_PRINT, cut: [{ equipmentId: 'eq-6560', modes: ['format'] }, { equipmentId: 'eq-plotter', modes: ['die'] }] },
  },
  { id: 'g-kraft', name: 'Крафт-картон', folderId: 'f-paper', unit: 'sheet', mult: SHEET_STD, finishing: SHEET_PRINT },
  { id: 'g-design', name: 'Дизайнерський картон', folderId: 'f-carton', unit: 'sheet', mult: SHEET_STD, finishing: SHEET_PRINT },
  {
    id: 'g-oracal',
    name: 'Oracal 641', dry: 12,
    folderId: 'f-selfadh',
    unit: 'sheet',
    mult: SHEET_STD,
    finishing: { print: [{ equipmentId: 'eq-c8000w', modes: ['wcmy40'] }], cut: [{ equipmentId: 'eq-plotter', modes: ['kiss', 'die', 'pack'] }], coatings: [] },
  },
  {
    id: 'g-raflatac',
    name: 'Raflatac', dry: 12,
    folderId: 'f-selfadh',
    unit: 'sheet',
    mult: SHEET_STD,
    finishing: { print: [{ equipmentId: 'eq-4065', modes: ['cmyk40'] }], cut: [{ equipmentId: 'eq-plotter', modes: ['kiss', 'die', 'pack'] }], coatings: [{ groupId: 'g-stickerlam', variants: [] }] },
  },
  {
    id: 'g-vinyl',
    name: 'Вініл', dry: 12,
    folderId: 'f-selfadh',
    unit: 'sheet',
    mult: SHEET_STD,
    finishing: { print: [{ equipmentId: 'eq-4065', modes: ['cmyk40'] }], cut: [{ equipmentId: 'eq-plotter', modes: ['kiss', 'die', 'pack'] }], coatings: [{ groupId: 'g-stickerlam', variants: [] }] },
  },
  {
    id: 'g-client',
    name: 'Матеріал замовника',
    folderId: 'f-paper',
    unit: 'sheet',
    mult: SHEET_STD,
    description: 'Папір, який приніс клієнт: ціна 0, у калькуляторі сайту не показується.',
    finishing: { ...SHEET_PRINT, coatings: [{ groupId: 'g-hot', variants: [] }] },
  },
  {
    id: 'g-poster',
    name: 'Постерний папір', dry: 2,
    folderId: 'f-wide',
    unit: 'm2',
    mult: WIDE,
    description: 'Папір для інтерʼєрного друку на TM-350, рулони 610 і 914 мм. Ціна за м², поріг — за площею замовлення.',
    roll: POSTER_ROLL,
    finishing: {
      print: [{ equipmentId: 'eq-tm350', modes: ['std'] }],
      cut: [{ equipmentId: 'eq-roller', modes: ['format'] }],
      coatings: [{ groupId: 'g-cold', variants: [] }],
    },
  },
  {
    id: 'g-ritrama',
    name: 'Ritrama RI-145',
    folderId: 'f-wide',
    unit: 'm2',
    mult: WIDE,
    roll: RITRAMA_ROLL,
    finishing: { print: [{ equipmentId: 'eq-tm350', modes: ['std'] }], cut: [{ equipmentId: 'eq-roller', modes: ['format'] }], coatings: [] },
  },
  { id: 'g-banner', name: 'Банер', folderId: 'f-wide', unit: 'm2', mult: WIDE, roll: POSTER_ROLL, finishing: { print: [{ equipmentId: 'eq-tm350', modes: ['std'] }], cut: [], coatings: [] } },
  { id: 'g-film', name: 'Плівка', folderId: 'f-wide', unit: 'm2', mult: WIDE, roll: POSTER_ROLL, finishing: { print: [{ equipmentId: 'eq-tm350', modes: ['std'] }], cut: [], coatings: [] } },
  { id: 'g-hot', name: 'Гаряча ламінація', folderId: 'f-coat', unit: 'sheet', mult: POST, sides: 2 },
  { id: 'g-cold', name: 'Холодна ламінація', folderId: 'f-coat', unit: 'm2', mult: POST, dry: 4, sides: 1 },
  { id: 'g-stickerlam', name: 'Ламінація самоклейки', folderId: 'f-coat', unit: 'sheet', mult: POST, sides: 1 },
  { id: 'g-envelope', name: 'Конвертна ламінація', folderId: 'f-coat', unit: 'sheet', mult: POST, sides: 2 },
  { id: 'g-foil', name: 'Фольга', folderId: 'f-coat', unit: 'sheet', mult: POST, sides: 1 },
  { id: 'g-cutformat', name: 'Різка у формат', folderId: 'f-cut', unit: 'op', mult: POST },
  { id: 'g-plotcut', name: 'Плотерна різка', folderId: 'f-cut', unit: 'mp', mult: POST },
  { id: 'g-packs', name: 'Стікерпаки', folderId: 'f-cut', unit: 'pcs', mult: POST },
  { id: 'g-post', name: 'Постдрук', folderId: 'f-post', unit: 'pcs', mult: POST },
  // constructor seeds (23.12.2026): post-press works, customisation, goods with characteristics, DTF, canvas
  { id: 'g-crease', name: 'Бігування', folderId: 'f-post', unit: 'pcs', mult: POST, options: [FOLD] },
  { id: 'g-perf', name: 'Перфорація', folderId: 'f-post', unit: 'pcs', mult: POST },
  { id: 'g-round', name: 'Заокруглення кутів', folderId: 'f-post', unit: 'pcs', mult: POST, options: [CORNERS] },
  { id: 'g-drill', name: 'Свердління отворів', folderId: 'f-post', unit: 'pcs', mult: POST, options: [PLACE] },
  { id: 'g-binding', name: 'Скріплення', folderId: 'f-post', unit: 'pcs', mult: POST },
  { id: 'g-personal', name: 'Персоналізація', folderId: 'f-custom', unit: 'pcs', mult: POST },
  { id: 'g-numbering', name: 'Нумерація', folderId: 'f-custom', unit: 'pcs', mult: POST },
  { id: 'g-handwork', name: 'Ручні роботи', folderId: 'f-custom', unit: 'op', mult: POST },
  {
    id: 'g-tshirts',
    name: 'Футболки',
    folderId: 'f-goods',
    unit: 'pcs',
    mult: FLAT,
    attributes: ['Модель', 'Колір', 'Стать', 'Розмір'],
    swatches: { Колір: SHIRT_COLORS },
    finishing: { print: [{ equipmentId: 'eq-dtg', modes: ['dtg'] }, { equipmentId: 'eq-dtf', modes: ['dtf'] }], cut: [], coatings: [] },
  },
  cups('g-mugs180', 180),
  cups('g-mugs', 310),
  cups('g-mugs425', 425),
  { id: 'g-dtffilm', name: 'Плівка DTF', folderId: 'f-goods', unit: 'mp', mult: FLAT, roll: { loadMm: 0, layoutMarginMm: 10, sideMarginMm: 0, rollWasteMm: 0 } },
  { id: 'g-press', name: 'Прес-принт', folderId: 'f-goods', unit: 'pcs', mult: FLAT },
  {
    id: 'g-canvas',
    name: 'Полотно',
    folderId: 'f-canvas',
    unit: 'm2',
    mult: WIDE,
    roll: POSTER_ROLL,
    finishing: { print: [{ equipmentId: 'eq-tm350', modes: ['std'] }], cut: [], coatings: [] },
  },
  { id: 'g-frame', name: 'Підрамник', folderId: 'f-canvas', unit: 'mp', mult: POST },
  { id: 'g-fixing', name: 'Кріплення', folderId: 'f-canvas', unit: 'pcs', mult: POST },
]

export function seedGroups(): Group[] {
  return GROUP_SEEDS.map((g) => ({
    id: g.id,
    name: g.name,
    folderId: g.folderId,
    description: g.description ?? '',
    unit: g.unit,
    tiers: tiers(g.mult ?? SHEET_STD, g.round),
    priceFrom: g.priceFrom ?? '2026-12-01',
    finishing: structuredClone(g.finishing ?? NO_FINISH),
    roll: g.roll ? { ...g.roll } : null,
    dryHours: g.dry ?? 0,
    ...(g.attributes ? { attributes: [...g.attributes] } : {}),
    ...(g.swatches ? { swatches: structuredClone(g.swatches) } : {}),
    ...(g.sides ? { sides: g.sides } : {}),
    options: structuredClone(g.options ?? []),
  }))
}

export function seedTree(): NomNode[] {
  const order = new Map<string, number>()
  const groups: NomNode[] = GROUP_SEEDS.map((g) => {
    const o = order.get(g.folderId) ?? 0
    order.set(g.folderId, o + 1)
    return { id: g.id, parentId: g.folderId, kind: 'group', name: g.name, description: g.description ?? '', order: o }
  })
  return [...FOLDERS.map((x) => ({ ...x })), ...groups]
}

// ---------------------------------------------------------------- items
let nextId = 1800
const art = () => String(800 + (nextId % 1000))

interface ItemSeed extends Partial<Omit<Item, 'id' | 'cost'>> {
  id?: number
  name: string
  cost: number
  currency?: Item['cost']['currency']
}

const sheet = (w: number, h: number, stock: number, n = 0) => ({ id: `s${n}`, w, h, stock })

/** ids of the board rows (Mondi ColorCopy) — generated ids skip them, so every id is unique */
const FIXED_IDS = new Set([1836, 1837, 1838, 1839, 1842, 1843, 1844, 1845, 1846])
function takeId(): number {
  while (FIXED_IDS.has(nextId)) nextId++
  return nextId++
}

function item(groupId: string, s: ItemSeed): Item {
  const id = s.id ?? takeId()
  return {
    id,
    article: s.article ?? art(),
    name: s.name,
    shortName: s.shortName ?? s.name.replace(/ г\/м²$/, ''),
    groupId,
    supplierId: s.supplierId ?? 'sp-papirus',
    carrier: s.carrier ?? 'sheet',
    cost: { value: s.cost, currency: s.currency ?? 'EUR' },
    tiers: s.tiers ?? null,
    finishing: s.finishing ?? null,
    sizes: s.sizes ?? (s.carrier === 'roll' ? [] : [sheet(320, 450, 500)]),
    rollWidths: s.rollWidths ?? [],
    roll: s.roll ?? null,
    dryHours: s.dryHours ?? null,
    underOrder: s.underOrder ?? false,
    // paper thickness ≈ 0.9 µm per g/m² (mock; the card has no field for it yet)
    thickness: s.thickness ?? (/(\d+) г\/м²/.test(s.name) ? Math.round(Number(/(\d+) г\/м²/.exec(s.name)![1]) * 0.9) / 1000 : null),
    ...(s.attributes ? { attributes: s.attributes } : {}),
    ...(s.cup ? { cup: s.cup } : {}),
    ...(s.customerOwned ? { customerOwned: true } : {}),
  }
}

const MONDI_NO_PLOTTER: Finishing = {
  print: [{ equipmentId: 'eq-4065', modes: ['cmyk40', 'cmyk44', 'k10'] }],
  cut: [{ equipmentId: 'eq-6560', modes: ['format'] }],
  coatings: [
    { groupId: 'g-hot', variants: [] },
    { groupId: 'g-foil', variants: [] },
  ],
}

function generic(groupId: string, names: string[], base: number, currency: Item['cost']['currency'] = 'EUR', extra: Partial<ItemSeed> = {}): Item[] {
  return names.map((name, i) => item(groupId, { name, cost: +(base * (1 + i * 0.18)).toFixed(3), currency, sizes: [sheet(320, 450, 200 + ((i * 137) % 900))], ...extra }))
}

export function seedItems(): Item[] {
  nextId = 1800
  const mondi: [number, number, number, number][] = [
    // density, cost EUR, stock, id
    [90, 0.034, 4200, 1836],
    [100, 0.04, 2600, 1837],
    [120, 0.052, 1500, 1838],
    [160, 0.085, 960, 1839],
    [200, 0.11, 1840, 1842],
    [250, 0.14, 220, 1843],
    [280, 0.155, 700, 1844],
    [300, 0.17, 0, 1845],
    [350, 0.21, 540, 1846],
  ]
  const items: Item[] = mondi.map(([d, cost, stock, id]) =>
    item('g-mondi', {
      id,
      name: `Mondi ColorCopy ${d} г/м²`,
      shortName: `ColorCopy ${d}`,
      article: String(d === 200 ? 839 : 800 + d / 10),
      supplierId: 'sp-pmu',
      cost,
      sizes: d === 200 ? [sheet(320, 450, stock, 0), sheet(297, 420, 0, 1)] : [sheet(320, 450, stock)],
      finishing:
        d <= 120
          ? structuredClone(MONDI_NO_PLOTTER)
          : d === 200
            ? {
                // Nom-Material: C8000W is added with both modes off — it is shown in the card, not in the journal
                print: [
                  { equipmentId: 'eq-4065', modes: ['cmyk40', 'cmyk44', 'k10'] },
                  { equipmentId: 'eq-c8000w', modes: [] },
                ],
                cut: [
                  { equipmentId: 'eq-6560', modes: ['format'] },
                  { equipmentId: 'eq-plotter', modes: ['die'] },
                ],
                coatings: [
                  { groupId: 'g-hot', variants: [] },
                  { groupId: 'g-foil', variants: [] },
                ],
              }
          : d === 350
            ? {
                print: [
                  { equipmentId: 'eq-4065', modes: ['cmyk40', 'cmyk44', 'k10'] },
                  { equipmentId: 'eq-c8000w', modes: ['wcmy40', 'wcmy44'] },
                ],
                cut: [{ equipmentId: 'eq-6560', modes: ['format'] }],
                coatings: [{ groupId: 'g-hot', variants: [] }],
              }
            : null,
      // individual: 350 — own multipliers, 90 — own rounding on 1+ (Nom-Group-Confirm)
      tiers: d === 350 ? tiers(SHEET_STD) : d === 90 ? tiers(SHEET_STD, [10, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]) : null,
    }),
  )

  items.push(...generic('g-dns', ['DNS Color Print 100 г/м²', 'DNS Color Print 160 г/м²', 'DNS Color Print 250 г/м²', 'DNS Color Print 300 г/м²'], 0.045))
  items.push(...generic('g-upm', ['UPM Finesse Gloss 130 г/м²', 'UPM Finesse Gloss 200 г/м²', 'UPM Finesse Silk 300 г/м²'], 0.06))
  items.push(
    item('g-colorplan', {
      id: 1913,
      article: '1310',
      name: 'Colorplan Pristine White 270 г/м²',
      shortName: 'Colorplan 270',
      supplierId: 'sp-fedrigoni',
      cost: 0.62,
      sizes: [sheet(320, 450, 0)],
      tiers: tiers([3, 2.5, 2, 1.8, 1.6, 1.6, 1.5, 1.5, 1.4, 1.4, 1.3], [10, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1]),
      finishing: {
        print: [{ equipmentId: 'eq-4065', modes: ['cmyk40', 'cmyk44'] }],
        cut: [
          { equipmentId: 'eq-6560', modes: ['format'] },
          { equipmentId: 'eq-plotter', modes: ['die'] },
        ],
        coatings: [],
      },
      underOrder: true,
    }),
    ...generic('g-colorplan', ['Colorplan Ebony 270 г/м²', 'Colorplan Cobalt 270 г/м²', 'Colorplan Scarlet 270 г/м²', 'Colorplan Mist 175 г/м²', 'Colorplan Vellum White 350 г/м²'], 0.58, 'EUR', { supplierId: 'sp-fedrigoni' }),
  )
  items.push(...generic('g-kraft', ['Крафт-картон 250 г/м²', 'Крафт-картон 350 г/м²'], 0.09))
  items.push(...generic('g-design', ['Majestic Real Silver 290 г/м²', 'Sirio Pearl 300 г/м²', 'Touch Cover 301 г/м²', 'Splendorgel 340 г/м²'], 0.7, 'EUR', { supplierId: 'sp-igepa' }))
  items.push(
    ...generic(
      'g-oracal',
      ['Oracal 641 білий глянець', 'Oracal 641 білий мат', 'Oracal 641 прозорий глянець', 'Oracal 641 прозорий мат', 'Oracal 641 чорний', 'Oracal 641 червоний', 'Oracal 641 синій', 'Oracal 641 жовтий'],
      0.32,
      'EUR',
      { supplierId: 'sp-antalis' },
    ),
  )
  items.push(...generic('g-raflatac', ['Raflatac MC Primecoat', 'Raflatac Vellum', 'Raflatac PP White', 'Raflatac PP Clear', 'Raflatac Kraft'], 0.18, 'EUR', { supplierId: 'sp-antalis' }))

  // ---- roll: Постерний папір (Nom-List-Roll, Nom-Material-Roll)
  items.push(
    item('g-poster', {
      id: 2210,
      article: '3101',
      name: 'Матовий папір 180 г/м²',
      shortName: 'Матовий 180',
      supplierId: 'sp-papirus',
      carrier: 'roll',
      cost: 1.1,
      rollWidths: [
        { id: 'w610', width: 610, lengthM: 30, restMp: 0 },
        { id: 'w914', width: 914, lengthM: 30, restMp: 0 },
      ],
    }),
    item('g-poster', {
      id: 2211,
      article: '3102',
      name: 'Сатиновий папір 200 г/м²',
      shortName: 'Сатиновий 200',
      carrier: 'roll',
      cost: 1.45,
      rollWidths: [{ id: 'w914', width: 914, lengthM: 30, restMp: 0 }],
    }),
    item('g-poster', {
      id: 2212,
      article: '3103',
      name: 'Глянцевий фотопапір 240 г/м²',
      shortName: 'Глянцевий 240',
      carrier: 'roll',
      cost: 2.1,
      rollWidths: [
        { id: 'w610', width: 610, lengthM: 30, restMp: 0 },
        { id: 'w1067', width: 1067, lengthM: 30, restMp: 0 },
      ],
    }),
    item('g-poster', {
      id: 2213,
      article: '3104',
      name: 'Backlit 200 мкм',
      shortName: 'Backlit 200',
      carrier: 'roll',
      cost: 3.4,
      rollWidths: [{ id: 'w914', width: 914, lengthM: 30, restMp: 0 }],
    }),
  )
  items.push(
    ...['Ritrama RI-145 білий глянець', 'Ritrama RI-145 білий мат'].map((name, i) =>
      item('g-ritrama', { name, carrier: 'roll', cost: 2.4 + i * 0.1, supplierId: 'sp-ritrama', rollWidths: [{ id: 'w1260', width: 1260, lengthM: 50, restMp: 0 }] }),
    ),
  )
  items.push(
    ...['Банер 440 г/м² ламінований', 'Банер 510 г/м² литий', 'Банер Blockout 610 г/м²', 'Банер сітка 270 г/м²'].map((name, i) =>
      item('g-banner', { name, carrier: 'roll', cost: 1.6 + i * 0.4, rollWidths: [{ id: 'w1600', width: 1600, lengthM: 50, restMp: 0 }] }),
    ),
  )
  items.push(
    ...['Плівка біла глянцева', 'Плівка біла матова', 'Плівка прозора', 'Плівка перфорована', 'Плівка Backlit', 'Плівка magnetic'].map((name, i) =>
      item('g-film', { name, carrier: 'roll', cost: 2 + i * 0.3, rollWidths: [{ id: 'w1270', width: 1270, lengthM: 50, restMp: 0 }] }),
    ),
  )

  // ---- coatings: variants are items of the coating group (Nom-Group-Add-Coat)
  items.push(...generic('g-hot', ['Глянець 32 мкм', 'Мат 32 мкм', 'Soft-touch 30 мкм', 'Антискретч 35 мкм'], 2.4, 'UAH'))
  items.push(...generic('g-cold', ['Глянець 80 мкм', 'Мат 80 мкм', 'Soft-touch 80 мкм', 'Антивандальна 150 мкм'], 0.9, 'EUR', { carrier: 'roll', sizes: [], rollWidths: [{ id: 'w1040', width: 1040, lengthM: 50, restMp: 0 }] }))
  items.push(...generic('g-envelope', ['Конверт глянець 125 мкм', 'Конверт мат 125 мкм', 'Конверт 250 мкм'], 3.2, 'UAH'))
  items.push(...generic('g-foil', ['Фольга золото', 'Фольга срібло', 'Фольга мідь', 'Фольга голографія', 'Фольга рожеве золото'], 4.5, 'UAH'))

  // ---- operations, post-press, goods
  items.push(...generic('g-cutformat', ['Різка до 10 резів', 'Різка 10–50 резів', 'Різка понад 50 резів'], 3, 'UAH', { sizes: [] }))
  items.push(...generic('g-plotcut', ['Плотерна різка простий контур', 'Плотерна різка складний контур', 'Вибірка', 'Монтажна плівка', 'Перфорація'], 12, 'UAH', { sizes: [] }))
  items.push(...generic('g-packs', ['Стікерпак А6 · 6 шт', 'Стікерпак А5 · 12 шт', 'Стікерпак А4 · 20 шт', 'Стікерпак круглі', 'Стікерпак квадратні', 'Стікерпак мікс'], 8, 'UAH', { sizes: [] }))
  items.push(
    ...generic(
      'g-post',
      ['Біговка', 'Фальцовка', 'Перфорація', 'Скруглення кутів', 'Люверси', 'Пружина металева', 'Пружина пластикова', 'Степлер', 'Свердління'],
      1.5,
      'UAH',
      { sizes: [] },
    ),
  )
  items.push(...goods())
  return items
}

// ---------------------------------------------------------------- goods and works of the constructor (ids from 3000)

const piece = (stock: number) => [{ id: 's0', w: 0, h: 0, stock }]

function goods(): Item[] {
  nextId = 3000
  const out: Item[] = []
  const add = (groupId: string, seeds: Omit<ItemSeed, 'currency'>[], extra: Partial<ItemSeed> = {}) =>
    seeds.forEach((sd) => out.push(item(groupId, { currency: 'UAH', supplierId: 'sp-print', sizes: piece(0), ...extra, ...sd })))

  // ---- shirts: one item per combination of the characteristics (Cnst-P-Shirt)
  const lower = (x: string) => x.charAt(0).toLowerCase() + x.slice(1)
  const shirt = (model: string, color: string, gender: string, size: string, k: number): Omit<ItemSeed, 'currency'> => ({
    name: `Футболка ${lower(model)} ${lower(color)} ${lower(gender)} ${size}`,
    shortName: `${model} ${lower(color)} ${size}`,
    cost: 120 + (color === 'Біла' ? 0 : 20) + (model === 'Imperial' ? 40 : 0),
    sizes: piece((k * 7) % 31),
    attributes: { Модель: model, Колір: color, Стать: gender, Розмір: size },
  })
  let k = 0
  for (const color of ['Біла', 'Чорна', 'Кольорова']) {
    for (const size of ['XS', 'S', 'M', 'L', 'XL', 'XXL']) add('g-tshirts', [shirt('Legacy', color, 'Унісекс', size, k++)])
    for (const size of ['XS', 'S', 'M', 'L', 'XL', 'XXL']) add('g-tshirts', [shirt('Imperial', color, 'Чоловіча', size, k++)])
    for (const size of ['S', 'M', 'L', 'XL']) add('g-tshirts', [shirt('Imperial', color, 'Жіноча', size, k++)])
  }
  // the products of the seed name the goods below by id: a new shirt must not move them
  nextId = 3066

  // ---- cups: groups by volume, colour is a characteristic (Cnst-P-Cup). Tiers of the site: 1, 5, 10, 20, 50, 100
  // height and diameter are placeholders until Володимир gives the real ones
  const CUPS = [
    { groupId: 'g-mugs180', ml: 180, spec: { heightMm: 80, diameterMm: 72, printWidthMm: 175, printHeightMm: 69, colorHandle: false }, white: [250, 175, 165, 150, 140, 115], color: [260, 210, 195, 180, 165, 140], skip: ['Помаранчева', 'Зелена', 'Хамелеон'] },
    { groupId: 'g-mugs', ml: 310, spec: { heightMm: 96, diameterMm: 82, printWidthMm: 200, printHeightMm: 90, colorHandle: true }, white: [250, 195, 180, 165, 155, 130], color: [300, 240, 220, 200, 190, 155], skip: [] },
    { groupId: 'g-mugs425', ml: 425, spec: { heightMm: 118, diameterMm: 86, printWidthMm: 200, printHeightMm: 95, colorHandle: false }, white: [320, 270, 245, 225, 210, 175], color: [380, 325, 300, 275, 255, 215], skip: ['Хамелеон'] },
  ]
  const CHAMELEON = [350, 325, 300, 275, 255, 215]
  // cost 50 ₴ is a placeholder; the multipliers give exactly the prices of the site
  const cupTiers = ([p1, p5, p10, p20, p50, p100]: number[]) => tiers([p1, p5, p10, p20, p20, p50, p100, p100, p100, p100, p100].map((x) => x / 50))
  let cupId = 3400
  for (const c of CUPS)
    for (const color of Object.keys(CUP_COLORS).filter((x) => !c.skip.includes(x)))
      add(c.groupId, [
        {
          id: cupId++,
          name: `Чашка ${lower(color)} ${c.ml} мл`,
          cost: 50,
          tiers: cupTiers(color === 'Біла' ? c.white : color === 'Хамелеон' ? CHAMELEON : c.color).map((t) => ({ ...t, round: 1 })),
          sizes: piece((cupId * 7) % 60),
          attributes: { Колір: color },
          cup: c.spec,
        },
      ])
  // five cups used to stand here: the ids after them must not move
  nextId += 5

  // ---- works: variants that differ by quantity are separate items (Cnst-P-Post)
  add('g-crease', ['1 згин', '2 згини', '3 згини', '4 згини'].map((name, i) => ({ name, cost: 0.6 + i * 0.3 })))
  add('g-perf', ['1 лінія', '2 лінії'].map((name, i) => ({ name, cost: 0.7 + i * 0.4 })))
  add('g-round', [{ name: '4 кути', cost: 0.5 }])
  add('g-drill', [{ name: 'Отвір 5 мм', cost: 0.8 }, { name: 'Отвір 8 мм', cost: 1 }])
  add('g-binding', [{ name: 'Скоба', cost: 3 }, { name: 'Пружина', cost: 14 }, { name: 'Клей', cost: 22 }])
  add('g-personal', [{ name: 'Персоналізація', cost: 0.25 }])
  add('g-numbering', [{ name: 'Нумерація', cost: 0.2 }])
  add('g-handwork', [{ name: 'Ручні роботи', cost: 150 }])
  add('g-press', [{ name: 'Прес-принт', cost: 20 }])
  add('g-plotcut', [{ name: 'Мінімальна порізка', cost: 35 }])

  // ---- rolls: DTF film (300 mm is the printable width of the machine; half the mock price of the former 58 cm) and canvas
  add('g-dtffilm', [{ name: 'Плівка DTF 30 см', cost: 60, carrier: 'roll', sizes: [], rollWidths: [{ id: 'w300', width: 300, lengthM: 100, restMp: 0 }] }])
  add(
    'g-canvas',
    ['Полотно бавовняне 380 г/м²', 'Полотно поліестер 260 г/м²', 'Полотно матове 340 г/м²', 'Полотно глянцеве 300 г/м²'].map((name, i) => ({
      name,
      cost: 160 + i * 25,
      carrier: 'roll' as const,
      sizes: [],
      rollWidths: [
        { id: 'w610', width: 610, lengthM: 30, restMp: 0 },
        { id: 'w914', width: 914, lengthM: 30, restMp: 0 },
      ],
    })),
  )
  add('g-frame', [{ name: 'Підрамник 18 × 40 мм', cost: 55, sizes: piece(0) }, { name: 'Підрамник 38 × 40 мм', cost: 85, sizes: piece(0) }])
  add('g-fixing', [{ name: 'Петля', cost: 6 }, { name: 'Підвіс', cost: 9 }, { name: 'Магнітне кріплення', cost: 28 }])

  // ---- calculator boards of 26.12.2026 (explicit ids: the generated ones above must not move)
  // with the click of C4065 (9,50 ₴ from 10 pcs) a sheet costs 36 ₴ — as in the real sticker pack order
  add('g-raflatac', [{ id: 3300, name: 'Паперова самоклейка UPM Raflatac SRA3+', cost: 10, tiers: tiers([4.1, 3.4, 2.65, 2.4, 2.2, 2, 1.9, 1.8, 1.7, 1.7, 1.6], Array(11).fill(0.5)), sizes: [sheet(320, 450, 1240)] }])
  add('g-vinyl', [
    { id: 3301, name: 'Вініл білий глянцевий', cost: 12, sizes: [sheet(320, 450, 860)] },
    { id: 3302, name: 'Вініл білий матовий', cost: 12, sizes: [sheet(320, 450, 410)] },
    { id: 3303, name: 'Вініл прозорий', cost: 14, sizes: [sheet(320, 450, 220)] },
  ])
  add('g-client', ['Матеріал замовника 300 г/м²', 'Матеріал замовника 150 г/м²'].map((name, i) => ({ id: 3310 + i, name, cost: 0, customerOwned: true, sizes: [sheet(320, 450, 0), sheet(297, 420, 0, 1)] })))
  add('g-stickerlam', [{ id: 3320, name: 'Мат 30 мкм', cost: 4.5, sizes: piece(0) }, { id: 3321, name: 'Глянець 30 мкм', cost: 4.5, sizes: piece(0) }])
  return out
}

// ---------------------------------------------------------------- rolls and movements (Nom-Roll-Stock)
export function seedRolls(): Record<number, Roll[]> {
  return {
    2210: [
      { id: 'r-0412', no: 'R-0412', width: 610, lengthM: 30, restMp: 0.82, openedAt: '2026-12-02', status: 'open' },
      { id: 'r-0431', no: 'R-0431', width: 610, lengthM: 30, restMp: 30, openedAt: null, status: 'new' },
      { id: 'r-0398', no: 'R-0398', width: 914, lengthM: 30, restMp: 18, openedAt: '2026-11-21', status: 'open' },
      { id: 'r-0377', no: 'R-0377', width: 610, lengthM: 30, restMp: 0, openedAt: '2026-11-14', status: 'closed' },
    ],
    2211: [{ id: 'r-0440', no: 'R-0440', width: 914, lengthM: 30, restMp: 22.5, openedAt: '2026-12-05', status: 'open' }],
    // DTF film and the first canvas (constructor seeds)
    3088: [{ id: 'r-0501', no: 'R-0501', width: 300, lengthM: 100, restMp: 64, openedAt: '2026-12-10', status: 'open' }],
    3089: [
      { id: 'r-0510', no: 'R-0510', width: 914, lengthM: 30, restMp: 22, openedAt: '2026-12-12', status: 'open' },
      { id: 'r-0511', no: 'R-0511', width: 610, lengthM: 30, restMp: 30, openedAt: null, status: 'new' },
    ],
    2212: [
      { id: 'r-0441', no: 'R-0441', width: 610, lengthM: 30, restMp: 8.4, openedAt: '2026-12-08', status: 'open' },
      { id: 'r-0442', no: 'R-0442', width: 1067, lengthM: 30, restMp: 30, openedAt: null, status: 'new' },
    ],
  }
}

export function seedMovements(): Record<number, Movement[]> {
  return {
    2210: [
      { id: 'm4', at: '2026-12-16T11:40:00', kind: 'writeoff', doc: 'Списання', orderNo: 'W-2512', note: 'A2 × 1 · 70 + 440 мм', rollNo: 'R-0412', deltaMp: -0.51, rollRestMp: 0.82, who: 'Олександр Самек' },
      { id: 'm3', at: '2026-12-15T16:05:00', kind: 'writeoff', doc: 'Списання', orderNo: 'W-2498', note: 'A3 × 3 · 70 + 737 мм', rollNo: 'R-0412', deltaMp: -0.81, rollRestMp: 1.33, who: 'Олександр Самек' },
      { id: 'm2', at: '2026-12-14T09:20:00', kind: 'close', doc: 'Закриття рулону', orderNo: null, note: 'відхід рулону', rollNo: 'R-0377', deltaMp: -0.82, rollRestMp: 0, who: 'Олександр Самек' },
      { id: 'm1', at: '2026-12-10T13:12:00', kind: 'receipt', doc: 'Надходження', orderNo: null, note: 'ПН-118', rollNo: 'R-0431', deltaMp: 30, rollRestMp: 30, who: 'Володимир Власов' },
    ],
  }
}

/** Earlier price versions (Історія цін): cost × factor, from date. */
export const PRICE_HISTORY_STEPS: { from: string; factor: number }[] = [
  { from: '2026-06-01', factor: 0.86 },
  { from: '2026-09-15', factor: 0.93 },
]
