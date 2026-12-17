/**
 * Seed of the «Номенклатура» section (docs/admin-design/screens/Nom-* boards, 16.12.2026).
 * Mondi ColorCopy costs are chosen so the tier prices are exactly the ones on Nom-List.
 */
import type { Equipment, Finishing, Group, Item, ModeUsage, Movement, NomNode, Roll, RollParams, Supplier, Tier, Unit } from '@/features/nomenclature/types'

const tiers = (mult: number[], round: number[] = [5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]): Tier[] => mult.map((m, i) => ({ mult: m, round: round[i] ?? 1 }))

export const FX = { EUR: 55, USD: 50, UAH: 1 }

// ---------------------------------------------------------------- equipment (no material-group field)
export const EQUIPMENT: Equipment[] = [
  {
    id: 'eq-4065',
    short: '4065',
    name: 'Konica Minolta AccurioPress C4065',
    kind: 'print',
    modes: [
      { id: 'cmyk40', name: 'CMYK 4+0' },
      { id: 'cmyk44', name: 'CMYK 4+4' },
      { id: 'k10', name: 'K 1+0' },
      { id: 'k11', name: 'K 1+1' },
    ],
  },
  {
    id: 'eq-c8000w',
    short: 'C8000W',
    name: 'Xerox VersaLink C8000W',
    kind: 'print',
    modes: [
      { id: 'wcmy40', name: 'W+CMY 4+0' },
      { id: 'wcmy44', name: 'W+CMY 4+4' },
      { id: 'cmy40', name: 'CMY 4+0' },
      { id: 'cmy44', name: 'CMY 4+4' },
    ],
  },
  {
    id: 'eq-tm350',
    short: 'TM-350',
    name: 'Canon imagePROGRAF TM-350',
    kind: 'print',
    modes: [
      { id: 'std', name: 'CMYK 4+0 · Стандарт' },
      { id: 'quality', name: 'CMYK 4+0 · Якість' },
      { id: 'draft', name: 'CMYK 4+0 · Чернетка' },
    ],
  },
  { id: 'eq-6560', short: '6560', name: 'IDEAL 6560-95', kind: 'cut', modes: [{ id: 'format', name: 'Різка у формат' }] },
  { id: 'eq-4700', short: '4700', name: 'IDEAL 4700', kind: 'cut', modes: [{ id: 'format', name: 'Різка у формат' }] },
  {
    id: 'eq-plotter',
    short: 'Плотер',
    name: 'Плотер листовий А3',
    kind: 'cut',
    modes: [
      { id: 'kiss', name: 'Kiss-cut' },
      { id: 'die', name: 'Die-cut' },
      { id: 'pack', name: 'Стікерпак' },
    ],
  },
  { id: 'eq-roller', short: 'Ролик', name: 'Роликовий різак', kind: 'cut', modes: [{ id: 'format', name: 'Різка у формат' }] },
]

export const SUPPLIERS: Supplier[] = [
  { id: 'sp-pmu', name: 'ПМУ' },
  { id: 'sp-papirus', name: 'Папірус Україна' },
  { id: 'sp-fedrigoni', name: 'Fedrigoni' },
  { id: 'sp-antalis', name: 'Antalis Україна' },
  { id: 'sp-igepa', name: 'Igepa Україна' },
  { id: 'sp-ritrama', name: 'Ritrama Україна' },
  { id: 'sp-print', name: 'Принт-Сервіс' },
]

