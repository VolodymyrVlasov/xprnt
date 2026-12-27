import { useQuery } from '@tanstack/react-query'
import { Check, CircleAlert, LoaderCircle, Ruler, Trash2, TriangleAlert, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { getParam } from '@/features/constructor/model/params'
import type { CalcValues, DesignLayout, DesignRef, PlaceItem, PlaceKey, PlaceValue, Product } from '@/features/constructor/types'
import { useGarmentTemplates } from '@/features/garments/api'
import { shapeOfItem } from '@/features/garments/model/template'
import type { GarmentTemplate } from '@/features/garments/types'
import { fileSize, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import { getDesign, preflightFile, uploadDesignFile, useDesignSettings } from './api'
import { IconButton } from './fields'
import { finishDesign } from './finish'
import { loadFonts } from './fonts'
import { sideGeometry } from './model/garment'
import { SIDE_NAME } from './model/labels'
import { framesOf, layoutReady } from './model/layouts'
import { PLACE_ORDER, putFile, toPlaces } from './model/objects'
import { SideThumb } from './Stage'
import type { DesignSettings, DesignSides } from './types'

/** the picture of a side: the shirt with the low resolution preview of the print */
function Thumb({ place, item, values, settings, templates, size }: { place: PlaceValue; item: PlaceItem; values: CalcValues; settings: DesignSettings; templates: GarmentTemplate[]; size: number }) {
  const shirt = values.design?.shirt
  const g = useMemo(() => sideGeometry(item, shapeOfItem(templates, shirt)), [item, templates, shirt])
  const url = values.design?.previews[place.key]
  const [frame] = useMemo(() => framesOf([place], [item])[place.key]!, [place, item])
  const o = frame.type === 'frame' && url ? { ...frame, file: { id: '', name: '', size: 0, url, pxW: null, pxH: null, wMm: null, hMm: null, preflight: null } } : frame
  return <SideThumb g={g} objects={[o]} settings={settings} fill={values.design?.fill ?? '#ffffff'} size={size} />
}

/** the picture of an order line: its first printed side */
export function DesignThumb({ values }: { values: CalcValues }) {
  const settings = useDesignSettings()
  const templates = useGarmentTemplates()
  const place = PLACE_ORDER.flatMap((k) => values.places?.filter((p) => p.key === k) ?? [])[0]
  if (!settings.data || !templates.data || !place) return null
  return <Thumb place={place} item={{ key: place.key, enabled: true, maxWidth: place.width, maxHeight: place.height }} values={values} settings={settings.data} templates={templates.data} size={48} />
}

/** «Макети» of a T-shirt (Calc-Layout-Shirt): a row for every printed side. The same files as in the editor. */
export default function SideLayouts({ product, values, fill, shirt, locked, onChange, onPlace }: { product: Product; values: CalcValues; fill: string; shirt: DesignRef['shirt']; locked?: boolean; onChange: (p: Pick<CalcValues, 'places' | 'design'>) => void; onPlace?: () => void }) {
  const settings = useDesignSettings()
  const templates = useGarmentTemplates().data
  // the fonts of the design are needed to draw its preview again
  const fonts = useQuery({ queryKey: ['designs', 'fonts'], enabled: Boolean(settings.data), staleTime: Infinity, queryFn: () => loadFonts(settings.data!.fonts).then(() => true) })
  const [busy, setBusy] = useState<PlaceKey | null>(null)
  const items = getParam(product, 'places')?.items ?? []
  const places = PLACE_ORDER.flatMap((k) => values.places?.filter((p) => p.key === k) ?? [])
  const s = settings.data

  /** the design is taken from the server, one side is changed, the size of the print follows the file */
  const setFile = async (key: PlaceKey, file: File | null) => {
    if (!s || !templates) return
    setBusy(key)
    try {
      const saved = values.design ? await getDesign(values.design.id).catch(() => null) : null
      const sides: DesignSides = { ...(saved?.sides ?? framesOf(values.places ?? [], items, values.design)) }
      const old = sides[key]?.[0]
      const frame = old?.type === 'frame' ? old : null
      if (file) {
        const up = await uploadDesignFile(file, () => undefined)
        const preflight = await preflightFile(up.id).catch(() => null)
        const g = sideGeometry(items.find((i) => i.key === key)!, shapeOfItem(templates, shirt))
        sides[key] = [putFile(frame, { ...up, preflight }, g, s.minDpi)]
      } else if (frame) sides[key] = [{ ...frame, file: null }]
      const { design } = await finishDesign(crypto.randomUUID(), sides, s)
      onChange({ places: toPlaces(sides), design: { ...design, fill, shirt } })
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
          Макети · {places.length} {plural(places.length, ['сторона', 'сторони', 'сторін'])}
        </span>
        {!locked && onPlace && (
          <Button variant="ghost" size="sm" onClick={onPlace}>
            <Ruler />
            {places.length ? 'Змінити розміщення' : 'Додати друк'}
          </Button>
        )}
      </div>
      {places.map((p) => {
        const item = items.find((i) => i.key === p.key)
        return (
          item && (
            <SideRow
              key={p.key}
              place={p}
              layout={values.design?.layouts?.find((l) => l.key === p.key)}
              thumb={s && templates && <Thumb place={p} item={item} values={{ ...values, design: values.design && { ...values.design, fill, shirt } }} settings={s} templates={templates} size={60} />}
              minDpi={s?.minDpi ?? 0}
              accept={s?.files.formats.map((f) => `.${f}`).join(',')}
              locked={locked}
              busy={busy === p.key}
              // one change at a time: each of them saves the whole design
              frozen={busy !== null || !fonts.data || !templates}
              onFile={(f) => void setFile(p.key, f)}
            />
          )
        )
      })}
    </>
  )
}

function SideRow({ place, layout, thumb, minDpi, accept, locked, busy, frozen, onFile }: { place: PlaceValue; layout?: DesignLayout; thumb: React.ReactNode; minDpi: number; accept?: string; locked?: boolean; busy: boolean; frozen: boolean; onFile: (f: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const size = `${place.width} × ${place.height} мм`
  const ready = layoutReady(layout)
  const pick = () => input.current?.click()
  const open = !locked && !frozen
  return (
    <div role="group" aria-label={SIDE_NAME[place.key]} className="flex items-center gap-3 rounded-md border px-3 py-2.5">
      <div className="grid size-[72px] flex-none place-items-center rounded-md border bg-muted">{thumb}</div>
      <div className={cn('flex min-w-0 flex-col gap-0.5', ready ? 'flex-1' : 'w-[150px] flex-none')}>
        <span className={cn(!ready && 'flex flex-col gap-0.5')}>
          <b className="font-semibold">{SIDE_NAME[place.key]}</b> <span className="num text-xs text-muted-foreground">{size}</span>
        </span>
        {layout?.files.map((f) => {
          const low = f.dpi !== null && f.dpi < minDpi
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
                  {f.preflight && ` · ${f.preflight.colorModel}`}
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
        // a design made of several objects is changed in the editor
        !locked &&
        !layout!.composed && (
          <>
            <IconButton label="Замінити файл" className="size-9" disabled={!open} onClick={pick}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Upload />}
            </IconButton>
            <IconButton label="Видалити файл" className="size-9" disabled={!open} onClick={() => onFile(null)}>
              <Trash2 />
            </IconButton>
          </>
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
        aria-label={`Файл макета: ${SIDE_NAME[place.key]}`}
        onChange={(e) => {
          if (e.target.files?.[0]) onFile(e.target.files[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
