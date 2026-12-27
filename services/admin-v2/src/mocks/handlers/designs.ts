import { http, HttpResponse } from 'msw'

import type { Design, DesignFile, DesignSides, FilePreflight } from '@/features/designer/types'

import { cutBackground } from '../cutBackground'
import { designSettings } from '../data/designs'
import { API, error, handle } from './utils'

/** drafts and files of this tab: they live until the page is reloaded */
const designs = new Map<string, Design>()
const files = new Map<string, DesignFile & { blob: Blob }>()
const open = ({ blob: _blob, ...f }: DesignFile & { blob: Blob }): DesignFile => f

/** the browser cannot read a PDF: the mock shows a page instead of its content, design-service will render it */
const PDF_MM = { w: 210, h: 297 }
const pdfPage = (name: string) =>
  new Blob(
    [
      `<svg xmlns="http://www.w3.org/2000/svg" width="1050" height="1485" viewBox="0 0 210 297"><rect x=".5" y=".5" width="209" height="296" fill="#fff" stroke="#a1a1aa"/><text x="105" y="140" font-family="sans-serif" font-size="30" font-weight="700" text-anchor="middle" fill="#3f3f46">PDF</text><text x="105" y="162" font-family="sans-serif" font-size="9" text-anchor="middle" fill="#52525b">${name.replace(/[<>&]/g, '')}</text></svg>`,
    ],
    { type: 'image/svg+xml' },
  )

/** nothing but transparent pixels, looked at on a small copy */
async function isEmpty(blob: Blob) {
  const bmp = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(bmp.width, 200)
  canvas.height = Math.min(bmp.height, 200)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data.every((v, i) => i % 4 !== 3 || v === 0)
}

export const designHandlers = [
  http.get(`${API}/designs/settings`, handle(() => HttpResponse.json(designSettings))),

  http.get(`${API}/designs/files`, handle(() => HttpResponse.json([...files.values()].map(open).reverse()))),

  http.post(
    `${API}/designs/files`,
    handle(async ({ request }) => {
      const file = (await request.formData()).get('file')
      if (!(file instanceof File)) return error(422, 'Файл не отримано')
      const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
      if (!designSettings.files.formats.includes(ext)) return error(422, `Формат ${ext.toUpperCase()} не підтримується. Збережіть файл як PDF.`)
      if (file.size > designSettings.files.maxMb * 1024 * 1024) return error(413, `Файл більший за ${designSettings.files.maxMb} МБ`)
      const pdf = ext === 'pdf'
      const blob = pdf ? pdfPage(file.name) : file
      let px: { width: number; height: number } | null = null
      if (!pdf) {
        px = await createImageBitmap(file).catch(() => null)
        if (!px) return error(422, 'Не вдалося прочитати файл. Збережіть його ще раз як PNG або JPG.')
      }
      const f = { id: crypto.randomUUID(), name: file.name, size: file.size, url: URL.createObjectURL(blob), pxW: px?.width ?? null, pxH: px?.height ?? null, wMm: pdf ? PDF_MM.w : null, hMm: pdf ? PDF_MM.h : null, blob }
      files.set(f.id, f)
      return HttpResponse.json(open(f), { status: 201 })
    }),
  ),

  /** the file by itself; the resolution depends on the size of the print and is counted by the editor */
  http.post(
    `${API}/designs/files/:id/preflight`,
    handle(async ({ params }) => {
      const f = files.get(String(params.id))
      if (!f) return error(404, 'Файл не знайдено')
      if (f.pxW === null) return HttpResponse.json({ ok: true, colorModel: 'CMYK', pages: 1, warnings: [] } satisfies FilePreflight)
      const empty = await isEmpty(f.blob)
      return HttpResponse.json({ ok: !empty, colorModel: 'RGB', pages: 1, warnings: empty ? ['Порожнє зображення'] : [] } satisfies FilePreflight)
    }),
  ),

  http.post(
    `${API}/designs/files/:id/remove-background`,
    handle(async ({ params }) => {
      const f = files.get(String(params.id))
      if (!f) return error(404, 'Файл не знайдено')
      const fail = () => error(422, 'Не вдалося відокремити фон')
      if (f.pxW === null) return fail()
      const bmp = await createImageBitmap(f.blob)
      const canvas = document.createElement('canvas')
      canvas.width = bmp.width
      canvas.height = bmp.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bmp, 0, 0)
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const share = cutBackground(img.data, canvas.width, canvas.height)
      if (share < 0.02 || share > 0.98) return fail()
      ctx.putImageData(img, 0, 0)
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))
      return blob ? HttpResponse.json({ url: URL.createObjectURL(blob) }) : fail()
    }),
  ),

  http.get(
    `${API}/designs/:id`,
    handle(({ params }) => {
      const d = designs.get(String(params.id))
      return d ? HttpResponse.json(d) : error(404, 'Дизайн не знайдено')
    }),
  ),

  /** a draft is saved without a registration: the id is given by the client */
  http.put(
    `${API}/designs/:id`,
    handle(async ({ params, request }) => {
      const { sides } = (await request.json()) as { sides: DesignSides }
      const d: Design = { id: String(params.id), sides, updatedAt: new Date().toISOString() }
      designs.set(d.id, d)
      return HttpResponse.json(d)
    }),
  ),
]
