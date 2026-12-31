/**
 * «Склад» (specs/44-stock.md). The balances lie in the nomenclature (`sizes[].stock`, rolls) and change only through
 * the documents of this file. In memory like the nomenclature: edits live until the page is reloaded.
 */
import { cents } from '@/features/merged/model'
import { costUah } from '@/features/nomenclature/pricing'
import type { Group, Item, Movement, Roll } from '@/features/nomenclature/types'
import { DOC_LABEL, fromScan, lineQty, openScanLines, parseFact, qtyUnit, roundQty, validQty, vatFactor } from '@/features/stock/model'
import type { Balance, Consumption, CountLine, CountReason, CountRow, CountStart, CountView, DocRow, DocView, OrderMaterial, ReceiptLine, ReceiptSave, ReceiptScan, ReceiptView, RelatedDraft, ScanFile, StockDoc, StockLine, StockUnit, TransferSave, TransferView, WriteoffBody } from '@/features/stock/types'
import { now } from '@/lib/clock'
import { plural } from '@/lib/format'
import { stageIndex } from '@/lib/status'
import type { Order } from '@/types'

import { FX, SUPPLIERS } from './data/nomenclature'
import { generateItems } from './data/orderDoc'
import { SEED_COUNT, SEED_DOCS, seedDoc } from './data/stock'
import type { Reading } from './data/stockScan'
import { db } from './db'
import { liveRolls, nomState } from './nomenclatureStore'

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; detail: string }
const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const no = (status: number, detail: string): Result<never> => ({ ok: false, status, detail })

const SYSTEM = 'Система'
const DONE = stageIndex('done')
const PRINTING = stageIndex('printing')

// ---------------------------------------------------------------- places: an item in one size
interface Place {
  key: string
  item: Item
  group: Group
  sizeId: string
  /** roll items */
  width: number | null
}
const keyOf = (itemId: number, sizeId: string) => `${itemId}:${sizeId}`
const groupOf = (i: Item) => nomState.groups.find((g) => g.id === i.groupId)

function placesOf(i: Item): Place[] {
  const group = groupOf(i)
  if (!group || group.service || group.unit === 'op') return []
  return i.carrier === 'roll' ? i.rollWidths.map((w) => ({ key: keyOf(i.id, w.id), item: i, group, sizeId: w.id, width: w.width })) : i.sizes.map((x) => ({ key: keyOf(i.id, x.id), item: i, group, sizeId: x.id, width: null }))
}
export function place(itemId: number, sizeId: string): Place | undefined {
  const i = nomState.items.find((x) => x.id === itemId)
  return i && placesOf(i).find((p) => p.sizeId === sizeId)
}
const placeByKey = (key: string) => place(Number(key.split(':')[0]), key.slice(key.indexOf(':') + 1))
const nodeOrder = () => new Map(nomState.groups.map((g, i) => [g.id, i]))
const allPlaces = () => {
  const order = nodeOrder()
  return nomState.items.flatMap(placesOf).sort((a, b) => order.get(a.group.id)! - order.get(b.group.id)!)
}

const unitOf = (p: Place): StockUnit => (p.width !== null || p.group.unit === 'mp' ? 'mp' : p.group.unit === 'pcs' ? 'pcs' : 'sheet')
const areaWidth = (p: Place) => (p.width !== null && p.group.unit === 'm2' ? p.width : null)
/** ₴ per unit of the stock */
const unitCost = (p: Place) => (costUah(p.item.cost, FX) * (areaWidth(p) ?? 1000)) / 1000

const FORMATS: Record<string, string> = { '320x450': 'SRA3', '297x420': 'A3', '210x297': 'A4' }
function sizeLabel(p: Place): string {
  if (p.width !== null) return `${p.width} мм`
  const x = p.item.sizes.find((s) => s.id === p.sizeId)!
  return x.w ? (FORMATS[`${x.w}x${x.h}`] ?? `${x.w} × ${x.h}`) : (p.item.attributes?.Розмір ?? '')
}

// ---------------------------------------------------------------- balances per branch
interface StockState {
  docs: StockDoc[]
  /** sheets and pieces of the branches other than the first one; the first has the rest of `sizes[].stock` */
  others: Record<string, Record<string, number>>
  perPack: Record<string, number>
  /** supplier + name in its documents → the item chosen the last time */
  aliases: Record<string, { itemId: number; sizeId: string; perPack: number }>
}
export const stockState: StockState = { docs: [], others: {}, perPack: {}, aliases: {} }

const mainBranch = () => db.branches[0].id
/** a deleted branch leaves its stock to the first one */
const branchOf = (id: string) => (db.branches.some((b) => b.id === id) ? id : mainBranch())
const branchName = (id: string) => db.branches.find((b) => b.id === id)?.name ?? ''

const rollsAt = (p: Place, branchId?: string): Roll[] => liveRolls(p.item.id).filter((r) => r.width === p.width && (!branchId || branchOf(r.branchId) === branchId))
const sizeRow = (p: Place) => p.item.sizes.find((x) => x.id === p.sizeId)!

export function onHand(p: Place, branchId: string): number {
  if (p.width !== null) return cents(rollsAt(p, branchId).reduce((s, r) => s + r.restMp, 0))
  const others = Object.entries(stockState.others[p.key] ?? {}).filter(([b]) => b !== mainBranch() && branchOf(b) === b)
  if (branchId !== mainBranch()) return others.find(([b]) => b === branchId)?.[1] ?? 0
  return cents(sizeRow(p).stock - others.reduce((s, [, n]) => s + n, 0))
}

const findRoll = (itemId: number, no: string) => nomState.rolls[itemId]?.find((r) => r.no === no)

/** the only place where a balance changes */
function apply(lines: StockLine[], sign: 1 | -1) {
  for (const l of lines) {
    const p = place(l.itemId, l.sizeId)
    if (!p) continue
    const qty = l.qty * sign
    if (l.roll) {
      const r = findRoll(l.itemId, l.roll)
      if (r) r.restMp = cents(r.restMp + qty)
    } else if (p.width === null) {
      const x = sizeRow(p)
      x.stock = cents(x.stock + qty)
      if (l.branchId !== mainBranch()) (stockState.others[p.key] ??= {})[l.branchId] = cents((stockState.others[p.key][l.branchId] ?? 0) + qty)
    }
  }
}

