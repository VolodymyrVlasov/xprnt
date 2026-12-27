/** Drawing on a canvas: dots of the halftone and the picture of a print for the calculator and the order. */
import { ART_BODY_MM, ART_SLEEVE_MM } from '@/features/garments/viewer'

import type { SideGeometry } from './model/garment'
import { halftoneDots, LINE_PART } from './model/halftone'
import { sideBounds } from './model/objects'
import { fontOf, layoutText } from './model/text'
import type { DesignFont, DesignObject, DesignSettings, Halftone, ImageObject } from './types'

const images = new Map<string, Promise<HTMLImageElement>>()
export function loadImage(url: string): Promise<HTMLImageElement> {
  let p = images.get(url)
  if (!p) {
    p = new Promise((ok, no) => {
      const i = new Image()
      i.crossOrigin = 'anonymous'
      i.onload = () => ok(i)
      i.onerror = () => {
        images.delete(url)
        no(new Error('image'))
      }
      i.src = url
    })
    images.set(url, p)
  }
  return p
}

function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const
}

export const pictureUrl = (o: ImageObject) => o.cutUrl ?? o.url

/** dots are looked at on a small copy: one pixel per half a step is enough */
const SAMPLE_MAX = 900
const PX_PER_MM = 5
const CANVAS_MAX = 2600

export async function drawHalftone(url: string, wMm: number, hMm: number, p: Halftone, minDotMm: number): Promise<HTMLCanvasElement> {
  const img = await loadImage(url)
  const k = Math.min(1, SAMPLE_MAX / Math.max(img.naturalWidth, img.naturalHeight), (2 * Math.max(wMm, hMm)) / p.stepMm / Math.max(img.naturalWidth, img.naturalHeight))
  const [small, sctx] = canvasOf(img.naturalWidth * k, img.naturalHeight * k)
  sctx.imageSmoothingQuality = 'high'
  sctx.drawImage(img, 0, 0, small.width, small.height)
  const dots = halftoneDots(sctx.getImageData(0, 0, small.width, small.height), wMm, hMm, p, minDotMm)
  const s = Math.min(PX_PER_MM, CANVAS_MAX / Math.max(wMm, hMm))
  const [out, ctx] = canvasOf(wMm * s, hMm * s)
  ctx.scale(s, s)
  const a = (p.angle * Math.PI) / 180
  for (const d of dots) {
    ctx.fillStyle = d.color
    if (p.shape === 'circle') {
      ctx.beginPath()
      ctx.arc(d.x, d.y, d.d / 2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    ctx.save()
    ctx.translate(d.x, d.y)
    ctx.rotate(a)
    // pieces of a line overlap a little: no hairlines between them
    const along = p.shape === 'line' ? p.stepMm * LINE_PART * 1.15 : d.d
    ctx.fillRect(-along / 2, -d.d / 2, along, d.d)
    ctx.restore()
  }
  return out
}

const dotted = new Map<string, Promise<string>>()
const KEEP = 24
export function halftoneUrl(o: Pick<ImageObject, 'w' | 'h'>, url: string, p: Halftone, minDotMm: number): Promise<string> {
  const key = [url, o.w.toFixed(1), o.h.toFixed(1), p.shape, p.stepMm, p.angle, p.color].join('|')
  let r = dotted.get(key)
  if (!r) {
    r = drawHalftone(url, o.w, o.h, p, minDotMm).then((c) => c.toDataURL('image/png'))
    r.catch(() => dotted.delete(key))
    dotted.set(key, r)
    if (dotted.size > KEEP) dotted.delete(dotted.keys().next().value!)
  }
  return r
}

/** where a layout of any proportions sits inside the rectangle of the print */
export function contain(w: number, h: number, pw: number, ph: number) {
  const k = Math.min(w / pw, h / ph)
  return { w: pw * k, h: ph * k }
}

const SHEET_PX = 1024
/** the design of one side as the 3D view wants it: a transparent square around the axis, mm of the flat drawing */
export async function drawSheet(objects: DesignObject[], g: SideGeometry, s: Pick<DesignSettings, 'fonts' | 'halftone'>): Promise<HTMLCanvasElement> {
  const wide = g.sleeve ? ART_SLEEVE_MM : ART_BODY_MM
  const [c, ctx] = canvasOf(SHEET_PX, SHEET_PX)
  ctx.scale(SHEET_PX / wide, SHEET_PX / wide)
  // a sleeve is counted from its hem, the body from the shoulder point
  ctx.translate(wide / 2, g.sleeve ? g.shape.sleeveLength - g.bottomMm : g.originY)
  for (const o of objects) {
    ctx.save()
    ctx.translate(o.x, o.y)
    ctx.rotate((o.rot * Math.PI) / 180)
    await drawObject(ctx, o, s)
    ctx.restore()
  }
  return c
}

/** the print of one side on a transparent background, exactly its common frame */
export async function drawSide(objects: DesignObject[], s: Pick<DesignSettings, 'fonts' | 'halftone'>, maxPx = 800): Promise<string | null> {
  const b = sideBounds(objects)
  if (!b) return null
  const k = maxPx / Math.max(b.w, b.h)
  const [c, ctx] = canvasOf(b.w * k, b.h * k)
  for (const o of objects) {
    ctx.save()
    ctx.scale(k, k)
    ctx.translate(o.x - b.x, o.y - b.y)
    ctx.rotate((o.rot * Math.PI) / 180)
    await drawObject(ctx, o, s)
    ctx.restore()
  }
  return c.toDataURL('image/png')
}

async function drawObject(ctx: CanvasRenderingContext2D, o: DesignObject, s: { fonts: DesignFont[]; halftone: { minDotMm: number } }) {
  if (o.type === 'text') {
    const font = fontOf(s.fonts, o.fontId)
    const l = layoutText(o, font)
    ctx.fillStyle = o.color
    ctx.font = `${font.weight} ${l.fontSize}px "${font.family}"`
    for (const x of l.lines) ctx.fillText(x.text, x.x, x.y)
  } else if (o.type === 'image') {
    ctx.drawImage(o.halftone ? await drawHalftone(pictureUrl(o), o.w, o.h, o.halftone, s.halftone.minDotMm) : await loadImage(pictureUrl(o)), -o.w / 2, -o.h / 2, o.w, o.h)
  } else if (o.file) {
    const img = await loadImage(o.file.url)
    const r = contain(o.w, o.h, img.naturalWidth, img.naturalHeight)
    ctx.drawImage(img, -r.w / 2, -r.h / 2, r.w, r.h)
  }
}
