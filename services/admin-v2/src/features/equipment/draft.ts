/**
 * Form model of the equipment card: numbers are kept as typed text («13 200», «0,045») and converted on save.
 * Validation mirrors the mock (handlers/equipment.ts) so errors show on the fields before the request.
 */
import { nInt, nNum, parseNum } from '@/features/nomenclature/format'

import { DEFAULT_ICON } from './icons'
import { TIERS } from './pricing'
import type { Carrier, Currency, CutType, Equipment, EquipmentDetail, TrainingMaterial } from './types'

export interface OptionDraft {
  key: string
  /** server id; '' for a new option */
  id: string
  name: string
  required: boolean
  toggleable: boolean
  maxLengthMm: string
  cost: string
  currency: Currency
  multipliers: string[]
  rounding: string[]
  /** in the machine unit */
  minUnits: string
  /** printed sides; null — not a print */
  sides: number | null
  cutType: CutType | null
  /** the server's prices when the cost is hidden */
  prices: number[] | null
}

export interface LengthDraft {
  key: string
  maxLengthMm: string
  units: string
}

export interface EquipmentDraft {
  name: string
  shortName: string
  description: string
  /** '' — not chosen yet */
  branchId: string
  folderId: string | null
  imageId: string | null
  imageUrl: string | null
  icon: string | null
  /** null only in a new card until the user picks it */
  carrier: Carrier | null
  minW: string
  minH: string
  maxW: string
  maxH: string
  rollMinW: string
  rollMaxW: string
  margins: { top: string; bottom: string; left: string; right: string }
  lengthUnits: LengthDraft[]
  unit: string
  amortCost: string
  amortCurrency: Currency
  amortUnits: string
  options: OptionDraft[]
  trainingMaterials: TrainingMaterial[]
}

const key = () => crypto.randomUUID()
const txt = (n: number | null | undefined, big = false) => (n == null ? '' : big ? nInt(n) : nNum(n, 3))
/** NaN for empty */
export const num = (s: string) => parseNum(s)
const orNull = (s: string) => {
  const n = num(s)
  return Number.isFinite(n) ? n : null
}

export function blankOption(): OptionDraft {
  return {
    key: key(),
    id: '',
    name: '',
    required: false,
    toggleable: true,
    maxLengthMm: '',
    cost: '',
    currency: 'EUR',
    multipliers: TIERS.map(() => '1'),
    // Equip-New: tier 1 — 5 ₴, then 1 ₴
    rounding: TIERS.map((_, i) => (i === 0 ? '5' : '1')),
    minUnits: '',
    sides: null,
    cutType: null,
    prices: null,
  }
}

export function blankDraft(folderId: string | null, branchId: string): EquipmentDraft {
  return {
    name: '',
    shortName: '',
    description: '',
    branchId,
    folderId,
    imageId: null,
    imageUrl: null,
    icon: DEFAULT_ICON,
    carrier: null,
    minW: '',
    minH: '',
    maxW: '',
    maxH: '',
    rollMinW: '',
    rollMaxW: '',
    margins: { top: '', bottom: '', left: '', right: '' },
    lengthUnits: [],
    unit: '',
    amortCost: '',
    amortCurrency: 'EUR',
    amortUnits: '',
    options: [blankOption()],
    trainingMaterials: [],
  }
}

export function toDraft(e: EquipmentDetail): EquipmentDraft {
  return {
    name: e.name,
    shortName: e.shortName,
    description: e.description,
    branchId: e.branchId,
    folderId: e.folderId,
    imageId: e.imageId,
    imageUrl: e.imageUrl,
    icon: e.icon,
    carrier: e.carrier,
    minW: txt(e.minW),
    minH: txt(e.minH),
    maxW: txt(e.maxW),
    maxH: txt(e.maxH),
    rollMinW: txt(e.rollMinW),
    rollMaxW: txt(e.rollMaxW),
    margins: { top: txt(e.margins.top), bottom: txt(e.margins.bottom), left: txt(e.margins.left), right: txt(e.margins.right) },
    lengthUnits: e.lengthUnits.map((r) => ({ key: key(), maxLengthMm: txt(r.maxLengthMm), units: txt(r.units) })),
    unit: e.unit,
    amortCost: txt(e.amortCost, true),
    amortCurrency: e.amortCurrency,
    amortUnits: txt(e.amortUnits, true),
    options: e.options.map((o) => ({
      key: key(),
      id: o.id,
      name: o.name,
      required: o.required,
      toggleable: o.toggleable,
      maxLengthMm: txt(o.maxLengthMm),
      cost: o.cost === null ? '' : o.cost < 1 ? o.cost.toLocaleString('uk-UA', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : o.cost.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 3 }),
      currency: o.currency,
      multipliers: (o.multipliers ?? []).map((m) => nNum(m, 3)),
      rounding: (o.rounding ?? []).map((r) => nNum(r, 2)),
      minUnits: txt(o.minUnits || null),
      sides: o.sides ?? null,
      cutType: o.cutType ?? null,
      prices: o.multipliers ? null : (o.prices ?? null),
    })),
    trainingMaterials: e.trainingMaterials.map((m) => ({ ...m })),
  }
}

