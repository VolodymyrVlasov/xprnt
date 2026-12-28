/**
 * Компанії друкарні — legal entities orders are sold from (docs/admin-design/specs/32-companies-branches.md).
 * Not the companies of clients (types/clients.ts). Mock contract until a backend exists.
 */
export type CompanyForm = 'fop' | 'tov'
/** single tax of the 2nd or the 3rd group, or the general system */
export type TaxSystem = 'single2' | 'single3' | 'general'

export interface CompanyAccount {
  id: string
  iban: string
  /** goes to invoices */
  isMain: boolean
}

export interface OwnCompany {
  id: string
  form: CompanyForm
  /** without the legal form: «Власов Володимир Євгенович», «ПАПЕРОВИЙ ЛИС» */
  name: string
  /** РНОКПП (10 digits) or ЄДРПОУ (8 digits); empty — not entered yet */
  code: string
  /** ІПН of a VAT payer */
  vatCode: string
  address: string
  /** who signs for a ТОВ */
  director: string
  tax: TaxSystem
  vat: boolean
  /** offered first in a new order */
  isDefault: boolean
  accounts: CompanyAccount[]
}

export interface CompaniesState {
  companies: OwnCompany[]
  /** paid orders of this year, ₴, by company */
  income: Record<string, number>
}

/** short data for orders and invoices: GET /references/organizations */
export interface Organization extends Pick<OwnCompany, 'id' | 'tax' | 'vat' | 'isDefault'> {
  name: string
  /** «2 група ЄП · без ПДВ» */
  sub: string
}
