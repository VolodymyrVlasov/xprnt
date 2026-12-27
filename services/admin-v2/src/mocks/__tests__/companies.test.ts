/** «Компанії» and «Філії»: who may sell what to whom, requisites, one source of the hours. */
import { describe, expect, it, vi } from 'vitest'

import { branchError, hoursText, lunchText } from '@/features/branches/model'
import { companyErrors, edrpouValid, firstError, ibanValid, incomeLimit, missing, normalize, rnokppValid, saleCheck, shortName, suggestCompany, taxText } from '@/features/companies/model'
import { formatPhone, normalizePhone } from '@/lib/phone'

import { SEED_BRANCHES, seedOwnCompanies } from '../data/companies'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 })

const [vlasov, smolov, fox] = seedOwnCompanies()

describe('companies', () => {
  it('names and taxes of the three companies', () => {
    expect([vlasov, smolov, fox].map(shortName)).toEqual(['ФОП Власов В. Є.', 'ФОП Смолов П. Е.', 'ТОВ «ПАПЕРОВИЙ ЛИС»'])
    expect([vlasov, fox].map(taxText)).toEqual(['2 група ЄП · без ПДВ', '3 група ЄП · платник ПДВ'])
  })
  it('the 2nd group sells services to people and payers of the single tax only', () => {
    expect(saleCheck(vlasov, null)).toBe('ok')
    expect(saleCheck(vlasov, { tax: 'single' })).toBe('ok')
    expect(saleCheck(vlasov, { tax: 'general' })).toBe('goods')
    expect(saleCheck(vlasov, { tax: null })).toBe('unknown')
    expect(saleCheck(fox, { tax: 'general' })).toBe('ok')
  })
  it('the suggested company may sell to the payer', () => {
    const all = [vlasov, smolov, fox]
    expect(suggestCompany(all, null)).toBe(vlasov)
    expect(suggestCompany(all, { tax: 'general' })).toBe(fox)
    expect(suggestCompany(all, { tax: null })).toBe(fox)
    expect(suggestCompany([vlasov, smolov], { tax: 'general' })).toBe(vlasov)
    expect(suggestCompany([], null)).toBeUndefined()
  })
  it('limits of the income', () => {
    expect(incomeLimit('single2', 2026)).toBe(7_211_598)
    expect(incomeLimit('single3', 2027)).toBe(11_140_182)
    expect(incomeLimit('general', 2026)).toBeNull()
    expect(incomeLimit('single2', 2030)).toBeNull()
  })
  it('the form and the tax drop what they do not allow', () => {
    expect(normalize({ ...vlasov, form: 'tov' }).tax).toBe('single3')
    expect(normalize({ ...fox, vatCode: '123456789012', form: 'fop', tax: 'single2' })).toMatchObject({ vat: false, vatCode: '' })
  })
  it('requisites: check digits and what is missing', () => {
    expect([edrpouValid('14360570'), edrpouValid('14360571'), rnokppValid('1234567899'), rnokppValid('1234567890')]).toEqual([true, false, true, false])
    // an example of IBAN from the standard of the National Bank
    expect([ibanValid('UA21 3223 1300 0002 6007 2335 6600 1'), ibanValid('UA22 3223 1300 0002 6007 2335 6600 1')]).toEqual([true, false])
    expect(missing(vlasov)).toEqual(['РНОКПП', 'адреса', 'рахунок'])
    expect(missing(fox)).toEqual(['ЄДРПОУ', 'ІПН', 'адреса', 'директор', 'рахунок'])
    expect(firstError(companyErrors(vlasov))).toBeNull()
    expect(firstError(companyErrors({ ...vlasov, accounts: [{ id: 'a', iban: 'UA1', isMain: true }] }))).toBe('Перевірте IBAN')
  })
})

describe('branches', () => {
  const [podil] = SEED_BRANCHES
  it('texts', () => {
    expect([hoursText(podil.hours), lunchText(podil.hours)]).toEqual(['Пн–пт 10:00–19:00', '13:00–13:40'])
    expect(['073 047 22 12', '0800332042', '+380 73 047 22 12'].map((x) => formatPhone(normalizePhone(x)))).toEqual(['+380 73 047 22 12', '0 800 332 042', '+380 73 047 22 12'])
  })
  it('one workshop, at least one place of collecting', () => {
    expect(branchError(podil, SEED_BRANCHES)).toBeNull()
    expect(branchError({ ...podil, workshop: false }, SEED_BRANCHES)).toBe('Цех має бути в одній із філій')
    expect(branchError({ ...podil, id: 'x', name: 'Друга' }, SEED_BRANCHES)).toBe('Цех уже в філії «Поділ»')
    expect(branchError({ ...podil, pickup: false }, SEED_BRANCHES)).toBe('Видавати замовлення має хоча б одна філія')
  })
  it('the plan of the workshop takes the hours of the branch', async () => {
    const { db } = await import('../db')
    const { calendar } = await import('../production')
    db.branches[0].hours = { ...db.branches[0].hours, end: '20:00' }
    expect(calendar().branch.end).toBe('20:00')
  })
})
