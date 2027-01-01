/** «Розподіл коштів»: labels, days of obligations, a new distribution from the last one, ways out of a deficit, the text for the chat. */
import { addDays, addMonths, addWeeks, format, parse } from 'date-fns'

import { formatInt, formatMoney } from '@/lib/format'

import type { Category, DistributionInput, FinanceSetup, Loan, Obligation, ObligationInput, PartnerAccount, Payment, PayeeType, Period, Result, SnapshotAccount, Source } from './types'

export const CATEGORY_LABEL: Record<Category, string> = { salary: 'Зарплата', tax: 'Податок', rent: 'Оренда', loan: 'Кредит', purchase: 'Закупка', reserve_topup: 'Поповнення резерву', other: 'Інше' }
export const PAYEE_LABEL: Record<PayeeType, string> = { employee: 'Працівник', counterparty: 'Контрагент', tax: 'Податкова', bank: 'Банк' }
export const PERIOD_LABEL: Record<Period, string> = { once: 'Один раз', week: 'Щотижня', two_weeks: 'Раз на 2 тижні', month: 'Щомісяця', quarter: 'Щокварталу' }
export const options = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }))

const REF = new Date(2000, 0, 1)
const day = (s: string) => parse(s, 'yyyy-MM-dd', REF)
export const ymd = (d: Date) => format(d, 'yyyy-MM-dd')
/** «1 840 ₴», kopiykas only when there are any */
export const sumText = (n: number) => formatMoney(n, Number.isInteger(n) ? 0 : 2)
const kop = (x: number) => Math.round(x * 100)

/** «1 840,5» → 1840.5; '' → null; undefined — not a sum, the field keeps what it had */
export function parseSum(text: string): number | null | undefined {
  const t = text.replace(/[\s\u00a0₴]/g, '').replace(',', '.')
  if (!t) return null
  return /^\d{1,8}(\.\d{0,2})?$/.test(t) ? Number(t) : undefined
}
export const sumInput = (n: number | null) => (n === null ? '' : Number.isInteger(n) ? formatInt(n) : formatMoney(n).replace(/\s₴$/u, ''))

// ---------------------------------------------------------------- accounts

export type AccountKind = 'usual' | 'reserve' | 'aside'
export const ACCOUNT_LABEL: Record<AccountKind, string> = { usual: 'Звичайний', reserve: 'Резерв', aside: 'Не рахувати' }
export const kindOf = (a: Pick<PartnerAccount, 'inTotal' | 'isReserve'>): AccountKind => (a.isReserve ? 'reserve' : a.inTotal ? 'usual' : 'aside')
export const ofKind = (k: AccountKind) => ({ inTotal: k === 'usual', isReserve: k === 'reserve' })

/** partners may have accounts with the same name */
export function accountNames(d: Pick<DistributionInput, 'accounts' | 'partners'>): (id: string) => string {
  const partner = partnerNames(d)
  return (id) => {
    const a = d.accounts.find((x) => x.id === id)
    if (!a) return '—'
    return d.accounts.some((x) => x.id !== id && x.name === a.name) ? `${partner(a.partnerId)} ${a.name}` : a.name
  }
}
export const partnerNames = (d: { partners: Array<{ id: string; name: string }> }) => (id: string | null) => d.partners.find((p) => p.id === id)?.name ?? '—'

// ---------------------------------------------------------------- loans and obligations

/** the loan in the next distribution; null — it is over */
export function nextLoan(loan: Loan, amount: number, remaining: number | null): Loan | null {
  if (!amount) return loan
  if (loan.total !== null && loan.n >= loan.total) return null
  if (remaining !== null && remaining <= 0) return null
  return { ...loan, n: loan.n + 1, remaining }
}

