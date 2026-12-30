/** The texts and the rules of the server = those of the prototype. WRITE=1 renews the files. */
import { readFileSync, writeFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { ADDENDUM_PREAMBLE, ADDENDUM_TITLE, addendumSections, CONTRACT_TITLE, contractSections, OFFER_TITLE, offerSections, PREAMBLE } from '@/mocks/data/contractTexts'

import { buildSheet, DEFAULT_PAY, nextNumber, PAY_KINDS, payText, places, serviceWords, stateOn, termsError, termsOn, termValues, unknownVars, VAR_LABEL, VARS_OF } from './model'
import type { Addendum, PayTerms, Terms, TextSection } from './types'

const same = (file: string, want: unknown) => {
  if (process.env.WRITE) writeFileSync(file, `${JSON.stringify(want, null, 1)}\n`)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(JSON.parse(JSON.stringify(want)))
}

it('the server starts with the same texts', () =>
  same('../order-service/src/contract_texts.json', {
    offer: { title: OFFER_TITLE, preamble: '', sections: offerSections() },
    contract: { title: CONTRACT_TITLE, preamble: PREAMBLE, sections: contractSections() },
    addendum: { title: ADDENDUM_TITLE, preamble: ADDENDUM_PREAMBLE, sections: addendumSections() },
    vars: VARS_OF,
    varLabels: VAR_LABEL,
  }))

it('the server counts terms and builds texts in the same way', () => {
  const terms = (pay: Partial<PayTerms>, x: Partial<Terms> = {}): Terms => ({ pay: { ...DEFAULT_PAY, ...pay }, limit: 60_000, until: '2027-12-31', ...x })
  const kinds = PAY_KINDS.flatMap((kind) => [1, 2, 5, 21].map((days) => terms({ kind, days, every: days === 2 ? 'twoWeeks' : 'month', amount: 1234.5 })))
  const values = { site: 'x.example', phone: '0800', seller: 'ТОВ «А», від імені якого діє директор [директор]', buyer: 'Б', vat_text: 'без ПДВ', contract_no: '07/2026', addendum_no: '1' }
  const sheet = (t: Terms, prolong: boolean) => ({ terms: t, prolong, sheet: buildSheet({ title: CONTRACT_TITLE, preamble: PREAMBLE, sections: contractSections(), values: { ...values, ...termValues(t, prolong) }, pay: t.pay, city: 'м. Київ', date: '01.12.2026', signers: ['А', 'Б'] }) })
  const strange: TextSection[] = [
    { id: 'x', title: 'Надання Послуг і [місце]', clauses: ['Робота й послугами, роботодавець, {site} {strange} {}', '[друге] та [третє]'] },
    { id: 'y', title: 'Чисто', clauses: ['Обробіток, робіт.'] },
  ]
  const add = (number: number, from: string, limit: number, state: Addendum['state'] = 'signed'): Addendum => ({ id: String(number), number, date: from, from, terms: terms({}, { limit, until: '2028-02-29' }), state, sent: null, signedAt: null, scan: null, frozen: null })
  const books = [
    { state: 'draft', terms: terms({}), prolong: true, end: null, addenda: [] },
    { state: 'signed', terms: terms({}, { until: '2024-02-29' }), prolong: true, end: null, addenda: [] },
    { state: 'signed', terms: terms({}, { until: '2026-12-31' }), prolong: false, end: null, addenda: [add(1, '2026-03-01', 1), add(3, '2026-11-01', 3, 'draft'), add(2, '2026-10-01', 2)] },
    { state: 'signed', terms: terms({}), prolong: false, end: { date: '2026-11-01', reason: 'agreed' as const }, addenda: [] },
  ].map((c) => c as Parameters<typeof termsOn>[0])
  const wrong = [terms({ days: 0 }), terms({ kind: 'sum', amount: 0 }), terms({ kind: 'parts', advance: 100 }), terms({}, { limit: 0 }), terms({ kind: 'sum', amount: 70_000 }), terms({}, { until: '' }), terms({}, { until: '2020-01-01' }), terms({ kind: 'prepay' }, { limit: 0 })]
  same('../order-service/tests/data/contracts.json', {
    payTexts: kinds.map((t) => ({ pay: t.pay, text: payText(t.pay) })),
    sheets: kinds.flatMap((t, i) => sheet(t, i % 2 === 0)),
    strange: { sections: strange, sheet: buildSheet({ title: 'Т {contract_no}', sections: strange, values }), places: places(strange).map((p) => p.text), words: serviceWords(strange, 'Послуга'), unknown: unknownVars(strange, VARS_OF.contract) },
    days: books.flatMap((contract) => ['2024-03-01', '2026-02-28', '2026-03-01', '2026-10-31', '2026-11-05', '2028-03-01'].map((day) => ({ contract, day, terms: termsOn(contract, day), state: stateOn(contract, day, 60) }))),
    errors: wrong.map((t) => ({ terms: t, error: termsError(t, '2026-12-01') })),
    numbers: [[['22/2026', '105/2026', '300/2025', 'x'], 2026], [[], 2027]].map(([used, year]) => ({ used, year, next: nextNumber(used as string[], year as number) })),
  })
})
