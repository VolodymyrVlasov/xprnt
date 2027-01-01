/** «Розподіл коштів» of the prototype: made-up partners and sums. */
import { addDays } from 'date-fns'

import { calculate } from '@/features/distribution/calc'
import { makeDraft, ymd } from '@/features/distribution/model'
import type { Distribution, FinanceSetup, Obligation, ObligationInput } from '@/features/distribution/types'
import { now } from '@/lib/clock'

const KEY = 'xprnt-mock-fund'
interface Fund {
  setup: FinanceSetup
  obligations: Array<ObligationInput & { id: string }>
  /** the newest first */
  rows: Distribution[]
}

const usual = { inTotal: true, isReserve: false }
const SETUP: FinanceSetup = {
  partners: [
    { id: 'a', name: 'Партнер А', share: 60, accounts: [{ id: 'a1', name: 'Моно', ...usual }, { id: 'a2', name: 'Приват', ...usual }, { id: 'ar', name: 'Резерв на оренду', inTotal: false, isReserve: true }] },
    { id: 'b', name: 'Партнер Б', share: 40, accounts: [{ id: 'b1', name: 'Моно', ...usual }, { id: 'b2', name: 'Приват', ...usual }] },
  ],
  payees: [
    ...[1, 2, 3, 4].map((n) => ({ id: `w${n}`, name: `Працівник ${n}`, type: 'employee' as const, payerId: 'a' })),
    { id: 'tax', name: 'Податкова', type: 'tax', payerId: null },
    { id: 'land', name: 'Орендодавець', type: 'counterparty', payerId: 'a' },
    { id: 'bank', name: 'Банк', type: 'bank', payerId: 'b' },
  ],
  step: 500,
  defaultPayerId: 'a',
  chatId: '-1',
}

function seed(): Fund {
  const today = now()
  const start = ymd(addDays(today, -21))
  const none = { kind: 'none' as const, sum: null, done: 0, count: null, made: 0 }
  const make = (id: string, title: string, amount: number, x: Partial<ObligationInput>): Fund['obligations'][number] => ({ id, title, amount, category: 'other', payeeId: null, payerId: 'a', accountId: null, targetAccountId: null, period: 'week', start, goal: none, canSkip: false, canReduce: false, active: true, note: '', ...x })
  const obligations = [
    ...[8500, 8500, 7500, 7500].map((sum, i) => make(`o-w${i + 1}`, `Працівник ${i + 1}`, sum, { category: 'salary', payeeId: `w${i + 1}` })),
    make('o-tax', 'Єдиний податок', 1200, { category: 'tax', payeeId: 'tax', accountId: 'a2' }),
    make('o-rent', 'Оренда', 12000, { category: 'rent', payeeId: 'land' }),
    make('o-toner', 'Відкласти на тонер', 3500, { category: 'reserve_topup', targetAccountId: 'ar', canSkip: true, goal: { kind: 'save', sum: 60000, done: 10000, count: null, made: 0 } }),
    make('o-loan1', 'Кредит на обладнання', 4000, { category: 'loan', payeeId: 'bank', payerId: 'b', accountId: 'b1', goal: { kind: 'debt', sum: null, done: 0, count: 24, made: 4 } }),
    make('o-loan2', 'Кредит на ремонт', 5625, { category: 'loan', payeeId: 'bank', payerId: 'b', canReduce: true, goal: { kind: 'debt', sum: 80000, done: 30000, count: null, made: 0 } }),
  ]
  const fund: Fund = { setup: SETUP, obligations, rows: [] }
  const balances: Record<string, number>[] = [{ a1: 3000, a2: 8000, ar: 8500, b1: 5000, b2: 82000 }, { a1: 0, a2: 25000, ar: 12000, b1: 2000, b2: 67000 }]
  balances.forEach((of, i) => {
    const at = addDays(today, -14 + 7 * i)
    const { input } = makeDraft({ setup: SETUP, prev: fund.rows[0] ?? null, obligations: withLast(fund), date: ymd(at) })
    input.accounts = input.accounts.map((a) => ({ ...a, balance: of[a.id] }))
    fund.rows.unshift({ id: `0000000${i + 1}-0000-4000-8000-000000000000`, version: 1, input, result: calculate(input), author: 'Адміністратор', updatedAt: at.toISOString(), sentAt: i ? at.toISOString() : null })
  })
  return fund
}

/** obligations with their row in the newest distribution that has one */
export function withLast(f: Pick<Fund, 'obligations' | 'rows'>): Obligation[] {
  return f.obligations.map((o) => {
    for (const d of f.rows) {
      const i = d.input.payments.findIndex((p) => p.obligationId === o.id)
      if (i < 0) continue
      const p = d.input.payments[i]
      const r = d.result.payments[i]
      return { ...o, last: { date: d.input.date, due: p.due ?? d.input.date, amount: r.amount, loan: p.loan, remaining: r.remaining } }
    }
    return { ...o, last: null }
  })
}

function load(): Fund {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Fund | null
    if (was) return was
  } catch {
    // corrupted storage: start again
  }
  return seed()
}
let fund: Fund | null = null
export const fundStore = {
  get: () => (fund ??= load()),
  set(p: Partial<Fund>) {
    fund = { ...fundStore.get(), ...p }
    fund.rows.sort((a, b) => b.input.date.localeCompare(a.input.date))
    localStorage.setItem(KEY, JSON.stringify(fund))
  },
  reset() {
    fund = null
    localStorage.removeItem(KEY)
  },
}
