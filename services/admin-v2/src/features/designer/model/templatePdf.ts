/**
 * «Шаблон PDF» for a designer: a page exactly of the size of the file with the bleed, the lines on their own layers.
 * The layers are locked and are not printed; no captions on the page, so nothing gets into the print. Plain TS.
 */
import { type BlankScene, blankShape, type Shape } from './blank'

const PT = 72 / 25.4
/** die-cut: the backing contour outside the sticker */
const BACKING_MM = 1
/** a circle of four curves */
const K = 0.5523

const n = (v: number) => (Math.round(v * 1000) / 1000).toString()

/** a path in points; y of the page goes up, of the lekalo — down */
function path(s: Shape, bleed: number, height: number): string {
  const X = (x: number) => n((x + bleed) * PT)
  const Y = (y: number) => n((height + bleed - y) * PT)
  const { x, y, w, h, r } = s
  if (r <= 0) return `${X(x)} ${Y(y)} m ${X(x + w)} ${Y(y)} l ${X(x + w)} ${Y(y + h)} l ${X(x)} ${Y(y + h)} l h`
  const c = r * K
  const curve = (a: number, b: number, d: number, e: number, f: number, g: number) => `${X(a)} ${Y(b)} ${X(d)} ${Y(e)} ${X(f)} ${Y(g)} c`
  return [
    `${X(x + r)} ${Y(y)} m`,
    `${X(x + w - r)} ${Y(y)} l`,
    curve(x + w - r + c, y, x + w, y + r - c, x + w, y + r),
    `${X(x + w)} ${Y(y + h - r)} l`,
    curve(x + w, y + h - r + c, x + w - r + c, y + h, x + w - r, y + h),
    `${X(x + r)} ${Y(y + h)} l`,
    curve(x + r - c, y + h, x, y + h - r + c, x, y + h - r),
    `${X(x)} ${Y(y + r)} l`,
    curve(x, y + r - c, x + r - c, y, x + r, y),
    'h',
  ].join(' ')
}

interface Layer {
  name: string
  draw: string
}

/** the layers from the bottom one to the top; «Макет» is empty: the design goes there */
export function templateLayers(s: BlankScene): Layer[] {
  // shapes are counted from the middle of the page
  const shift = (grow: number): Shape => {
    const at = blankShape(s, grow)
    return { ...at, x: at.x + s.width / 2 }
  }
  const p = (grow: number) => path(shift(grow), s.bleedMm, s.height)
  const out: Layer[] = [{ name: 'Макет', draw: '' }]
  if (s.bleedMm > 0) out.push({ name: 'Вильоти', draw: `0.98 0.83 0.82 rg ${p(s.bleedMm)} ${p(0)} f*` })
  const line = (color: string, grow: number) => `${color} RG 0.5 w ${p(grow)} S`
  if (s.cut === 'die') out.push({ name: 'Підкладка', draw: line('0.86 0.15 0.47', BACKING_MM) })
  // the stickers of a pack are drawn by the designer on the empty layer of the contour
  if (s.cut === 'pack') out.push({ name: s.cutLayer, draw: '' }, { name: 'Край стікерпака', draw: line('0.09 0.09 0.11', 0) })
  else out.push({ name: s.cut ? s.cutLayer : 'Обрізка', draw: line('0.09 0.09 0.11', 0) })
  if (s.safeMm > 0) out.push({ name: 'Безпечне поле', draw: `[3 2] 0 d ${line('0.08 0.5 0.24', -s.safeMm)} [] 0 d` })
  return out
}

/** UTF-16 with its mark: Cyrillic names of layers */
const text = (s: string) => `<FEFF${[...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase()}>`

export function templatePdf(s: BlankScene): Uint8Array {
  const layers = templateLayers(s)
  const pages = s.sides
  const w = n((s.width + 2 * s.bleedMm) * PT)
  const h = n((s.height + 2 * s.bleedMm) * PT)
  // 1 catalog, 2 pages, then the layers, the content, the pages
  const ocg = layers.map((_, i) => 3 + i)
  const content = 3 + layers.length
  const page = content + 1
  const refs = ocg.map((i) => `${i} 0 R`).join(' ')
  const locked = layers.flatMap((l, i) => (l.name === 'Макет' || (s.cut === 'pack' && l.name === s.cutLayer) ? [] : [`${ocg[i]} 0 R`])).join(' ')
  const stream = layers.map((l, i) => `/OC /L${i} BDC q ${l.draw} Q EMC`).join('\n')
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [${refs}] /D << /Order [${[...ocg].reverse().map((i) => `${i} 0 R`).join(' ')}] /ON [${refs}] /Locked [${locked}] /AS [<< /Event /Print /OCGs [${locked}] /Category [/Print] >>] >> >> >>`,
    `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${page + i} 0 R`).join(' ')}] >>`,
    ...layers.map((l) => `<< /Type /OCG /Name ${text(l.name)}${l.name === 'Макет' || (s.cut === 'pack' && l.name === s.cutLayer) ? '' : ' /Usage << /Print << /PrintState /OFF >> >>'} >>`),
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ...Array.from({ length: pages }, () => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${content} 0 R /Resources << /Properties << ${ocg.map((id, i) => `/L${i} ${id} 0 R`).join(' ')} >> >> >>`),
  ]
  // everything is ASCII, so the length of the text is the length of the bytes
  let out = '%PDF-1.6\n'
  const at = objects.map((body, i) => {
    const offset = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

export function templateName(s: BlankScene): string {
  const size = s.round ? `d${s.width}` : `${s.width}x${s.height}`
  return `shablon-${s.cut === 'pack' ? 'stikerpak-' : s.sticker ? 'nalipka-' : ''}${size}.pdf`
}
