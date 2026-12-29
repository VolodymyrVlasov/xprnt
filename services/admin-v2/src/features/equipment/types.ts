/**
 * Обладнання (docs/admin-design/specs/26-equipment.md). Mock contract — ours until a backend exists.
 * There is NO equipment kind, type or group: what a machine can do is its options, limits and cost.
 * Folders only sort the journal and never affect any logic.
 */
import type { Currency } from '@/features/nomenclature/types'

export type { Currency }

export type Carrier = 'sheet' | 'roll'
export type EquipmentStatus = 'working' | 'repair'

export interface Margins {
  top: number
  bottom: number
  left: number
  right: number
}

/** «Одиниць за довжиною аркуша»: a sheet side up to `maxLengthMm` costs `units` units (clicks). */
export interface LengthUnits {
  maxLengthMm: number
  units: number
}

/** One option of a machine (print mode, cut type, post-press operation). Array order = priority; the first is the default. */
/** kiss — the sticker only, die — also the backing, pack — a sticker pack */
export type CutType = 'kiss' | 'die' | 'pack'

export interface EquipmentOption {
  id: string
  name: string
  /** always in the calculation, not offered as a choice */
  required: boolean
  /** can be switched off in nomenclature and the constructor */
  toggleable: boolean
  /** longest sheet the option works with (sheet carrier only); null = up to the machine's max format */
  maxLengthMm: number | null
  /** cost per unit */
  cost: number
  currency: Currency
  /** 11 tiers */
  multipliers: number[]
  /** 11 tiers, ₴ step rounded UP */
  rounding: number[]
  /** minimal quantity in the machine unit (DTF: metres of film) — no UI yet */
  minUnits?: number
  /** printed sides of a print option (4+0 → 1, 4+4 → 2) — no UI yet */
  sides?: number
  /** what a plotter option cuts — no UI yet; the sticker formula depends on it */
  cutType?: CutType
}

export interface TrainingMaterial {
  id: string
  type: 'link' | 'file'
  title: string
  url?: string
  fileId?: string
  fileName?: string
  /** bytes */
  size?: number
}

export interface Equipment {
  id: string
  name: string
  /** ≤ 10 chars — chips in nomenclature, calculator, schedule */
  shortName: string
  description: string
  /** the branch where it stands */
  branchId: string
  folderId: string | null
  /** uploaded picture; replaces `icon` */
  imageId: string | null
  /** icon from the set (EQUIP_ICONS); replaces `imageId` */
  icon: string | null
  carrier: Carrier
  minW: number | null
  minH: number | null
  maxW: number | null
  maxH: number | null
  rollMinW: number | null
  rollMaxW: number | null
  margins: Margins
  lengthUnits: LengthUnits[]
  /** free text: клік, м, м², рез, арк… — shared by all options */
  unit: string
  amortCost: number | null
  amortCurrency: Currency
  amortUnits: number | null
  options: EquipmentOption[]
  trainingMaterials: TrainingMaterial[]
  /** read-only, derived from the latest event */
  status: EquipmentStatus
}

export interface EquipmentFolder {
  id: string
  parentId: string | null
  name: string
  order: number
  /** machines in the folder and its subfolders (journal counter) */
  count?: number
}

/** moved — to another branch, does not change the status */
export type EquipmentEventType = 'breakdown' | 'restored' | 'moved'

export interface EventPhoto {
  id: string
  name: string
  url: string
}

export interface EquipmentEvent {
  id: string
  equipmentId: string
  type: EquipmentEventType
  comment: string
  photos: EventPhoto[]
  repairCost?: number
  currency?: Currency
  /** repair cost in ₴ by the rate on the date (EUR / USD) */
  repairCostUah?: number
  orderId?: string
  orderNumber?: string
  orderItemId?: string
  orderItemName?: string
  at: string
  author: string
}

/** Journal row */
export interface EquipmentRow {
  id: string
  name: string
  shortName: string
  imageUrl: string | null
  icon: string | null
  branchId: string
  folderId: string | null
  carrier: Carrier
  options: string[]
  status: EquipmentStatus
}

export interface EquipmentPage {
  total: number
  items: EquipmentRow[]
  next_cursor: string | null
  counts: { all: number; working: number; repair: number }
}

/** Card payload: the machine + the URL of its uploaded picture */
export interface EquipmentDetail extends Omit<Equipment, 'options'> {
  imageUrl: string | null
  /** without «Фінансові дані» the cost and the multipliers are null; `prices` — the 11 prices the server has counted */
  options: OptionDetail[]
}

export type OptionDetail = Omit<EquipmentOption, 'cost' | 'multipliers' | 'rounding'> & {
  cost: number | null
  multipliers: number[] | null
  rounding: number[] | null
  prices?: number[] | null
}

/** GET /equipment/usage — where an option is used */
export interface OptionUsage {
  groups: { id: string; name: string }[]
  items: { id: number; name: string }[]
  products: string[]
}
