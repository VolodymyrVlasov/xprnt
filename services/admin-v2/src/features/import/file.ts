/** Tables from files: CSV with any of the usual delimiters and encodings, the sheets of an XLSX. No screens, no libraries. */

export type Encoding = 'utf-8' | 'windows-1251' | 'utf-16le'
export type Delimiter = ';' | ',' | '\t'
export const ENCODING_LABEL: Record<Encoding, string> = { 'utf-8': 'UTF-8', 'windows-1251': 'Windows-1251', 'utf-16le': 'UTF-16' }
export const DELIMITER_LABEL: Record<Delimiter, string> = { ';': 'Крапка з комою', ',': 'Кома', '\t': 'Табуляція' }

export interface CsvOptions {
  encoding: Encoding
  delimiter: Delimiter
}
export interface Sheet {
  name: string
  rows: string[][]
}
export interface SheetFile {
  id: string
  name: string
  bytes: Uint8Array
  /** null — XLSX, there is nothing to choose */
  csv: CsvOptions | null
  /** sheets of an XLSX that are not empty, null — CSV */
  sheets: Sheet[] | null
  /** the chosen one */
  sheet: number
  /** the first row names the columns */
  header: boolean
  /** without empty rows, all of one length */
  rows: string[][]
}
/** the text is shown to a person */
export class FileError extends Error {}

const MAX_MB = 20
/** an unpacked part of an XLSX */
const MAX_PART = 200 * 1024 * 1024

export function guessEncoding(bytes: Uint8Array): Encoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le'
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return 'utf-8'
  } catch {
    return 'windows-1251'
  }
}