/** m.p. are taken from the open roll, then from the new ones, which become open */
function takeFromRolls(p: Place, branchId: string, qty: number): Array<{ roll: Roll; qty: number }> {
  const rolls = rollsAt(p, branchId).sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || a.no.localeCompare(b.no))
  const out: Array<{ roll: Roll; qty: number }> = []
  let left = qty
  rolls.forEach((roll, i) => {
    const take = i === rolls.length - 1 ? left : Math.min(left, Math.max(0, roll.restMp))
    if (take > 0) out.push({ roll, qty: cents(take) })
    left = cents(left - take)
  })
  return out
}

// ---------------------------------------------------------------- orders: reserve, in work, write-off at «Готово»
const orderItems = (o: Order) => db.items[o.id] ?? generateItems(o)

/** what an order takes, by places: the first size (width) of the item is used by the calculator first */
function orderTakes(o: Order): Array<{ p: Place; qty: number }> {
  const sum = new Map<string, { p: Place; qty: number }>()
  for (const c of orderItems(o).flatMap((i): Consumption[] => i.consumption ?? [])) {
    const item = nomState.items.find((i) => i.id === c.itemId)
    const p = item && placesOf(item)[0]
    if (!p) continue
    const width = areaWidth(p)
    const qty = width === null ? c.qty : c.qty / (width / 1000)
    sum.set(p.key, { p, qty: (sum.get(p.key)?.qty ?? 0) + qty })
  }
  return [...sum.values()].map((x) => ({ p: x.p, qty: unitOf(x.p) === 'mp' ? cents(x.qty) : Math.ceil(x.qty - 1e-9) }))
}

/** key → quantity of the orders whose stage fits, at the branches that make them */
function takenBy(branches: string[], fits: (stage: number) => boolean): Map<string, number> {
  const out = new Map<string, number>()
  for (const o of db.orders) {
    if (!fits(stageIndex(o.status)) || !branches.includes(branchOf(o.production_branch_id))) continue
    for (const { p, qty } of orderTakes(o)) out.set(p.key, cents((out.get(p.key) ?? 0) + qty))
  }
  return out
}
/** from «Очікує» until «Готово» */
const reserve = (branches: string[]) => takenBy(branches, (s) => s >= stageIndex('pending') && s < DONE)
/** printed, but not written off yet: it is not on the shelf */
const inWork = (branches: string[]) => takenBy(branches, (s) => s >= stageIndex('printed') && s < DONE)

function takeLines(branchId: string, takes: Array<{ p: Place; qty: number }>): StockLine[] {
  return takes.flatMap(({ p, qty }): StockLine[] => {
    const base = { branchId, itemId: p.item.id, sizeId: p.sizeId, cost: unitCost(p) }
    if (p.width === null) return [{ ...base, roll: null, qty: -qty }]
    const parts = takeFromRolls(p, branchId, qty)
    for (const { roll } of parts)
      if (roll.status === 'new') {
        roll.status = 'open'
        roll.openedAt = dayOf(now())
      }
    return parts.length ? parts.map((x) => ({ ...base, roll: x.roll.no, qty: -x.qty })) : [{ ...base, roll: null, qty: -qty }]
  })
}
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const newDoc = (d: Pick<StockDoc, 'type' | 'number' | 'branchId' | 'author'> & Partial<StockDoc>): StockDoc => ({ ...seedDoc({ at: now().toISOString(), ...d }), branchId: d.branchId })
function add(d: StockDoc): StockDoc {
  stockState.docs.push(d)
  return d
}
function post(d: StockDoc) {
  apply(d.lines, 1)
  d.state = 'posted'
}
function revert(d: StockDoc, by: string) {
  apply(d.lines, -1)
  d.state = 'canceled'
  d.canceled = { at: now().toISOString(), by }
}

const orderDocs = () => new Map(stockState.docs.filter((d) => d.type === 'order' && d.state === 'posted').map((d) => [d.number, d]))
function writeOffOrder(o: Order, takes = orderTakes(o)) {
  const branchId = branchOf(o.production_branch_id)
  post(add(newDoc({ id: `${o.number}-${stockState.docs.length}`, type: 'order', number: o.number, branchId, author: SYSTEM, lines: takeLines(branchId, takes.filter((t) => t.qty > 0)) })))
}
/** the state of an order changes in many places: the documents follow it before every read of the stock */
export function settle() {
  const posted = orderDocs()
  for (const o of db.orders) {
    const doc = posted.get(o.number)
    const stage = stageIndex(o.status)
    if (stage >= DONE && !doc) writeOffOrder(o)
    else if (stage >= 0 && stage < DONE && doc) revert(doc, SYSTEM)
  }
}

/** asked when an order is cancelled after it went to print; before that the reserve simply goes */
export function materialsToAsk(o: Order): OrderMaterial[] {
  const stage = stageIndex(o.status)
  if (stage < PRINTING || stage >= DONE) return []
  return orderTakes(o).map(({ p, qty }) => ({ balanceId: p.key, name: p.item.name, size: sizeLabel(p), unit: unitOf(p), qty }))
}
export function writeOffCanceled(o: Order, takes: Array<{ balanceId: string; qty: number }>): Result<null> {
  const asked = new Map(materialsToAsk(o).map((m) => [m.balanceId, m]))
  if (takes.some((t) => !asked.has(t.balanceId) || !(t.qty >= 0) || t.qty > asked.get(t.balanceId)!.qty || !validQty(t.qty, asked.get(t.balanceId)!.unit))) return no(422, 'Перевірте кількість матеріалу')
  const real = takes.filter((t) => t.qty > 0).map((t) => ({ p: placeByKey(t.balanceId)!, qty: t.qty }))
  if (real.length) writeOffOrder(o, real)
  return ok(null)
}

// ---------------------------------------------------------------- «Залишки»
const affects = (d: StockDoc) => d.state === 'posted' || d.state === 'transit' || d.state === 'canceled'

