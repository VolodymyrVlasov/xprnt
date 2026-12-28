/**
 * Seed of «Компанії» and «Філії»: what Володимир gave on 28.12.2026. Codes, addresses of registration and
 * accounts he has not given yet: they stay empty, nothing is invented here. Cash and cards: only the two ФОП.
 */
import type { Branch } from '@/features/branches/types'
import type { OwnCompany } from '@/features/companies/types'

import { SELLER_COMPANIES } from './artboard'

const blank = { code: '', vatCode: '', address: '', director: '', vat: false, retail: false, otherIncome: { year: 0, amount: 0 }, isDefault: false, accounts: [] }

export const seedOwnCompanies = (): OwnCompany[] =>
  structuredClone([
    // the default company is an ASSUMPTION
    { ...blank, id: SELLER_COMPANIES[1].id, form: 'fop', name: 'Власов Володимир Євгенович', tax: 'single2', retail: true, isDefault: true },
    { ...blank, id: SELLER_COMPANIES[2].id, form: 'fop', name: 'Смолов Павло Едуардович', tax: 'single2', retail: true },
    { ...blank, id: SELLER_COMPANIES[0].id, form: 'tov', name: 'ПАПЕРОВИЙ ЛИС', tax: 'single3', vat: true },
  ])

/** the name «Поділ», the city and the shelf are ASSUMPTIONS */
export const SEED_BRANCHES: Branch[] = [
  {
    id: 'podil',
    name: 'Поділ',
    city: 'Київ',
    address: 'вул. Ярославська, 20/14',
    phone: '0800332042',
    messengerPhone: '+380730472212',
    pickup: true,
    workshop: true,
    shelf: 'Полиця видачі B-3',
    hours: { days: [1, 2, 3, 4, 5], start: '10:00', end: '19:00', lunchStart: '13:00', lunchMinutes: 40 },
    transferHours: 0,
  },
]
