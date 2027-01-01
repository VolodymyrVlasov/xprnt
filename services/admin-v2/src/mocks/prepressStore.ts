/** Preflight and imposition of the order lines: results kept over the seed, derived for the rest. */
import type { Approval, ImpositionParams, ImpositionRow, ImpositionSetup, PreflightProfile, PreflightRow } from '@/features/prepress/types'
import type { Tech } from '@/features/constructor/types'
import { now } from '@/lib/clock'
import { formatInt } from '@/lib/format'
import { stageIndex } from '@/lib/status'
import type { Order } from '@/types'
import type { DocItem, ImpositionReport, PreflightCheck, PreflightReport } from '@/types/orderDoc'

import { generateItems } from './data/orderDoc'
import { checksOf, defaultParams, type Finding, fitFinding, layoutOf, productNameOf, samplePage, seedFailed, seedFinding, seedHash, sizeOf, SHEETS, sheetMachine } from './data/prepress'
import { db } from './db'
import { equipmentState } from './equipmentStore'
import { settingsStore } from './settingsStore'

export interface StoredCheck {
  finding: Finding
  at: string
  by: string
  approved: Approval | null
}
export interface StoredImposition {
  params: ImpositionParams
  at: string
  by: string
}
export interface PrepressData {
  base: Tech
  /** by the id of the order line */
  checks: Record<string, StoredCheck>
  impositions: Record<string, StoredImposition>
}
export interface Line {
  order: Order
  item: DocItem
  /** 1-based place in the order */
  n: number
}

const PRINTING = stageIndex('printing')
const EXECUTION = stageIndex('execution')
/** prepress may still change the line */
export const isOpen = (o: Order) => stageIndex(o.status) >= 0 && stageIndex(o.status) < PRINTING
const lineId = (l: Line) => `${l.order.number}-${l.n}`
const isSeeded = (l: Line) => l.item.id === `${l.order.id}-i${l.n}`
const base = (l: Line) => ({ id: lineId(l), order: l.order.number, client: l.order.customer_name, item: l.item.name, qty: l.item.qty, unit: l.item.unit })

/** the lines without writing the generated ones into the storage */
const linesOf = (order: Order): Line[] => (db.items[order.id] ?? generateItems(order)).map((item, i) => ({ order, item, n: i + 1 }))
export function findLine(id: string): Line | undefined {
  const [, number, n] = id.match(/^(.+)-(\d+)$/) ?? []
  const order = db.orders.find((o) => o.number === number)
  return order && linesOf(order)[Number(n) - 1]
}

// ---------------------------------------------------------------- profiles

export function profileOf(item: DocItem): PreflightProfile {
  const name = productNameOf(item.name)
  const p = db.cnstProducts.find((x) => x.id === item.productId) ?? db.cnstProducts.find((x) => x.name === name)
  return p ? { productId: p.id, name: p.name, tech: p.tech } : { productId: null, name: 'Базовий профіль', tech: db.prepress.base }
}

// ---------------------------------------------------------------- preflight

/** the quality below which the module stops a file (Налаштування → Модулі) */
const lowDpi = () => Number(settingsStore.get().modules.find((m) => m.place === 'preflight' && m.enabled)?.values.lowDpi ?? 150)

/** the result of a line: what a person did in the prototype, otherwise the seed */
function checkOf(l: Line): { rec: StoredCheck; checks: PreflightCheck[]; profile: PreflightProfile } {
  const profile = profileOf(l.item)
  const stored = db.prepress.checks[l.item.id]
  const seeded = isSeeded(l) ? seedFinding(l.order.number, l.n, Boolean(l.order.preflight_warning)) : null
  const rec: StoredCheck = stored ?? { finding: seeded, at: new Date(new Date(l.order.created_at).getTime() + 2 * 60_000).toISOString(), by: 'Під час завантаження макета', approved: null }
  const checks = checksOf(l.item, profile.tech, fitFinding(rec.finding, profile.tech), lowDpi())
  // a seeded error in an order that is already printed was accepted then
  if (!stored && !isOpen(l.order) && checks.some((c) => c.status === 'error')) rec.approved = { by: 'Олександр Самек', at: rec.at, reason: 'Клієнт погодив пробу' }
  return { rec, checks, profile }
}
const RANK = { error: 0, warn: 1, ok: 2 }
export function preflightRow(l: Line): PreflightRow {
  const { rec, checks, profile } = checkOf(l)
  const issues = checks.filter((c) => c.status !== 'ok').sort((a, b) => RANK[a.status] - RANK[b.status])
  return { ...base(l), file: l.item.files.layout ?? '', profile: profile.name, checkedAt: rec.at, state: rec.approved ? 'approved' : (issues[0]?.status ?? 'ok'), issues, approved: rec.approved, open: isOpen(l.order) }
}
/** every checked file, the newest first */
export const preflightRows = (of: (o: Order) => boolean = () => true): PreflightRow[] =>
  db.orders
    .filter(of)
    .filter((o) => stageIndex(o.status) >= 0)
    .flatMap(linesOf)
    .filter((l) => l.item.files.layout)
    .map(preflightRow)
    .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))
