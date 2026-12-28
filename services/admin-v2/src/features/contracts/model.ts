import { addDays, addYears, format, parseISO } from 'date-fns'

import type { MergedRule } from '@/features/merged/types'
import { formatDate, formatInt, formatMoney, plural } from '@/lib/format'

import type { AcceptWay, Addendum, Contract, ContractState, EndReason, OfferState, PayKind, PayTerms, Piece, SendChannel, Sheet, Terms, TextSection } from './types'

export const dayOf = (d: Date) => format(d, 'yyyy-MM-dd')
/** «№ 08/2025» → «08/2025» */
export const bareNumber = (n: string) => n.replace(/^№\s*/u, '')

// ---------------------------------------------------------------- terms

export const PAY_LABEL: Record<PayKind, string> = { prepay: 'Передоплата 100 %', deferral: 'Відстрочка', period: 'Рахунок за період', sum: 'Рахунок за сумою', parts: 'Частинами' }
export const PAY_KINDS = Object.keys(PAY_LABEL) as PayKind[]
export const EVERY_LABEL: Record<PayTerms['every'], string> = { month: 'Місяць', twoWeeks: 'Два тижні' }
export const DEFAULT_PAY: PayTerms = { kind: 'period', days: 5, every: 'month', amount: 40_000, advance: 50 }

const calendarDays = (n: number) => `${n} ${plural(n, ['день', 'дні', 'днів'])}`
const workDays = (n: number) => `${n} ${plural(n, ['робочий день', 'робочі дні', 'робочих днів'])}`

/** second line of the journal: «від 40 000 ₴ · 5 робочих днів» */
export function paySub(p: PayTerms): string {
  switch (p.kind) {
    case 'prepay':
      return ''
    case 'deferral':
      return `${calendarDays(p.days)} після отримання`
    case 'period':
      return `${EVERY_LABEL[p.every].toLowerCase()} · ${workDays(p.days)}`
    case 'sum':
      return `від ${formatMoney(p.amount, 0)} · ${workDays(p.days)}`
    case 'parts':
      return `${p.advance} % наперед`
  }
}
export const payText = (p: PayTerms) => [PAY_LABEL[p.kind], paySub(p)].filter(Boolean).join(' · ')

/** the condition of the super-order; the other kinds pay every order on its own */
export function ruleOf(p: PayTerms): MergedRule | undefined {
  if (p.kind === 'period') return { kind: 'period', every: p.every }
  return p.kind === 'sum' ? { kind: 'sum', amount: p.amount } : undefined
}

const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
export function termsError(t: Terms, date: string): string | null {
  const p = t.pay
  if (['deferral', 'period', 'sum'].includes(p.kind) && !whole(p.days, 1, 180)) return 'Днів на оплату: від 1 до 180'
  if (p.kind === 'sum' && !(p.amount > 0)) return 'Вкажіть суму для рахунку'
  if (p.kind === 'parts' && !whole(p.advance, 1, 99)) return 'Наперед: від 1 до 99 %'
  if (p.kind !== 'prepay' && !(t.limit > 0)) return 'Вкажіть ліміт боргу'
  if (p.kind === 'sum' && t.limit < p.amount) return 'Ліміт боргу менший за суму рахунку'
  if (!t.until) return 'Вкажіть строк дії'
  return t.until > date ? null : 'Строк дії раніший за дату договору'
}

type Dates = Pick<Contract, 'state' | 'terms' | 'prolong' | 'end' | 'addenda'>

/** the addenda in force on this day, the latest last */
const inForce = (c: Pick<Contract, 'addenda'>, day: string): Addendum[] =>
  c.addenda.filter((a) => a.state === 'signed' && a.from <= day).sort((a, b) => a.from.localeCompare(b.from) || a.number - b.number)

/** the terms valid on this day; a contract that is prolonged moves its end by a year */
export function termsOn(c: Dates, day: string): Terms {
  const t = inForce(c, day).at(-1)?.terms ?? c.terms
  if (!c.prolong || c.state !== 'signed') return t
  let until = parseISO(t.until)
  while (dayOf(until) < day) until = addYears(until, 1)
  return { ...t, until: dayOf(until) }
}

export function stateOn(c: Dates, day: string, remindDays: number): ContractState {
  if (c.state !== 'signed') return c.state
  const { until } = termsOn(c, day)
  if ((c.end && c.end.date <= day) || until < day) return 'ended'
  return !c.prolong && until <= dayOf(addDays(parseISO(day), remindDays)) ? 'soon' : 'signed'
}

