// A small XLSX writer: a zip (stored, no compression) with the XML parts Excel needs. Enough for the reports.

export type CellKind = 'text' | 'int' | 'money' | 'percent' | 'date'
/** null — an empty cell; a date is `yyyy-MM-dd`; a percent is a fraction (0.5 = 50 %) */
export type Cell = string | number | null

export interface Column {
  title: string
  kind?: CellKind
  /** in characters */
  width?: number
}

export interface Sheet {
  name: string
  columns: Column[]
  rows: Cell[][]
  /** «Разом»: bold, under the rows */
  total?: Cell[]
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const KINDS: CellKind[] = ['text', 'int', 'money', 'percent', 'date']
/** built-in number formats of Excel; 164 is ours. The thousands and decimal marks follow the computer. */
const FORMAT: Record<CellKind, number> = { text: 0, int: 3, money: 4, percent: 164, date: 14 }

const xml = (s: string) =>
  s
    // characters XML 1.0 does not allow
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const column = (i: number): string => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))

/** days since 30.12.1899, as Excel keeps dates */
const serial = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000
}

function cell(ref: string, v: Cell, kind: CellKind, bold: boolean): string {
  if (v === null || v === '') return ''
  const style = KINDS.indexOf(kind) + (bold ? KINDS.length : 0)
  const s = style ? ` s="${style}"` : ''
  if (kind === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `<c r="${ref}"${s}><v>${serial(v)}</v></c>`
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`
  // inline text: never read as a formula
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

function worksheet({ columns, rows, total }: Sheet): string {
  const line = (values: Cell[], n: number, bold: boolean, head = false) =>
    `<row r="${n}">${values.map((v, i) => cell(`${column(i)}${n}`, v, head ? 'text' : (columns[i]?.kind ?? 'text'), bold)).join('')}</row>`
  const body = [line(columns.map((c) => c.title), 1, true, true), ...rows.map((r, i) => line(r, i + 2, false)), ...(total ? [line(total, rows.length + 2, true)] : [])]
  const cols = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 16}" customWidth="1"/>`).join('')
  // the header stays while the sheet is scrolled
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${body.join('')}</sheetData></worksheet>`
}

function styles(): string {
  const xfs = [0, 1].flatMap((font) => KINDS.map((k) => `<xf numFmtId="${FORMAT[k]}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`))
  const font = (b: string) => `<font>${b}<sz val="11"/><name val="Calibri"/></font>`
  return `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="2">${font('')}${font('<b/>')}</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
}

/** Excel refuses a sheet name over 31 characters or with these marks */
const sheetName = (s: string) => s.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31)

export function buildXlsx(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const each = <T>(f: (s: Sheet, n: number) => T) => sheets.map((s, i) => f(s, i + 1))
  return zip([
    [
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>${each((_, n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`).join('')}</Types>`,
    ],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${each((s, n) => `<sheet name="${xml(sheetName(s.name))}" sheetId="${n}" r:id="rId${n}"/>`).join('')}</sheets></workbook>`],
    [
      'xl/_rels/workbook.xml.rels',
      `${HEAD}<Relationships xmlns="${PKG}">${each((_, n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', styles()],
    ...each((s, n): [string, string] => [`xl/worksheets/sheet${n}.xml`, worksheet(s)]),
  ])
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff
  for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const [path, text] of files) {
    const name = enc.encode(path)
    const data = enc.encode(text)
    const crc = crc32(data)
    // version 20, UTF-8 names, stored, date 01.01.1980
    const common = (v: DataView, at: number) => {
      v.setUint16(at, 20, true)
      v.setUint16(at + 2, 0x0800, true)
      v.setUint16(at + 8, 0x21, true)
      v.setUint32(at + 10, crc, true)
      v.setUint32(at + 14, data.length, true)
      v.setUint32(at + 18, data.length, true)
      v.setUint16(at + 22, name.length, true)
    }
    const local = new Uint8Array(30 + name.length)
    const l = new DataView(local.buffer)
    l.setUint32(0, 0x04034b50, true)
    common(l, 4)
    local.set(name, 30)
    const entry = new Uint8Array(46 + name.length)
    const e = new DataView(entry.buffer)
    e.setUint32(0, 0x02014b50, true)
    e.setUint16(4, 20, true)
    common(e, 6)
    e.setUint32(42, offset, true)
    entry.set(name, 46)
    parts.push(local, data)
    central.push(entry)
    offset += local.length + data.length
  }
  const size = central.reduce((s, x) => s + x.length, 0)
  const end = new Uint8Array(22)
  const v = new DataView(end.buffer)
  v.setUint32(0, 0x06054b50, true)
  v.setUint16(8, files.length, true)
  v.setUint16(10, files.length, true)
  v.setUint32(12, size, true)
  v.setUint32(16, offset, true)
  const out = new Uint8Array(offset + size + end.length)
  let at = 0
  for (const p of [...parts, ...central, end]) {
    out.set(p, at)
    at += p.length
  }
  return out
}
