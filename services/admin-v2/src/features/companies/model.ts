/**
 * Tax rules of the seller. Checked on 28.12.2026:
 * - the 2nd group sells services only to the population and payers of the single tax; goods — to anyone
 *   (Податковий кодекс, пп. 2 п. 291.4);
 * - limits of the yearly income: 834 and 1167 minimal wages of 1 January (п. 291.4);
 * - the 2nd group cannot be a payer of VAT; legal entities may be only in the 3rd group.
 */
import type { CompanyForm, Organization, OwnCompany, TaxSystem } from './types'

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

// ---------------------------------------------------------------- who may buy

/** tax system of the payer; null — not known. A private person has no `Payer` at all */
export interface Payer {
  tax: 'single' | 'general' | null
}
/** `goods` — services are forbidden, `unknown` — may be forbidden: the tax system of the payer is not entered */
export type SaleCheck = 'ok' | 'goods' | 'unknown'

export function saleCheck(seller: Pick<OwnCompany, 'tax'>, payer: Payer | null): SaleCheck {
  if (seller.tax !== 'single2' || !payer || payer.tax === 'single') return 'ok'
  return payer.tax === 'general' ? 'goods' : 'unknown'
}
export const SALE_TEXT: Record<Exclude<SaleCheck, 'ok'>, string> = {
  goods: 'Платник на загальній системі: від 2 групи ЄП йому можна продати лише товар, не послугу',
  unknown: 'Не вказано систему оподаткування платника: послуги від 2 групи ЄП можна лише платникам ЄП',
}

/** the default company, or the first one that may sell anything to this payer */
export function suggestCompany<T extends Pick<Organization, 'tax' | 'isDefault'>>(list: T[], payer: Payer | null): T | undefined {
  const main = list.find((c) => c.isDefault) ?? list[0]
  if (!main || saleCheck(main, payer) === 'ok') return main
  return list.find((c) => saleCheck(c, payer) === 'ok') ?? main
}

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
    else if (c.accounts.some((x) => x.id !== a.id && cleanIban(x.iban) === cleanIban(a.iban))) e.accounts[a.id] = 'Такий рахунок уже є'
  }
  return e
}
export const firstError = (e: CompanyErrors): string | null => e.name ?? e.code ?? (e.vatCode && `ІПН: ${e.vatCode}`) ?? Object.values(e.accounts)[0] ?? null

/** what an invoice still lacks */
export function missing(c: OwnCompany): string[] {
  return [!c.code && codeLabel(c.form), c.vat && !c.vatCode && 'ІПН', !c.address.trim() && 'адреса', c.form === 'tov' && !c.director.trim() && 'директор', !c.accounts.length && 'рахунок'].filter((x): x is string => Boolean(x))
}
