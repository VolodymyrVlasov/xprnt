/**
 * One calculation: run the code (quantities), check the numbers, price the result (system).
 * Never throws for problems of the code: they come back as `error` with a line number.
 */
import { CalcError, plain, runCode, type RunOptions, type Value } from './interpreter'
import { checkNumbers, priceResult, type PriceMap, type ResultRow } from './pricing'

export interface CalculateOptions extends RunOptions {
  code: string
  prices: PriceMap
  /** «за 1 шт» = total ÷ divisor: quantity × sets; booklet — sets; shirts — the sum of the size table */
  divisor: number
}

export interface CalcIssue {
  message: string
  line: number
  column: number
}

export interface CalcOutput {
  /** JSON-safe copy of `result`, fields in declaration order */
  result: Record<string, unknown> | null
  lines: Record<number, unknown>
  rows: ResultRow[]
  total: number
  perItem: number
  error: CalcIssue | null
}

const issue = (e: CalcError): CalcIssue => ({ message: e.message, line: e.line || 1, column: e.column })

export function calculate(opts: CalculateOptions): CalcOutput {
  let lines: Record<number, unknown> = {}
  try {
    const run = runCode(opts.code, opts)
    lines = run.lines
    checkNumbers(run.result, run.fieldLines)
    const { rows, total } = priceResult(run.result, opts.prices, run.fieldLines)
    const result = plain(run.result as Value) as Record<string, unknown>
    return { result, lines, rows, total, perItem: opts.divisor > 0 ? Math.round((total / opts.divisor) * 100) / 100 : 0, error: null }
  } catch (e) {
    if (!(e instanceof CalcError)) throw e
    return { result: null, lines, rows: [], total: 0, perItem: 0, error: issue(e) }
  }
}
