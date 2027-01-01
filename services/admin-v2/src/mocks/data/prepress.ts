/**
 * Preflight and imposition of the demo: what the checks find in the seeded files and how a line is laid out.
 * Plain functions over an order line and the requirements of its product; everything here stands in for the modules.
 */
import type { Tech } from '@/features/constructor/types'
import { COLOR_LABEL, FONTS_LABEL } from '@/features/constructor/editor/rules'
import type { ImpositionParams, SheetFormat, SheetLayout } from '@/features/prepress/types'
import { itemsOnSheet, placeOnSheet } from '@/lib/calculation'
import type { DocItem, PreflightCheck } from '@/types/orderDoc'

export const seedHash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) >>> 0

/** for lines that are not in the constructor */
export const baseTech = (): Tech => ({ bleedMm: 2, gapMm: 2, makeready: 2, rotate: true, safeMm: 2, sizeToleranceMm: 1, minDpi: 300, tacMax: 300, fonts: 'outlinedOrEmbedded', orientation: 'any', colorModels: ['cmyk', 'rgbToCmyk'], formats: ['pdf', 'jpg'], springZoneMm: 10, rules: [] })

/** seeded lines have only a name; the ones from the calculator carry productId */
const PRODUCT_OF: Array<[RegExp, string]> = [
  [/^візит/, 'Візитки'],
  [/^(наліп|стікер).*(кругл|ø)/, 'Наліпки круглі'],
  [/^(наліп|стікер)/, 'Стікери прямокутні'],
  [/^листів/, 'Листівки'],
  [/^флаєр/, 'Флаєри А5'],
  [/^буклет/, 'Буклети А4 → А5'],
  [/^каталог/, 'Каталоги на скобі'],
  [/^меню/, 'Меню'],
  [/^банер/, 'Банери з люверсами'],
  [/^постер/, 'Постери'],
]
export const productNameOf = (item: string): string | null => PRODUCT_OF.find(([re]) => re.test(item.toLowerCase()))?.[1] ?? null

export type Finding = 'dpiLow' | 'dpiWarn' | 'noBleed' | 'noContour' | 'tac' | 'rgb' | null
const ERRORS: Finding[] = ['dpiLow', 'noBleed', 'noContour']
export const isError = (f: Finding) => ERRORS.includes(f)
const contourRule = (t: Tech) => t.rules.find((r) => r.requirement === 'cutLayer' && r.level === 'error')

/** what the check finds in a seeded file: about one in ten has an error, one in five a warning */
export function seedFinding(number: string, n: number, warned: boolean): Finding {
  if (number === 'W-2481') return null
  if (warned) return 'dpiWarn'
  const h = seedHash(`${number}/${n}`)
  if (h % 10 === 0) return ERRORS[(h >>> 4) % 3]
  if (h % 5 === 1) return (['dpiWarn', 'tac', 'rgb'] as const)[(h >>> 4) % 3]
  return null
}
/** the module has not answered for one seeded line in seven of the orders in production */
export const seedFailed = (number: string, n: number) => number !== 'W-2481' && seedHash(`${number}#${n}`) % 7 === 0

