/**
 * Who pays what, what is left for the partners and who sends how much to whom. Counts while the person types; the server
 * counts again when it saves (order-service, services/distribution.py). Both are checked by distribution_vectors.json.
 * Inside everything is in whole kopiykas, so the sums always meet.
 */
import type { DistributionInput, Loan, Result, Source, Transfer } from './types'

const NBSP = '\u00a0'
const kop = (x: number | null | undefined) => Math.round((x ?? 0) * 100)
const uah = (k: number) => k / 100
const text = (k: number) => `${String(Math.floor(k / 100)).replace(/\B(?=(\d{3})+$)/g, NBSP)}${k % 100 ? `,${String(k % 100).padStart(2, '0')}` : ''}${NBSP}₴`
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** automatic ones are rounded down; next to fixed ones they get no more than those leave */
function payoutsOf(d: DistributionInput, free: number): number[] {
  const step = kop(d.step)
  const share = new Map(d.partners.map((p) => [p.id, Math.round(p.share * 100)]))
  const fixed = sum(d.payouts.map((p) => (p.mode === 'fixed' ? kop(p.amount) : 0)))
  const autos = sum(d.payouts.map((p) => (p.mode === 'auto' ? (share.get(p.partnerId) ?? 0) : 0)))
  return d.payouts.map((p) => {
    if (p.mode === 'fixed') return kop(p.amount)
    const s = share.get(p.partnerId) ?? 0
    const byShare = Math.floor((free * s) / 10000)
    const byRest = autos ? Math.floor((Math.max(free - fixed, 0) * s) / autos) : 0
    return Math.floor(Math.max(Math.min(byShare, byRest), 0) / step) * step
  })
}

interface Row {
  key: string
  id: string
  amount: number
  payer: string | null
  account: string | null
  paid: boolean
  sources: Source[]
}

