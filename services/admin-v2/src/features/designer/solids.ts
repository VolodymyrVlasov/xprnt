/** A cup and a stretched canvas that can be turned, drawn on a plain canvas: no 3D library is needed for a cylinder and a box. */
import type { SideGeometry } from './model/garment'
import { circumference } from './model/garment'

const TILT = 0.2
const LINE = '#a1a1aa'

/** the design as one sheet: the field of a cup, or the face of a canvas with its folded edges */
export type Sheet = HTMLCanvasElement | HTMLImageElement
const sizeOfSheet = (s: Sheet) => (s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height])

function clear(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
}

/** `yaw` 0 — the middle of the print looks at the viewer; plus — the cup is turned so that its right part is seen, the handle is on the right */
export function drawCup(ctx: CanvasRenderingContext2D, g: SideGeometry, sheet: Sheet | null, yaw: number, thumb = false) {
  const cup = g.cup!
  clear(ctx)
  const { width: W, height: H } = ctx.canvas
  const r = cup.diameterMm / 2
  const ry = r * TILT
  const reach = r * 0.62
  const k = Math.min(W / (2 * (r + reach) + 6), H / (cup.heightMm + 2 * ry + (thumb ? 4 : 16)))
  ctx.setTransform(k, 0, 0, k, W / 2, (H - (cup.heightMm + (thumb ? 0 : 6)) * k) / 2)
  const h = cup.heightMm
  const line = thumb ? 2 : 0.5
  ctx.lineWidth = line
  ctx.strokeStyle = LINE

  if (!thumb) {
    const s = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.25)
    s.addColorStop(0, 'rgb(0 0 0 / .28)')
    s.addColorStop(1, 'rgb(0 0 0 / 0)')
    ctx.save()
    ctx.translate(0, h + ry * 0.6)
    ctx.scale(1, TILT * 1.1)
    ctx.fillStyle = s
    ctx.fillRect(-r * 1.3, -r * 1.3, r * 2.6, r * 2.6)
    ctx.restore()
  }

  // the handle is opposite to the middle of the print
  const at = Math.PI - yaw
  const [hs, hc] = [Math.sin(at), Math.cos(at)]
  const handle = () => {
    const x = (out: number) => hs * (r - 1.5 + out)
    const y = (part: number) => h * part + hc * ry
    const path = new Path2D()
    path.moveTo(x(0), y(0.18))
    path.bezierCurveTo(x(reach * 0.75), y(0.12), x(reach * 1.12), y(0.24), x(reach), y(0.48))
    path.bezierCurveTo(x(reach * 0.9), y(0.7), x(reach * 0.5), y(0.79), x(0), y(0.79))
    const wide = h * 0.1
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = LINE
    ctx.lineWidth = wide + 2 * line
    ctx.stroke(path)
    ctx.strokeStyle = cup.handle
    ctx.lineWidth = wide
    ctx.stroke(path)
    ctx.strokeStyle = LINE
    ctx.lineWidth = line
  }
  if (hc <= 0) handle()

  // the wall
  const wall = new Path2D()
  wall.moveTo(-r, 0)
  wall.lineTo(-r, h)
  wall.ellipse(0, h, r, ry, 0, Math.PI, 0, true)
  wall.lineTo(r, 0)
  wall.ellipse(0, 0, r, ry, 0, 0, Math.PI, false)
  ctx.fillStyle = '#ffffff'
  ctx.fill(wall)
  if (sheet) {
    const [sw, sh] = sizeOfSheet(sheet)
    ctx.save()
    ctx.clip(wall)
    const step = 1 / k
    for (let x = -r + step / 2; x < r; x += step) {
      const a = Math.asin(Math.max(-1, Math.min(1, x / r)))
      // millimetres along the wall from the middle of the print
      const u = (yaw + a) * r
      const c = circumference(cup)
      const m = u - Math.round(u / c) * c
      const part = m / cup.printWidthMm + 0.5
      if (part < 0 || part >= 1) continue
      // the edge of the wall is seen at an angle: more of the sheet goes into one column
      const wide = Math.max(1, (step / Math.max(0.05, Math.cos(a)) / cup.printWidthMm) * sw)
      ctx.drawImage(sheet, Math.max(0, Math.min(sw - wide, part * sw - wide / 2)), 0, wide, sh, x - step / 2, g.originY + Math.cos(a) * ry, step * 1.6, cup.printHeightMm)
    }
    ctx.restore()
  }
  const light = ctx.createLinearGradient(-r, 0, r, 0)
  for (const [p, c] of [[0, 'rgb(0 0 0 / .3)'], [0.12, 'rgb(0 0 0 / .1)'], [0.3, 'rgb(255 255 255 / .28)'], [0.42, 'rgb(255 255 255 / 0)'], [0.75, 'rgb(0 0 0 / .05)'], [1, 'rgb(0 0 0 / .32)']] as const) light.addColorStop(p, c)
  ctx.fillStyle = light
  if (!thumb) ctx.fill(wall)
  ctx.stroke(wall)

  // the mouth
  const ring = (kx: number, fill: string) => {
    ctx.beginPath()
    ctx.ellipse(0, 0, r * kx, ry * kx, 0, 0, 2 * Math.PI)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.stroke()
  }
  ring(1, '#ffffff')
  ring(0.94, cup.inside)
  if (!thumb) {
    ctx.save()
    ctx.clip()
    const deep = ctx.createLinearGradient(0, -ry, 0, ry)
    deep.addColorStop(0, 'rgb(0 0 0 / .32)')
    deep.addColorStop(1, 'rgb(0 0 0 / .02)')
    ctx.fillStyle = deep
    ctx.fillRect(-r, -ry, 2 * r, 2 * ry)
    ctx.restore()
  }
  if (hc > 0) handle()
}

