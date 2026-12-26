/** Text of a design in millimetres. The letters are measured by `measure`, so the model works without a browser. */
import type { DesignFont, TextObject } from '../types'

const EM = 200
export interface InkBox {
  /** from the start of the line to the edges of the ink, px of a font of size EM */
  left: number
  right: number
  ascent: number
  descent: number
}
export type Measure = (line: string, font: DesignFont, em: number) => InkBox

let ctx: CanvasRenderingContext2D | null = null
export const measureInk: Measure = (line, font, em) => {
  ctx ??= document.createElement('canvas').getContext('2d')!
  ctx.font = `${font.weight} ${em}px "${font.family}"`
  const m = ctx.measureText(line)
  return { left: -m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent }
}

export interface TextLayout {
  w: number
  h: number
  fontSize: number
  /** start of every line from the centre of the frame, mm */
  lines: { text: string; x: number; y: number }[]
}

const LEADING = 1.2

export function layoutText(o: Pick<TextObject, 'text' | 'capMm' | 'align'>, font: DesignFont, measure: Measure = measureInk): TextLayout {
  const k = o.capMm / measure('Н', font, EM).ascent
  const rows = o.text.split('\n').map((text) => ({ text, ink: measure(text || ' ', font, EM) }))
  const last = rows.length - 1
  // a line without ink (spaces only) still holds its place
  const w = Math.max(...rows.map((r) => r.ink.right - r.ink.left), EM / 20)
  const up = Math.max(rows[0].ink.ascent, EM / 20)
  const h = up + last * EM * LEADING + Math.max(0, rows[last].ink.descent)
  return {
    w: w * k,
    h: h * k,
    fontSize: EM * k,
    lines: rows.map((r, i) => {
      const free = w - (r.ink.right - r.ink.left)
      const shift = o.align === 'left' ? 0 : o.align === 'right' ? free : free / 2
      return { text: r.text, x: (-w / 2 + shift - r.ink.left) * k, y: (-h / 2 + up + i * EM * LEADING) * k }
    }),
  }
}

/** new letters, font or height: the frame follows, its top edge and the side of the alignment stay */
export function retext(o: TextObject, p: Partial<Pick<TextObject, 'text' | 'fontId' | 'capMm' | 'align' | 'color'>>, fonts: DesignFont[], measure: Measure = measureInk): TextObject {
  const next = { ...o, ...p }
  const l = layoutText(next, fontOf(fonts, next.fontId), measure)
  const dx = p.align || next.align === 'center' ? 0 : ((next.align === 'left' ? 1 : -1) * (l.w - o.w)) / 2
  const dy = (l.h - o.h) / 2
  const a = (o.rot * Math.PI) / 180
  return { ...next, w: l.w, h: l.h, x: o.x + dx * Math.cos(a) - dy * Math.sin(a), y: o.y + dx * Math.sin(a) + dy * Math.cos(a) }
}

export const fontOf = (fonts: DesignFont[], id: string) => fonts.find((f) => f.id === id) ?? fonts[0]
