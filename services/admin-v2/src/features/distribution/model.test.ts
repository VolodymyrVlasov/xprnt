import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { calculate } from './calc'
import { chatText, dueIn, makeDraft, parseSum, rowOf, standing, waysOut } from './model'
import type { DistributionInput, FinanceSetup, Obligation } from './types'

const VECTORS = JSON.parse(readFileSync('../order-service/tests/data/distribution_vectors.json', 'utf8')) as Array<{ name: string; input: DistributionInput }>
const of = (name: string) => VECTORS.find((c) => c.name === name)!.input
const counted = (input: DistributionInput) => ({ input, result: calculate(input) })
const setupOf = (d: DistributionInput): FinanceSetup => ({
  partners: d.partners.map((p) => ({ ...p, accounts: d.accounts.filter((a) => a.partnerId === p.id).map(({ id, name, inTotal, isReserve }) => ({ id, name, inTotal, isReserve })) })),
  payees: [],
  step: 500,
  defaultPayerId: 'A',
  chatId: '',
})
const obligation = (x: Partial<Obligation> = {}): Obligation => ({
  id: 'o', title: 'Кредит', category: 'loan', payeeId: null, payerId: 'B', accountId: null, targetAccountId: null, amount: 4000, period: 'week', start: '2027-01-04',
  goal: { kind: 'debt', sum: 50000, done: 10000, count: 12, made: 2 }, canSkip: false, canReduce: false, active: true, note: '', last: null, ...x,
})

it('sums as people type them', () => expect(['', '1 840,5', '12,', 'x', '1,234', '0'].map(parseSum)).toEqual([null, 1840.5, 12, undefined, undefined, 0]))

describe('the day of an obligation', () => {
  const last = (due: string) => ({ date: due, due, amount: 4000, loan: null, remaining: null })
  it('a week is the day of the distribution and six days more', () => {
    const o = obligation({ period: 'month', start: '2026-12-31' })
    expect([dueIn(o, '2026-12-24'), dueIn(o, '2026-12-25')]).toEqual([null, '2026-12-31'])
    // the end of a shorter month
    expect(dueIn({ ...o, last: last('2026-12-31') }, '2027-01-25')).toBe('2027-01-31')
    expect(dueIn({ ...o, last: last('2027-01-31') }, '2027-02-22')).toBe('2027-02-28')
    expect(dueIn({ ...o, last: last('2027-01-31') }, '2027-02-01')).toBeNull()
  })
  it('missed weeks make one payment, a paid one is not repeated', () => {
    expect(dueIn(obligation(), '2027-01-30')).toBe('2027-02-01')
    expect(dueIn(obligation({ last: last('2027-02-01') }), '2027-01-30')).toBeNull()
  })
  it('once: waits until it is paid', () => {
    const o = obligation({ period: 'once', goal: { kind: 'none', sum: null, done: 0, count: null, made: 0 } })
    expect(dueIn(o, '2027-03-01')).toBe('2027-01-04')
    expect(standing({ ...o, last: { ...last('2027-01-04'), amount: 0 } })).toEqual({ loan: null })
    expect(standing({ ...o, last: last('2027-01-04') })).toBeNull()
  })
})

