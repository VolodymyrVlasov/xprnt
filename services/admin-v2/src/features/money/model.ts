import type { OwnCompany } from '@/features/companies/types'
import { cents } from '@/features/merged/model'
import { formatMoney } from '@/lib/format'
import { stageIndex } from '@/lib/status'
import type { OrderStatus } from '@/types'

import type { AcquiringId, BankId, BankOperation, Connection, MadeState, OperationState, OrderReturn, PayWay, Posting, ReceiptKind, ServiceId, Till } from './types'

export const WAYS: PayWay[] = ['cash', 'card', 'liqpay', 'monopay', 'bank']
export const WAY_LABEL: Record<PayWay, string> = { cash: 'Готівка', card: 'Термінал', liqpay: 'LiqPay', monopay: 'Monopay', bank: 'На рахунок' }
export const KIND_LABEL: Record<ReceiptKind, string> = { sale: 'Чек', return: 'Чек повернення', cashIn: 'Службове внесення', cashOut: 'Службова видача' }
export const BANK_LABEL: Record<BankId, string> = { privat: 'ПриватБанк', mono: 'monobank' }
export const SERVICES: ServiceId[] = ['prro', 'liqpay', 'monopay', 'privat', 'mono']
/** a company without the cash register needs only the statements */
export const servicesOf = (c: Pick<OwnCompany, 'retail'>) => SERVICES.filter((s) => c.retail || s === 'privat' || s === 'mono')
export const SERVICE_LABEL: Record<ServiceId, string> = { prro: 'ПРРО', liqpay: 'LiqPay', monopay: 'Monopay', privat: 'Виписка ПриватБанку', mono: 'Виписка monobank' }
export const OPERATION_LABEL: Record<OperationState, string> = { new: 'Нерозпізнано', done: 'Рознесено', over: 'Переплата', payout: 'Виплата сервісу', expense: 'Витрата', refund: 'Повернення' }
export const CONNECTION_LABEL: Record<Connection['state'], string> = { off: 'Не підключено', on: 'Підключено', error: 'Помилка' }

export const isAcquiring = (s: ServiceId): s is AcquiringId => s === 'liqpay' || s === 'monopay'
/** monobank pays out the phone terminal together with monopay */
export const PAID_BY: Record<AcquiringId, PayWay[]> = { liqpay: ['liqpay'], monopay: ['monopay', 'card'] }

export const SYSTEM = 'Система'

/** a transfer to the account needs no fiscal receipt */
export const needsReceipt = (m: PayWay) => m !== 'bank'

/** «Ірина К.»; the system stays as it is */
export function shortAuthor(p: Posting): string {
  const [name, last] = p.author.split(' ')
  return last ? `${name} ${last[0]}.` : name
}

/** left of an operation after the allocations and refunds */
export const operationLeft = (o: Pick<BankOperation, 'amount' | 'allocations' | 'refunds'>) =>
  o.amount <= 0 ? 0 : cents(o.amount - o.allocations.reduce((n, a) => n + a.amount, 0) - o.refunds.reduce((n, r) => n + r.amount, 0))

export function operationState(o: BankOperation): OperationState {
  if (o.kind !== 'income') return o.kind
  const left = operationLeft(o)
  if (left <= 0) return 'done'
  return o.allocations.length ? 'over' : 'new'
}

/** numbers of our documents in the purpose of a payment: «Оплата за W 2481», «рах. РФ-00231», «ЗВ-0014» */
export function numbersIn(purpose: string): string[] {
  const out: string[] = []
  // Latin W, O and the Cyrillic О look the same on a phone; a word before the letter means it is not a number of ours
  for (const m of purpose.toUpperCase().matchAll(/(?<![\p{L}\d])(W|O|О|ЗВ|РФ)[\s№-]*(\d{4,5})(?!\d)/gu)) out.push(`${m[1] === 'О' ? 'O' : m[1]}-${m[2]}`)
  return [...new Set(out)]
}

/** «комісія 72,90» in the purpose of a payout; null — the bank has not written it */
export function feeIn(purpose: string): number | null {
  const m = purpose.match(/коміс[^\d]{0,12}(\d[\d\s\u00a0]*(?:[.,]\d{1,2})?)/iu)
  return m ? Number(m[1].replace(/[\s\u00a0]/g, '').replace(',', '.')) : null
}

/** splits a sum by weights to a kopeck: the last part takes the rest */
export function splitSum(total: number, weights: number[]): number[] {
  const all = weights.reduce((n, w) => n + w, 0)
  let left = total
  return weights.map((w, i) => {
    const part = i === weights.length - 1 ? cents(left) : all > 0 ? cents((total * w) / all) : 0
    left = cents(left - part)
    return part
  })
}

/** what is given back for the picked pieces; everything that is left gives all the money that is left */
export function returnSum(r: OrderReturn, picked: Record<string, number>, materials: Record<string, number> = {}): number {
  const some = r.lines.map((l) => ({ l, n: picked[l.id] ?? 0 }))
  if (some.every(({ l, n }) => n === l.left)) return r.left
  return Math.min(r.left, cents(some.reduce((n, x) => n + piecesSum(x.l, x.n) + (materials[x.l.id] ?? 0), 0)))
}
/** for `n` pieces of a line; materials returned before are not paid twice */
export const piecesSum = (l: OrderReturn['lines'][number], n: number) => Math.min(l.rest, (l.value * n) / l.quantity)
/** the most that may be returned for the materials of a started item besides `n` of its pieces */
export const materialsMax = (l: OrderReturn['lines'][number], n: number) => (l.made === 'started' ? Math.floor((l.rest - piecesSum(l, n)) * 100 + 1e-6) / 100 : 0)

/** what is done with an item in an order of this status; `ready` — the executor has marked it */
export function madeState(status: OrderStatus, ready?: boolean): MadeState {
  if (status === 'returned' || stageIndex(status) >= stageIndex('done')) return 'made'
  if (stageIndex(status) < stageIndex('printing')) return 'new'
  return ready ? 'made' : 'started'
}

/** how the sum goes over the receipts it is returned from */
export function returnParts(r: OrderReturn, amount: number): Array<OrderReturn['sources'][number] & { part: number }> {
  let rest = amount
  return r.sources.map((s) => {
    const part = Math.min(rest, s.left)
    rest = cents(rest - part)
    return { ...s, part }
  })
}

/** «4 860,00» for a field */
export const moneyText = (n: number) => formatMoney(n).replace(/\s₴$/u, '')

export const byText = (p: Posting) => (p.manual ? `${p.author}, вручну` : p.author)

/** a return and a withdrawal go out of the register */
export const signed = (r: { kind: ReceiptKind; amount: number }) => (r.kind === 'return' || r.kind === 'cashOut' ? -r.amount : r.amount)

export const registerKey = (t: Till) => `${t.companyId}:${t.branchId}`
