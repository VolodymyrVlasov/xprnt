/** Cells of BAF lists: numbers, dates, people and legal names, sizes in a name. */
import { normalizePhone, phoneValid } from '@/lib/phone'
import type { PaymentMethod } from '@/types'

/** «1 120,00 ₴», «1,120.00», «14 пач» → number; empty or broken → null */
export function amount(text: string): number | null {
  let t = text.replace(/[^\d,.-]/g, '').replace(/[.,]+$/, '')
  // the last separator is the decimal one, the other groups the thousands
  const at = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'))
  if (at >= 0) t = `${t.slice(0, at).replace(/[.,]/g, '')}.${t.slice(at + 1)}`
  const n = Number(t)
  return /\d/.test(t) && Number.isFinite(n) ? n : null
}
export const round = (n: number, digits = 2) => Number(n.toFixed(digits))

const two = (n: number | string) => String(n).padStart(2, '0')
/** «22.12.2026 14:05:11», «2026-12-22», a serial number of the spreadsheet → «2026-12-22T14:05» */
export function dateOf(text: string): string | null {
  const t = text.trim()
  const dot = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?:\D+(\d{1,2}):(\d{2}))?/)
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/)
  let p: (string | undefined)[] | null = dot ? [dot[3].length === 2 ? `20${dot[3]}` : dot[3], dot[2], dot[1], dot[4], dot[5]] : iso ? iso.slice(1) : null
  if (!p && /^\d{5}([.,]\d+)?$/.test(t)) {
    // days from 30.12.1899
    const d = new Date(Math.round((Number(t.replace(',', '.')) - 25569) * 1440) * 60_000)
    p = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()].map(String)
  }
  if (!p) return null
  const [y, m, d, hh = '0', mm = '0'] = p as string[]
  const real = new Date(Number(y), Number(m) - 1, Number(d))
  if (real.getMonth() !== Number(m) - 1 || real.getDate() !== Number(d) || Number(hh) > 23 || Number(mm) > 59) return null
  return `${y}-${two(m)}-${two(d)}T${two(hh)}:${two(mm)}`
}
/** numbers may start again every year, so an order is its number and its day */
export const orderKey = (number: string, date: string) => `${number.trim()}|${date.slice(0, 10)}`

/** «Замовлення покупця ПФ-004218 від 22.12.2026 14:05» → number and date */
export function documentOf(text: string): { number: string; date: string | null } {
  const m = text.trim().match(/(\S+)\s+від\s+(\S+(?:\s+\d{1,2}:\d{2}\S*)?)/i)
  return m ? { number: m[1], date: dateOf(m[2]) } : { number: text.trim(), date: null }
}

// ---------------------------------------------------------------- clients

/** several numbers in one cell; what is not a number stays as typed */
export const phonesOf = (text: string) => {
  const parts = text.split(/[,;/\n]/).map((x) => x.trim()).filter(Boolean)
  const phones = parts.map(normalizePhone)
  const good = [...new Set(phones.filter(phoneValid))]
  return good.length ? good : parts.slice(0, 1)
}
export const isSoleTrader = (s: string) => /(^|\s)ФОП(\s|$)|фізична особа[\s-]+підприємець/i.test(s)
export const isLegal = (s: string) => /(^|[\s"«(,])(ТОВ|ПП|ГО|АТ|ПрАТ|ПАТ|ДП|КП|БО|БФ|ТДВ|ОСББ)(?=[\s"«,.)]|$)/.test(s) || /товариство|підприємство|організація|фонд/i.test(s.replace(/фізична особа[\s-]+підприємець/i, ''))
export const isWalkIn = (s: string) => /^\s*(роздрібн|кінцев|приватн[аі] особ)/i.test(s)

const WORD = /^\p{Lu}[\p{L}’'ʼ-]*\.?$/u
/** last name, name; `sure` — the text looks like a person */
export function personOf(text: string): { last: string; first: string; sure: boolean } {
  const words = text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(^|\s)ФОП(?=\s|$)|фізична особа[\s-]+підприємець/gi, ' ')
    // «М.І.» is two initials
    .replace(/\.(?=\p{L})/gu, '. ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const initials = words.slice(1).every((w) => /^\p{L}\.?$/u.test(w))
  return { last: words[0] ?? '', first: (initials ? words.slice(1).join('') : (words[1] ?? '')).trim(), sure: words.length >= 2 && words.length <= 3 && words.every((w) => WORD.test(w)) }
}

// ---------------------------------------------------------------- nomenclature

export const isService = (name: string, unit: string, type: string) => /послуг|робот/i.test(`${unit} ${type}`) || /^\s*(друк|порізка|різка|ламінування|доставка|послуг|дизайн|верстка)/i.test(name)
export const isPack = (unit: string) => /^\s*(пач|упак|уп\b|уп\.|коробк|рул)/i.test(unit)
export const isRollUnit = (unit: string) => /^\s*(м\.?\s*п|пог|м\.?\s*кв|м2|м²|рул|м\.?\s*$)/i.test(unit)
export const isSquare = (unit: string) => /^\s*(м\.?\s*кв|м2|м²|кв)/i.test(unit)

const FORMATS: [RegExp, [number, number]][] = [
  [/(^|\P{L})SR\s?A3/iu, [320, 450]],
  [/(^|\P{L})[AА]3(?!\d)/iu, [297, 420]],
  [/(^|\P{L})[AА]4(?!\d)/iu, [210, 297]],
]
export function sheetOf(text: string): [number, number] | null {
  const m = text.match(/(\d{2,4})\s*[x×х*]\s*(\d{2,4})/i)
  if (m) return [Number(m[1]), Number(m[2])]
  return FORMATS.find(([re]) => re.test(text))?.[1] ?? null
}
/** «Плівка біла глянець 1,37» → 1370 mm */
export function rollWidthOf(text: string): number | null {
  const m = text.match(/(?:^|\s)([0-3][.,]\d{1,3})(?=\s|м|$|\s*[x×х*])/i)
  const mm = m ? Math.round(Number(m[1].replace(',', '.')) * 1000) : 0
  return mm >= 200 && mm <= 3300 ? mm : null
}
/** «500 арк» in the name of a pack */
export const packOf = (text: string) => {
  const m = text.match(/(\d{2,4})\s*(арк|л\.|листів|шт)/i)
  return m ? Number(m[1]) : null
}

// ---------------------------------------------------------------- orders

const METHODS: [RegExp, PaymentMethod][] = [
  [/безгот|рахун|банк/i, 'bank'],
  [/готів|каса/i, 'cash'],
  [/liqpay/i, 'liqpay'],
  [/monopay|моно/i, 'monopay'],
  [/карт|термінал/i, 'card'],
]
export const methodOf = (text: string): PaymentMethod | null => METHODS.find(([re]) => re.test(text))?.[1] ?? null
export const isClosed = (state: string) => /закрит|викон|заверш|відвантаж|видан|отриман|скасован|відмін/i.test(state) && !/не\s*(закрит|викон|заверш)|викону/i.test(state)
