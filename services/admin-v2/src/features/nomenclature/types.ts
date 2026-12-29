/**
 * Номенклатура (docs/admin-design, specs/25-nomenclature.md): folders → groups → items.
 * Mock contract — field names are ours until the catalog backend publishes its schema.
 */
import type { StockUnit } from '@/features/stock/types'

/** The same 11 quantity tiers everywhere in the system (index of the price array). */
export const TIERS = [1, 5, 10, 20, 40, 50, 100, 200, 400, 500, 1000] as const

export type Currency = 'EUR' | 'USD' | 'UAH'
export type Unit = 'sheet' | 'm2' | 'mp' | 'pcs' | 'op'
export type Carrier = 'sheet' | 'roll'
export type FxRates = Record<Currency, number>

export interface Tier {
  mult: number
  /** price step, rounded UP to it (₴) */
  round: number
}

/** All values in mm (Номенклатура · рулон: «Відходи»). */
export interface RollParams {
  /** Заправка на сеанс */
  loadMm: number
  /** Поле на розкладку */
  layoutMarginMm: number
  /** Поля по ширині — per side */
  sideMarginMm: number
  /** Відхід на рулон */
  rollWasteMm: number
}

export interface NomNode {
  id: string
  parentId: string | null
  kind: 'folder' | 'group'
  name: string
  description: string
  order: number
  /** groups: number of items */
  count?: number
}

/** A machine bound to a group / item with its enabled modes (operations) in priority order — the first is the default. */
export interface EquipmentBinding {
  equipmentId: string
  modes: string[]
}

/** A coating group (a group from the «Покриття» folder) with its enabled variants (item ids). */
export interface CoatingBinding {
  groupId: string
  variants: number[]
}

export interface Finishing {
  print: EquipmentBinding[]
  cut: EquipmentBinding[]
  coatings: CoatingBinding[]
}

/** how the option is drawn on the product scheme */
export type OptionScheme = 'none' | 'point' | 'line' | 'corners'
export type PointAnchor = 'tl' | 't' | 'tr' | 'r' | 'br' | 'b' | 'bl' | 'l'
export type OptionAnchor = PointAnchor | 'v' | 'h' | 'all' | 'top' | 'bottom'
export interface OptionParam {
  id: string
  name: string
  /** place on the scheme; none for «Не показувати» */
  anchor?: OptionAnchor
}
/** array order = order in the calculator menu */
export interface GroupOption {
  id: string
  name: string
  scheme: OptionScheme
  params: OptionParam[]
}

export interface Group {
  id: string
  name: string
  folderId: string
  description: string
  unit: Unit
  tiers: Tier[]
  /** ISO date the current tiers apply from */
  priceFrom: string
  finishing: Finishing
  /** roll groups (unit m²) */
  roll: RollParams | null
  /** DRY_LABEL, hours — a property of the material / coating, never of equipment */
  dryHours: number
  /** characteristics the items of the group are picked by (shirts: Модель, Колір, Стать, Розмір; cups: Колір) — no UI yet */
  attributes?: string[]
  /** colours of characteristic values: «Колір» → «Синя» → #hex; two colours — halves, more — a wheel — no UI yet */
  swatches?: Swatches
  /** coating groups: sides covered by one price (2 = hot 1+1, 1 = cold 1+0) — no UI yet */
  sides?: number
  /** works: nothing lies on a shelf, no place in «Склад» — no UI yet */
  service?: boolean
  /** «Опції»: asked in the calculator together with the item; never change the price or the stock */
  options: GroupOption[]
}

export interface Cost {
  value: number
  currency: Currency
}

export interface SheetSize {
  id: string
  w: number
  h: number
  /** sheets */
  stock: number
}

/** A roll width of an item; the array order is the priority used by the calculator. */
export interface RollWidth {
  id: string
  width: number
  lengthM: number
  /** м.п. — sum of open and new rolls of this width (read-only, from documents) */
  restMp: number
}

export type RollStatus = 'new' | 'open' | 'closed'

/** One physical roll (a batch from a «Надходження» document). */
export interface Roll {
  id: string
  /** one branch — one stock */
  branchId: string
  /** number of the transfer the roll travels in */
  inTransit?: string | null
  no: string
  width: number
  lengthM: number
  restMp: number
  openedAt: string | null
  status: RollStatus
}