export const STATE_LABEL: Record<ContractState, string> = { draft: 'Чернетка', sent: 'Надіслано', signed: 'Підписано', soon: 'Закінчується', ended: 'Завершено' }
export const STATES = Object.keys(STATE_LABEL) as ContractState[]
export const CHANNEL_LABEL: Record<SendChannel, string> = { edo: 'Вчасно.ЕДО', email: 'E-mail, PDF', paper: 'Папір' }
/** the document that is sent or signed: the contract or its addendum */
export const docName = (c: { number: string }, a?: { number: number }) => (a ? `Додаткова угода № ${a.number}` : `Договір № ${c.number}`)
export const END_REASON: Record<EndReason, string> = { expired: 'Закінчився строк', agreed: 'За згодою сторін', debt: 'Порушення оплати', new: 'Новий договір' }
export const OFFER_STATE: Record<OfferState, string> = { draft: 'Чернетка', planned: 'Діятиме', valid: 'Діє', old: 'Завершено' }
export const ACCEPT_WAY: Record<AcceptWay, string> = { site: 'Позначка на сайті', bank: 'Оплата рахунку', link: 'Оплата за посиланням', office: 'Оплата в офісі' }

/** «22/2026» → [2026, 22]; anything else → null */
export function parseNumber(n: string): [year: number, no: number] | null {
  const m = /^(\d{1,4})\/(\d{4})$/.exec(n)
  return m && [Number(m[2]), Number(m[1])]
}
export function nextNumber(used: string[], year: number): string {
  const last = Math.max(0, ...used.map(parseNumber).filter((x) => x?.[0] === year).map((x) => x![1]))
  return `${String(last + 1).padStart(2, '0')}/${year}`
}

// ---------------------------------------------------------------- text

export type VarId =
  | 'sellers' | 'sellers_details' | 'offer_date' | 'site' | 'branch_address' | 'phone' | 'email'
  | 'contract_no' | 'contract_date' | 'seller' | 'buyer' | 'vat_text' | 'payment_terms' | 'pay_days' | 'period' | 'invoice_sum' | 'advance' | 'limit' | 'end_date' | 'prolong_text' | 'seller_details' | 'buyer_details'
  | 'addendum_no' | 'from_date'
export const VAR_LABEL: Record<VarId, string> = {
  sellers: 'Продавці оферти', sellers_details: 'Реквізити', offer_date: 'Дата версії', site: 'Сайт', branch_address: 'Адреса видачі', phone: 'Телефон', email: 'E-mail',
  contract_no: 'Номер договору', contract_date: 'Дата договору', seller: 'Продавець', buyer: 'Покупець', vat_text: 'ПДВ', payment_terms: 'Умови оплати', pay_days: 'Днів на оплату', period: 'Період', invoice_sum: 'Сума рахунку', advance: 'Наперед', limit: 'Ліміт боргу', end_date: 'Діє до', prolong_text: 'Продовження', seller_details: 'Реквізити продавця', buyer_details: 'Реквізити покупця',
  addendum_no: 'Номер угоди', from_date: 'Діє з',
}
const OFFICE: VarId[] = ['site', 'branch_address', 'phone', 'email']
const CONTRACT_VARS: VarId[] = ['contract_no', 'seller', 'buyer', 'vat_text', 'payment_terms', 'limit', 'end_date', 'prolong_text', ...OFFICE, 'seller_details', 'buyer_details']
/** the buttons under the text */
export const VARS_OF: Record<'offer' | 'contract' | 'addendum', VarId[]> = {
  offer: ['sellers', ...OFFICE, 'offer_date', 'sellers_details'],
  contract: CONTRACT_VARS,
  addendum: ['addendum_no', 'contract_no', 'contract_date', 'from_date', 'seller', 'buyer', 'payment_terms', 'limit', 'end_date', 'seller_details', 'buyer_details'],
}
export type Values = Partial<Record<VarId, string>>

/** the clauses about the payment: one set for each kind, put in place of {payment_terms} */
const PAY_CLAUSES: Record<PayKind, string[]> = {
  prepay: ['Покупець сплачує 100 % вартості кожного замовлення до початку його виконання.'],
  deferral: ['Покупець сплачує кожне замовлення протягом {pay_days} з дня отримання товару.'],
  period: ['Продавець виставляє один рахунок за всі замовлення за {period}.', 'Покупець сплачує рахунок протягом {pay_days} з дня його отримання.'],
  sum: ['Продавець виставляє один рахунок, коли вартість неоплачених замовлень досягне {invoice_sum} грн.', 'Покупець сплачує рахунок протягом {pay_days} з дня його отримання.'],
  parts: ['Покупець сплачує {advance} % вартості замовлення до початку його виконання, решту — до отримання товару.'],
}

const genitiveDays = (n: number, kind: string) => `${n} ${kind} ${plural(n, ['дня', 'днів', 'днів'])}`
export function termValues(t: Terms, prolong: boolean): Values {
  const p = t.pay
  return {
    pay_days: genitiveDays(p.days, p.kind === 'deferral' ? plural(p.days, ['календарного', 'календарних', 'календарних']) : plural(p.days, ['робочого', 'робочих', 'робочих'])),
    period: p.every === 'month' ? 'календарний місяць' : 'два тижні',
    invoice_sum: formatInt(p.amount),
    advance: String(p.advance),
    limit: formatInt(t.limit),
    end_date: formatDate(t.until),
    prolong_text: prolong ? 'Він продовжується на наступний рік, якщо жодна сторона не повідомила про припинення за 30 днів до закінчення.' : '',
  }
}