/** what the obligation has to pay next: null — nothing is left; `loan` is null when there is nothing to count */
export function standing(o: Obligation): { loan: Loan | null } | null {
  const { kind, sum, done, count, made } = o.goal
  if (o.last && o.period === 'once' && o.last.amount) return null
  if (kind === 'none') return { loan: null }
  const start: Loan = { n: made + 1, total: count, principal: sum, remaining: sum === null ? null : (kop(sum) - kop(done)) / 100 }
  if (!o.last) return (count !== null && made >= count) || (start.remaining !== null && start.remaining <= 0) ? null : { loan: start }
  // the goal was added after that payment
  if (!o.last.loan) return { loan: start }
  const loan = nextLoan(o.last.loan, o.last.amount, o.last.remaining)
  return loan && { loan }
}

const STEP: Record<Exclude<Period, 'once'>, (d: Date, n: number) => Date> = { week: addWeeks, two_weeks: (d, n) => addWeeks(d, 2 * n), month: addMonths, quarter: (d, n) => addMonths(d, 3 * n) }

/** the first day of payment after `after` (yyyy-MM-dd); without it — the very first one; null — there are no more */
export function dueAfter(o: Pick<ObligationInput, 'period' | 'start'>, after: string | null): string | null {
  if (after === null || o.start > after) return o.start
  if (o.period === 'once') return null
  for (let n = 1; ; n++) {
    const d = ymd(STEP[o.period](day(o.start), n))
    if (d > after) return d
  }
}
/** a distribution pays for its day and the six days after it; of several missed days only the last one is taken */
export function dueIn(o: Obligation, date: string): string | null {
  const end = ymd(addDays(day(date), 6))
  // once and not paid: it waits
  if (o.period === 'once') return o.start <= end ? o.start : null
  let due = dueAfter(o, o.last?.due ?? null)
  if (!due || due > end) return null
  for (let next = dueAfter(o, due); next && next <= end; next = dueAfter(o, due)) due = next
  return due
}

const id = () => crypto.randomUUID()

/** the row of an obligation; `due` — its day */
export function rowOf(o: Obligation, loan: Loan | null, due: string): Payment {
  const amount = loan && loan.remaining !== null ? Math.min(o.amount, loan.remaining) : o.amount
  const { title, category, payeeId, payerId, accountId, targetAccountId, note } = o
  return { id: id(), title, amount, category, payeeId, payerId, accountId, targetAccountId, paid: false, loan, note, obligationId: o.id, due }
}
export const loanText = (l: Loan) => (l.total !== null ? `${l.n} з ${l.total}` : `№ ${l.n}`)

/**
 * A new distribution: the payments of the last one (or of `prev` that is copied) go on, balances are empty. Rows of
 * obligations come from the obligations themselves, when their day has come.
 */
