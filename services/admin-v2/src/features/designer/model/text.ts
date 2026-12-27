/** Text of a design in millimetres: straight, on an arc, around a circle. The letters are measured by `measure`, so the model works without a browser. */
import type { DesignFont, TextCurve, TextObject } from '../types'

const EM = 200
export interface InkBox {
  /** from the start of the line to the edges of the ink, px of a font of size EM */
  left: number
  right: number
  ascent: number
  descent: number
  /** to the start of the next letter */
  advance: number
}
export type Measure = (line: string, font: DesignFont, em: number) => InkBox

let ctx: CanvasRenderingContext2D | null = null
export const measureInk: Measure = (line, font, em) => {
  ctx ??= document.createElement('canvas').getContext('2d')!
  ctx.font = `${font.weight} ${em}px "${font.family}"`
  const m = ctx.measureText(line)
  return { left: -m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent, advance: m.width }
}

/** letters drawn together: a whole straight line, or one letter of a curve */
export interface TextRun {
  text: string
  /** the start of the baseline from the centre of the frame, mm */
  x: number
  y: number
  /** degrees */
  rot: number
}
export interface TextLayout {
  w: number
  h: number
  fontSize: number
  runs: TextRun[]
  /** the circle of the baseline, from the centre of the frame; null — straight */
  ring: { x: number; y: number; r: number } | null
  /** the letters run into each other: the circle is too small */
  crowded: boolean
}

const LEADING = 1.2
export const MAX_BEND = 330
const RAD = 180 / Math.PI

type TextShape = Pick<TextObject, 'text' | 'capMm' | 'align' | 'curve' | 'tracking'>

interface Line {
  text: string
  ink: InkBox
  /** letters with the distance of each from the start of the line */
  letters: { text: string; at: number; width: number }[]
  width: number
}

export function layoutText(o: TextShape, font: DesignFont, measure: Measure = measureInk): TextLayout {
  const cap = measure('Н', font, EM).ascent
  const k = o.capMm / cap
  const extra = ((o.tracking ?? 0) / 100) * cap
  const curve = o.curve?.kind === 'arc' && Math.abs(o.curve.bend) < 1 ? null : (o.curve ?? null)
  const lines = o.text.normalize('NFC').split('\n').map((text): Line => {
    const chars = [...text]
    // the start of a letter is the width of everything before it, so the pairs of the font stay
    const starts = chars.map((_, i) => (i ? measure(chars.slice(0, i).join(''), font, EM).advance : 0))
    const full = measure(text || ' ', font, EM)
    const width = Math.max(EM / 20, full.advance + Math.max(0, chars.length - 1) * extra)
    return { text, ink: full, width, letters: chars.map((c, i) => ({ text: c, at: starts[i] + i * extra, width: (starts[i + 1] ?? full.advance) - starts[i] })) }
  })
  const share = o.align === 'left' ? 0 : o.align === 'right' ? 1 : 0.5
  return curve ? bent(lines, curve, { cap, k, extra, share, font, measure }) : straight(lines, { k, extra, share })
}

function straight(rows: Line[], { k, extra, share }: { k: number; extra: number; share: number }): TextLayout {
  const last = rows.length - 1
  const right = (r: Line) => r.ink.right + Math.max(0, r.letters.length - 1) * extra
  // a line without ink (spaces only) still holds its place
  const w = Math.max(...rows.map((r) => right(r) - r.ink.left), EM / 20)
  const up = Math.max(rows[0].ink.ascent, EM / 20)
  const h = up + last * EM * LEADING + Math.max(0, rows[last].ink.descent)
  return {
    w: w * k,
    h: h * k,
    fontSize: EM * k,
    ring: null,
    crowded: false,
    runs: rows.flatMap((r, i) => {
      const x = -w / 2 + (w - (right(r) - r.ink.left)) * share - r.ink.left
      const y = (-h / 2 + up + i * EM * LEADING) * k
      return extra ? r.letters.map((l) => ({ text: l.text, x: (x + l.at) * k, y, rot: 0 })) : [{ text: r.text, x: x * k, y, rot: 0 }]
    }),
  }
}

