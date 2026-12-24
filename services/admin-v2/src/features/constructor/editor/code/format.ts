const nf = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })

/** grey value of a line: «19 арк», «[ 100 шт ]», «6» */
export function formatValue(v: unknown, unit?: string): string {
  const u = unit ? ` ${unit}` : ''
  if (typeof v === 'number') return `${nf.format(v)}${u}`
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'string') return `"${v.length > 24 ? `${v.slice(0, 24)}…` : v}"`
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    const parts = v.slice(0, 4).map((x) => (typeof x === 'number' ? `${nf.format(x)}${u}` : formatValue(x)))
    return `[ ${parts.join(', ')}${v.length > 4 ? ', …' : ''} ]`
  }
  return '{…}'
}

/** `result.print = …` → «print»; `result.cover.print = …` → «cover.print» */
export function assignedField(lineText: string): string | null {
  const m = /^\s*result\.([\w.]+?)(\[\d+\])?\s*(=|\+=|-=|\*=|\/=)(?!=)/.exec(lineText)
  return m ? m[1] : null
}

/** line values of a preview, formatted with the unit of the assigned field */
export function lineValues(code: string, lines: Record<number, unknown>, units: Record<string, string>): Record<number, string> {
  const text = code.split('\n')
  const out: Record<number, string> = {}
  for (const [k, v] of Object.entries(lines)) {
    const n = Number(k)
    const field = assignedField(text[n - 1] ?? '')
    out[n] = formatValue(v, field ? units[field] : undefined)
  }
  return out
}

/** fields declared in `const result = { … }` (for completion before the first preview) */
export function declaredFields(code: string): string[] {
  const m = /const\s+result\s*=\s*\{([\s\S]*?)\n\s*\}/.exec(code)
  if (!m) return []
  return [...m[1].matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)].map((x) => x[1])
}
