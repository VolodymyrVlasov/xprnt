/**
 * Seed of «Компанії» and «Філії»: what Володимир gave on 28.12.2026. Codes, addresses of registration, the director
 * and accounts are TEST DATA on his word («Замокай фейкові данні»): zeros belong to nobody, see `isTestCompany`.
 * Cash and cards: only the two ФОП.
 */
import type { Branch } from '@/features/branches/types'
import type { OwnCompany } from '@/features/companies/types'

import { SELLER_COMPANIES } from './artboard'

const TEST = { code: '0000000000', vatCode: '', address: 'ТЕСТОВІ РЕКВІЗИТИ, м. Київ, вул. Тестова, 1', director: '', vat: false, retail: false, otherIncome: { year: 0, amount: 0 }, isDefault: false }

/** the bank 000000 does not exist */
const account = (id: string, iban: string) => [{ id, iban, isMain: true }]

export const seedOwnCompanies = (): OwnCompany[] =>
  structuredClone([
    // the default company is an ASSUMPTION
    { ...TEST, id: SELLER_COMPANIES[1].id, form: 'fop', name: 'Власов Володимир Євгенович', tax: 'single2', retail: true, isDefault: true, accounts: account('test-1', 'UA620000000000000000000000001') },
    { ...TEST, id: SELLER_COMPANIES[2].id, form: 'fop', name: 'Смолов Павло Едуардович', tax: 'single2', retail: true, accounts: account('test-2', 'UA350000000000000000000000002') },
    { ...TEST, id: SELLER_COMPANIES[0].id, form: 'tov', name: 'ПАПЕРОВИЙ ЛИС', code: '00000000', vatCode: '000000000000', director: 'Тестовий Директор', tax: 'single3', vat: true, accounts: account('test-3', 'UA080000000000000000000000003') },
  ])

/** the name «Поділ», the city and the shelf are ASSUMPTIONS */
export const SEED_BRANCHES: Branch[] = [
  {
    id: 'podil',
    name: 'Поділ',
    city: 'Київ',
    address: 'вул. Ярославська, 20/14',
    sign: 'PAPERFOX',
    map: 'https://goo.gl/maps/uZC1NpJb58CPoCi5A',
    phone: '0800332042',
    messengerPhone: '+380730472212',
    pickup: true,
    workshop: true,
    shelf: 'Полиця видачі B-3',
    hours: { days: [1, 2, 3, 4, 5], start: '10:00', end: '19:00', lunchStart: '13:00', lunchMinutes: 40 },
    transferHours: 0,
  },
]
