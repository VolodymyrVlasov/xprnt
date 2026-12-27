/** What the connected program «Растр для футболок» does in the mock: a rotated grid of dots, the size follows the darkness. */
import type { ModuleValues } from '@/features/modules/types'

const MAX_PX = 1400
/** the program does not know the size of the print: a picture is taken as 200 mm wide */
const WIDTH_MM = 200

export async function drawDots(file: Blob, v: ModuleValues): Promise<Blob | null> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, MAX_PX / Math.max(bmp.width, bmp.height))
  const [w, h] = [Math.round(bmp.width * k), Math.round(bmp.height * k)]
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)
  ctx.clearRect(0, 0, w, h)
  if (!v.transparent) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
  }
  const step = Math.max(3, (Number(v.stepMm) / WIDTH_MM) * w)
  const a = (Number(v.angle) * Math.PI) / 180
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  const n = Math.ceil(Math.hypot(w, h) / 2 / step)
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const x = w / 2 + (i * cos - j * sin) * step
      const y = h / 2 + (i * sin + j * cos) * step
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const p = (Math.floor(y) * w + Math.floor(x)) * 4
      const ink = (data[p + 3] / 255) * (1 - (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255)
      if (ink < 0.04) continue
      const r = (Math.sqrt(ink) * step) / Math.SQRT2
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(a)
      ctx.fillStyle = `rgb(${data[p]} ${data[p + 1]} ${data[p + 2]})`
      ctx.beginPath()
      if (v.shape === 'square') ctx.rect(-r, -r, 2 * r, 2 * r)
      else if (v.shape === 'line') ctx.rect(-step / 2, -r, step, 2 * r)
      else ctx.ellipse(0, 0, r, v.shape === 'ellipse' ? r * 0.65 : r, 0, 0, 2 * Math.PI)
      ctx.fill()
      ctx.restore()
    }
  return new Promise((ok) => canvas.toBlob(ok, 'image/png'))
}