export function balances(branches: string[], money: boolean): Balance[] {
  settle()
  const reserved = reserve(branches)
  const last = new Map<string, string>()
  const coming = new Map<string, number>()
  const plus = (m: Map<string, number>, key: string, n: number) => m.set(key, cents((m.get(key) ?? 0) + n))
  for (const d of stockState.docs) {
    if (d.state === 'transit' && [d.branchId, d.transfer!.toBranchId].some((b) => branches.includes(b))) for (const l of d.transfer!.lines) plus(coming, keyOf(l.itemId, l.sizeId), l.qty)
    if (!affects(d)) continue
    for (const l of d.lines) {
      const key = keyOf(l.itemId, l.sizeId)
      const at = d.canceled?.at ?? d.at
      if (branches.includes(branchOf(l.branchId)) && at > (last.get(key) ?? '')) last.set(key, at)
    }
  }
  return allPlaces().map((p) => {
    const byBranch = Object.fromEntries(branches.map((b) => [b, onHand(p, b)]))
    const stock = cents(branches.reduce((s, b) => s + byBranch[b], 0))
    const res = reserved.get(p.key) ?? 0
    const cost = unitCost(p)
    return {
      id: p.key,
      itemId: p.item.id,
      sizeId: p.sizeId,
      name: p.item.name,
      article: p.item.article,
      groupId: p.group.id,
      groupName: p.group.name,
      size: sizeLabel(p),
      unit: unitOf(p),
      carrier: p.item.carrier,
      onHand: stock,
      reserved: res,
      available: cents(stock - res),
      lastAt: last.get(p.key) ?? null,
      rolls: p.width === null ? [] : rollsAt(p).filter((r) => branches.includes(branchOf(r.branchId))).map((r) => ({ no: r.no, restMp: r.restMp, branchId: branchOf(r.branchId) })),
      byBranch: branches.length > 1 ? byBranch : null,
      inTransit: coming.get(p.key) ?? 0,
      areaWidth: areaWidth(p),
      perPack: stockState.perPack[p.key] ?? (p.width !== null ? (p.item.rollWidths.find((w) => w.id === p.sizeId)?.lengthM ?? null) : null),
      supplierId: p.item.supplierId,
      value: money ? cents(stock * cost) : null,
      costUah: money ? costUah(p.item.cost, FX) : null,
    }
  })
}

/** item → reserve in the units of the calculator (sheets, pieces, m.p.) */
export function reserveByItem(): Map<number, number> {
  const out = new Map<number, number>()
  for (const [key, qty] of reserve(db.branches.map((b) => b.id))) out.set(parseInt(key), cents((out.get(parseInt(key)) ?? 0) + qty))
  return out
}

// ---------------------------------------------------------------- «Документи»
const docOf = (id: string, type?: StockDoc['type']) => stockState.docs.find((d) => d.id === id && (!type || d.type === type))
const supplierName = (id: string | null) => SUPPLIERS.find((x) => x.id === id)?.name ?? 'Без постачальника'
const positions = (n: number) => `${n} ${plural(n, ['позиція', 'позиції', 'позицій'])}`

function linesText(lines: Array<Pick<StockLine, 'itemId' | 'sizeId' | 'qty'>>): string {
  if (lines.length !== 1) return positions(lines.length)
  const p = place(lines[0].itemId, lines[0].sizeId)
  return p ? [p.item.name, sizeLabel(p), qtyUnit(Math.abs(lines[0].qty), unitOf(p))].filter(Boolean).join(' · ') : 'Позицію видалено'
}
function summary(d: StockDoc): string {
  if (d.receipt) return [supplierName(d.receipt.supplierId), d.receipt.invoiceNo ? `${d.receipt.scan?.kind === 'invoice' ? 'рахунок' : 'накладна'} ${d.receipt.invoiceNo}` : positions(d.receipt.lines.length)].join(' · ')
  if (d.count) {
    const names = [...new Set(d.count.lines.flatMap((l) => place(l.itemId, l.sizeId)?.group.name ?? []))]
    return `${d.count.scope === 'all' ? 'Весь склад' : names.length > 2 ? `${names.slice(0, 2).join(', ')} та інші` : names.join(', ')} · ${positions(d.count.lines.length)}`
  }
  if (d.transfer) return `${branchName(d.branchId)} – ${branchName(d.transfer.toBranchId)} · ${positions(d.transfer.lines.length)}`
  return [linesText(d.lines), d.reason].filter(Boolean).join(' · ')
}
const amountOf = (d: StockDoc) => (d.state === 'posted' || d.state === 'canceled' ? cents(d.lines.reduce((s, l) => s + l.qty * l.cost, 0)) : null)
export const docRow = (d: StockDoc, money: boolean): DocRow => ({
  id: d.id,
  type: d.type,
  number: d.number,
  state: d.state,
  at: d.at,
  author: d.author,
  branchId: branchOf(d.branchId),
  summary: summary(d),
  // moving between branches costs nothing
  amount: money && d.type !== 'transfer' ? amountOf(d) : null,
  orderNo: d.type === 'order' ? d.number : null,
  itemId: d.type === 'close' ? (d.lines[0]?.itemId ?? null) : null,
})
const seenBy = (d: StockDoc, branches: string[]) => branches.includes(branchOf(d.branchId)) || Boolean(d.transfer && branches.includes(d.transfer.toBranchId))

export function documents(branches: string[], money: boolean): DocRow[] {
  settle()
  return stockState.docs.filter((d) => seenBy(d, branches)).sort((a, b) => b.at.localeCompare(a.at)).map((d) => docRow(d, money))
}
export function documentView(id: string, branches: string[], money: boolean): DocView | null {
  const d = docOf(id)
  if (!d || !seenBy(d, branches)) return null
  return {
    ...docRow(d, money),
    toBranchId: d.transfer?.toBranchId ?? null,
    comment: d.comment,
    reason: d.reason,
    lines: d.lines.map(({ cost, ...l }) => {
      const p = place(l.itemId, l.sizeId)
      return { ...l, name: p?.item.name ?? 'Позицію видалено', size: p ? sizeLabel(p) : '', unit: p ? unitOf(p) : 'sheet', amount: money ? cents(l.qty * cost) : null }
    }),
  }
}

const PREFIX = { receipt: 'ПН', writeoff: 'СП', count: 'ПО', transfer: 'ПМ' }
function nextNumber(type: keyof typeof PREFIX): string {
  const last = Math.max(0, ...stockState.docs.filter((d) => d.type === type).map((d) => Number(d.number.slice(3))))
  return `${PREFIX[type]}-${last + 1}`
}

