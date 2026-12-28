/** Which column of a file is which field: guessed from the headers, corrected by a person, remembered for files with the same columns. */

export interface ImportField {
  key: string
  label: string
  /** headers it is known by, `plain`; the first ones win */
  aliases: string[]
  required?: boolean
}
/** a field for every column, null — not imported */
export type Mapping = (string | null)[]

/** «Горло ширина, см» → «горло ширина» */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'ʼ`]/g, '')
    .replace(/[^\p{L}\p{N}%]+/gu, ' ')
    .replace(/ (см|мм|cm|mm)$/, '')
    .trim()

/** a single letter typed in Cyrillic looks the same */
const LOOKALIKE: Record<string, string> = { а: 'a', в: 'b', с: 'c', е: 'e', х: 'x', у: 'y' }

export function guessMapping(headers: string[], fields: ImportField[]): Mapping {
  const names = headers.map((h) => LOOKALIKE[plain(h)] ?? plain(h))
  const out: Mapping = headers.map(() => null)
  for (const f of fields) {
    const at = f.aliases.map((a) => names.findIndex((n, i) => n === a && out[i] === null)).find((i) => i >= 0)
    if (at !== undefined) out[at] = f.key
  }
  return out
}
/** one field — one column */
export const setColumn = (m: Mapping, column: number, key: string | null): Mapping => m.map((x, i) => (i === column ? key : x === key ? null : x))
export const missingFields = (m: Mapping, fields: ImportField[]) => fields.filter((f) => f.required && !m.includes(f.key))

/** rows as {field: text} */
export const records = (rows: string[][], m: Mapping): Record<string, string>[] => rows.map((r) => Object.fromEntries(m.flatMap((key, i) => (key ? [[key, r[i] ?? '']] : []))))

const STORE = 'xprnt.import.columns'
const read = (): Record<string, Mapping> => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, Mapping>
  } catch {
    return {}
  }
}
const idOf = (section: string, headers: string[]) => `${section}|${headers.map(plain).join('|')}`
export function savedMapping(section: string, headers: string[], fields: ImportField[]): Mapping | null {
  const m = read()[idOf(section, headers)]
  return m?.length === headers.length ? m.map((k) => (fields.some((f) => f.key === k) ? k : null)) : null
}
export function rememberMapping(section: string, headers: string[], m: Mapping) {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...read(), [idOf(section, headers)]: m }))
  } catch {
    // a full or closed storage: the columns are chosen again next time
  }
}
