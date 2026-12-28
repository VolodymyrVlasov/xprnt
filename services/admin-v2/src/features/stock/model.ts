import { cents } from '@/features/merged/model'
import { nInt, nNum } from '@/features/nomenclature/format'
import { formatMoney } from '@/lib/format'

import type { Balance, CountRow, DocState, DocType, ReceiptLine, ReceiptScan, ScanLine, ScanTotals, StockUnit } from './types'

export const UNIT: Record<StockUnit, string> = { sheet: 'арк', pcs: 'шт', mp: 'м.п.' }
export const DOC_LABEL: Record<DocType, string> = { receipt: 'Надходження', writeoff: 'Списання', order: 'Замовлення', close: 'Закриття рулону', count: 'Переоблік', transfer: 'Переміщення' }
export const DOC_TYPES = Object.keys(DOC_LABEL) as DocType[]
export const STATE_LABEL: Record<DocState, string> = { draft: 'Чернетка', counting: 'Рахуємо', transit: 'В дорозі', posted: 'Проведено', canceled: 'Скасовано' }
export const DOC_STATES = Object.keys(STATE_LABEL) as DocState[]

/** «4 250», «48,82», «−140» */
export const qtyText = (n: number) => `${n < 0 ? '−' : ''}${Number.isInteger(n) ? nInt(Math.abs(n)) : nNum(Math.abs(n), 2)}`
export const qtyUnit = (n: number, unit: StockUnit) => `${qtyText(n)} ${UNIT[unit]}`
export const signed = (n: number) => `${n > 0 ? '+' : ''}${qtyText(n)}`

/** sums in the tables stand under a head with «₴» */
export const sum = (n: number) => formatMoney(n).replace(/\s₴$/u, '').replace('-', '−')
export const itemText = (b: Pick<Balance, 'name' | 'size'>) => [b.name, b.size].filter(Boolean).join(' · ')

/** metres have two decimals, sheets and pieces are whole */
export const roundQty = (n: number, unit: StockUnit) => (unit === 'mp' ? cents(n) : Math.round(n))
export const validQty = (n: number, unit: StockUnit) => Number.isFinite(n) && roundQty(n, unit) === n

/** «3*250+120» → 870; null — not a number */
export function parseFact(text: string): number | null {
  const s = text.replace(/\s/g, '').replace(/,/g, '.').replace(/[xх×]/gi, '*')
  if (!/^\d+(\.\d+)?([*+]\d+(\.\d+)?)*$/.test(s)) return null
  return cents(s.split('+').reduce((sum, part) => sum + part.split('*').reduce((m, x) => m * Number(x), 1), 0))
}

export const lineQty = (l: Pick<ReceiptLine, 'packs' | 'perPack'>) => cents(l.packs * l.perPack)
/** quantity the price is for: m² of a roll, otherwise the units of the stock */
export const pricedQty = (l: Pick<ReceiptLine, 'packs' | 'perPack'>, b: Pick<Balance, 'areaWidth'>) => (b.areaWidth === null ? lineQty(l) : (lineQty(l) * b.areaWidth) / 1000)
export const lineSum = (l: Pick<ReceiptLine, 'packs' | 'perPack' | 'price'>, b: Pick<Balance, 'areaWidth'>) => cents(pricedQty(l, b) * (l.price ?? 0))
/** the sum of the invoice was typed: the price follows it */
export function priceFromSum(sum: number, l: Pick<ReceiptLine, 'packs' | 'perPack'>, b: Pick<Balance, 'areaWidth'>): number | null {
  const q = pricedQty(l, b)
  return q > 0 ? Math.round((sum / q) * 10_000) / 10_000 : null
}

// ---------------------------------------------------------------- a recognised document
/** what the price of the document is multiplied by: the cost is always with the VAT */
export const vatFactor = (t: Pick<ScanTotals, 'withVat' | 'vatRate'>) => (t.withVat ? 1 : 1 + (t.vatRate ?? 0) / 100)
/** the sum of a row with the VAT, null — unknown */
export function scanSum(l: Pick<ScanLine, 'qty' | 'price' | 'sum'>, factor: number): number | null {
  const s = l.sum ?? (l.price === null ? null : l.qty * l.price)
  return s === null ? null : cents(s * factor)
}