/** «Скасувати проведення»: the balance goes back, both entries stay */
export function cancelDocument(id: string, by: string, admin: boolean): Result<StockDoc> {
  const d = docOf(id)
  if (!d) return no(404, 'Документ не знайдено')
  if (d.state !== 'posted' || !['receipt', 'writeoff', 'count'].includes(d.type)) return no(409, 'Цей документ не скасовується')
  if (d.type !== 'writeoff' && !admin) return no(403, 'Скасувати проведення може адміністратор')
  const used = new Set<string>()
  for (const l of d.lines.filter((x) => x.qty > 0)) {
    const p = place(l.itemId, l.sizeId)
    if (!p) continue
    const roll = l.roll ? findRoll(l.itemId, l.roll) : null
    const enough = roll ? roll.restMp >= l.qty && !roll.inTransit && branchOf(roll.branchId) === branchOf(l.branchId) : onHand(p, branchOf(l.branchId)) >= l.qty
    if (enough) continue
    used.add(p.item.name)
    stockState.docs.filter((x) => x !== d && x.state !== 'canceled' && x.at > d.at && x.lines.some((y) => y.qty < 0 && y.itemId === l.itemId && y.sizeId === l.sizeId)).forEach((x) => used.add(x.number))
  }
  if (used.size) return no(409, `Матеріал уже використано: ${[...used].slice(0, 5).join(', ')}`)
  const gone = d.lines.filter((l) => l.qty < 0 && l.roll && findRoll(l.itemId, l.roll)?.status === 'closed')
  if (gone.length) return no(409, `Рулон ${gone[0].roll} уже закрито`)
  revert(d, by)
  if (d.receipt) {
    for (const l of d.lines) if (l.roll) nomState.rolls[l.itemId] = nomState.rolls[l.itemId].filter((r) => r.no !== l.roll)
    // a cost changed again after this receipt stays
    for (const c of d.costs) {
      const item = nomState.items.find((i) => i.id === c.itemId)
      if (item && item.cost.value === c.to.value && item.cost.currency === c.to.currency) item.cost = { ...c.from }
    }
  }
  return ok(d)
}

// ---------------------------------------------------------------- «Надходження»
export function receiptView(id: string, branches: string[], money: boolean): ReceiptView | null {
  const d = docOf(id, 'receipt')
  if (!d || !seenBy(d, branches)) return null
  const r = d.receipt!
  const keys = new Set(r.lines.map((l) => keyOf(l.itemId, l.sizeId)))
  return {
    ...docRow(d, money),
    ...r,
    lines: r.lines.map((l) => ({ ...l, price: money ? l.price : null })),
    scan: r.scan ? (money ? r.scan : withoutMoney(r.scan)) : null,
    comment: d.comment,
    items: balances([branchOf(d.branchId)], money).filter((b) => keys.has(b.id)),
    duplicate: duplicateOf(r.supplierId, r.invoiceNo, d.id),
    related: relatedOf(d),
  }
}
/** the file shows the prices too */
const withoutMoney = (s: ReceiptScan): ReceiptScan => ({ ...s, net: null, vat: null, total: null, files: [], lines: s.lines.map((l) => ({ ...l, price: null, sum: null })) })

// ---- a document read by the AI (Stock-Scan*): it only fills a draft
const aliasKey = (supplierId: string, text: string) => `${supplierId}|${text.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()}`

/** `r` = null — nothing could be read: the draft has only the files */
export function draftFromScan(r: Reading | null, files: ScanFile[], date: string, branchId: string, by: string): StockDoc {
  const supplierId = SUPPLIERS.find((x) => x.name.toLowerCase() === r?.supplierName.toLowerCase())?.id ?? null
  const all = new Map(balances([branchId], true).map((b) => [b.id, b]))
  const lines = (r?.lines ?? []).flatMap((l): ReceiptLine[] => {
    const known = supplierId ? stockState.aliases[aliasKey(supplierId, l.text)] : undefined
    const guess = r!.guesses[l.id]
    const b = (known && all.get(keyOf(known.itemId, known.sizeId))) ?? (guess && all.get(keyOf(guess.itemId, guess.sizeId)))
    if (!b) return []
    const mine = known && b.id === keyOf(known.itemId, known.sizeId)
    const { sure, ...qty } = fromScan(l, b, vatFactor(r!), mine ? known.perPack : null)
    return [{ id: crypto.randomUUID(), itemId: b.itemId, sizeId: b.sizeId, ...qty, scanId: l.id, check: !sure || !(mine || guess.sure) }]
  })
  const scan: ReceiptScan = { kind: r?.kind ?? 'waybill', supplierName: r?.supplierName ?? '', withVat: r?.withVat ?? true, vatRate: r?.vatRate ?? null, net: r?.net ?? null, vat: r?.vat ?? null, total: r?.total ?? null, lines: r?.lines ?? [], skipped: [], files, failed: !r }
  return add(newDoc({ ...numbered('receipt'), branchId, author: by, state: 'draft', receipt: { supplierId, invoiceNo: r?.number ?? '', date, updateCost: true, lines, scan } }))
}

/** a waybill for the goods of a draft made from an invoice */
function relatedOf(d: StockDoc): RelatedDraft | null {
  const r = d.receipt!
  if (d.state !== 'draft' || r.scan?.kind !== 'waybill' || !r.supplierId) return null
  const came = new Map<string, number>()
  for (const l of r.lines) came.set(keyOf(l.itemId, l.sizeId), (came.get(keyOf(l.itemId, l.sizeId)) ?? 0) + lineQty(l))
  const into = stockState.docs.find((x) => x.state === 'draft' && x.branchId === d.branchId && x.receipt?.scan?.kind === 'invoice' && x.receipt.supplierId === r.supplierId && x.receipt.lines.some((l) => came.has(keyOf(l.itemId, l.sizeId))))
  if (!into) return null
  const { invoiceNo, lines, scan } = into.receipt!
  const missing = lines.flatMap((l) => {
    const key = keyOf(l.itemId, l.sizeId)
    const p = placeByKey(key)
    const have = Math.min(lineQty(l), came.get(key) ?? 0)
    came.set(key, (came.get(key) ?? 0) - have)
    const rest = cents(lineQty(l) - have)
    return p && rest > 0 ? [[p.item.name, sizeLabel(p), qtyUnit(rest, unitOf(p))].filter(Boolean).join(' · ')] : []
  })
  return { id: into.id, number: into.number, invoiceNo, missing: [...missing, ...openScanLines(scan, lines).map((l) => `${l.text} · ${l.qty} ${l.unit}`)] }
}
/** the draft of the invoice takes what is in the waybill and keeps its own number; the second draft goes */
export function mergeReceipt(id: string): Result<StockDoc> {
  const d = docOf(id, 'receipt')
  const to = d && relatedOf(d)
  const into = to && docOf(to.id, 'receipt')
  if (!d || !into) return no(409, 'Чернетки з рахунку вже немає')
  const [from, old] = [d.receipt!, into.receipt!]
  into.receipt = { ...from, scan: { ...from.scan!, files: [...from.scan!.files, ...old.scan!.files] } }
  into.comment = [into.comment, d.comment, `Рахунок ${old.invoiceNo}`, to.missing.length && `Не приїхало: ${to.missing.join('; ')}`].filter(Boolean).join('\n')
  stockState.docs = stockState.docs.filter((x) => x !== d)
  return ok(into)
}
export function duplicateOf(supplierId: string | null, invoiceNo: string, except?: string): string | null {
  const no = invoiceNo.trim()
  return (supplierId && no && stockState.docs.find((d) => d.id !== except && d.state !== 'canceled' && d.receipt?.supplierId === supplierId && d.receipt.invoiceNo === no)?.number) || null
}