/** Constructor products whose default value is a given mode (warning on item save). */
export const MODE_USAGE: ModeUsage[] = [
  { equipmentId: 'eq-4065', modeId: 'cmyk40', products: ['Візитки стандарт', 'Листівки А6'] },
  { equipmentId: 'eq-4065', modeId: 'cmyk44', products: ['Флаєри А5 двосторонні'] },
  { equipmentId: 'eq-plotter', modeId: 'kiss', products: ['Наліпки круглі'] },
  { equipmentId: 'eq-plotter', modeId: 'die', products: ['Стікери фігурні'] },
  { equipmentId: 'eq-tm350', modeId: 'std', products: ['Постер А2'] },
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
  /** «Відлежування після друку», h */
  dry?: number
}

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
    finishing: { print: [{ equipmentId: 'eq-c8000w', modes: ['wcmy40', 'cmy40'] }], cut: [{ equipmentId: 'eq-plotter', modes: ['kiss', 'die', 'pack'] }], coatings: [] },
  },
  {
    id: 'g-raflatac',
    name: 'Raflatac', dry: 12,
    folderId: 'f-selfadh',
    unit: 'sheet',
    mult: SHEET_STD,
    finishing: { print: [{ equipmentId: 'eq-4065', modes: ['cmyk40'] }], cut: [{ equipmentId: 'eq-plotter', modes: ['kiss', 'die'] }], coatings: [] },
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
      print: [{ equipmentId: 'eq-tm350', modes: ['std', 'quality'] }],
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
  { id: 'g-hot', name: 'Гаряча ламінація', folderId: 'f-coat', unit: 'sheet', mult: POST },
  { id: 'g-cold', name: 'Холодна ламінація', folderId: 'f-coat', unit: 'm2', mult: POST, dry: 4 },
  { id: 'g-envelope', name: 'Конвертна ламінація', folderId: 'f-coat', unit: 'sheet', mult: POST },
  { id: 'g-foil', name: 'Фольга', folderId: 'f-coat', unit: 'sheet', mult: POST },
  { id: 'g-cutformat', name: 'Різка у формат', folderId: 'f-cut', unit: 'op', mult: POST },
  { id: 'g-plotcut', name: 'Плотерна різка', folderId: 'f-cut', unit: 'mp', mult: POST },
  { id: 'g-packs', name: 'Стікерпаки', folderId: 'f-cut', unit: 'pcs', mult: POST },
  { id: 'g-post', name: 'Постдрук', folderId: 'f-post', unit: 'pcs', mult: POST },
  { id: 'g-tshirts', name: 'Футболки', folderId: 'f-goods', unit: 'pcs', mult: [2, 1.8, 1.7, 1.6, 1.5, 1.5, 1.4, 1.4, 1.3, 1.3, 1.3] },
  { id: 'g-mugs', name: 'Чашки', folderId: 'f-goods', unit: 'pcs', mult: [2.2, 2, 1.8, 1.7, 1.6, 1.6, 1.5, 1.5, 1.4, 1.4, 1.3] },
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

function item(groupId: string, s: ItemSeed): Item {
  const id = s.id ?? nextId++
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
  const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
  const colors = ['біла', 'чорна', 'сіра', 'синя']
  items.push(
    ...generic(
      'g-tshirts',
      colors.flatMap((c) => sizes.map((s) => `Футболка ${c} ${s}`)),
      120,
      'UAH',
      { sizes: [], supplierId: 'sp-print' },
    ).map((x, i) => ({ ...x, cost: { value: 120 + (i % 6) * 5, currency: 'UAH' as const }, sizes: [{ id: 's0', w: 0, h: 0, stock: (i * 7) % 30 }] })),
  )
  items.push(...generic('g-mugs', ['Чашка біла 330 мл', 'Чашка хамелеон 330 мл', 'Чашка з кольоровою ручкою'], 65, 'UAH', { sizes: [], supplierId: 'sp-print' }))
  return items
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
    2212: [
      { id: 'r-0441', no: 'R-0441', width: 610, lengthM: 30, restMp: 8.4, openedAt: '2026-12-08', status: 'open' },
      { id: 'r-0442', no: 'R-0442', width: 1067, lengthM: 30, restMp: 30, openedAt: null, status: 'new' },
    ],
  }
}

export function seedMovements(): Record<number, Movement[]> {
  return {
    2210: [
      { id: 'm4', at: '2026-12-16T11:40:00', kind: 'writeoff', doc: 'Списання', orderNo: 'W-2512', note: 'A2 × 1 · 70 + 440 мм', rollNo: 'R-0412', deltaMp: -0.51, rollRestMp: 0.82, who: 'Максим Руденко' },
      { id: 'm3', at: '2026-12-15T16:05:00', kind: 'writeoff', doc: 'Списання', orderNo: 'W-2498', note: 'A3 × 3 · 70 + 737 мм', rollNo: 'R-0412', deltaMp: -0.81, rollRestMp: 1.33, who: 'Максим Руденко' },
      { id: 'm2', at: '2026-12-14T09:20:00', kind: 'close', doc: 'Закриття рулону', orderNo: null, note: 'відхід рулону', rollNo: 'R-0377', deltaMp: -0.82, rollRestMp: 0, who: 'Максим Руденко' },
      { id: 'm1', at: '2026-12-10T13:12:00', kind: 'receipt', doc: 'Надходження', orderNo: null, note: 'ПН-118', rollNo: 'R-0431', deltaMp: 30, rollRestMp: 30, who: 'Олег Литвин' },
    ],
  }
}

/** Earlier price versions (Історія цін): cost × factor, from date. */
export const PRICE_HISTORY_STEPS: { from: string; factor: number }[] = [
  { from: '2026-06-01', factor: 0.86 },
  { from: '2026-09-15', factor: 0.93 },
]
