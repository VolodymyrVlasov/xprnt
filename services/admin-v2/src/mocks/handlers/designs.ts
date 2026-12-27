import { http, HttpResponse } from 'msw'

import type { Design, DesignBody, DesignFile, DesignFont, DesignSettings, FilePreflight, Halftone } from '@/features/designer/types'
import { HALFTONE_ID, type ModuleValues } from '@/features/modules/types'

import { cutBackground } from '../cutBackground'
import { drawDots } from '../drawDots'
import { settingsStore } from '../settingsStore'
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

/** the settings with what the modules give */
function designSettings(): DesignSettings {
  const { settings, modules } = settingsStore.get()
  const v = modules.find((m) => m.id === HALFTONE_ID)!.values
  return {
    ...settings,
    halftone: { shape: v.shape as Halftone['shape'], stepMm: Number(v.stepMm), angle: Number(v.angle), color: v.colors === 'single' ? '#1f4e46' : null, minStepMm: Number(v.minStepMm), maxStepMm: 20, minDotMm: Number(v.minDotMm) },
    effects: modules.filter((m) => m.place === 'image' && m.enabled).map(({ id, name, params, values }) => ({ id, name, params, values })),
  }
}

/** «Bebas Neue», «жирний» from BebasNeue-Bold.ttf; the server will read them from the file */
const STYLES: [RegExp, string, number][] = [
  [/semi ?bold/i, 'Напівжирний', 600],
  [/extra ?bold|black|heavy/i, 'Надзвичайно жирний', 800],
  [/bold/i, 'Жирний', 700],
  [/medium/i, 'Середній', 500],
  [/light|thin/i, 'Тонкий', 300],
  [/regular|variable.*$/i, 'Звичайний', 400],
]
async function readFont(file: File): Promise<DesignFont | null> {
  const id = crypto.randomUUID()
  const family = `xprnt-${id}`
  const face = new FontFace(family, await file.arrayBuffer())
  if (!(await face.load().catch(() => null))) return null
  document.fonts.add(face)
  // a letter that is not in the font is drawn by the fallback, so two fallbacks give two widths
  const ctx = document.createElement('canvas').getContext('2d')!
  const width = (letter: string, fallback: string) => ((ctx.font = `100px "${family}", ${fallback}`), ctx.measureText(letter).width)
  const ukrainian = [...'ҐґЄєІіЇїЖжЩщ'].every((l) => width(l, 'monospace') === width(l, 'serif'))
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ')
  const style = STYLES.find(([re]) => re.test(base))
  const name = base.replace(style?.[0] ?? /$^/, '').replace(/([a-zа-яіїєґ])([A-ZА-ЯІЇЄҐ])/g, '$1 $2').replace(/\s+/g, ' ').trim()
  const url = await new Promise<string>((ok) => {
    const reader = new FileReader()
    reader.onload = () => ok(String(reader.result))
    reader.readAsDataURL(file)
  })
  return { id, name: name || 'Шрифт', family, weight: style?.[2] ?? 400, styles: style?.[1] ?? 'Звичайний', ukrainian, enabled: ukrainian, url }
}
const usesFont = (d: Design, id: string) => Object.values(d.sides).some((all) => all.some((o) => o.type === 'text' && o.fontId === id))

/** a vector picture has no resolution: its proportions and the size in millimetres are enough */
async function svgSize(file: File): Promise<{ width: number; height: number } | null> {
  const img = new Image()
  img.src = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }))
  return img.decode().then(() => ({ width: img.naturalWidth || 300, height: img.naturalHeight || 300 }), () => null)
}
const PX_MM = 25.4 / 96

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

async function withoutBackground(file: Blob): Promise<Blob | null> {
  const bmp = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0)
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const share = cutBackground(img.data, canvas.width, canvas.height)
  if (share < 0.02 || share > 0.98) return null
  ctx.putImageData(img, 0, 0)
  return new Promise((ok) => canvas.toBlob(ok, 'image/png'))
}