/** a draft changes nothing; posting adds the goods, the rolls get their numbers */
export function saveReceipt(id: string | null, b: ReceiptSave, branchId: string, by: string, money: boolean): Result<StockDoc> {
  const old = id ? docOf(id, 'receipt') : undefined
  if (id && !old) return no(404, 'Документ не знайдено')
  if (old && old.state !== 'draft') return no(409, 'Проведений документ не змінюється')
  if (b.post && !money) return no(403, 'Провести надходження може адміністратор')
  const known = new Map(old?.receipt!.lines.map((l) => [l.id, l.price]))
  // who does not see the prices does not change them
  const was = old?.receipt!.scan
  const scan = was ? { ...was, skipped: (b.skipped ?? []).filter((x) => was.lines.some((l) => l.id === x)) } : null
  // … and the price of a row recognised in the document comes from the document
  const fromDocument = (l: ReceiptLine) => {
    const row = scan?.lines.find((x) => x.id === l.scanId)
    const p = row && place(l.itemId, l.sizeId)
    return p ? fromScan(row, { unit: unitOf(p), areaWidth: areaWidth(p), perPack: l.perPack, carrier: p.item.carrier }, vatFactor(scan!), l.perPack).price : null
  }
  const lines = b.lines.map((l) => ({ ...l, price: money ? l.price : (known.get(l.id) ?? fromDocument(l)) }))
  for (const l of lines) {
    const p = place(l.itemId, l.sizeId)
    if (!p) return no(422, 'Позицію не знайдено')
    if (!(l.packs >= 0) || !(l.perPack >= 0) || (l.price !== null && !(l.price >= 0))) return no(422, `${p.item.name}: перевірте кількість і ціну`)
    if (!b.post) continue
    if (l.check) return no(422, `${p.item.name}: перевірте рядок`)
    if (!(lineQty(l) > 0) || !validQty(lineQty(l), unitOf(p)) || (p.width !== null && !Number.isInteger(l.packs))) return no(422, `${p.item.name}: перевірте кількість`)
    if (!l.price) return no(422, `${p.item.name}: вкажіть ціну`)
  }
  if (b.post && !b.supplierId) return no(422, 'Виберіть постачальника')
  const open = openScanLines(scan, lines)
  if (b.post && open.length) return no(422, `Виберіть позицію: ${open[0].text}`)
  if (b.post && !lines.length) return no(422, 'Додайте позиції')

  const d = old ?? add(newDoc({ ...numbered('receipt'), branchId, author: by, state: 'draft' }))
  d.branchId = branchId
  d.comment = b.comment.trim()
  d.receipt = { supplierId: b.supplierId, invoiceNo: b.invoiceNo.trim(), date: b.date, updateCost: b.updateCost, lines, scan }
  if (!b.post) return ok(d)

  d.at = now().toISOString()
  d.author = by
  d.lines = lines.flatMap((l): StockLine[] => {
    const p = place(l.itemId, l.sizeId)!
    const base = { branchId, itemId: l.itemId, sizeId: l.sizeId, cost: (l.price! * (areaWidth(p) ?? 1000)) / 1000 }
    stockState.perPack[p.key] = l.perPack
    const row = scan?.lines.find((x) => x.id === l.scanId)
    if (row) stockState.aliases[aliasKey(b.supplierId!, row.text)] = { itemId: l.itemId, sizeId: l.sizeId, perPack: l.perPack }
    if (p.width === null) return [{ ...base, roll: null, qty: lineQty(l) }]
    return Array.from({ length: l.packs }, () => {
      const no = nextRoll()
      ;(nomState.rolls[l.itemId] ??= []).push({ id: no.toLowerCase(), branchId, no, width: p.width!, lengthM: l.perPack, restMp: 0, openedAt: null, status: 'new' })
      return { ...base, roll: no, qty: l.perPack }
    })
  })
  post(d)
  if (b.updateCost)
    for (const l of lines) {
      const item = nomState.items.find((i) => i.id === l.itemId)!
      if (Math.abs(l.price! - costUah(item.cost, FX)) < 0.005) continue
      const to = { value: Math.round((l.price! / FX[item.cost.currency]) * 10_000) / 10_000, currency: item.cost.currency }
      // two sizes of one item: the way back leads to the first cost
      const was = d.costs.find((c) => c.itemId === item.id)
      if (was) was.to = to
      else d.costs.push({ itemId: item.id, from: { ...item.cost }, to })
      item.cost = { ...to }
    }
  return ok(d)
}
const numbered = (type: keyof typeof PREFIX) => {
  const number = nextNumber(type)
  return { type, id: number, number }
}
function nextRoll(): string {
  const last = Math.max(0, ...Object.values(nomState.rolls).flatMap((rs) => rs.map((r) => Number(r.no.replace(/\D/g, '')) || 0)))
  return `R-${String(last + 1).padStart(4, '0')}`
}
export function deleteDraft(id: string): Result<null> {
  const d = docOf(id)
  if (!d) return no(404, 'Документ не знайдено')
  if (d.state !== 'draft') return no(409, 'Видалити можна лише чернетку')
  stockState.docs = stockState.docs.filter((x) => x !== d)
  return ok(null)
}