/** every letter stands with its middle on the circle; the circle is around 0, 0 until the frame is known */
function bent(rows: Line[], curve: TextCurve, { cap, k, extra, share, font, measure }: { cap: number; k: number; extra: number; share: number; font: DesignFont; measure: Measure }): TextLayout {
  const widest = Math.max(...rows.map((r) => r.width))
  const span = curve.kind === 'arc' ? Math.min(MAX_BEND, Math.abs(curve.bend)) / RAD : 0
  const main = curve.kind === 'arc' ? widest / span : curve.diameterMm / 2 / k
  const smallest = cap / 4
  let crowded = false
  const runs: (TextRun & { ink: InkBox })[] = rows.flatMap((row, i) => {
    /** the tops of the letters look at the centre */
    const under = curve.kind === 'arc' ? curve.bend < 0 : i > 0
    const step = EM * LEADING
    // letters along the bottom stand in the same ring as the ones along the top
    const own = curve.kind === 'arc' ? main + (under ? i : -i) * step : under ? main + cap - (i - 1) * step : main
    const r = Math.max(smallest, own)
    const angle = row.width / r
    if (own < smallest || angle + extra / r > 2 * Math.PI + 1e-6) crowded = true
    const from = curve.kind === 'arc' ? -span / 2 + (span - angle) * share : -angle / 2
    return row.letters
      .filter((l) => l.text.trim())
      .map((l) => {
        const t = from + (l.at + l.width / 2) / r
        // the middle of the letter on the circle, then half of its width back along the baseline
        const a = under ? Math.PI - t : t
        const rot = under ? -t : t
        const [mx, my] = [r * Math.sin(a), -r * Math.cos(a)]
        return { text: l.text, x: mx - (l.width / 2) * Math.cos(rot), y: my - (l.width / 2) * Math.sin(rot), rot: rot * RAD, ink: measure(l.text, font, EM) }
      })
  })
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const { x, y, rot, ink } of runs) {
    const [c, s] = [Math.cos(rot / RAD), Math.sin(rot / RAD)]
    for (const px of [ink.left, ink.right])
      for (const py of [-ink.ascent, ink.descent]) {
        const [qx, qy] = [x + px * c - py * s, y + px * s + py * c]
        box.x0 = Math.min(box.x0, qx)
        box.x1 = Math.max(box.x1, qx)
        box.y0 = Math.min(box.y0, qy)
        box.y1 = Math.max(box.y1, qy)
      }
  }
  if (!runs.length) Object.assign(box, { x0: -main, x1: main, y0: -main, y1: main })
  const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]
  // an arc bent down hangs over its centre
  const turn = curve.kind === 'arc' && curve.bend < 0 ? -1 : 1
  return {
    w: (box.x1 - box.x0) * k,
    h: (box.y1 - box.y0) * k,
    fontSize: EM * k,
    ring: { x: -cx * k, y: -cy * k, r: main * k * turn },
    crowded,
    runs: runs.map(({ text, x, y, rot }) => ({ text, x: (x - cx) * k, y: (y - cy) * k, rot })),
  }
}

/** the smallest circle the longest line goes around once, whole millimetres */
export function smallestCircle(o: TextShape, font: DesignFont, measure: Measure = measureInk): number {
  const fits = (diameterMm: number) => !layoutText({ ...o, curve: { kind: 'circle', diameterMm } }, font, measure).crowded
  let d = 1
  while (!fits(d) && d < 100_000) d *= 2
  let low = d / 2
  while (d - low > 1) {
    const mid = (d + low) / 2
    if (fits(mid)) d = mid
    else low = mid
  }
  return Math.ceil(d)
}

/** what a new circle starts from: the line takes two thirds of the top half, so the bottom one has a place too */
export const comfortCircle = (o: TextShape, font: DesignFont, measure: Measure = measureInk) => Math.ceil(smallestCircle(o, font, measure) * 2.4)

export type TextPatch = Partial<Pick<TextObject, 'text' | 'fontId' | 'capMm' | 'align' | 'color' | 'curve' | 'tracking'>>

/**
 * New letters, font, height or form: the frame follows. A straight text keeps its top edge and the side of the alignment, an
 * arc its top and middle, a circle its centre; another form keeps the top edge and the middle.
 */
export function retext(o: TextObject, p: TextPatch, fonts: DesignFont[], measure: Measure = measureInk): TextObject {
  const next = { ...o, ...p }
  const l = layoutText(next, fontOf(fonts, next.fontId), measure)
  let dx = 0
  let dy = (l.h - o.h) / 2
  const [was, now] = [o.curve?.kind ?? 'line', next.curve?.kind ?? 'line']
  if (was === 'circle' && now === 'circle') {
    const old = layoutText(o, fontOf(fonts, o.fontId), measure).ring
    if (old && l.ring) [dx, dy] = [old.x - l.ring.x, old.y - l.ring.y]
  } else if (now === 'line' && !p.align && next.align !== 'center') dx = ((next.align === 'left' ? 1 : -1) * (l.w - o.w)) / 2
  const a = o.rot / RAD
  return { ...next, w: l.w, h: l.h, x: o.x + dx * Math.cos(a) - dy * Math.sin(a), y: o.y + dx * Math.sin(a) + dy * Math.cos(a) }
}

export const fontOf = (fonts: DesignFont[], id: string) => fonts.find((f) => f.id === id) ?? fonts[0]