/** errors nobody has solved: the counter of the menu */
export const openErrors = (rows = preflightRows()) => rows.filter((r) => r.state === 'error').length

export function preflightReport(l: Line): PreflightReport {
  const { rec, checks } = checkOf(l)
  const row = preflightRow(l)
  const ms = 2400 + (seedHash(l.order.number) % 3000)
  const t = (k: number) => `[${((ms * k) / (checks.length + 2) / 1000).toFixed(3).padStart(6, '0')}]`
  return {
    id: row.id,
    order: row.order,
    client: row.client,
    item: row.item,
    qty: row.qty,
    unit: row.unit,
    file: row.file,
    ...sampleFiles(l, checks),
    profile: row.profile,
    started_by: rec.by,
    started_at: rec.at,
    duration_ms: ms,
    result: row.state,
    approved: rec.approved,
    open: row.open,
    checks,
    log: [`${t(0)} Відкрито файл`, `${t(1)} Профіль: ${row.profile}`, ...checks.map((c, i) => `${t(i + 2)} ${c.status === 'ok' ? '' : '! '}${c.name}: ${c.actual}`), `${t(checks.length + 2)} Готово`],
  }
}

/** the samples have no files: a drawn page of the right size stands for each side */
function sampleFiles(l: Line, checks: PreflightCheck[]): Pick<PreflightReport, 'files' | 'pages' | 'frame'> {
  const { w, h } = sizeOf(l.item)
  const { tech } = profileOf(l.item)
  const duplex = l.item.work?.steps.some((s) => s.op.endsWith('44')) ?? false
  const problems = checks.filter((c) => c.status !== 'ok')
  const noBleed = problems.some((c) => c.name === 'Розмір сторінки')
  const out = noBleed ? 0 : 2 * tech.bleedMm
  const sides = duplex ? ['Лице', 'Зворот'] : ['Лице']
  return {
    files: [{ name: l.item.files.layout ?? '', url: null }],
    pages: sides.map((side, i) => ({ label: duplex ? `${side}, с. ${i + 1}` : (l.item.files.layout ?? side), preview: samplePage(w + out, h + out, side), mm: { w: w + out, h: h + out }, problems: i === 0 ? problems : [] })),
    frame: { w, h, bleed: tech.bleedMm, safe: tech.safeMm },
  }
}

/** a new answer of the module: the approval of the previous one no longer counts */
export function setCheck(l: Line, finding: Finding, by: string): PreflightRow {
  db.prepress.checks[l.item.id] = { finding, at: now().toISOString(), by, approved: null }
  const row = preflightRow(l)
  l.item.preflightOk = row.state !== 'error'
  if (!l.item.preflightOk) l.item.imposeOk = false
  sync(l)
  return preflightRow(l)
}
export const currentFinding = (l: Line) => checkOf(l).rec.finding
export function approve(l: Line, by: string, reason: string) {
  db.prepress.checks[l.item.id] = { ...checkOf(l).rec, approved: { by, at: now().toISOString(), reason } }
  l.item.preflightOk = true
  sync(l)
}

// ---------------------------------------------------------------- imposition

/** printed on sheets: the rest has nothing to lay out */
export const onSheets = (item: DocItem) => sheetMachine(item) !== null

export function setupOf(l: Line): ImpositionSetup {
  const { tech } = profileOf(l.item)
  const defaults = defaultParams(tech)
  const params = db.prepress.impositions[l.item.id]?.params ?? defaults
  return { row: impositionRow(l), params, defaults, sheets: SHEETS, calcSheets: layoutOf(l.item, tech, defaults)?.sheets ?? 0 }
}
export const preview = (l: Line, p: ImpositionParams) => layoutOf(l.item, profileOf(l.item).tech, p)