// ---------------------------------------------------------------- «Списання»
export function writeOff(b: WriteoffBody, branchId: string, by: string): Result<StockDoc> {
  const p = placeByKey(b.balanceId)
  if (!p) return no(422, 'Виберіть позицію')
  if (!(b.qty > 0) || !validQty(b.qty, unitOf(p))) return no(422, 'Вкажіть кількість')
  if (!b.reason) return no(422, 'Виберіть причину')
  if (b.reason === 'Інше' && !b.comment.trim()) return no(422, 'Напишіть коментар')
  const roll = p.width === null ? null : rollsAt(p, branchId).find((r) => r.no === b.roll)
  if (p.width !== null && !roll) return no(422, 'Виберіть рулон')
  if (b.qty > (roll ? roll.restMp : onHand(p, branchId))) return no(422, 'На складі стільки немає')
  const d = add(newDoc({ ...numbered('writeoff'), branchId, author: by, reason: b.reason, comment: b.comment.trim(), lines: [{ branchId, itemId: p.item.id, sizeId: p.sizeId, roll: roll?.no ?? null, qty: -b.qty, cost: unitCost(p) }] }))
  if (roll?.status === 'new') {
    roll.status = 'open'
    roll.openedAt = dayOf(now())
  }
  post(d)
  return ok(d)
}

/** «Закрити рулон» of the item card: the rest of the book balance goes as the waste of the roll */
export function closeRoll(id: string, coreMm: number, by: string): Result<Roll> {
  for (const [itemId, rolls] of Object.entries(nomState.rolls)) {
    const r = rolls.find((x) => x.id === id)
    if (!r) continue
    if (r.status !== 'open' || r.inTransit) return no(409, 'Закрити можна лише відкритий рулон')
    const p = placesOf(nomState.items.find((i) => i.id === Number(itemId))!).find((x) => x.width === r.width)
    if (!p) return no(409, 'Ширину рулону видалено з позиції')
    post(add(newDoc({ id: `close-${r.no}`, type: 'close', number: r.no, branchId: branchOf(r.branchId), author: by, comment: `на гільзі ${coreMm} мм`, lines: [{ branchId: branchOf(r.branchId), itemId: p.item.id, sizeId: p.sizeId, roll: r.no, qty: -r.restMp, cost: unitCost(p) }] })))
    r.status = 'closed'
    return ok(r)
  }
  return no(404, 'Рулон не знайдено')
}

// ---------------------------------------------------------------- «Переоблік»
function countPlaces(b: CountStart): Place[] {
  const ids = new Set(b.scope === 'groups' ? b.groupIds : b.balanceIds)
  return allPlaces().filter((p) => b.scope === 'all' || ids.has(b.scope === 'groups' ? p.group.id : p.key))
}
const countLines = (places: Place[], branchId: string): CountLine[] =>
  places
    .flatMap((p) => (p.width === null ? [{ p, roll: null as string | null }] : rollsAt(p, branchId).map((r) => ({ p, roll: r.no as string | null }))))
    .map(({ p, roll }, i) => ({ id: `c${i + 1}`, itemId: p.item.id, sizeId: p.sizeId, roll, text: '', fact: null, book: null, inWork: null, who: null, reason: null }))

export function startCount(b: CountStart, branchId: string, by: string): Result<StockDoc> {
  settle()
  const lines = countLines(countPlaces(b), branchId)
  if (!lines.length) return no(422, 'Немає що рахувати')
  const keys = new Set(lines.map((l) => keyOf(l.itemId, l.sizeId)))
  const busy = stockState.docs.find((d) => d.state === 'counting' && branchOf(d.branchId) === branchId && d.count!.lines.some((l) => keys.has(keyOf(l.itemId, l.sizeId))))
  if (busy) return no(409, `Частину позицій уже рахують у ${busy.number}`)
  return ok(add(newDoc({ ...numbered('count'), branchId, author: by, state: 'counting', count: { scope: b.scope, showBook: b.showBook, lines } })))
}

/** the books now: the balance and what of it is printed but not written off */
function liveBook(branchId: string) {
  const work = inWork([branchId])
  return (l: CountLine): { book: number; inWork: number } => {
    const p = place(l.itemId, l.sizeId)
    if (!p) return { book: 0, inWork: 0 }
    const used = work.get(p.key) ?? 0
    if (!l.roll) return { book: onHand(p, branchId), inWork: used }
    const roll = rollsAt(p, branchId).find((r) => r.no === l.roll)
    return { book: roll?.restMp ?? 0, inWork: used ? (takeFromRolls(p, branchId, used).find((x) => x.roll === roll)?.qty ?? 0) : 0 }
  }
}

export function countView(id: string, branches: string[], money: boolean): CountView | null {
  settle()
  const d = docOf(id, 'count')
  if (!d || !seenBy(d, branches)) return null
  const live = liveBook(branchOf(d.branchId))
  const open = money || d.count!.showBook
  return {
    id: d.id,
    number: d.number,
    state: d.state,
    branchId: branchOf(d.branchId),
    startedAt: d.at,
    author: d.author,
    showBook: d.count!.showBook,
    rows: d.count!.lines.flatMap((l): CountRow[] => {
      const p = place(l.itemId, l.sizeId)
      if (!p) return []
      const b = l.fact === null ? (d.state === 'counting' ? live(l) : null) : { book: l.book!, inWork: l.inWork! }
      const expected = b && cents(b.book - b.inWork)
      const diff = l.fact === null || expected === null ? null : cents(l.fact - expected)
      return [
        {
          id: l.id,
          name: p.item.name,
          size: sizeLabel(p),
          groupId: p.group.id,
          groupName: p.group.name,
          roll: l.roll,
          unit: unitOf(p),
          text: l.text,
          fact: l.fact,
          who: l.who,
          reason: l.reason,
          book: open ? (b?.book ?? null) : null,
          inWork: open ? (b?.inWork ?? null) : null,
          expected: open ? expected : null,
          diff: open ? diff : null,
          amount: money && diff !== null ? cents(diff * unitCost(p)) : null,
        },
      ]
    }),
  }
}