export function parseCsv(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (ch === '"' && !cell.trim()) {
      cell = ''
      quoted = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      rows.push([...row, cell])
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows
}

/** the one that cuts the first rows into the most columns */
export function guessDelimiter(text: string): Delimiter {
  const head = text.slice(0, 4000)
  const columns = (d: Delimiter) => {
    const rows = parseCsv(head, d).filter((r) => r.some((c) => c.trim())).slice(0, 5)
    return Math.min(...rows.map((r) => r.length))
  }
  return (['\t', ';', ','] as const).reduce((best, d) => (columns(d) > columns(best) ? d : best))
}

const tidy = (rows: string[][]): string[][] => {
  const trimmed = rows.map((r) => r.map((c) => c.trim()))
  const width = trimmed.reduce((w, r) => Math.max(w, r.findLastIndex(Boolean) + 1), 0)
  return trimmed.filter((r) => r.some(Boolean)).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
}
const isNumber = (s: string) => /^-?\d+([.,]\d+)?$/.test(s)

const hasHeader = (rows: string[][]) => !rows[0].some(isNumber)

export const readCsv = (bytes: Uint8Array, { encoding, delimiter }: CsvOptions) => tidy(parseCsv(new TextDecoder(encoding).decode(bytes), delimiter))

export async function openFile(name: string, bytes: Uint8Array): Promise<SheetFile> {
  if (bytes.length > MAX_MB * 1024 * 1024) throw new FileError(`Файл більший за ${MAX_MB} МБ`)
  let csv: CsvOptions | null = null
  let sheets: Sheet[] | null = null
  let rows: string[][]
  if (/\.xlsx$/i.test(name)) {
    sheets = (await readXlsx(bytes)).map((s) => ({ ...s, rows: tidy(s.rows) })).filter((s) => s.rows.length)
    rows = sheets[0]?.rows ?? []
  } else if (/\.(csv|tsv|txt)$/i.test(name)) {
    const encoding = guessEncoding(bytes)
    csv = { encoding, delimiter: guessDelimiter(new TextDecoder(encoding).decode(bytes)) }
    rows = readCsv(bytes, csv)
  } else throw new FileError('Потрібен файл CSV або XLSX')
  if (!rows.length) throw new FileError('Файл порожній')
  return { id: crypto.randomUUID(), name, bytes, csv, sheets, sheet: 0, header: hasHeader(rows), rows }
}
export const withSheet = (f: SheetFile, sheet: number): SheetFile => ({ ...f, sheet, rows: f.sheets![sheet].rows, header: hasHeader(f.sheets![sheet].rows) })
export const withCsv = (f: SheetFile, csv: CsvOptions): SheetFile => ({ ...f, csv, rows: readCsv(f.bytes, csv) })

export const headersOf = (f: SheetFile) => (f.header ? (f.rows[0] ?? []).map((h, i) => h || `Колонка ${i + 1}`) : (f.rows[0] ?? []).map((_, i) => `Колонка ${i + 1}`))
export const dataOf = (f: SheetFile) => (f.header ? f.rows.slice(1) : f.rows)

export function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v
    return /[;"\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  // the mark at the start tells Excel that it is UTF-8
  return `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`
}

// ---- XLSX: a zip with XML inside

async function unzip(bytes: Uint8Array): Promise<(path: string) => Promise<string | null>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new FileError('Не вдалося прочитати файл XLSX')
  const entries = new Map<string, { at: number; packed: number; size: number; method: number }>()
  let p = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new FileError('Не вдалося прочитати файл XLSX')
    const nameLength = v.getUint16(p + 28, true)
    const path = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength))
    entries.set(path, { method: v.getUint16(p + 10, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) })
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
  }
  return async (path) => {
    const e = entries.get(path)
    if (!e) return null
    if (e.size > MAX_PART) throw new FileError('Файл XLSX завеликий')
    const from = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true)
    const data = bytes.slice(from, from + e.packed)
    if (e.method === 0) return new TextDecoder().decode(data)
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
  }
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex || dec ? String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)) : (ENTITY[name] ?? all)))
/** elements of one name, with or without a prefix */
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g'))].map((m) => ({ attrs: m[1] ?? '', body: m[2] ?? '' }))
const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
const textOf = (xml: string) => tags(xml, 't').map((t) => unescape(t.body)).join('')
const columnOf = (ref: string) => [...ref.replace(/\d/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1

/** every sheet as text, in the order of the program */
export async function readXlsx(bytes: Uint8Array): Promise<Sheet[]> {
  try {
    const part = await unzip(bytes)
    const targets = new Map(tags((await part('xl/_rels/workbook.xml.rels')) ?? '', 'Relationship').map((r) => [attr(r.attrs, 'Id'), attr(r.attrs, 'Target') ?? '']))
    const shared = tags((await part('xl/sharedStrings.xml')) ?? '', 'si').map((s) => textOf(s.body))
    const out: Sheet[] = []
    for (const { attrs } of tags((await part('xl/workbook.xml')) ?? '', 'sheet')) {
      const target = targets.get(attr(attrs, 'r:id'))
      const xml = target && (await part(target.startsWith('/') ? target.slice(1) : `xl/${target}`))
      if (xml) out.push({ name: unescape(attr(attrs, 'name') ?? ''), rows: rowsOf(xml, shared) })
    }
    if (!out.length) throw new FileError('Не вдалося прочитати файл XLSX')
    return out
  } catch (e) {
    throw e instanceof FileError ? e : new FileError('Не вдалося прочитати файл XLSX')
  }
}
const rowsOf = (xml: string, shared: string[]): string[][] =>
  tags(xml, 'row').map((r) => {
    const row: string[] = []
    tags(r.body, 'c').forEach((c, i) => {
      const ref = attr(c.attrs, 'r')
      const type = attr(c.attrs, 't')
      const value = unescape(tags(c.body, 'v')[0]?.body ?? '')
      // 53.500000000000007 is 53.5 in the program
      const number = !type || type === 'n' ? (value ? String(Number(Number(value).toPrecision(12))) : '') : value
      row[ref ? columnOf(ref) : i] = type === 's' ? (shared[Number(value)] ?? '') : type === 'inlineStr' ? textOf(c.body) : number
    })
    return Array.from(row, (c) => c ?? '')
  })