export const designHandlers = [
  http.get(`${API}/designs/settings`, handle(() => HttpResponse.json(designSettings()))),
  http.put(
    `${API}/designs/settings`,
    handle(async ({ request, user }) => {
      if (user.role.role !== 'admin') return error(403, 'Недостатньо прав')
      const { effects: _effects, halftone: _halftone, ...next } = (await request.json()) as DesignSettings
      const gone = settingsStore.get().settings.fonts.find((f) => !next.fonts.some((x) => x.id === f.id) && [...designs.values()].some((d) => usesFont(d, f.id)))
      if (gone) return error(409, `Шрифт «${gone.name}» є в збереженому дизайні. Його можна лише вимкнути.`)
      if (!next.fonts.some((f) => f.id === next.defaultFontId && f.enabled)) return error(422, 'Типовий шрифт має бути ввімкнений')
      settingsStore.set({ settings: next })
      return HttpResponse.json(designSettings())
    }),
  ),

  /** the font is read and stored; it gets into the editor when the settings are saved */
  http.post(
    `${API}/designs/fonts`,
    handle(async ({ request, user }) => {
      if (user.role.role !== 'admin') return error(403, 'Недостатньо прав')
      const file = (await request.formData()).get('file')
      const font = file instanceof File ? await readFont(file) : null
      return font ? HttpResponse.json(font, { status: 201 }) : error(422, 'Не вдалося прочитати шрифт. Потрібен файл TTF, OTF, WOFF або WOFF2.')
    }),
  ),

  http.get(`${API}/designs/files`, handle(() => HttpResponse.json([...files.values()].map(open).reverse()))),

  http.post(
    `${API}/designs/files`,
    handle(async ({ request }) => {
      const file = (await request.formData()).get('file')
      if (!(file instanceof File)) return error(422, 'Файл не отримано')
      const { files: rules } = designSettings()
      const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
      if (!rules.formats.includes(ext)) return error(422, `Формат ${ext.toUpperCase()} не підтримується. Збережіть файл як PDF.`)
      if (file.size > rules.maxMb * 1024 * 1024) return error(413, `Файл більший за ${rules.maxMb} МБ`)
      const pdf = ext === 'pdf'
      const svg = ext === 'svg'
      const blob: Blob = pdf ? pdfPage(file.name) : svg ? new Blob([file], { type: 'image/svg+xml' }) : file
      let px: { width: number; height: number } | null = null
      if (!pdf) {
        px = svg ? await svgSize(file) : await createImageBitmap(file).catch(() => null)
        if (!px) return error(422, 'Не вдалося прочитати файл. Збережіть його ще раз як PNG або JPG.')
      }
      const f = { id: crypto.randomUUID(), name: file.name, size: file.size, url: URL.createObjectURL(blob), pxW: svg ? null : (px?.width ?? null), pxH: svg ? null : (px?.height ?? null), wMm: pdf ? PDF_MM.w : svg ? px!.width * PX_MM : null, hMm: pdf ? PDF_MM.h : svg ? px!.height * PX_MM : null, blob }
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
      const blob = f.pxW === null ? null : await withoutBackground(f.blob)
      return blob ? HttpResponse.json({ url: URL.createObjectURL(blob) }) : error(422, 'Не вдалося відокремити фон')
    }),
  ),

  /** a connected program works on the original and gives a new picture */
  http.post(
    `${API}/modules/:id/run`,
    handle(async ({ params, request }) => {
      const m = settingsStore.get().modules.find((x) => x.id === params.id)
      if (!m || m.place !== 'image' || !m.enabled) return error(404, 'Модуль не підключено')
      const { fileId, values } = (await request.json()) as { fileId: string; values: ModuleValues }
      const f = files.get(fileId)
      if (!f) return error(404, 'Файл не знайдено')
      const blob = f.pxW === null ? null : m.params.length ? await drawDots(f.blob, values) : await withoutBackground(f.blob)
      return blob ? HttpResponse.json({ url: URL.createObjectURL(blob) }) : error(422, `«${m.name}» не може обробити цей файл`)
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
      const { sides, edges } = (await request.json()) as DesignBody
      const d: Design = { id: String(params.id), sides, ...(edges ? { edges } : {}), updatedAt: new Date().toISOString() }
      designs.set(d.id, d)
      return HttpResponse.json(d)
    }),
  ),
]
