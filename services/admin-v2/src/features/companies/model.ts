/**
 * Tax rules of the seller. Checked on 28.12.2026:
 * - everything the print shop sells is goods (his decision of 28.12.2026), and goods of the 2nd group may be bought by anyone;
 * - limits of the yearly income: 834 and 1167 minimal wages of 1 January (Податковий кодекс, п. 291.4);
 * - the 2nd group cannot be a payer of VAT; legal entities may be only in the 3rd group.
 */
import { cents } from '@/features/merged/model'
import { formatMoney } from '@/lib/format'
import type { PaymentMethod } from '@/types'

import type { CompanyAccount, CompanyForm, Currency, OwnCompany, TaxSystem } from './types'

export const TAX_LABEL: Record<TaxSystem, string> = { single2: 'Єдиний податок, 2 група', single3: 'Єдиний податок, 3 група', general: 'Загальна система' }
export const TAX_SHORT: Record<TaxSystem, string> = { single2: '2 група ЄП', single3: '3 група ЄП', general: 'Загальна система' }
export const FORM_LABEL: Record<CompanyForm, string> = { fop: 'ФОП', tov: 'ТОВ' }

export const taxOptions = (form: CompanyForm): TaxSystem[] => (form === 'fop' ? ['single2', 'single3', 'general'] : ['single3', 'general'])
export const canPayVat = (tax: TaxSystem) => tax !== 'single2'

/** the change of the form or the tax drops what the new one does not allow */
export function normalize(c: OwnCompany): OwnCompany {
  const tax = taxOptions(c.form).includes(c.tax) ? c.tax : 'single3'
  const vat = c.vat && canPayVat(tax)
  return { ...c, tax, vat, vatCode: vat ? c.vatCode : '', director: c.form === 'tov' ? c.director : '' }
}

/** «ФОП Власов В. Є.», «ТОВ «ПАПЕРОВИЙ ЛИС»» */
export function shortName(c: Pick<OwnCompany, 'form' | 'name'>): string {
  const name = c.name.trim()
  if (c.form === 'tov') return `ТОВ «${name}»`
  const [last = '', ...rest] = name.split(/\s+/)
  return ['ФОП', last, ...rest.map((w) => `${w[0]}.`)].filter(Boolean).join(' ')
}
export const taxText = (c: Pick<OwnCompany, 'tax' | 'vat'>) => `${TAX_SHORT[c.tax]} · ${c.vat ? 'платник ПДВ' : 'без ПДВ'}`

// ---------------------------------------------------------------- limit of the income

const LIMIT_WAGES: Record<TaxSystem, number | null> = { single2: 834, single3: 1167, general: null }
/** minimal wage on 1 January, by the laws on the state budget; a new year is added when its budget is adopted */
const MIN_WAGE: Record<number, number> = { 2026: 8647, 2027: 9546 }

export function incomeLimit(tax: TaxSystem, year: number): number | null {
  const wages = LIMIT_WAGES[tax]
  const wage = MIN_WAGE[year]
  return wages && wage ? wages * wage : null
}

/** what is left of the limit, ₴ (below zero — exceeded); null — no limit */
export function limitLeft(tax: TaxSystem, year: number, income: number): number | null {
  const limit = incomeLimit(tax, year)
  return limit === null ? null : cents(limit - income)
}
/** `near` — more than 80 % is used */
export type LimitState = 'ok' | 'near' | 'over'
export function limitState(income: number, limit: number | null): LimitState {
  if (limit === null) return 'ok'
  return income >= limit ? 'over' : income >= limit * 0.8 ? 'near' : 'ok'
}
export const LIMIT_TEXT: Record<Exclude<LimitState, 'ok'>, string> = { near: 'до ліміту доходу лишилось менше 20 %', over: 'ліміт доходу за рік вичерпано' }

export const otherIncome = (c: Pick<OwnCompany, 'otherIncome'>, year: number) => (c.otherIncome.year === year ? c.otherIncome.amount : 0)

// ---------------------------------------------------------------- how it may be paid

/** a company without the cash register takes only transfers to its account */
export const takes = (c: Pick<OwnCompany, 'retail'>, m: PaymentMethod) => c.retail || m === 'bank'
export const defaultCompany = <T extends Pick<OwnCompany, 'isDefault'>>(list: T[]): T | undefined => list.find((c) => c.isDefault) ?? list[0]
/** the company for this way of payment: the chosen one if it can take it, else the default one that can */
export function companyFor<T extends Pick<OwnCompany, 'retail' | 'isDefault'>>(list: T[], chosen: T | undefined, m: PaymentMethod | null): T | undefined {
  const c = chosen ?? defaultCompany(list)
  return !m || !c || takes(c, m) ? c : defaultCompany(list.filter((x) => takes(x, m)))
}

// ---------------------------------------------------------------- accounts

