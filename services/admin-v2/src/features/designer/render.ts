/** Drawing on a canvas: dots of the halftone and the picture of a print for the calculator and the order. */
import { ART_BODY_MM, ART_SLEEVE_MM } from '@/features/garments/viewer'

import { blankShape, isSticker, shapePath, STICKER_BLEED, stickerShape } from './model/blank'
import type { SideGeometry } from './model/garment'
import { halftoneDots, LINE_PART } from './model/halftone'
import type { Print, Rect } from './model/objects'
import { fontOf, layoutText } from './model/text'
import type { CanvasEdges, DesignFont, DesignObject, DesignSettings, Halftone, ImageObject } from './types'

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

export const pictureUrl = (o: ImageObject) => o.made?.url ?? o.cutUrl ?? o.url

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
  const wide = g.kind === 'sleeve' ? ART_SLEEVE_MM : ART_BODY_MM
  const [c, ctx] = canvasOf(SHEET_PX, SHEET_PX)
  ctx.scale(SHEET_PX / wide, SHEET_PX / wide)
  // a sleeve is counted from its hem, the body from the shoulder point
  ctx.translate(wide / 2, g.kind === 'sleeve' ? g.garment!.shape.sleeveLength - g.bottomMm : g.originY)
  for (const o of objects) {
    ctx.save()
    ctx.translate(o.x, o.y)
    ctx.rotate((o.rot * Math.PI) / 180)
    await drawObject(ctx, o, s)
    ctx.restore()
  }
  return c
}

type ArtSettings = Pick<DesignSettings, 'fonts' | 'halftone'>
async function drawRect(objects: DesignObject[], b: Rect, s: ArtSettings, maxPx: number) {
  const k = maxPx / Math.max(b.w, b.h)
  const [c, ctx] = canvasOf(b.w * k, b.h * k)
  for (const o of objects) {
    ctx.save()
    ctx.scale(k, k)
    ctx.translate(o.x - b.x, o.y - b.y)
    ctx.rotate((o.rot * Math.PI) / 180)
    // one broken picture must not take the others away
    await drawObject(ctx, o, s).catch(() => undefined)
    ctx.restore()
  }
  return c
}

/** the whole sheet of a cup or a canvas, with the folded edges made as it was chosen */
export async function drawField(objects: DesignObject[], g: SideGeometry, edges: CanvasEdges | undefined, s: ArtSettings, maxPx = 1200): Promise<HTMLCanvasElement> {
  const z = g.zone
  const all = await drawRect(objects, z, s, maxPx)
  // a round or a rounded product: the corners outside the bleed are not printed
  if (g.blank && (g.blank.round || g.blank.radius > 0)) {
    const ctx = all.getContext('2d')!
    const k = all.width / z.w
    ctx.save()
    ctx.globalCompositeOperation = 'destination-in'
    ctx.scale(k, k)
    ctx.translate(-z.x, -z.y)
    ctx.fill(new Path2D(shapePath(blankShape(g.blank, g.blank.bleedMm))))
    ctx.restore()
  }
  const wrap = g.canvas?.wrapMm ?? 0
  if (!wrap || !edges || edges.mode === 'image') return all
  const k = all.width / z.w
  const [c, ctx] = canvasOf(all.width, all.height)
  const [m, w, h] = [wrap * k, g.widthMm * k, g.bottomMm * k]
  if (edges.mode === 'color') {
    ctx.fillStyle = edges.color
    ctx.fillRect(0, 0, c.width, c.height)
    // the face itself stays as it is, white under a transparent picture
    ctx.clearRect(m, m, w, h)
  } else
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.save()
      ctx.translate(dx ? (dx < 0 ? 2 * m : 2 * m + 2 * w) : 0, dy ? (dy < 0 ? 2 * m : 2 * m + 2 * h) : 0)
      ctx.scale(dx ? -1 : 1, dy ? -1 : 1)
      ctx.drawImage(all, m, m, w, h, m, m, w, h)
      ctx.restore()
    }
  ctx.drawImage(all, m, m, w, h, m, m, w, h)
  return c
}

/** one print on a transparent background, exactly its frame */
export async function drawPrint(p: Print, g: SideGeometry, edges: CanvasEdges | undefined, s: ArtSettings, maxPx = 800): Promise<string> {
  const c = g.sheet ? await drawField(p.objects, g, edges, s, maxPx) : await drawRect(p.objects, p.rect, s, maxPx)
  return c.toDataURL('image/png')
}

async function drawObject(ctx: CanvasRenderingContext2D, o: DesignObject, s: { fonts: DesignFont[]; halftone: { minDotMm: number } }) {
  if (o.type === 'text') {
    const font = fontOf(s.fonts, o.fontId)
    const l = layoutText(o, font)
    ctx.fillStyle = o.color
    ctx.font = `${font.weight} ${l.fontSize}px "${font.family}"`
    for (const r of l.runs) {
      ctx.save()
      ctx.translate(r.x, r.y)
      ctx.rotate((r.rot * Math.PI) / 180)
      ctx.fillText(r.text, 0, 0)
      ctx.restore()
    }
  } else if (isSticker(o)) {
    const img = await loadImage(pictureUrl(o))
    const at = stickerShape({ ...o, x: 0, y: 0 }, STICKER_BLEED)
    const k = Math.max(at.w / img.naturalWidth, at.h / img.naturalHeight)
    const [w, h] = [img.naturalWidth * k, img.naturalHeight * k]
    ctx.clip(new Path2D(shapePath(at)))
    ctx.drawImage(img, -w / 2, -h / 2, w, h)
  } else if (o.type === 'image') {
    ctx.drawImage(o.halftone ? await drawHalftone(pictureUrl(o), o.w, o.h, o.halftone, s.halftone.minDotMm) : await loadImage(pictureUrl(o)), -o.w / 2, -o.h / 2, o.w, o.h)
  } else if (o.file) {
    const img = await loadImage(o.file.url)
    const r = contain(o.w, o.h, img.naturalWidth, img.naturalHeight)
    ctx.drawImage(img, -r.w / 2, -r.h / 2, r.w, r.h)
  }
}