/** is the line printed on sheets by the digital press — the plan of its operations says so */
export const sheetMachine = (item: DocItem): string | null => item.work?.steps.map((s) => s.op.match(/^eq:(eq-4065)\//)?.[1]).find(Boolean) ?? null

const FORMAT: Record<string, [number, number]> = { А1: [594, 841], А2: [420, 594], А3: [297, 420], А4: [210, 297], А5: [148, 210], А6: [105, 148] }
export interface ItemSize {
  w: number
  h: number
  round: boolean
  /** pages of one copy printed as separate sheets of its spread */
  parts: number
}
/** flat size of a line by its text */
export function sizeOf(item: Pick<DocItem, 'name' | 'params'>): ItemSize {
  const text = `${item.params} ${item.name}`.replace(/A(?=\d)/g, 'А')
  const d = text.match(/Ø\s*(\d+)/)
  if (d) return { w: Number(d[1]), h: Number(d[1]), round: true, parts: 1 }
  const m = text.match(/(\d+)\s*×\s*(\d+)\s*(мм|см|м)?/)
  const unit = m?.[3] === 'м' ? 1000 : m?.[3] === 'см' ? 10 : 1
  if (m) return { w: Number(m[1]) * unit, h: Number(m[2]) * unit, round: false, parts: 1 }
  const f = FORMAT[text.match(/А[1-6]/)?.[0] ?? '']
  if (/^каталог/i.test(item.name) && f) return { w: f[0] * 2, h: f[1], round: false, parts: Math.ceil(Number(text.match(/(\d+)\s*с\./)?.[1] ?? 16) / 4) }
  if (f) return { w: f[0], h: f[1], round: false, parts: 1 }
  if (/^візит/i.test(item.name)) return { w: 90, h: 50, round: false, parts: 1 }
  if (/євро/i.test(text)) return { w: 99, h: 210, round: false, parts: 1 }
  return { w: 148, h: 105, round: false, parts: 1 }
}

// ---------------------------------------------------------------- preflight

/** the checks of the module by the requirements of the product; `lowDpi` is its own setting */
export function checksOf(item: DocItem, t: Tech, found: Finding, lowDpi: number): PreflightCheck[] {
  const s = sizeOf(item)
  const out = 2 * t.bleedMm
  const dpi = found === 'dpiLow' ? 96 : found === 'dpiWarn' ? Math.max(lowDpi, Math.round(t.minDpi * 0.8)) : Math.max(300, t.minDpi)
  const dpiState = dpi >= t.minDpi ? 'ok' : dpi < lowDpi ? 'error' : 'warn'
  const list: PreflightCheck[] = [
    { name: 'Якість зображень', expected: `від ${t.minDpi} dpi`, actual: `${dpi} dpi`, status: dpiState },
    { name: 'Розмір сторінки', expected: `${s.w + out} × ${s.h + out} мм, з вильотами`, actual: found === 'noBleed' ? `${s.w} × ${s.h} мм` : `${s.w + out} × ${s.h + out} мм`, status: found === 'noBleed' && t.bleedMm > t.sizeToleranceMm ? 'error' : 'ok' },
    { name: 'Колірна модель', expected: t.colorModels.map((c) => COLOR_LABEL[c]).join(', '), actual: found === 'rgb' ? 'RGB' : 'CMYK', status: found === 'rgb' ? (t.colorModels.includes('rgbToCmyk') ? 'warn' : 'error') : 'ok' },
    { name: 'Покриття фарбою', expected: `до ${t.tacMax} %`, actual: found === 'tac' ? `${t.tacMax + 12} %` : `${t.tacMax - 18} %`, status: found === 'tac' ? 'warn' : 'ok' },
    { name: 'Шрифти', expected: FONTS_LABEL[t.fonts].toLowerCase(), actual: 'у кривих', status: 'ok' },
    { name: 'Текст біля краю', expected: `від ${t.safeMm} мм до лінії різу`, actual: `${t.safeMm + 1} мм`, status: 'ok' },
  ]
  const rule = contourRule(t)
  if (rule) list.push({ name: 'Контур порізки', expected: `шар ${rule.value}`, actual: found === 'noContour' ? 'немає' : 'є', status: found === 'noContour' ? 'error' : 'ok' })
  return list
}
/** a finding the requirements of this product cannot give becomes one they can */
export const fitFinding = (found: Finding, t: Tech): Finding => ((found === 'noContour' && !contourRule(t)) || (found === 'noBleed' && t.bleedMm <= t.sizeToleranceMm) ? 'dpiLow' : found)

/** the mock reads the quality from the name of a new file, as the calculator does (handlers/catalog.ts) */
export const findingOfFile = (name: string): Finding => (/low|150/i.test(name) ? 'dpiLow' : null)

/** a page of a sample file: the size in millimetres, a background to the edges and a few blocks of text */
export function samplePage(w: number, h: number, side: string): string {
  const m = Math.min(w, h)
  const line = (y: number, len: number) => `<rect x="${w * 0.16}" y="${h * y}" width="${w * len}" height="${m * 0.045}" rx="${m * 0.02}" fill="#64748b"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 8}" height="${h * 8}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#e2e8f0"/><circle cx="${w * 0.78}" cy="${h * 0.28}" r="${m * 0.2}" fill="#94a3b8"/><text x="${w * 0.16}" y="${h * 0.34}" font-family="sans-serif" font-size="${m * 0.13}" font-weight="700" fill="#1e293b">${side}</text>${line(0.55, 0.5)}${line(0.65, 0.36)}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

// ---------------------------------------------------------------- imposition

/** formats of the machine; SRA3 is the sheet of the seeded materials */
export const SHEETS: SheetFormat[] = [
  { id: 'sra3', name: 'SRA3', w: 320, h: 450 },
  { id: 'sra3plus', name: 'SRA3+', w: 330, h: 487 },
  { id: 'a3', name: 'A3', w: 297, h: 420 },
]
const MARGIN = 5
export const defaultParams = (t: Tech): ImpositionParams => ({ sheetId: 'sra3', gapMm: t.gapMm, turn: t.rotate ? 'auto' : 'straight', overs: t.makeready })

/** null — the item does not fit the sheet */
export function layoutOf(item: Pick<DocItem, 'name' | 'params' | 'qty'>, t: Tech, p: ImpositionParams): SheetLayout | null {
  const s = sizeOf(item)
  const sheet = SHEETS.find((x) => x.id === p.sheetId) ?? SHEETS[0]
  const out = 2 * t.bleedMm
  const [w, h] = p.turn === 'turned' ? [s.h + out, s.w + out] : [s.w + out, s.h + out]
  if (!itemsOnSheet(w, h, sheet.w, sheet.h, p.gapMm, MARGIN, p.turn === 'auto')) return null
  const at = placeOnSheet(w, h, sheet.w, sheet.h, p.gapMm, MARGIN, p.turn === 'auto')
  const per = at.cols * at.rows
  const printable = { w: sheet.w - 2 * MARGIN, h: sheet.h - 2 * MARGIN }
  return {
    sheet: { w: sheet.w, h: sheet.h, name: sheet.name },
    printable,
    item_size: { w: at.w - out, h: at.h - out },
    bleed: t.bleedMm,
    gap: p.gapMm,
    layout: { cols: at.cols, rows: at.rows, rotated: at.w !== s.w + out },
    per_sheet: per,
    sheets: Math.ceil((item.qty * s.parts) / per) + p.overs,
    overs: p.overs,
    utilization: Math.round(((per * at.w * at.h) / (printable.w * printable.h)) * 1000) / 10,
    round: s.round,
  }
}