export function calculate(d: DistributionInput): Result {
  const errors: string[] = []
  const warnings: string[] = []
  const name = new Map(d.partners.map((p) => [p.id, p.name]))
  const accounts = new Map(d.accounts.map((a) => [a.id, a]))
  const own = d.accounts.filter((a) => a.inTotal)

  if (!d.partners.length) errors.push('Додайте партнерів')
  else if (sum(d.partners.map((p) => Math.round(p.share * 100))) !== 10000) errors.push('Частки партнерів мають давати 100 %')
  const empty = own.filter((a) => a.balance === null).map((a) => a.name)
  if (empty.length) warnings.push(`Не вказано баланс: ${empty.join(', ')}. Пораховано як 0`)

  // ---- what has to be paid
  const fallback = d.defaultPayerId && name.has(d.defaultPayerId) ? d.defaultPayerId : (d.partners[0]?.id ?? null)
  const unnamed: string[] = []
  const rows = d.payments.map((p): Row & { title: string; target: string | null; loan: Loan | null } => {
    let payer = p.payerId && name.has(p.payerId) ? p.payerId : null
    if (payer === null) {
      payer = fallback
      if (kop(p.amount)) unnamed.push(p.title)
    }
    let account = p.accountId ? accounts.get(p.accountId) : undefined
    if (account && !(account.inTotal && account.partnerId === payer)) {
      errors.push(`«${p.title}»: рахунок «${account.name}» не підходить платнику`)
      account = undefined
    }
    if (p.paid && kop(p.amount) && !account) errors.push(`«${p.title}»: вкажіть, з якого рахунку оплачено`)
    const topUp = p.category === 'reserve_topup'
    if (topUp && kop(p.amount) && !(p.targetAccountId && accounts.has(p.targetAccountId))) warnings.push(`«${p.title}»: не вказано резервний рахунок`)
    return { key: p.id, id: p.id, title: p.title, amount: kop(p.amount), payer, account: account?.id ?? null, paid: p.paid, target: topUp ? p.targetAccountId : null, loan: p.loan, sources: [] }
  })
  if (unnamed.length) warnings.push(`Не вказано платника: ${unnamed.map((t) => `«${t}»`).join(', ')}. Платить ${(fallback && name.get(fallback)) ?? '—'}`)

  const total = sum(own.map((a) => kop(a.balance)))
  const fixed = sum(rows.map((r) => r.amount))
  const free = total - fixed
  const pays = free >= 0 ? payoutsOf(d, free) : d.payouts.map(() => 0)
  let rest = free - sum(pays)
  const deficit = Math.max(-rest, 0)
  rest = Math.max(rest, 0)
  if (!deficit && !sum(pays) && d.payouts.some((p) => p.mode === 'auto')) warnings.push('Вільних коштів менше за крок заокруглення: виплати партнерам 0')

  // ---- the rest may go to a loan, not more than is left to pay
  if (rest && d.remainder.kind === 'loan') {
    const row = rows.find((r) => r.id === d.remainder.paymentId && !r.paid)
    if (row) {
      const debt = row.loan?.remaining ?? null
      const extra = debt === null ? rest : Math.min(rest, Math.max(kop(debt) - row.amount, 0))
      row.amount += extra
      rest -= extra
    } else warnings.push('Не вибрано кредит, на який піде залишок')
  }
  for (const r of rows) {
    const debt = r.loan?.remaining ?? null
    if (debt !== null && r.amount > kop(debt)) warnings.push(`«${r.title}»: платіж більший за борг ${text(kop(debt))}`)
  }

  // ---- what has already gone
  const have: Record<string, number> = Object.fromEntries(own.map((a) => [a.id, kop(a.balance)]))
  for (const r of rows) {
    if (!r.paid || !r.account) continue
    have[r.account] -= r.amount
    if (r.amount) r.sources.push({ accountId: r.account, amount: r.amount, toPartnerId: null })
  }
  const minus = own.filter((a) => have[a.id] < 0).map((a) => a.id)
  for (const id of minus) errors.push(`«${accounts.get(id)!.name}»: оплачено на ${text(-have[id])} більше, ніж було на рахунку`)

  // ---- between the partners: as few transfers as possible, from bigger sums to smaller ones
  const outs = d.payouts.map((p, i): Row => ({ key: `out:${p.partnerId}`, id: p.partnerId, amount: pays[i], payer: p.partnerId, account: null, paid: false, sources: [] }))
  const due: Row[] = [...outs, ...rows].filter((r) => r.amount && !r.paid)
  const of: Record<string, string[]> = Object.fromEntries(d.partners.map((p) => [p.id, own.filter((a) => a.partnerId === p.id).map((a) => a.id)]))
  const delta = d.partners.map((p) => ({ id: p.id, n: sum(of[p.id].map((a) => have[a])) - sum(due.filter((r) => r.payer === p.id).map((r) => r.amount)) }))
  const gives = delta.filter((x) => x.n > 0).sort((a, b) => b.n - a.n)
  const takes = delta.filter((x) => x.n < 0).map((x) => ({ id: x.id, n: -x.n })).sort((a, b) => b.n - a.n)
  const transfers: Transfer[] = []
  while (gives.length && takes.length) {
    const n = Math.min(gives[0].n, takes[0].n)
    transfers.push({ from: gives[0].id, to: takes[0].id, amount: n, lines: [] })
    for (const side of [gives, takes]) {
      side[0].n -= n
      if (!side[0].n) side.shift()
    }
  }

  // ---- every partner spends their own accounts first
  const left: Record<string, number> = Object.fromEntries(own.map((a) => [a.id, Math.max(have[a.id], 0)]))
  const lack: Record<string, number> = Object.fromEntries(due.map((r) => [r.key, r.amount]))
  const internal: Result['internal'] = []
  const take = (r: Row, accountId: string) => {
    const n = Math.min(left[accountId], lack[r.key])
    if (!n) return
    left[accountId] -= n
    lack[r.key] -= n
    r.sources.push({ accountId, amount: n, toPartnerId: null })
  }
  for (const { id: partnerId } of d.partners) {
    const ids = of[partnerId]
    const mine = due.filter((r) => r.payer === partnerId)
    const need = Object.fromEntries(ids.map((a) => [a, sum(mine.filter((r) => r.account === a).map((r) => r.amount))]))
    for (const a of ids) {
      const spare = ids.filter((x) => x !== a).map((b) => ({ b, n: left[b] - need[b] })).sort((x, y) => y.n - x.n)
      for (const { b } of spare) {
        const n = Math.min(need[a] - left[a], left[b] - need[b])
        if (n <= 0) continue
        left[b] -= n
        left[a] += n
        internal.push({ partnerId, from: b, to: a, amount: n })
      }
    }
    for (const r of mine) if (r.account) take(r, r.account)
    for (const r of mine) if (!r.account) for (const a of ids) take(r, a)
  }

  // ---- and what is missing comes from the other partner
  for (const t of transfers) {
    const mine = due.filter((r) => r.payer === t.to)
    let budget = t.amount
    for (const r of [...mine.filter((x) => x.account), ...mine.filter((x) => !x.account)])
      for (const a of of[t.from]) {
        const n = Math.min(left[a], lack[r.key], budget)
        if (!n) continue
        left[a] -= n
        lack[r.key] -= n
        budget -= n
        r.sources.push({ accountId: a, amount: n, toPartnerId: t.to })
        const line = t.lines.find((x) => x.accountId === a && x.toAccountId === r.account)
        if (line) line.amount += n
        else t.lines.push({ accountId: a, toAccountId: r.account, amount: n })
      }
  }

  // ---- the check: nothing is lost, nothing is below zero
  if (deficit) errors.push(`Не вистачає: ${text(deficit)}`)
  const spent = sum([...outs, ...rows].map((r) => r.amount))
  const rests = Object.values(left)
  if (!errors.length && (spent + rest !== total || Object.values(lack).some(Boolean) || sum(rests) !== rest || rests.some((x) => x < 0))) errors.push('Суми не сходяться: розрахунок не можна зберегти')
  const after: Record<string, number> = Object.fromEntries(d.accounts.map((a) => [a.id, a.inTotal ? Math.min(have[a.id], 0) + left[a.id] : kop(a.balance)]))
  const remains = own.filter((a) => after[a.id] > 0).map((a) => ({ accountId: a.id, amount: uah(after[a.id]) }))
  for (const r of rows) if (r.target && r.target in after) after[r.target] += r.amount
  const reserve = sum(d.accounts.filter((a) => a.isReserve && !a.inTotal).map((a) => kop(a.balance)))

  const inUah = <T extends { amount: number }>(xs: T[]) => xs.map((x) => ({ ...x, amount: uah(x.amount) }))
  return {
    total: uah(total),
    fixed: uah(fixed),
    free: uah(free),
    rest: uah(rest),
    deficit: uah(deficit),
    payouts: outs.map((r) => ({ partnerId: r.id, amount: uah(r.amount), sources: inUah(r.sources), missing: uah(lack[r.key] ?? 0) })),
    payments: rows.map((r) => {
      const debt = r.loan?.remaining ?? null
      return {
        id: r.id,
        amount: uah(r.amount),
        payerId: r.payer,
        sources: inUah(r.sources),
        missing: uah(lack[r.key] ?? 0),
        last: Boolean(r.loan && r.amount && r.loan.total !== null && r.loan.n >= r.loan.total),
        remaining: debt === null ? null : uah(Math.max(kop(debt) - r.amount, 0)),
      }
    }),
    transfers: inUah(transfers).map((t) => ({ ...t, lines: inUah(t.lines) })),
    internal: inUah(internal),
    left: remains,
    after: Object.fromEntries(Object.entries(after).map(([k, v]) => [k, uah(v)])),
    minus,
    reserve: deficit && reserve ? { amount: uah(reserve), covers: reserve >= deficit } : null,
    warnings,
    errors,
  }
}
