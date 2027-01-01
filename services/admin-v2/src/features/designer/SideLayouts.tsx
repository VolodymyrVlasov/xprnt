import { useQuery } from '@tanstack/react-query'
import { Check, CircleAlert, LoaderCircle, Pencil, Ruler, TriangleAlert, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { designOutdated, designPlaces, designScene, placeId, placeName } from '@/features/constructor/model/places'
import type { SourceIndex } from '@/features/constructor/model/sources'
import type { CalcValues, DesignLayout, PlaceValue, Product } from '@/features/constructor/types'
import { useGarmentTemplates } from '@/features/garments/api'
import { fileSize, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import { getDesign, preflightFile, uploadDesignFile, useDesignSettings } from './api'
import { finishDesign } from './finish'
import { loadFonts } from './fonts'
import { type SideGeometry, sidesOf } from './model/garment'
import { framesOf, layoutReady } from './model/layouts'
import { allPrints, goodDpi, putFile } from './model/objects'
import { SideThumb } from './SideThumb'
import type { DesignBody, DesignSettings, DesignSides, FrameObject } from './types'

/** the picture of a print: the product with its low resolution preview */
function Thumb({ g, place, url, settings, size }: { g: SideGeometry; place: PlaceValue; url?: string; settings: DesignSettings; size: number }) {
  const objects = useMemo(() => {
    const file = url ? { id: '', name: '', size: 0, url, pxW: null, pxH: null, wMm: null, hMm: null, preflight: null } : null
    const z = g.zone
    // the preview of a cup or a canvas is its whole field
    if (g.sheet) return file ? [{ id: g.key, type: 'frame', file, x: 0, y: z.y + z.h / 2, w: z.w, h: z.h, rot: 0 } satisfies FrameObject] : []
    return (framesOf([place], new Map([[g.key, g]]))[g.key] ?? []).map((o) => (o.type === 'frame' ? { ...o, file } : o))
  }, [g, place, url])
  return <SideThumb g={g} objects={objects} settings={settings} size={size} />
}

/** the picture of an order line: its first print */
export function DesignThumb({ values }: { values: CalcValues }) {
  const settings = useDesignSettings()
  const templates = useGarmentTemplates()
  const { design } = values
  const place = values.places?.[0] ?? design?.layouts[0]
  const geometry = useMemo(() => (templates.data ? sidesOf(design?.scene, templates.data) : null), [design?.scene, templates.data])
  const g = place && geometry?.get(place.key)
  if (!settings.data || !place || !g) return null
  return <Thumb g={g} place={{ width: 0, height: 0, ...place }} url={design?.previews[placeId(place)]} settings={settings.data} size={48} />
}

/** «Макети» of goods and canvases (Calc-Layout-Shirt): a row for every print. The same files as in the editor. */
export default function SideLayouts({ product, ix, values, locked, onChange, onPlace }: { product: Product; ix: SourceIndex; values: CalcValues; locked?: boolean; onChange: (p: Pick<CalcValues, 'places' | 'design'>) => void; onPlace?: () => void }) {
  const settings = useDesignSettings()
  const templates = useGarmentTemplates().data
  // the fonts of the design are needed to draw its preview again
  const fonts = useQuery({ queryKey: ['designs', 'fonts'], enabled: Boolean(settings.data), staleTime: Infinity, queryFn: () => loadFonts(settings.data!.fonts).then(() => true) })
  const [busy, setBusy] = useState<string | null>(null)
  const s = settings.data
  const scene = useMemo(() => designScene(product, values, ix), [product, values, ix])
  const geometry = useMemo(() => (templates ? sidesOf(scene, templates) : null), [scene, templates])
  const places = designPlaces(product, values, ix) ?? []
  const outdated = designOutdated(product, values, ix)

  /** the design is taken from the server, one print is changed, its size follows the file */
  const setFile = async (place: PlaceValue, file: File | null) => {
    if (!s || !geometry || !scene) return
    const id = placeId(place)
    const g = geometry.get(place.key)
    if (!g) return
    setBusy(id)
    try {
      const saved = values.design ? await getDesign(values.design.id).catch(() => null) : null
      const body: DesignBody = saved ? { sides: saved.sides, ...(saved.edges ? { edges: saved.edges } : {}) } : { sides: framesOf(values.places ?? [], geometry, values.design) }
      const side = body.sides[place.key] ?? []
      // the print is one rectangle here: a design of several objects is changed only in the editor
      const old = allPrints(body.sides, geometry, s.joinMm).find((p) => placeId(p) === id)?.objects.find((o): o is FrameObject => o.type === 'frame') ?? null
      let next: FrameObject | null = null
      if (file) {
        const up = await uploadDesignFile(file, () => undefined)
        const preflight = await preflightFile(up.id).catch(() => null)
        next = putFile(old, { ...up, preflight }, g, s.minDpi)
      } else if (old && !g.sheet) next = { ...old, file: null }
      const sides: DesignSides = { ...body.sides, [place.key]: old ? side.flatMap((o) => (o !== old ? [o] : next ? [next] : [])) : next ? [...side, next] : side }
      if (!Object.values(sides).some((all) => all.length)) return onChange({ places: [], design: null })
      onChange(await finishDesign(crypto.randomUUID(), { ...body, sides }, geometry, scene, s))
    } catch (e) {
      toast.error((e as Error).message || 'Не вдалося зберегти макет')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="flex min-h-9 items-center justify-between">
        <span className="anno">
          Макети · {places.length} {plural(places.length, ['нанесення', 'нанесення', 'нанесень'])}
        </span>
        {!locked && onPlace && (
          <Button variant="ghost" size="sm" onClick={onPlace}>
            <Ruler />
            {values.design || values.places?.length ? 'Змінити розміщення' : 'Додати дизайн'}
          </Button>
        )}
      </div>
      {outdated && (
        <p className="m-0 flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">
          <TriangleAlert className="size-4 flex-none" />
          Розмір виробу змінився, перевірте розміщення
        </p>
      )}
      {places.map((p) => {
        const id = placeId(p)
        const g = geometry?.get(p.key)
        return (
          <SideRow
            key={id}
            name={placeName(p, places)}
            place={p}
            layout={values.design?.layouts.find((l) => placeId(l) === id)}
            thumb={s && g && <Thumb g={g} place={p} url={values.design?.previews[id]} settings={s} size={60} />}
            goodDpi={s && g ? goodDpi(g, s) : 0}
            accept={s?.files.formats.map((f) => `.${f}`).join(',')}
            locked={locked}
            busy={busy === id}
            // one change at a time: each of them saves the whole design
            frozen={busy !== null || !fonts.data || !geometry}
            onFile={(f) => void setFile(p, f)}
            onOpen={onPlace}
          />
        )
      })}
    </>
  )
}

function SideRow({ name, place, layout, thumb, goodDpi, accept, locked, busy, frozen, onFile, onOpen }: { name: string; place: PlaceValue; layout?: DesignLayout; thumb: React.ReactNode; goodDpi: number; accept?: string; locked?: boolean; busy: boolean; frozen: boolean; onFile: (f: File | null) => void; onOpen?: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const size = `${place.width} × ${place.height} мм`
  const ready = layoutReady(layout)
  const pick = () => input.current?.click()
  const open = !locked && !frozen
  return (
    <div role="group" aria-label={name} className="flex items-center gap-3 rounded-md border px-3 py-2.5">
      {ready && !locked && onOpen ? (
        <button type="button" aria-label={`Відкрити в редакторі: ${name}`} title="Відкрити в редакторі" onClick={onOpen} className="grid size-[72px] flex-none cursor-pointer place-items-center rounded-md border bg-muted p-0 hover:border-ring">
          {thumb}
        </button>
      ) : (
        <div className="grid size-[72px] flex-none place-items-center rounded-md border bg-muted">{thumb}</div>
      )}
      <div className={cn('flex min-w-0 flex-col gap-0.5', ready ? 'flex-1' : 'w-[150px] flex-none')}>
        <span className={cn(!ready && 'flex flex-col gap-0.5')}>
          <b className="font-semibold">{name}</b> <span className="num text-xs text-muted-foreground">{size}</span>
        </span>
        {layout?.files.map((f) => {
          const low = f.dpi !== null && f.dpi < goodDpi
          return (
            <div key={f.id} className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-primary" title={f.name}>
                {f.name}
              </span>
              <span className="flex flex-wrap items-center gap-x-2.5 text-[13px]">
                {f.preflight &&
                  (f.preflight.ok ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <Check className="size-3.5" />
                      Префлайт пройдено
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-destructive">
                      <CircleAlert className="size-3.5" />
                      {f.preflight.warnings.join('; ')}
                    </span>
                  ))}
                <span className="num inline-flex items-center gap-1 text-xs text-muted-foreground">
                  {fileSize(f.size)} · {low && <TriangleAlert className="size-3.5 text-warning" aria-label="Низька якість" />}
                  {f.dpi === null ? 'вектор' : `${f.dpi} dpi`}
                  {f.preflight?.colorModel && ` · ${f.preflight.colorModel}`}
                </span>
                {f.preflight && (
                  <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary" onClick={() => notImplemented('Повний звіт префлайту')}>
                    Повний звіт ›
                  </button>
                )}
              </span>
            </div>
          )
        })}
        {Boolean(layout?.extras.length) && <span className="truncate text-xs text-muted-foreground">+ {layout!.extras.join(', ')}</span>}
      </div>
      {ready ? (
        // a ready print is changed in the editor
        !locked &&
        onOpen && (
          <Button variant="ghost" size="sm" onClick={onOpen}>
            <Pencil />
            Замінити макет
          </Button>
        )
      ) : locked ? (
        <span className="text-muted-foreground">Макет не додано</span>
      ) : (
        <button
          type="button"
          disabled={!open}
          onClick={pick}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            if (open && e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0])
          }}
          className={cn('flex min-h-[46px] flex-1 cursor-pointer items-center gap-3 rounded-md border-[1.5px] border-dashed border-input bg-background px-4 text-left', over && 'border-primary bg-primary/6')}
        >
          {busy ? <LoaderCircle className="size-[18px] animate-spin" /> : <Upload className="size-[18px]" />}
          <span>
            <b className="font-medium">Перетягніть макет</b> або <span className="text-primary">виберіть файл</span>
          </span>
        </button>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        aria-label={`Файл макета: ${name}`}
        onChange={(e) => {
          if (e.target.files?.[0]) onFile(e.target.files[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