export const CURRENCIES: Currency[] = ['UAH', 'EUR', 'USD']
export const CURRENCY_SIGN: Record<Currency, string> = { UAH: '₴', EUR: '€', USD: '$' }
export const currencyOf = (a: Pick<CompanyAccount, 'currency'>): Currency => a.currency ?? 'UAH'
/** every currency that has accounts has exactly one main one */
export function withMains(list: CompanyAccount[]): CompanyAccount[] {
  const main = new Map<Currency, string>()
  for (const a of list) if (a.isMain && !main.has(currencyOf(a))) main.set(currencyOf(a), a.id)
  for (const a of list) if (!main.has(currencyOf(a))) main.set(currencyOf(a), a.id)
  return list.map((a) => ({ ...a, isMain: main.get(currencyOf(a)) === a.id }))
}
/** as the documents offer them: the hryvnia ones first, in a currency the main one first */
export const byPreference = (list: CompanyAccount[]) => [...list].sort((a, b) => CURRENCIES.indexOf(currencyOf(a)) - CURRENCIES.indexOf(currencyOf(b)) || Number(b.isMain) - Number(a.isMain))
/** «120 €» */
export const formatCurrency = (amount: number, currency: Currency) => formatMoney(amount).replace('₴', CURRENCY_SIGN[currency])

// ---------------------------------------------------------------- requisites

export const cleanIban = (v: string) => v.replace(/\s/g, '').toUpperCase()
/** «UA21 3052 9900 …» */
export const formatIban = (v: string) => cleanIban(v).replace(/(.{4})(?=.)/g, '$1 ')

export function ibanValid(v: string): boolean {
  const s = cleanIban(v)
  if (!/^UA\d{27}$/.test(s)) return false
  const digits = `${s.slice(4)}3010${s.slice(2, 4)}` // «UA» = 30 10
  return [...digits].reduce((r, d) => (r * 10 + Number(d)) % 97, 0) === 1
}

export function edrpouValid(code: string): boolean {
  if (!/^\d{8}$/.test(code)) return false
  const d = [...code].map(Number)
  const n = Number(code)
  const base = n < 30_000_000 || n > 60_000_000 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6]
  const sum = (w: number[]) => w.reduce((s, x, i) => s + x * d[i], 0) % 11
  let c = sum(base)
  if (c === 10) c = sum(base.map((x) => x + 2)) % 10
  return c === d[7]
}

export function rnokppValid(code: string): boolean {
  if (!/^\d{10}$/.test(code)) return false
  const d = [...code].map(Number)
  const sum = [-1, 5, 7, 9, 4, 6, 10, 5, 7].reduce((s, w, i) => s + w * d[i], 0)
  return (((sum % 11) + 11) % 11) % 10 === d[9]
}

export const codeLabel = (form: CompanyForm) => (form === 'fop' ? 'РНОКПП' : 'ЄДРПОУ')

export interface CompanyErrors {
  name?: string
  code?: string
  vatCode?: string
  accounts: Record<string, string>
}
/** wrong values; what is empty is not an error, see `missing` */
export function companyErrors(c: OwnCompany): CompanyErrors {
  const e: CompanyErrors = { accounts: {} }
  if (!c.name.trim()) e.name = c.form === 'fop' ? 'Вкажіть ПІБ' : 'Вкажіть назву'
  if (c.code && !(c.form === 'fop' ? rnokppValid(c.code) : edrpouValid(c.code))) e.code = `Перевірте ${codeLabel(c.form)}`
  // a legal entity has an own number of 12 digits, a person uses the РНОКПП
  if (c.vat && c.vatCode && !(c.form === 'fop' ? /^(\d{10}|\d{12})$/ : /^\d{12}$/).test(c.vatCode)) e.vatCode = c.form === 'fop' ? '10 або 12 цифр' : '12 цифр'
  for (const a of c.accounts) {
    if (!ibanValid(a.iban)) e.accounts[a.id] = 'Перевірте IBAN'
    else if (c.accounts.some((x) => x.id !== a.id && cleanIban(x.iban) === cleanIban(a.iban) && currencyOf(x) === currencyOf(a))) e.accounts[a.id] = 'Такий рахунок уже є'
  }
  return e
}
export const firstError = (e: CompanyErrors): string | null => e.name ?? e.code ?? (e.vatCode && `ІПН: ${e.vatCode}`) ?? Object.values(e.accounts)[0] ?? null

/** what an invoice still lacks */
export function missing(c: OwnCompany): string[] {
  return [!c.code && codeLabel(c.form), c.vat && !c.vatCode && 'ІПН', !c.address.trim() && 'адреса', c.form === 'tov' && !c.director.trim() && 'директор', !c.accounts.length && 'рахунок'].filter((x): x is string => Boolean(x))
}

/** requisites of the prototype: a code of zeros belongs to nobody */
export const isTestCompany = (c: Pick<OwnCompany, 'code'>) => /^0+$/.test(c.code)
