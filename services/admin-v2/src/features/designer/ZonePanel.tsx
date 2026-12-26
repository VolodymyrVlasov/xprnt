import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { uploadProductImage } from '@/features/constructor/api'
import type { PlaceItem, PlacePhoto } from '@/features/constructor/types'

import { useDesignSettings } from './api'
import { NumField } from './fields'
import { shirtSize, sideGeometry, SLEEVE_GAP_MM, ZONE_TOP_MM } from './model/garment'
import { mm, SIDE_NAME } from './model/labels'
import { sideBounds } from './model/objects'
import { Stage } from './Stage'
import type { DesignObject, FrameObject } from './types'

const pixels = (url: string) =>
  new Promise<{ pxW: number; pxH: number }>((ok, no) => {
    const i = new Image()
    i.onload = () => ok({ pxW: i.naturalWidth, pxH: i.naturalHeight })
    i.onerror = () => no(new Error('Не вдалося прочитати фото'))
    i.src = url
  })

/** Pd-Zone: photo of the side, its scale and the largest print. Second level of «Положення друку» */
export function ZonePanel({ place, colors, onChange }: { place: PlaceItem; colors: { name: string; hex: string }[]; onChange: (p: Partial<PlaceItem>) => void }) {
  const q = useDesignSettings()
  const [color, setColor] = useState(colors[0]?.name ?? '')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  if (!q.data) return q.isError ? <p className="p-5 text-destructive">Не вдалося завантажити налаштування редактора</p> : <Skeleton className="m-5 h-[440px]" />
  const settings = q.data
  const base = shirtSize(settings.shirt, null)
  const g = sideGeometry(place, base, color, base)
  const photo = place.photos?.[color]
  const zone: FrameObject = { id: 'zone', type: 'frame', file: null, x: 0, y: g.zone.y + g.zone.h / 2, w: g.zone.w, h: g.zone.h, rot: 0 }

  const drag = (objects: DesignObject[]) => {
    const b = sideBounds(objects)!
    // the zone stays on the axis of the product
    const maxWidth = Math.max(10, Math.round(b.w))
    const maxHeight = Math.max(10, Math.round(b.h))
    onChange({ maxWidth, maxHeight, zoneTop: g.sleeve ? Math.max(0, Math.round(g.bottomMm - b.y - b.h)) : Math.max(0, Math.round(b.y)) })
  }
  const setPhoto = (p: Partial<PlacePhoto>) => photo && onChange({ photos: { ...place.photos, [color]: { ...photo, ...p } } })
  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const { id, url } = await uploadProductImage(file)
      const px = await pixels(url)
      onChange({ photos: { ...place.photos, [color]: { imageId: id, url, ...px, left: photo?.left ?? 0.2, right: photo?.right ?? 0.8, neck: photo?.neck ?? 0.15 } } })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col">
      <section className="flex flex-col gap-3 border-b px-5 py-4">
        {!g.sleeve && (
          <div className="flex items-center justify-between gap-2">
            {colors.length > 0 && <Segmented ariaLabel="Колір футболки" value={color} onChange={setColor} options={colors.map((c) => ({ value: c.name, label: c.name }))} />}
            <Button variant="outline" className="ml-auto" disabled={busy} onClick={() => input.current?.click()}>
              <Upload />
              {photo ? 'Замінити фото' : 'Додати фото'}
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp"
              aria-label="Фото сторони"
              onChange={(e) => {
                void upload(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
        )}
        <div className="h-[440px] rounded-lg bg-muted">
          <Stage
            whole
            className="size-full"
            g={g}
            objects={[zone]}
            settings={settings}
            fill={colors.find((c) => c.name === color)?.hex ?? '#ffffff'}
            label={`${SIDE_NAME[place.key]}: зона друку ${mm(g.zone.w)} × ${mm(g.zone.h)} мм`}
            dims={false}
            selectedId={null}
            onSelect={() => undefined}
            onChange={() => undefined}
            onChangeAll={drag}
            guides={photo && <PhotoLines photo={photo} w={g.view.w} h={g.view.h} x={g.view.x} u={g.ui} onChange={setPhoto} />}
          />
        </div>
      </section>
      <section className="flex flex-col gap-3 px-5 py-4">
        <h3 className="anno m-0">Зона друку</h3>
        <div className="grid grid-cols-2 gap-3">
          <NumField label="Макс. ширина" min={10} value={place.maxWidth} onChange={(v) => onChange({ maxWidth: Math.round(v) })} />
          <NumField label="Макс. висота" min={10} value={place.maxHeight} onChange={(v) => onChange({ maxHeight: Math.round(v) })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <NumField label={g.sleeve ? 'Від низу рукава' : 'Від горла'} min={0} value={place.zoneTop ?? (g.sleeve ? SLEEVE_GAP_MM : ZONE_TOP_MM)} onChange={(v) => onChange({ zoneTop: Math.round(v) })} />
          {!g.sleeve && <NumField label={`Ширина виробу, ${settings.shirt.defaultSize}`} min={50} value={place.productWidth ?? base.widthMm} onChange={(v) => onChange({ productWidth: Math.round(v) })} />}
        </div>
      </section>
    </div>
  )
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** two edges of the product and the neck: their places on the photo give its scale */
function PhotoLines({ photo, x, w, h, u, onChange }: { photo: PlacePhoto; x: number; w: number; h: number; u: number; onChange: (p: Partial<PlacePhoto>) => void }) {
  // the picture moves under the lines while they are dragged, so the pointer is read from the element itself
  const line = (key: 'left' | 'right' | 'neck', label: string) => {
    const across = key === 'neck'
    const at = across ? photo.neck * h : x + photo[key] * w
    const d = across ? `M${x} ${at}h${w}` : `M${at} 0v${h}`
    const set = (v: number) => onChange({ [key]: key === 'left' ? clamp(v, 0, photo.right - 0.05) : key === 'right' ? clamp(v, photo.left + 0.05, 1) : clamp(v, 0, 0.9) })
    return (
      <g
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(photo[key] * 100)}
        className={across ? 'cursor-ns-resize' : 'cursor-ew-resize'}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -0.005 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 0.005 : 0
          if (!step) return
          e.preventDefault()
          set(photo[key] + step)
        }}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const image = e.currentTarget.ownerSVGElement?.querySelector('image')?.getBoundingClientRect()
          if (image) set(across ? (e.clientY - image.top) / image.height : (e.clientX - image.left) / image.width)
        }}
      >
        <path d={d} stroke="transparent" strokeWidth={18 * u} />
        <path d={d} stroke="#fff" strokeWidth={4 * u} />
        <path d={d} stroke="var(--primary)" strokeWidth={2.2 * u} />
        {across && (
          <text x={x + 10 * u} y={at - 8 * u} fontSize={20 * u} fontWeight={600} fill="var(--primary)" paintOrder="stroke" stroke="#fff" strokeWidth={4 * u}>
            Горло
          </text>
        )}
      </g>
    )
  }
  return (
    <>
      {line('left', 'Лівий край виробу')}
      {line('right', 'Правий край виробу')}
      {line('neck', 'Горло')}
    </>
  )
}
