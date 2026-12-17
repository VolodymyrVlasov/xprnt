import { plural } from '@/lib/format'

/** Number formats of the section: thousands with a thin space «1 840», decimals with a comma «0,82». */

const THIN = ' '

function fmt(x: number, min: number, max: number): string {
  return x.toLocaleString('uk-UA', { minimumFractionDigits: min, maximumFractionDigits: max }).replace(/[\s ]/g, THIN)
}

/** 1840 → «1 840» */
export const nInt = (x: number) => fmt(Math.round(x), 0, 0)
/** fixed decimals: (0.82, 2) → «0,82» */
export const nDec = (x: number, d: number) => fmt(x, d, d)
/** up to `max` decimals, trailing zeros dropped: 4.1 → «4,1» */
export const nNum = (x: number, max = 3) => fmt(x, 0, max)
/** 25 → «25 ₴» */
export const uah = (x: number) => `${nInt(x)} ₴`
/** 6.05 → «6,05 ₴» */
export const uah2 = (x: number) => `${nDec(x, 2)} ₴`
/** 0.758 → «76%» */
export const pct = (x: number) => `${Math.round(x * 100)}%`
/** «16.12.2026» from ISO */
export function dmy(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}.${m}.${y}`
}
/** parse «4,1» / «4.1» → 4.1 (NaN when empty) */
export function parseNum(s: string): number {
  return s.trim() === '' ? NaN : Number(s.replace(/\s/g, '').replace(',', '.'))
}
/** ISO date of tomorrow (local) */
export function tomorrowIso(base: Date): string {
  const d = new Date(base)
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** «9 позицій у групі «Mondi ColorCopy»», «4 позиції в групі …» (у / в by the preceding sound) */
export function footerText(total: number, where: { kind: 'group' | 'folder' | 'all'; name?: string }): string {
  const word = plural(total, ['позиція', 'позиції', 'позицій'])
  const prep = /[аеєиіїоуюя]$/.test(word) ? 'в' : 'у'
  const n = `${nInt(total)} ${word}`
  if (where.kind === 'group') return `${n} ${prep} групі «${where.name}»`
  if (where.kind === 'folder') return `${n} ${prep} папці «${where.name}»`
  return `${n} ${prep} номенклатурі`
}