export function makeDraft({ setup, prev, obligations, date }: { setup: FinanceSetup; prev: { input: DistributionInput; result: Result } | null; obligations: Obligation[]; date: string }): { input: DistributionInput; notes: string[] } {
  const notes: string[] = []
  const accounts: SnapshotAccount[] = setup.partners.flatMap((p) => p.accounts.map((a) => ({ ...a, partnerId: p.id, balance: null })))
  const partner = (x: string | null) => (setup.partners.some((p) => p.id === x) ? x : null)
  const account = (x: string | null) => (accounts.some((a) => a.id === x) ? x : null)
  /** who and where may have been removed since */
  const alive = (p: Payment): Payment => {
    const payerId = partner(p.payerId)
    const from = accounts.find((a) => a.id === p.accountId)
    return { ...p, payerId, accountId: from && from.inTotal && from.partnerId === (payerId ?? setup.defaultPayerId ?? setup.partners[0]?.id) ? from.id : null, targetAccountId: account(p.targetAccountId), payeeId: setup.payees.some((x) => x.id === p.payeeId) ? p.payeeId : null }
  }
  const counted = (p: Payment, was: Loan | null) => {
    if (p.loan && p.loan.n !== was?.n) notes.push(`${p.title}: платіж ${loanText(p.loan)}${p.loan.total === p.loan.n ? ', останній' : ''}`)
    return p
  }
  const fromObligation = (o: Obligation | undefined): Payment[] => {
    const now = o?.active ? standing(o) : null
    const due = o && now && dueIn(o, date)
    return due ? [counted(alive(rowOf(o, now.loan, due)), o.last?.loan ?? now.loan)] : []
  }

  const copies = new Map<string, string>()
  const rows = (prev?.input.payments ?? []).flatMap((p, i): Payment[] => {
    if (p.obligationId) {
      const made = fromObligation(obligations.find((o) => o.id === p.obligationId))
      if (made[0]) copies.set(p.id, made[0].id)
      return made
    }
    const r = prev!.result.payments[i]
    const loan = p.loan && nextLoan(p.loan, r.amount, r.remaining)
    if (p.loan && !loan) {
      notes.push(`${p.title}: закрито, не перенесено`)
      return []
    }
    const copy = { ...p, id: id(), paid: false, loan, amount: loan?.remaining != null ? Math.min(p.amount, loan.remaining) : p.amount }
    copies.set(p.id, copy.id)
    return [counted(alive(copy), p.loan)]
  })
  const had = new Set(prev?.input.payments.map((p) => p.obligationId))
  rows.push(...obligations.filter((o) => !had.has(o.id)).flatMap(fromObligation))

  const rest = prev?.input.remainder ?? { kind: 'keep' as const, paymentId: null, label: '' }
  const loanId = copies.get(rest.paymentId ?? '') ?? null
  return {
    input: {
      date,
      partners: setup.partners.map(({ id, name, share }) => ({ id, name, share })),
      accounts,
      payments: rows,
      payouts: setup.partners.map((p) => prev?.input.payouts.find((x) => x.partnerId === p.id) ?? { partnerId: p.id, mode: 'auto', amount: 0 }),
      step: setup.step,
      defaultPayerId: setup.defaultPayerId,
      remainder: rest.kind === 'loan' ? (loanId ? { ...rest, paymentId: loanId } : { kind: 'keep', paymentId: null, label: '' }) : rest,
    },
    notes,
  }
}

// ---------------------------------------------------------------- not enough money

export interface WayOut {
  id: string
  text: string
  apply: (d: DistributionInput) => DistributionInput
}
/** reserves, and payments that may be skipped or made smaller */
export function waysOut(d: DistributionInput, r: Result, obligations: Obligation[]): WayOut[] {
  if (!r.deficit) return []
  const name = accountNames(d)
  const out: WayOut[] = d.accounts
    .filter((a) => a.isReserve && !a.inTotal && a.balance)
    .map((a) => ({ id: `reserve:${a.id}`, text: `Взяти з резерву «${name(a.id)}» ${sumText(a.balance!)}`, apply: (x) => ({ ...x, accounts: x.accounts.map((y) => (y.id === a.id ? { ...y, inTotal: true } : y)) }) }))
  const set = (id: string, amount: number) => (x: DistributionInput) => ({ ...x, payments: x.payments.map((p) => (p.id === id ? { ...p, amount } : p)) })
  for (const p of d.payments) {
    const o = obligations.find((x) => x.id === p.obligationId)
    if (!o || !p.amount || p.paid) continue
    if (o.canSkip) out.push({ id: `skip:${p.id}`, text: `Пропустити «${p.title}» ${sumText(p.amount)}`, apply: set(p.id, 0) })
    else if (o.canReduce) {
      const less = Math.min(p.amount, r.deficit)
      out.push({ id: `less:${p.id}`, text: `Зменшити «${p.title}» на ${sumText(less)}`, apply: set(p.id, (kop(p.amount) - kop(less)) / 100) })
    }
  }
  return out
}

// ---------------------------------------------------------------- text

const plain = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ','))

/** «Моно 8300 + Приват 3700», «Партнер Б Моно → Партнер А» */
export function sourcesText(d: DistributionInput, sources: Source[], number: (n: number) => string = plain): string {
  const account = (x: string) => d.accounts.find((a) => a.id === x)
  const partner = partnerNames(d)
  const one = (s: Source) => {
    const a = account(s.accountId)
    return s.toPartnerId ? `${partner(a?.partnerId ?? null)} ${a?.name} → ${partner(s.toPartnerId)}` : (a?.name ?? '—')
  }
  return sources.length === 1 ? one(sources[0]) : sources.map((s) => `${one(s)} ${number(s.amount)}`).join(' + ')
}