/** the fact is saved at once; the books are fixed at that moment, so later movements do not spoil the difference */
export function setFact(id: string, lineId: string, b: { text?: string; reason?: CountReason | null }, by: string): Result<StockDoc> {
  settle()
  const d = docOf(id, 'count')
  const l = d?.count!.lines.find((x) => x.id === lineId)
  if (!d || !l) return no(404, 'Рядок не знайдено')
  if (d.state !== 'counting') return no(409, 'Переоблік уже закінчено')
  if (b.reason !== undefined) l.reason = b.reason
  if (b.text === undefined) return ok(d)
  if (!b.text.trim()) {
    Object.assign(l, { text: '', fact: null, book: null, inWork: null, who: null, reason: null })
    return ok(d)
  }
  const fact = parseFact(b.text)
  const p = place(l.itemId, l.sizeId)
  if (fact === null || !p || !validQty(fact, unitOf(p))) return no(422, 'Введіть число або суму, наприклад 3*250+120')
  Object.assign(l, { text: b.text.trim(), fact, who: by, ...liveBook(branchOf(d.branchId))(l) })
  return ok(d)
}

export function postCount(id: string, by: string): Result<StockDoc> {
  settle()
  const d = docOf(id, 'count')
  if (!d) return no(404, 'Переоблік не знайдено')
  if (d.state !== 'counting') return no(409, 'Переоблік уже закінчено')
  if (!d.count!.lines.some((l) => l.fact !== null)) return no(422, 'Ще нічого не пораховано')
  const branchId = branchOf(d.branchId)
  d.lines = d.count!.lines.flatMap((l): StockLine[] => {
    const p = place(l.itemId, l.sizeId)
    const roll = l.roll ? findRoll(l.itemId, l.roll) : null
    // a roll closed or sent away after it was counted has nothing to correct
    if (l.fact === null || !p || (l.roll && (!roll || roll.status === 'closed' || roll.inTransit || branchOf(roll.branchId) !== branchId))) return []
    const qty = roundQty(l.fact - (l.book! - l.inWork!), unitOf(p))
    return qty ? [{ branchId, itemId: l.itemId, sizeId: l.sizeId, roll: l.roll, qty, cost: unitCost(p) }] : []
  })
  d.at = now().toISOString()
  d.author = by
  post(d)
  return ok(d)
}
export function dropCount(id: string, by: string): Result<StockDoc> {
  const d = docOf(id, 'count')
  if (!d) return no(404, 'Переоблік не знайдено')
  if (d.state !== 'counting') return no(409, 'Переоблік уже закінчено')
  d.state = 'canceled'
  d.canceled = { at: now().toISOString(), by }
  return ok(d)
}

// ---------------------------------------------------------------- «Переміщення»
export function transferView(id: string, branches: string[], mine: string[], money: boolean): TransferView | null {
  const d = docOf(id, 'transfer')
  if (!d || !seenBy(d, branches)) return null
  const keys = new Set(d.transfer!.lines.map((l) => keyOf(l.itemId, l.sizeId)))
  return { ...docRow(d, money), ...d.transfer!, comment: d.comment, items: balances([branchOf(d.branchId)], money).filter((b) => keys.has(b.id)), canAccept: d.state === 'transit' && mine.includes(d.transfer!.toBranchId) }
}

export function saveTransfer(id: string | null, b: TransferSave, by: string): Result<StockDoc> {
  const old = id ? docOf(id, 'transfer') : undefined
  if (id && !old) return no(404, 'Документ не знайдено')
  if (old && old.state !== 'draft') return no(409, 'Відправлене переміщення не змінюється')
  if (!db.branches.some((x) => x.id === b.fromBranchId) || !db.branches.some((x) => x.id === b.toBranchId) || b.fromBranchId === b.toBranchId) return no(422, 'Виберіть дві різні філії')
  if (b.send) {
    if (!b.lines.length) return no(422, 'Додайте позиції')
    const wanted = new Map<string, number>()
    for (const l of b.lines) {
      const p = place(l.itemId, l.sizeId)
      if (!p) return no(422, 'Позицію не знайдено')
      const roll = p.width === null ? null : rollsAt(p, b.fromBranchId).find((r) => r.no === l.roll)
      if (p.width !== null && !roll) return no(422, `${p.item.name}: виберіть рулон`)
      const qty = roll ? roll.restMp : l.qty
      const key = `${p.key}${l.roll ?? ''}`
      wanted.set(key, (wanted.get(key) ?? 0) + qty)
      if (!(qty > 0) || !validQty(qty, unitOf(p))) return no(422, `${p.item.name}: вкажіть кількість`)
      if (wanted.get(key)! > (roll ? roll.restMp : onHand(p, b.fromBranchId))) return no(422, `${p.item.name}: на складі стільки немає`)
    }
  }
  const d = old ?? add(newDoc({ ...numbered('transfer'), branchId: b.fromBranchId, author: by, state: 'draft' }))
  d.branchId = b.fromBranchId
  d.comment = b.comment.trim()
  d.transfer = { toBranchId: b.toBranchId, sent: null, accepted: null, lossNo: null, lines: b.lines.map((l) => ({ ...l, received: null })) }
  if (!b.send) return ok(d)
  d.at = now().toISOString()
  d.author = by
  d.state = 'transit'
  d.transfer.sent = { at: d.at, by }
  for (const l of d.transfer.lines) {
    const roll = l.roll ? findRoll(l.itemId, l.roll)! : null
    if (!roll) continue
    l.qty = roll.restMp
    roll.inTransit = d.number
  }
  // a roll keeps its metres, it only leaves the shelf
  d.lines = moveLines(d, d.branchId, -1)
  apply(d.lines.filter((l) => !l.roll), 1)
  return ok(d)
}
const moveLines = (d: StockDoc, branchId: string, sign: 1 | -1): StockLine[] => d.transfer!.lines.map((l) => ({ branchId, itemId: l.itemId, sizeId: l.sizeId, roll: l.roll, qty: l.qty * sign, cost: unitCost(place(l.itemId, l.sizeId)!) }))