const TOKEN = /\{(\w+)\}|\[([^[\]]+)\]/g
/** a value may have places of its own: «підписує [директор]» */
function pieces(text: string, values: Values, deep = false): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) })
    const v = m[1] && Object.hasOwn(values, m[1]) ? values[m[1] as VarId] : undefined
    if (m[2]) out.push({ kind: 'gap', text: `[${m[2]}]` })
    else if (v !== undefined && !deep) out.push(...pieces(v, values, true))
    else out.push({ kind: 'var', text: VAR_LABEL[m[1] as VarId] ?? `{${m[1]}}` })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) })
  return out
}

export interface SheetSource {
  title: string
  preamble?: string
  sections: TextSection[]
  values: Values
  pay?: PayTerms
  city?: string | null
  date?: string | null
  signers?: [string, string] | null
}
export function buildSheet(s: SheetSource): Sheet {
  // without a limit of the debt there is nothing to say about it
  const clauses = (list: string[]) =>
    list
      .flatMap((c) => (c.trim() === '{payment_terms}' && s.pay ? PAY_CLAUSES[s.pay.kind] : [c]))
      .filter((c) => c.trim() && !(s.pay?.kind === 'prepay' && c.includes('{limit}')))
  return {
    title: pieces(s.title, s.values),
    city: s.city ?? null,
    date: s.date ?? null,
    preamble: pieces(s.preamble ?? '', s.values),
    sections: s.sections.map((x) => ({ title: x.title, clauses: clauses(x.clauses).map((c) => pieces(c, s.values)) })),
    signers: s.signers ?? null,
  }
}
export const plainText = (p: Piece[]) => p.map((x) => x.text).join('').trim()

/** places nobody has filled, in the order of the text */
export const places = (sections: TextSection[]): Array<{ section: number; text: string }> =>
  sections.flatMap((s, section) => [s.title, ...s.clauses].flatMap((c) => [...c.matchAll(/\[[^[\]]+\]/g)].map((m) => ({ section, text: m[0] }))))

/** a name of a variable that does not exist */
export const unknownVars = (sections: TextSection[], known: VarId[]): string[] => [
  ...new Set(sections.flatMap((s) => s.clauses.flatMap((c) => [...c.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]).filter((v) => !(known as string[]).includes(v))))),
]

/** everything is a sale of goods (Володимир, 28.12.2026): the text says nothing of services or works */
const SERVICE = /(?<!\p{L})(послуг(?:а|и|у|ою|ам|ами|ах)?|робіт|робот(?:а|и|і|у|ою|ам|ами|ах))(?!\p{L})/giu
export const serviceWords = (sections: TextSection[], title = ''): string[] => [...new Set([title, ...sections.flatMap((s) => [s.title, ...s.clauses])].flatMap((c) => [...c.matchAll(SERVICE)].map((m) => m[0].toLowerCase())))]

/** an empty line starts a new clause */
export const toClauses = (text: string) => text.split(/\n\s*\n/).map((c) => c.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean)
export const fromClauses = (clauses: string[]) => clauses.join('\n\n')

export type DiffLine = { kind: 'same' | 'added' | 'removed'; text: string }
/** what was added to the section and what was taken away; a changed clause is both */
export function diffSections(before: TextSection[], after: TextSection[]): Array<{ title: string; lines: DiffLine[] }> {
  const out = after.map((s) => {
    const old = before.find((x) => x.id === s.id)
    if (!old) return { title: s.title, lines: s.clauses.map((text) => ({ kind: 'added' as const, text })) }
    const lines: DiffLine[] = old.title === s.title ? [] : [{ kind: 'removed', text: old.title }, { kind: 'added', text: s.title }]
    let i = 0
    for (const text of s.clauses) {
      const at = old.clauses.indexOf(text, i)
      if (at < 0) lines.push({ kind: 'added', text })
      else {
        for (const gone of old.clauses.slice(i, at)) lines.push({ kind: 'removed', text: gone })
        lines.push({ kind: 'same', text })
        i = at + 1
      }
    }
    for (const gone of old.clauses.slice(i)) lines.push({ kind: 'removed', text: gone })
    return { title: s.title, lines }
  })
  const gone = before.filter((x) => !after.some((s) => s.id === x.id)).map((s) => ({ title: s.title, lines: s.clauses.map((text) => ({ kind: 'removed' as const, text })) }))
  return [...out, ...gone].filter((s) => s.lines.some((l) => l.kind !== 'same'))
}