const LINE = '——————————————————'
export const isSalary = (p: Pick<Payment, 'category'>) => p.category === 'salary'

/** the message of the specification, section 4 */
export function chatText(d: DistributionInput, r: Result): string {
  const partner = partnerNames(d)
  const account = accountNames(d)
  const out = [format(day(d.date), 'dd-MM')]
  for (const p of d.partners) {
    out.push(p.name)
    for (const a of d.accounts.filter((x) => x.partnerId === p.id)) out.push(`👉🏻 ${plain(a.balance ?? 0)} ${a.name}${a.isReserve && !a.inTotal ? ' (резерв)' : a.inTotal ? '' : ' (не в сумі)'}`)
  }
  out.push('', `💵 ${plain(r.total)} ЗАГАЛОМ`, LINE)

  const row = (p: Payment) => {
    const x = r.payments[d.payments.indexOf(p)]
    const l = p.loan
    const marks: string[] = []
    if (l && l.total !== null) marks.push(`${l.n}/${l.total}${x.last ? ', останній' : ''}`)
    if (l && l.principal !== null) marks.push(`${plain(l.principal)}, залишок ${plain(x.remaining ?? 0)}`)
    const target = p.category === 'reserve_topup' && p.targetAccountId ? ` → ${account(p.targetAccountId)}` : ''
    if (x.sources.length) marks.push(`${p.paid ? 'оплачено, ' : ''}${sourcesText(d, x.sources)}${target}`)
    return `${plain(x.amount)} ${p.title}${isSalary(p) ? ' ЗП' : ''}${marks.map((m) => ` (${m})`).join('')}`
  }
  const total = (xs: number[]) => plain(xs.reduce((a, b) => a + kop(b), 0) / 100)
  const group = (salary: boolean) => d.payments.filter((p) => isSalary(p) === salary)
  const amounts = (salary: boolean) => group(salary).map((p) => r.payments[d.payments.indexOf(p)].amount)
  for (const p of r.payouts) out.push(`${plain(p.amount)} ${partner(p.partnerId)} ЗП${p.sources.length ? ` (${sourcesText(d, p.sources)})` : ''}`)
  out.push(...group(true).map(row), '', `✅  ${total([...r.payouts.map((p) => p.amount), ...amounts(true)])} ЗАГАЛОМ`, LINE)
  out.push(...group(false).map(row), '', `✅  ${total(amounts(false))} ЗАГАЛОМ`, LINE)

  if (r.deficit) out.push(`⚠ Не вистачає: ${plain(r.deficit)}`)
  const where = [...(r.rest ? r.left.map((x) => account(x.accountId)) : []), ...(r.rest && d.remainder.kind === 'reserve' && d.remainder.label ? [`відкладено на ${d.remainder.label}`] : [])]
  out.push(`💰 Залишок: ${plain(r.rest)}${where.length ? ` (${where.join(', ')})` : ''}`)
  for (const to of new Set(r.transfers.map((t) => t.to))) {
    const mine = r.transfers.filter((t) => t.to === to)
    out.push(`🔁 ПЕРЕКАЗ ${partner(to).toUpperCase()}: ${total(mine.map((t) => t.amount))}`)
    for (const t of mine) for (const l of t.lines) out.push(`👉🏻 ${partner(t.from)} ${d.accounts.find((a) => a.id === l.accountId)?.name} → ${partner(to)}${l.toAccountId ? ` ${d.accounts.find((a) => a.id === l.toAccountId)?.name}` : ''}: ${plain(l.amount)}`)
  }
  for (const t of r.internal) out.push(`🔁 ${account(t.from)} → ${account(t.to)}: ${plain(t.amount)}`)
  return out.join('\n')
}
