/** A photo of a shirt from a file: the background is removed, the picture is cut to the shirt and made smaller. */
import { removeBackground, uploadDesignFile } from '@/features/designer/api'
import { REAL_LAYOUTS } from '@/lib/env'

import { uploadGarmentPhoto } from './api'
import { guessMarks, PHOTO_GAP } from './model/photo'
import type { GarmentPhoto } from './types'

const MAX_PX = 1600
/** the shirt never fills the whole picture: opaque corners mean a background */
const ALPHA = 24

async function pixels(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  const k = Math.min(1, MAX_PX / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * k)
  canvas.height = Math.round(img.naturalHeight * k)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data }
}
type Pixels = Awaited<ReturnType<typeof pixels>>

const hasBackground = ({ canvas: { width: w, height: h }, data }: Pixels) => [0, w - 1, (h - 1) * w, h * w - 1].filter((i) => data[i * 4 + 3] > ALPHA).length > 1

function frame({ canvas: { width: w, height: h }, data }: Pixels) {
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3] > ALPHA) {
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

const blobOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('empty'))), 'image/webp', 0.9))

/** throws ApiError when the file is wrong or the background stays */
export async function preparePhoto(file: File, size: string): Promise<GarmentPhoto> {
  const uploaded = await uploadDesignFile(file, () => undefined)
  let picture = await pixels(uploaded.url)
  if (hasBackground(picture)) picture = await pixels((await removeBackground(uploaded.id)).url)
  const shirt = frame(picture)
  if (!shirt || shirt.w < 200) throw new Error('empty')
  const gap = PHOTO_GAP
  const out = document.createElement('canvas')
  out.width = shirt.w + 2 * gap
  out.height = shirt.h + 2 * gap
  out.getContext('2d')!.drawImage(picture.canvas, gap - shirt.x, gap - shirt.y)
  // the samples keep the photo in the template itself
  const url = REAL_LAYOUTS ? await uploadGarmentPhoto(await blobOf(out), `${file.name.replace(/\.[^.]+$/, '')}.webp`) : out.toDataURL('image/webp', 0.9)
  return { url, name: file.name, pxW: out.width, pxH: out.height, size, placed: {}, marks: guessMarks({ x: gap, y: gap, w: shirt.w, h: shirt.h }) }
}