export function acceptTransfer(id: string, received: Record<string, number>, by: string): Result<StockDoc> {
  const d = docOf(id, 'transfer')
  if (!d) return no(404, 'Документ не знайдено')
  if (d.state !== 'transit') return no(409, 'Переміщення вже прийнято або скасовано')
  const t = d.transfer!
  for (const l of t.lines) {
    const n = received[l.id]
    const p = place(l.itemId, l.sizeId)!
    if (!(n >= 0) || !validQty(n, unitOf(p))) return no(422, `${p.item.name}: вкажіть, скільки приїхало`)
    if (n > l.qty) return no(422, `${p.item.name}: приїхало більше, ніж відправлено`)
  }
  const at = now().toISOString()
  const into = moveLines(d, t.toBranchId, 1)
  apply(into.filter((l) => !l.roll), 1)
  d.lines.push(...into)
  for (const l of t.lines) {
    l.received = received[l.id]
    const roll = l.roll ? findRoll(l.itemId, l.roll) : null
    if (roll) Object.assign(roll, { branchId: t.toBranchId, inTransit: null })
  }
  const lost = t.lines.flatMap((l): StockLine[] => (l.received! < l.qty ? [{ branchId: t.toBranchId, itemId: l.itemId, sizeId: l.sizeId, roll: l.roll, qty: cents(l.received! - l.qty), cost: unitCost(place(l.itemId, l.sizeId)!) }] : []))
  if (lost.length) {
    const w = add(newDoc({ ...numbered('writeoff'), branchId: t.toBranchId, author: by, reason: 'Втрачено в дорозі', comment: d.number, lines: lost }))
    post(w)
    t.lossNo = w.number
  }
  t.accepted = { at, by }
  d.state = 'posted'
  return ok(d)
}
/** the goods come back to the branch they left */
export function cancelTransfer(id: string, by: string): Result<StockDoc> {
  const d = docOf(id, 'transfer')
  if (!d) return no(404, 'Документ не знайдено')
  if (d.state !== 'transit') return no(409, 'Скасувати можна лише переміщення в дорозі')
  apply(d.lines.filter((l) => !l.roll), -1)
  for (const l of d.transfer!.lines) if (l.roll) findRoll(l.itemId, l.roll)!.inTransit = null
  d.state = 'canceled'
  d.canceled = { at: now().toISOString(), by }
  return ok(d)
}

// ---------------------------------------------------------------- «Рух» of the item card
/** newest first; the balance after each movement is counted back from the present one */
const rollRest = (itemId: number, no: string) => {
  const r = findRoll(itemId, no)
  return r && !r.inTransit ? r.restMp : 0
}
export function movementsOf(itemId: number): Movement[] {
  settle()
  type Entry = { d: StockDoc; l: StockLine; at: string; qty: number; back: boolean }
  const entries = stockState.docs
    .filter(affects)
    .flatMap((d) => d.lines.flatMap((l, i): Entry[] => (l.itemId !== itemId ? [] : [{ d, l, at: d.transfer?.accepted && l.qty > 0 ? d.transfer.accepted.at : d.at, qty: l.qty, back: false }, ...(d.canceled ? [{ d, l, at: d.canceled.at, qty: -l.qty, back: true }] : [])].map((e) => ({ ...e, i })))))
    .sort((a, b) => b.at.localeCompare(a.at) || Number(b.back) - Number(a.back))
  const rest = new Map<string, number>()
  return entries.flatMap(({ d, l, at, qty, back }, i): Movement[] => {
    const p = place(l.itemId, l.sizeId)
    if (!p) return []
    const key = l.roll ?? `${branchOf(l.branchId)}${p.key}`
    const known = l.roll !== null || p.width === null
    const after = rest.get(key) ?? (l.roll ? rollRest(itemId, l.roll) : onHand(p, branchOf(l.branchId)))
    rest.set(key, cents(after - qty))
    const isOrder = d.type === 'order'
    const note = [sizeLabel(p), d.reason, d.type === 'close' ? d.comment : '', d.transfer || db.branches.length > 1 ? branchName(branchOf(l.branchId)) : ''].filter(Boolean).join(' · ')
    return [{ id: `${d.id}-${i}`, at, doc: `${back ? 'Скасовано: ' : ''}${DOC_LABEL[d.type]}${isOrder || d.type === 'close' ? '' : ` ${d.number}`}`, orderNo: isOrder ? d.number : null, note: note || null, rollNo: l.roll, unit: unitOf(p), delta: qty, rest: known ? after : null, who: back ? d.canceled!.by : d.author }]
  })
}

// ---------------------------------------------------------------- seed
function seed() {
  const price = (d: StockDoc) => ({ ...d, lines: d.lines.map((l) => ({ ...l, cost: l.cost || unitCost(place(l.itemId, l.sizeId)!) })) })
  stockState.docs = SEED_DOCS.map((d) => price(seedDoc(d)))
  // the finished orders of the seed are already in the balances
  const fill = new Map<string, number>()
  const finished = db.orders.filter((o) => stageIndex(o.status) >= DONE).map((o) => ({ o, at: new Date(o.done_at ?? new Date(o.created_at).getTime() + 5 * 3_600_000).toISOString() })).sort((a, b) => b.at.localeCompare(a.at))
  for (const { o, at } of finished) {
    const lines = orderTakes(o).map(({ p, qty }): StockLine => {
      // the last ones were printed from the roll that is open now
      const roll = rollsAt(p).find((r) => r.status === 'open')
      const used = roll && cents((fill.get(roll.no) ?? roll.restMp) + qty)
      const fits = roll && used! <= roll.lengthM
      if (fits) fill.set(roll.no, used!)
      return { branchId: mainBranch(), itemId: p.item.id, sizeId: p.sizeId, roll: fits ? roll.no : null, qty: -qty, cost: unitCost(p) }
    })
    stockState.docs.push(seedDoc({ id: `${o.number}-0`, type: 'order', number: o.number, at: at > now().toISOString() ? now().toISOString() : at, author: SYSTEM, lines }))
  }
  const c = SEED_COUNT
  const start = countPlaces({ branchId: null, scope: 'groups', groupIds: c.groups, balanceIds: [], showBook: true })
  const count = add(seedDoc({ type: 'count', number: c.number, at: c.at, author: c.author, state: 'counting', count: { scope: 'groups', showBook: true, lines: countLines(start, mainBranch()) } }))
  const live = liveBook(mainBranch())
  for (const x of c.counted) {
    const l = count.count!.lines.find((y) => y.itemId === x.itemId)!
    const b = live(l)
    const fact = cents(b.book - b.inWork + x.diff)
    Object.assign(l, { ...b, fact, text: fact > 500 ? `${Math.floor(fact / 250)}*250+${fact % 250}` : String(fact), who: c.author })
  }
}
seed()