export const CUP_TURN = Math.PI / 2
export const MAX_CANVAS_TURN = 1.25

/** the canvas on a wall; `yaw` plus — its right edge is seen */
export function drawStretched(ctx: CanvasRenderingContext2D, g: SideGeometry, sheet: Sheet | null, yaw: number, thumb = false) {
  const { width: w, height: h, wrapMm } = g.canvas!
  clear(ctx)
  const { width: W, height: H } = ctx.canvas
  const depth = Math.max(wrapMm, Math.max(w, h) * 0.004)
  const k = Math.min(W / (w + depth), H / h) * (thumb ? 0.94 : 0.8)
  const a = Math.max(-MAX_CANVAS_TURN, Math.min(MAX_CANVAS_TURN, yaw))
  const [c, s] = [Math.cos(a), Math.abs(Math.sin(a))]
  // the far edge goes up a little, as if it was seen from the side
  const lean = Math.sin(a) * 0.05
  const total = w * c + depth * s
  const left = a >= 0 ? -total / 2 : -total / 2 + depth * s
  const [sw, sh] = sheet ? sizeOfSheet(sheet) : [0, 0]
  const px = sheet ? sw / (w + 2 * wrapMm) : 0
  const base = (x: number, sx: number, slope: number, y = 0) => ctx.setTransform(k * sx, k * slope, 0, k, W / 2 + x * k, H / 2 - (h / 2 - y) * k)

  if (!thumb) {
    base(left, c, lean)
    ctx.shadowColor = 'rgb(0 0 0 / .35)'
    ctx.shadowBlur = 26 * k
    ctx.shadowOffsetX = (a >= 0 ? -10 : 10) * k
    ctx.shadowOffsetY = 14 * k
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.shadowColor = 'transparent'
  }
  base(left, c, lean)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  if (sheet) ctx.drawImage(sheet, wrapMm * px, wrapMm * px, w * px, h * px, 0, 0, w, h)
  ctx.strokeStyle = LINE
  ctx.lineWidth = (thumb ? 2 : 0.8) / k
  if (thumb) ctx.strokeRect(0, 0, w, h)

  if (s > 0.02 && wrapMm) {
    // the right edge goes on from the face, the left one ends at it
    const right = a >= 0
    base(right ? left + w * c : left - depth * s, s, right ? -0.08 : 0.08, right ? lean * w : -0.08 * depth)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, depth, h)
    if (sheet) ctx.drawImage(sheet, right ? sw - wrapMm * px : 0, wrapMm * px, wrapMm * px, sh - 2 * wrapMm * px, 0, 0, depth, h)
    ctx.fillStyle = 'rgb(0 0 0 / .18)'
    ctx.fillRect(0, 0, depth, h)
  }
}