function problemOf(l: Line): Pick<ImpositionRow, 'state' | 'problem'> {
  if (!l.item.files.layout) return { state: 'waiting', problem: 'немає макета' }
  if (preflightRow(l).state === 'error') return { state: 'waiting', problem: 'помилка префлайту' }
  const stored = db.prepress.impositions[l.item.id]
  if (!stored && isSeeded(l) && l.order.status === 'execution' && seedFailed(l.order.number, l.n)) return { state: 'error', problem: 'програма не відповіла' }
  if (!layoutOf(l.item, profileOf(l.item).tech, stored?.params ?? defaultParams(profileOf(l.item).tech))) return { state: 'error', problem: 'не вміщується на аркуш' }
  return { state: 'ready', problem: null }
}
export function impositionRow(l: Line): ImpositionRow {
  const { tech } = profileOf(l.item)
  const p = db.prepress.impositions[l.item.id]?.params ?? defaultParams(tech)
  const at = problemOf(l)
  return {
    ...base(l),
    ...at,
    deadline: l.order.finish_at,
    machine: equipmentState.items.find((e) => e.id === sheetMachine(l.item))?.name ?? '—',
    sheet: SHEETS.find((s) => s.id === p.sheetId) ?? SHEETS[0],
    layout: at.state === 'ready' ? layoutOf(l.item, tech, p) : null,
    open: isOpen(l.order),
  }
}
/** the lines of the orders in production and later: what needs a person first, then by the deadline */
export const impositionRows = (of: (o: Order) => boolean = () => true): Array<ImpositionRow & { queued: boolean }> =>
  db.orders
    .filter(of)
    .filter((o) => stageIndex(o.status) >= EXECUTION)
    .flatMap(linesOf)
    .filter((l) => onSheets(l.item))
    .map((l) => ({ ...impositionRow(l), queued: l.order.status === 'execution' }))
    .sort((a, b) => Number(b.queued && b.state !== 'ready') - Number(a.queued && a.state !== 'ready') || (a.deadline ?? '9').localeCompare(b.deadline ?? '9'))

const fileBase = (l: Line, sheets: number) => `${lineId(l).replace(/-(\d+)$/, '_$1')} - ${l.item.name.split(/[\s,]/)[0]} (${formatInt(l.item.qty)} ${l.item.unit}) - ${sheets} арк`
/** the order is in production: the system lays out the line as soon as its layout is accepted */
export function sync(l: Line) {
  if (stageIndex(l.order.status) < EXECUTION || !isOpen(l.order)) return
  if (!onSheets(l.item)) {
    l.item.imposeOk = l.item.imposeOk || l.item.preflightOk || !l.item.files.layout
    return
  }
  const row = impositionRow(l)
  l.item.imposeOk = row.state === 'ready'
  l.item.files.imposition = row.layout ? `${fileBase(l, row.layout.sheets)}.pdf` : null
}
export const syncOrder = (order: Order, items: DocItem[]) => items.forEach((item, i) => sync({ order, item, n: i + 1 }))

export function setParams(l: Line, params: ImpositionParams, by: string) {
  db.prepress.impositions[l.item.id] = { params, at: now().toISOString(), by }
  sync(l)
}

export function impositionReport(l: Line): ImpositionReport | null {
  const row = impositionRow(l)
  if (!row.layout) return null
  const p = row.layout
  const stored = db.prepress.impositions[l.item.id]
  const f = l.item.files
  const clean = (name: string) => name.replace(/\.plt$/, '')
  return {
    ...p,
    id: row.id,
    order: row.order,
    item: row.item,
    qty: row.qty,
    machine: row.machine,
    duplex: l.item.work?.steps.some((s) => s.op.endsWith('44')) ?? false,
    done: stored ? { by: stored.by, at: stored.at } : null,
    open: row.open,
    files: [{ label: 'Спуск', name: `${fileBase(l, p.sheets)}.pdf` }, ...(f.cutting ? [{ label: 'Файл порізки', name: clean(f.cutting) }] : []), ...(f.map ? [{ label: 'Карта порізки', name: f.map }] : [])],
    log: [`Виріб ${p.item_size.w} × ${p.item_size.h} мм, вильоти ${p.bleed} мм, відступ ${p.gap} мм`, `Розкладка ${p.layout.cols} × ${p.layout.rows} = ${p.per_sheet} шт на аркуш`, `Тираж ${formatInt(row.qty)} → ${p.sheets - p.overs} арк. + запас ${p.overs}`, 'Мітки різу й приводки додано', 'PDF спуску збережено'],
  }
}