type UnitKind = 'pack' | 'sheet' | 'pcs' | 'm' | 'm2' | 'other'
function unitKind(unit: string): UnitKind {
  const u = unit.toLowerCase().replace(/[\s.]/g, '')
  if (/^(пач|уп|кор|ящ|рул|набір)/.test(u)) return 'pack'
  if (/^(арк|лист)/.test(u)) return 'sheet'
  if (/^шт/.test(u)) return 'pcs'
  if (/^(м2|м²|квм)/.test(u)) return 'm2'
  if (/^(м|мп|пм|погм)$/.test(u)) return 'm'
  return 'other'
}
/** what one pack holds, from the text of the row: «пач. 250 арк», «0,610×30 м», «кор. 36 шт» */
export function packOf(text: string, unit: StockUnit): number | null {
  const re = unit === 'mp' ? /[×xх*]\s*(\d+(?:[.,]\d+)?)\s*м(?![а-яіїєґ\d²])/i : unit === 'sheet' ? /(\d+)\s*(?:арк|лист)/i : /(\d+)\s*шт/i
  const m = re.exec(text)
  return m ? Number(m[1].replace(',', '.')) : null
}

/** a row of the document in the units of the stock; `known` — how many were in the pack the last time */
export function fromScan(l: ScanLine, b: Pick<Balance, 'unit' | 'areaWidth' | 'perPack' | 'carrier'>, factor: number, known: number | null = null): { packs: number; perPack: number; price: number | null; sure: boolean } {
  const kind = unitKind(l.unit)
  const pack = known ?? packOf(l.text, b.unit) ?? b.perPack
  const done = (packs: number, perPack: number, sure: boolean) => {
    const sum = scanSum(l, factor)
    const line = { packs, perPack }
    return { ...line, price: sum === null ? null : priceFromSum(sum, line, b), sure: sure && lineQty(line) > 0 && validQty(lineQty(line), b.unit) }
  }
  // rolls are often counted by pieces
  if (kind === 'pack' || (kind === 'pcs' && b.carrier === 'roll')) return done(l.qty, pack ?? 0, pack !== null)
  const right = b.unit === 'mp' ? kind === 'm' || (kind === 'm2' && b.areaWidth !== null) : b.unit === kind
  const qty = kind === 'm2' && b.areaWidth !== null ? cents(l.qty / (b.areaWidth / 1000)) : l.qty
  const packs = pack ? qty / pack : 0
  if (pack && packs >= 1 && Number.isInteger(packs)) return done(packs, pack, right)
  // the metres of several rolls cannot be told apart
  return done(1, qty, right && b.carrier !== 'roll')
}

/** rows of the document that still have no item */
export function openScanLines(scan: ReceiptScan | null | undefined, lines: Array<Pick<ReceiptLine, 'scanId'>>, skipped = scan?.skipped ?? []): ScanLine[] {
  const taken = new Set([...skipped, ...lines.map((l) => l.scanId)])
  return (scan?.lines ?? []).filter((l) => !taken.has(l.id))
}
/** up to 1 ₴ is the rounding of the supplier */
export const totalsMatch = (sum: number, total: number) => Math.abs(sum - total) <= 1

/** the prices of the receipt that differ from the cost of the item; the last line of an item wins */
export function costChanges<L extends ReceiptLine>(lines: L[], balanceOf: (l: L) => Balance | undefined): Array<{ balance: Balance; from: number; to: number }> {
  const out = new Map<number, { balance: Balance; from: number; to: number }>()
  for (const l of lines) {
    const balance = balanceOf(l)
    if (!balance || !l.price || balance.costUah === null) continue
    if (Math.abs(l.price - balance.costUah) < 0.005) out.delete(l.itemId)
    else out.set(l.itemId, { balance, from: balance.costUah, to: l.price })
  }
  return [...out.values()]
}

export interface CountSummary {
  counted: number
  total: number
  same: number
  shortage: number
  surplus: number
}
export function countSummary(rows: CountRow[]): CountSummary {
  const counted = rows.filter((r) => r.fact !== null)
  const sum = (f: (n: number) => boolean) => cents(counted.reduce((s, r) => s + (r.amount !== null && f(r.amount) ? r.amount : 0), 0))
  return { counted: counted.length, total: rows.length, same: counted.filter((r) => r.diff === 0).length, shortage: sum((n) => n < 0), surplus: sum((n) => n > 0) }
}

/** rows of a count in groups, in the order of the nomenclature */
export function byGroup(rows: CountRow[]): Array<{ id: string; name: string; rows: CountRow[] }> {
  const out = new Map<string, { id: string; name: string; rows: CountRow[] }>()
  for (const r of rows) {
    const g = out.get(r.groupId) ?? { id: r.groupId, name: r.groupName, rows: [] }
    g.rows.push(r)
    out.set(r.groupId, g)
  }
  return [...out.values()]
}