export function fromDraft(d: EquipmentDraft): Partial<Equipment> {
  const sheet = d.carrier === 'sheet'
  const z = (s: string) => orNull(s) ?? 0
  return {
    name: d.name.trim(),
    shortName: d.shortName.trim(),
    description: d.description,
    branchId: d.branchId,
    folderId: d.folderId,
    imageId: d.imageId,
    icon: d.imageId ? null : d.icon,
    carrier: d.carrier ?? undefined,
    minW: sheet ? orNull(d.minW) : null,
    minH: sheet ? orNull(d.minH) : null,
    maxW: sheet ? orNull(d.maxW) : null,
    maxH: sheet ? orNull(d.maxH) : null,
    rollMinW: sheet ? null : orNull(d.rollMinW),
    rollMaxW: sheet ? null : orNull(d.rollMaxW),
    margins: { top: z(d.margins.top), bottom: z(d.margins.bottom), left: z(d.margins.left), right: z(d.margins.right) },
    lengthUnits: sheet ? d.lengthUnits.map((r) => ({ maxLengthMm: num(r.maxLengthMm), units: num(r.units) })).sort((a, b) => a.maxLengthMm - b.maxLengthMm) : [],
    unit: d.unit.trim(),
    amortCost: orNull(d.amortCost),
    amortCurrency: d.amortCurrency,
    amortUnits: orNull(d.amortUnits),
    options: d.options.map((o) => ({
      id: o.id,
      name: o.name.trim(),
      required: o.required,
      toggleable: o.toggleable,
      maxLengthMm: sheet ? orNull(o.maxLengthMm) : null,
      cost: orNull(o.cost) ?? 0,
      currency: o.currency,
      multipliers: o.multipliers.map(num),
      rounding: o.rounding.map(num),
      minUnits: orNull(o.minUnits),
      sides: o.sides,
      cutType: o.cutType,
    })),
    trainingMaterials: d.trainingMaterials,
  }
}

/** field key → message; option fields are `opt:<key>:<field>`, length rows `len:<key>:<field>` */
export type DraftErrors = Record<string, string>

export function validateDraft(d: EquipmentDraft): DraftErrors {
  const e: DraftErrors = {}
  if (!d.name.trim()) e.name = 'Вкажіть назву'
  if (!d.carrier) e.carrier = 'Виберіть носій'
  const hasCost = Number.isFinite(num(d.amortCost)) && num(d.amortCost) > 0
  const hasUnits = Number.isFinite(num(d.amortUnits)) && num(d.amortUnits) > 0
  if (hasCost && !hasUnits) e.amortUnits = 'Вкажіть ресурс'
  if (hasUnits && !hasCost) e.amortCost = 'Вкажіть вартість'
  if (d.carrier === 'sheet' && d.lengthUnits.length) {
    const seen = new Set<number>()
    for (const r of d.lengthUnits) {
      const len = num(r.maxLengthMm)
      if (!(len > 0)) e[`len:${r.key}:len`] = 'Вкажіть довжину'
      else if (seen.has(len)) e[`len:${r.key}:len`] = 'Довжина повторюється'
      else seen.add(len)
      if (!(num(r.units) > 0)) e[`len:${r.key}:units`] = 'Більше 0'
    }
    const maxSide = Math.max(num(d.maxW) || 0, num(d.maxH) || 0)
    const longest = d.lengthUnits.reduce((a, r) => (num(r.maxLengthMm) > num(a.maxLengthMm) ? r : a), d.lengthUnits[0])
    if (maxSide && num(longest.maxLengthMm) < maxSide) e[`len:${longest.key}:len`] = 'Менше за макс. формат'
  }
  for (const o of d.options) {
    if (!o.name.trim()) e[`opt:${o.key}:name`] = 'Вкажіть назву'
    if (o.cost.trim() && !(num(o.cost) >= 0)) e[`opt:${o.key}:cost`] = 'Число'
    o.multipliers.forEach((m, i) => !(num(m) > 0) && (e[`opt:${o.key}:m${i}`] = '!'))
    o.rounding.forEach((r, i) => !(num(r) > 0) && (e[`opt:${o.key}:r${i}`] = '!'))
  }
  return e
}
