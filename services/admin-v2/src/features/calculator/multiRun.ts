/** «Кілька тиражів»: prices of one product at several quantities, for a commercial offer. Plain TS. */
import { getParam } from '@/features/constructor/model/params'
import type { CalcValues, Product, QuantityParam, SetsParam } from '@/features/constructor/types'
import { formatInt, formatMoney } from '@/lib/format'

type P = Pick<Product, 'params'>

/** the parameter that is the run: «Кількість», in a booklet «Тираж» (sets); null — the comparison is off for the product */
export const runParam = (p: P): QuantityParam | SetsParam | null => [getParam(p, 'quantity'), getParam(p, 'sets')].find((x) => x?.multiRun.enabled) ?? null

export const currentRun = (prm: QuantityParam | SetsParam, v: CalcValues) => v[prm.type] ?? prm.default
export const withRun = (prm: QuantityParam | SetsParam, v: CalcValues, n: number): CalcValues => ({ ...v, [prm.type]: n })

/** runs to calculate: the usual ones of the product, the manager's own and the one in the calculator, ascending */
export const runList = (prm: QuantityParam | SetsParam, current: number, added: number[], removed: number[]) =>
  [...new Set([...prm.multiRun.presets, ...added].filter((n) => !removed.includes(n)).concat(current))].sort((a, b) => a - b)

export interface Run {
  /** what is asked for */
  n: number
  /** what the customer gets: kiss-cut is rounded up to whole sheets; null — not calculated */
  qty: number | null
  total: number | null
  perItem: number | null
}

/** two runs that end in the same quantity are one row; the run of the calculator wins */
export const uniqueRuns = <T extends Run>(runs: T[], current: number): T[] =>
  runs.filter((r, i) => r.qty === null || r.n === current || !runs.some((x, k) => x.qty === r.qty && (x.n === current || k < i)))

/** why the own run cannot be added; null — it can */
export function runError(prm: QuantityParam | SetsParam, n: number | null, runs: Run[]): string | null {
  const steps = n === null ? 0 : (n - prm.min) / prm.step
  if (n === null || n < prm.min || n > prm.max || Math.abs(steps - Math.round(steps)) > 1e-9) return `Від ${formatInt(prm.min)} до ${formatInt(prm.max)}, крок ${formatInt(prm.step)}`
  return runs.some((r) => r.n === n || r.qty === n) ? 'Такий тираж уже є' : null
}

/** the message for the customer; runs without a price are left out */
export const runsText = (name: string, params: string, runs: Run[]) =>
  [name, params, ...runs.flatMap((r) => (r.qty && r.total !== null && r.perItem !== null ? [`${formatInt(r.qty)} шт — ${formatMoney(r.total)} (${formatMoney(r.perItem)}/шт)`] : []))].filter(Boolean).join('\n')
