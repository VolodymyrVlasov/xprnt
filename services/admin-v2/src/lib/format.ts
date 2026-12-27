import { format as fmt } from 'date-fns'
import { uk } from 'date-fns/locale'

import type { OrderSource } from '@/types'

const NBSP = ' '

const money2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 })
const int = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 })

/** 1480 → "1 480,00 ₴"; digits=0 → "1 480 ₴" (analytics: money without kopecks) */
export function formatMoney(value: number | string, digits: 0 | 2 = 2): string {
  const n = typeof value === 'string' ? Number(value) : value
  return `${(digits === 0 ? money0 : money2).format(n)}${NBSP}₴`
}

/** 1284560 → "1 284 560" */
export function formatInt(value: number): string {
  return int.format(value)
}

/** 9.84 → "9,8 %" */
export function formatPercent(value: number, digits = 1): string {
  return `${value.toLocaleString('uk-UA', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${NBSP}%`
}

/** Compact axis label: 90000 → "90k" */
export function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${+(value / 1_000_000).toFixed(1)}M`
  if (value >= 1000) return `${Math.round(value / 1000)}k`
  return String(value)
}

/** "25.11.2026 14:12" */
export function formatDateTime(date: Date | string): string {
  return fmt(new Date(date), 'dd.MM.yyyy HH:mm')
}

/** "25.11.2026" */
export function formatDate(date: Date | string): string {
  return fmt(new Date(date), 'dd.MM.yyyy')
}

/** "25.11" */
export function formatDayMonth(date: Date | string): string {
  return fmt(new Date(date), 'dd.MM')
}

/** "16–18.11", "28.11–02.12", "01.01–25.11.2025" */
export function formatRange(from: Date, to: Date): string {
  const sameYear = from.getFullYear() === to.getFullYear()
  const sameMonth = sameYear && from.getMonth() === to.getMonth()
  if (sameMonth && from.getDate() === to.getDate()) return fmt(to, 'dd.MM')
  if (sameMonth) return `${fmt(from, 'dd')}–${fmt(to, 'dd.MM')}`
  if (sameYear) return `${fmt(from, 'dd.MM')}–${fmt(to, 'dd.MM')}`
  return `${fmt(from, 'dd.MM.yyyy')}–${fmt(to, 'dd.MM.yyyy')}`
}

/** "Середа, 25.11.2026" */
export function formatLongDate(date: Date): string {
  const s = fmt(date, 'EEEE, dd.MM.yyyy', { locale: uk })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** ("W", 2481) → "W-2481" */
export function formatOrderNumber(source: OrderSource, num: number): string {
  return `${source}-${String(num).padStart(4, '0')}`
}

/** Ukrainian plural: plural(2, ['символ', 'символи', 'символів']) → "символи" */
export function plural(n: number, forms: [string, string, string]): string {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return forms[0]
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1]
  return forms[2]
}

/** 140 → "2 год 20 хв" */
export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60)
  const m = total % 60
  if (!h) return `${m} хв`
  if (!m) return `${h} год`
  return `${h} год ${m} хв`
}

/** «4,1 МБ», «320 КБ» */
export const fileSize = (bytes: number) => (bytes >= 100_000 ? `${(bytes / 1_000_000).toLocaleString('uk-UA', { maximumFractionDigits: 1 })} МБ` : `${Math.max(1, Math.round(bytes / 1000))} КБ`)