describe('a new distribution', () => {
  const prev = counted(of('Кейс 1'))
  const make = (obligations: Obligation[] = [], p = prev) => makeDraft({ setup: setupOf(p.input), prev: p, obligations, date: '2027-01-09' })

  it('goes on from the last one: empty balances, the next number of a loan, the last payment is not repeated', () => {
    const { input, notes } = make()
    expect(input.accounts.every((a) => a.balance === null)).toBe(true)
    expect(input.payments).toHaveLength(prev.input.payments.length - 1)
    expect(input.payments.find((p) => p.title === 'Кредит Б1')!.loan!.n).toBe(6)
    expect(notes).toEqual(['Кредит Б1: платіж 6 з 24', 'Кредит Б2: закрито, не перенесено'])
  })
  it('the debt gets smaller by what was paid together with the rest', () => {
    const { input } = make([], counted(of('Кейс 3')))
    expect(input.payments.at(-1)!.loan).toMatchObject({ n: 4, remaining: 35895 })
    expect(input.remainder).toEqual({ kind: 'loan', paymentId: input.payments.at(-1)!.id, label: '' })
  })
  it('a skipped payment of a loan keeps its number', () => {
    const d = structuredClone(of('Кейс 1'))
    d.payments.find((p) => p.title === 'Кредит Б1')!.amount = 0
    expect(make([], counted(d)).input.payments.find((p) => p.title === 'Кредит Б1')!.loan!.n).toBe(5)
  })
  it('obligations come on their day and with what is left', () => {
    const first = make([obligation(), obligation({ id: 'off', active: false }), obligation({ id: 'later', period: 'month', start: '2027-02-10' })]).input.payments.filter((p) => p.obligationId)
    expect(first).toMatchObject([{ obligationId: 'o', due: '2027-01-11', amount: 4000, loan: { n: 3, total: 12, principal: 50000, remaining: 40000 } }])
    const o = obligation({ last: { date: '2027-01-09', due: '2027-01-11', amount: 4000, loan: { n: 11, total: 12, principal: 50000, remaining: 6500 }, remaining: 2500 } })
    expect(standing(o)).toEqual({ loan: { n: 12, total: 12, principal: 50000, remaining: 2500 } })
    expect(rowOf(o, standing(o)!.loan, '2027-01-18').amount).toBe(2500)
    expect(standing({ ...o, last: { ...o.last!, loan: { ...o.last!.loan!, n: 12 } } })).toBeNull()
  })
  it('a removed account is forgotten', () => {
    const setup = setupOf(prev.input)
    setup.partners[1].accounts = setup.partners[1].accounts.slice(1)
    expect(makeDraft({ setup, prev, obligations: [], date: '2027-01-09' }).input.payments.every((p) => p.accountId !== 'B1')).toBe(true)
  })
})

it('not enough money: the reserve, a payment that may be skipped or made smaller', () => {
  const d = structuredClone(of('Кейс 4'))
  d.payments[0].obligationId = 'skip'
  d.payments[1].obligationId = 'less'
  const ways = waysOut(d, calculate(d), [obligation({ id: 'skip', canSkip: true }), obligation({ id: 'less', canReduce: true })])
  expect(ways.map((w) => w.text.replace(/\u00a0/g, ' '))).toEqual(['Взяти з резерву «Резерв» 5 800 ₴', 'Пропустити «Працівник 1» 13 000 ₴', 'Зменшити «Працівник 2» на 5 700 ₴'])
  expect(ways.map((w) => calculate(w.apply(d)).errors)).toEqual([[], [], []])
  expect(waysOut(of('Кейс 1'), calculate(of('Кейс 1')), [])).toEqual([])
})

it('the text for the chat', () => {
  const d = of('Кейс 1')
  expect(chatText(d, calculate(d))).toMatchInlineSnapshot(`
    "02-01
    Партнер А
    👉🏻 0 Моно
    👉🏻 25000 Приват
    👉🏻 15500 Резерв (резерв)
    Партнер Б
    👉🏻 2000 Моно
    👉🏻 67000 Приват

    💵 94000 ЗАГАЛОМ
    ——————————————————
    15500 Партнер А ЗП (Приват)
    10000 Партнер Б ЗП (Приват)
    8500 Працівник 1 ЗП (Приват 8300 + Партнер Б Приват → Партнер А 200)
    8500 Працівник 2 ЗП (Партнер Б Приват → Партнер А)
    7500 Працівник 3 ЗП (Партнер Б Приват → Партнер А)
    7500 Працівник 4 ЗП (Партнер Б Приват → Партнер А)

    ✅  57500 ЗАГАЛОМ
    ——————————————————
    1200 Податок (Приват)
    12000 Оренда (Партнер Б Приват → Партнер А)
    3500 Тонер (Партнер Б Приват → Партнер А → Резерв)
    4500 Кредит (Партнер Б Приват → Партнер А)
    5000 Податок Б (Приват)
    4000 Кредит Б1 (5/24) (Моно)
    5625 Кредит Б2 (12/12, останній) (Приват)

    ✅  35825 ЗАГАЛОМ
    ——————————————————
    💰 Залишок: 675 (Партнер Б Приват)
    🔁 ПЕРЕКАЗ ПАРТНЕР А: 43700
    👉🏻 Партнер Б Приват → Партнер А: 43700
    🔁 Партнер Б Приват → Партнер Б Моно: 2000"
  `)
  const x = of('Кейс 3')
  expect(chatText(x, calculate(x))).toContain('14105 Кредит Б з тілом (80000, залишок 35895) (Приват)')
  expect(chatText(of('Кейс 4'), calculate(of('Кейс 4')))).toContain('⚠ Не вистачає: 5700')
})
