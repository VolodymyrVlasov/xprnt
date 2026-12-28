import { cents } from '@/features/merged/model'
import { plural } from '@/lib/format'

import type { FormKind, IssuedForm, PrintBuyer, PrintDoc, PrintLine, PrintSeller } from './types'

export const FORM_LABEL: Record<FormKind, string> = {
  invoice: 'Рахунок-фактура',
  waybill: 'Видаткова накладна',
  ttn: 'Товарно-транспортна накладна',
  label: 'Маркування замовлення',
  receipt: 'Фіскальний чек',
  reconciliation: 'Акт звірки',
}
/** copies offered first: both sides of a waybill; sender, carrier and receiver of a 1-ТН */
export const COPIES: Record<FormKind, number> = { invoice: 1, waybill: 2, ttn: 3, label: 1, receipt: 1, reconciliation: 2 }

// ---------------------------------------------------------------- numbers and words

const money2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** «1 840,00»: the currency is in the head of the column */
export const moneyText = (n: number) => money2.format(n)

/** price of one piece with 2–5 digits: as many as it takes for price × quantity to be the sum */
export function priceText(sum: number, quantity: number): string {
  if (!quantity) return moneyText(sum)
  const price = sum / quantity
  const digits = [2, 3, 4].find((d) => cents(Number(price.toFixed(d)) * quantity) === cents(sum)) ?? 5
  return price.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: digits })
}

const ONES = ['', 'один', 'два', 'три', 'чотири', 'пʼять', 'шість', 'сім', 'вісім', 'девʼять', 'десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', 'пʼятнадцять', 'шістнадцять', 'сімнадцять', 'вісімнадцять', 'девʼятнадцять']
const TENS = ['', '', 'двадцять', 'тридцять', 'сорок', 'пʼятдесят', 'шістдесят', 'сімдесят', 'вісімдесят', 'девʼяносто']
const HUNDREDS = ['', 'сто', 'двісті', 'триста', 'чотириста', 'пʼятсот', 'шістсот', 'сімсот', 'вісімсот', 'девʼятсот']
type Gender = 'm' | 'f' | 'n'
const ONE_TWO: Record<Gender, [string, string]> = { m: ['один', 'два'], f: ['одна', 'дві'], n: ['одне', 'два'] }

function below1000(n: number, g: Gender): string[] {
  const rest = n % 100
  const ones = rest < 20 ? rest : rest % 10
  return [HUNDREDS[Math.floor(n / 100)], rest < 20 ? '' : TENS[Math.floor(rest / 10)], ones === 1 || ones === 2 ? ONE_TWO[g][ones - 1] : ONES[ones]].filter(Boolean)
}

/** 21 → «двадцять одна» */
export function numberWords(n: number, g: Gender): string {
  if (n === 0) return 'нуль'
  const millions = Math.floor(n / 1_000_000)
  const thousands = Math.floor(n / 1000) % 1000
  return [
    ...(millions ? [...below1000(millions, 'm'), plural(millions, ['мільйон', 'мільйони', 'мільйонів'])] : []),
    ...(thousands ? [...below1000(thousands, 'f'), plural(thousands, ['тисяча', 'тисячі', 'тисяч'])] : []),
    ...below1000(n % 1000, g),
  ].join(' ')
}

/** «Чотири тисячі вісімсот шістдесят гривень 00 копійок» */
export function sumWords(sum: number): string {
  const all = Math.round(sum * 100)
  const uah = Math.floor(all / 100)
  const kop = all % 100
  const s = `${numberWords(uah, 'f')} ${plural(uah, ['гривня', 'гривні', 'гривень'])} ${String(kop).padStart(2, '0')} ${plural(kop, ['копійка', 'копійки', 'копійок'])}`
  return s[0].toUpperCase() + s.slice(1)
}

/** prices of a payer of VAT include 20 % */
export const vatOf = (sum: number) => cents(sum / 6)

// ---------------------------------------------------------------- goods

/** the document sells goods: operations and equipment are not a part of the name (Володимир, 28.12.2026) */
const OPERATION = /порізк|різання|нарізк|гільйотин|згинанн|фальцюв|бігування|друк|запечатуванн|монтаж|доставк|послуг|робот|виготовл/i
const parts = (params: string) => params.split('·').map((s) => s.trim()).filter(Boolean)

export function goodsName(name: string, params: string): string {
  return [name.replace(/^друк\s+/i, '').replace(/^./, (c) => c.toUpperCase()), ...parts(params).filter((p) => !OPERATION.test(p))].join(', ')
}

const SIZE = /^(Ø\s*\d|\d+\s*[×x]\s*\d|[АA]\d$)/
/** short name for the checklist: the item and its size */
export function labelName(name: string, params: string): string {
  const base = name.split(',')[0]
  const size = /\d/.test(base) ? undefined : parts(params).find((p) => SIZE.test(p))
  return size ? `${base} ${size}` : base
}

// ---------------------------------------------------------------- labels

export type LabelSize = 's' | 'q'
export const LABEL_SIZE: Record<LabelSize, string> = { s: '60 × 40 мм', q: '80 × 80 мм' }
/** rows of the checklist that fit: the barcode takes the place of some */
export const labelRows = (size: LabelSize, ttn: boolean) => (size === 's' ? (ttn ? 3 : 6) : ttn ? 6 : 9)

export function labelPages(lines: PrintLine[], size: LabelSize, ttn: boolean): PrintLine[][] {
  const rows = labelRows(size, ttn)
  const n = Math.max(1, Math.ceil(lines.length / rows))
  return Array.from({ length: n }, (_, i) => lines.slice(i * rows, (i + 1) * rows))
}

// ---------------------------------------------------------------- defaults of the window

export const lastIssued = (d: Pick<PrintDoc, 'issued'>, kind: FormKind): IssuedForm | undefined => d.issued.findLast((x) => x.kind === kind)
const dmy = (iso: string) => iso.split('-').reverse().join('.')
export const dayText = dmy

/** a contract is with one company; the others of ours do not sell by it */
export const contractWith = (b: PrintBuyer, sellerId: string) => (!b.contractSeller || b.contractSeller === sellerId ? b.contract : null)
/** «Договір № 08/2025 від 15.09.2025, рахунок-фактура № W-2481 від 25.11.2026», «Публічна оферта, замовлення W-2481» */
export function basisOf(d: PrintDoc, kind: FormKind, seller: Pick<PrintSeller, 'id' | 'offer'>): string {
  const number = contractWith(d.buyer, seller.id)
  const contract = number ? `Договір № ${number}` : seller.offer && 'Публічна оферта'
  const invoice = d.invoice ?? lastIssued(d, 'invoice')
  const document = kind !== 'invoice' && invoice ? `рахунок-фактура № ${invoice.number} від ${dmy(invoice.date)}` : `${d.merged ? 'зведене замовлення' : 'замовлення'} ${d.ref}`
  return contract ? `${contract}, ${document}` : document[0].toUpperCase() + document.slice(1)
}

/** «Оплата за товар згідно з рахунком № W-2481 від 25.11.2026, без ПДВ» */
export const purposeText = (number: string, date: string, vat: boolean, total: number) =>
  `Оплата за товар згідно з рахунком № ${number} від ${dmy(date)}, ${vat ? `у т. ч. ПДВ 20 % ${moneyText(vatOf(total))} грн` : 'без ПДВ'}`

/** kilograms of the form in tonnes of the 1-ТН: 14 → «0,014» */
export const tonnes = (kg: number) => (kg / 1000).toLocaleString('uk-UA', { minimumFractionDigits: 3, maximumFractionDigits: 5 })