export interface Movement {
  id: string
  at: string
  /** document label, e.g. «Надходження ПН-118» */
  doc: string
  /** order number for write-offs (link) */
  orderNo: string | null
  note: string | null
  rollNo: string | null
  unit: StockUnit
  delta: number
  /** of the roll, or of the item in this size; null — the roll is not known */
  rest: number | null
  who: string
}

export type Swatches = Record<string, Record<string, string[]>>

/** the real cup: outer size, the largest print and the parts painted in its colour */
export interface CupSpec {
  heightMm: number
  diameterMm: number
  printWidthMm: number
  printHeightMm: number
  colorHandle: boolean
}

export interface Item {
  /** DB autoincrement, read-only */
  id: number
  article: string
  name: string
  shortName: string
  groupId: string
  supplierId: string | null
  carrier: Carrier
  cost: Cost
  /** individual tiers; null → the group's */
  tiers: Tier[] | null
  /** item exceptions; null → the group's */
  finishing: Finishing | null
  sizes: SheetSize[]
  rollWidths: RollWidth[]
  /** own roll params; null → «Як у групі» */
  roll: RollParams | null
  /** drying hours; null → the group's */
  dryHours: number | null
  underOrder: boolean
  /** paper thickness, mm (booklet spine) — no UI yet */
  thickness?: number | null
  /** values of the group characteristics — no UI yet */
  attributes?: Record<string, string>
  /** cups: what the calculator draws — no UI yet */
  cup?: CupSpec
  /** «Матеріал замовника»: price 0, only in the admin calculator — no UI yet */
  customerOwned?: boolean
  /** code in BAF the item was imported by */
  bafCode?: string
}

/** Journal row: the item with everything resolved for the table. */
export interface ItemRow {
  id: number
  article: string
  name: string
  shortName: string
  groupId: string
  groupName: string
  supplierId: string | null
  supplierName: string | null
  carrier: Carrier
  /** null without «Фінансові дані» */
  cost: Cost | null
  costUah: number | null
  prices: number[]
  individual: boolean
  /** short names of print and cut machines */
  equipment: string[]
  /** default (first enabled) print mode per machine id */
  printDefaults: Record<string, string | null>
  /** sheets or м.п. */
  stock: number
  /** roll items: м.п. per width */
  stockByWidth: { width: number; restMp: number }[]
  format: string
  underOrder: boolean
  /** a price version with a future «from» date exists */
  scheduled: boolean
}

export interface ItemsPage {
  total: number
  items: ItemRow[]
  next_cursor: string | null
  counts: { all: number; in_stock: number; none: number; under_order: number }
}

/**
 * A machine as nomenclature sees it: GET /equipment, derived from the «Обладнання» section
 * (modes = the machine's options, in priority order). There is no equipment kind: the user picks the section.
 */
export interface Equipment {
  id: string
  short: string
  name: string
  modes: { id: string; name: string; required: boolean; toggleable: boolean }[]
}

export interface Supplier {
  id: string
  name: string
}

export interface PriceVersion {
  from: string
  /** null without «Фінансові дані» */
  cost: Cost | null
  costUah: number | null
  prices: number[]
}

/** PUT /nomenclature/groups/{id} body */
export interface GroupSave extends Omit<Group, 'id'> {
  applyToItems: boolean
  /** keep items' individual tiers */
  keepIndividual: boolean
}

export type BulkAction = 'keep' | 'add' | 'replace' | 'remove'

export interface BulkAssign {
  itemIds: number[]
  print: { action: BulkAction; equipmentIds: string[] }
  modes: { action: BulkAction; equipmentId: string | null; modes: string[]; defaultMode: string | null }
  cut: { action: BulkAction; bindings: EquipmentBinding[] }
  coatings: { action: BulkAction; groupIds: string[] }
  /** DRY_LABEL: keep or replace with `hours` */
  dry: { action: 'keep' | 'replace'; hours: number }
}

/** Constructor products that use a mode as their default (warning on save). */
export interface ModeUsage {
  equipmentId: string
  modeId: string
  products: string[]
}
