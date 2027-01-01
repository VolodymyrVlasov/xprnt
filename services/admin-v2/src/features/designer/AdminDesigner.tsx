import { Check, LoaderCircle, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { getParam } from '@/features/constructor/model/params'
import { fitsLimit, limitText } from '@/features/constructor/model/places'
import { cn } from '@/lib/utils'

import { preflightFile, uploadDesignFile } from './api'
import { BlankLegend, TemplateButton } from './BlankParts'
import { FileCard } from './FileCard'
import { IconButton, NumField, QuickButtons, SizeFields } from './fields'
import type { SideGeometry } from './model/garment'
import { printSize, SIDE_NAME, sizeOf, topLabel } from './model/labels'
import { boundsOf, bringInside, fitSide, goodDpi, isFree, objectName, offsets, placeBounds, placeImage, placeUnder, putFile, resizeObject, shrinkToDpi, shrinkToLimit, snapTo } from './model/objects'
import { EdgesField, Issues, Snaps } from './panels'
import { SideButton, ViewButton } from './SideButton'
import { SideThumb, SolidThumb } from './SideThumb'
import { DimsButton } from './SiteDesigner'
import { Solid3D } from './Solid3D'
import { Stage } from './Stage'
import { Price } from './Summary'
import type { DesignFile, DesignObject, DesignSettings, FrameObject, PlaceKey } from './types'
import type { DesignerProduct, DesignerState } from './useDesigner'
import { type ProductView, viewsOf } from './views'
import { useSheet } from './useSheet'

const LAYOUTS: [string, string, string] = ['макет', 'макети', 'макетів']

/** Pd-Admin-Shirt, -Multi, -Cup, -Canvas: position and size of the layouts, each of them is a print of its own; no texts, layers and effects */
export function AdminDesigner({ d, settings, target, size, onSize, onClose, onDone, busy }: { d: DesignerState; settings: DesignSettings; target: DesignerProduct; size: string | null; onSize: (s: string) => void; onClose: () => void; onDone: () => void; busy: boolean }) {
  const [side, setSide] = useState<PlaceKey>(() => d.places[0]?.key ?? d.keys[0])
  const g = d.geometry.get(side)!
  const views = useMemo(() => viewsOf(g), [g])
  const objects = useMemo(() => d.sides[side] ?? [], [d.sides, side])
  const [pickedId, setPickedId] = useState<string | null>(null)
  // something is always selected: a side with one layout needs no click
  const o = objects.find((x) => x.id === pickedId) ?? objects[0] ?? null
  const [dims, setDims] = useState(true)
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  /** the frame that gets the chosen file; null — a new one */
  const replacing = useRef<string | null>(null)
  const frame = o?.type === 'frame' ? o : null
  const free = Boolean(o && isFree(o))
  const prm = getParam(target.product, 'places')
  const fits = (p: { width: number; height: number }, at: SideGeometry) => p.width <= at.zone.w && p.height <= at.zone.h && fitsLimit(p.width, p.height, at.limit)
  const formats = g.sheet ? [] : (prm?.presets ?? []).filter((p) => fits(p, g))
  const sizes = target.scene.kind === 'shirt' ? target.scene.sizes : []
  const crowdedSizes = new Set(d.issues.flatMap((i) => i.sizes ?? []))

  const [viewId, setViewId] = useState(() => views.find((v) => v.x === 0)?.id)
  const view = views.find((v) => v.id === viewId) ?? views[0]
  const sheet = useSheet(g, objects, d.edges, settings, view?.solid ? 1400 : undefined)

  const remove = (id: string) => d.setSide(side, (all) => all.filter((x) => x.id !== id))

  // the first Esc closes the editor, not the calculator around it
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]')) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    } else if (o && (e.key === 'Delete' || e.key === 'Backspace') && !(e.target as HTMLElement).closest('input, textarea')) {
      e.preventDefault()
      remove(o.id)
    }
  }
  useEffect(() => {
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const change = (next: DesignObject, key?: string) => d.setSide(side, (all) => all.map((x) => (x.id === next.id ? next : x)), key && `${next.id}:${key}`)
  const openSide = (k: PlaceKey) => {
    setSide(k)
    setPickedId(null)
  }
  /** a print without a file: the default format, or the largest one that fits */
  const addFrame = () => {
    const def = prm?.defaultPreset != null ? prm.presets[prm.defaultPreset] : undefined
    const start = def && fits(def, g) ? def : (formats.sort((x, y) => y.width * y.height - x.width * x.height)[0] ?? { width: g.zone.w * 0.8, height: g.zone.h * 0.8 })
    const box = placeImage({ w: (start.width / 25.4) * settings.minDpi, h: (start.height / 25.4) * settings.minDpi }, g, settings.minDpi)
    add({ id: crypto.randomUUID(), type: 'frame', file: null, ...box })
  }
  const add = (next: FrameObject) => {
    d.setSide(side, (all) => [...all, { ...next, ...(all.length && !g.sheet ? { y: placeUnder(all, next.h, g) } : {}) }])
    setPickedId(next.id)
  }
  const upload = async (files: FileList | null, into: string | null = null) => {
    if (!files?.length) return
    const at = side
    // a chosen print, then the prints that wait for a layout, then new ones
    const frames = objects.filter((x): x is FrameObject => x.type === 'frame')
    const free = into ? frames.filter((x) => x.id === into) : g.sheet ? frames : frames.filter((x) => !x.file)
    setUploading(true)
    for (const [n, file] of [...files].slice(0, into || g.sheet ? 1 : undefined).entries())
      try {
        const f: DesignFile = await uploadDesignFile(file, () => undefined)
        const old = free[n]
        const next = putFile(old ?? null, { ...f, preflight: null }, g, settings.minDpi)
        if (old) {
          d.setSide(at, (all) => all.map((x) => (x.id === old.id ? next : x)))
          setPickedId(old.id)
        } else add(next)
        const preflight = await preflightFile(f.id).catch(() => null)
        d.setSide(at, (all) => all.map((x) => (x.type === 'frame' && x.file?.id === f.id ? { ...x, file: { ...x.file, preflight } } : x)), `preflight-${f.id}`)
      } catch (e) {
        toast.error((e as Error).message)
      }
    setUploading(false)
  }
  const pickFile = (into: string | null) => {
    replacing.current = into
    input.current?.click()
  }
  const openView = (v: ProductView) => setViewId(v.id)

  const issues = d.issues.filter((i) => i.objectId === o?.id)
  const b = o && boundsOf(o)
  const off = b && offsets(b, g)
  /** the design of a customer keeps its layers, a sheet of a cup or a canvas has one layout of the manager */
  const canAdd = !g.sheet || !objects.some((x) => x.type === 'frame')

  return (
    <div className="grid h-full min-h-0 grid-cols-[236px_minmax(0,1fr)_292px] bg-card phone:flex phone:flex-col phone:overflow-y-auto">
      <div role="group" aria-label={views.length ? 'Вид виробу' : 'Сторона виробу'} className="flex flex-col gap-1.5 overflow-y-auto py-4 pr-2 pl-3 phone:flex-none phone:overflow-visible phone:px-3 phone:py-2">
        {views.map((v) => (
          <ViewButton key={v.id} className={cn('w-auto flex-none', v.id === view?.id && 'bg-primary/6 hover:bg-primary/6')} thumb={g.canvas && !v.solid ? <SideThumb g={g} objects={objects} edges={d.edges} settings={settings} /> : <SolidThumb g={g} sheet={sheet} yaw={v.yaw} />} title={v.title} note={v.note} on={v.id === view?.id} onClick={() => openView(v)} />
        ))}
        {(views.length ? [side] : d.keys).map((k) => {
          const at = d.geometry.get(k)!
          const list = d.sides[k] ?? []
          return (
            <div key={k} className="flex flex-none flex-col">
              {!views.length && <SideButton className={cn('w-auto', k === side && 'bg-primary/6 hover:bg-primary/6')} g={at} objects={list} settings={settings} word={LAYOUTS} on={k === side} warn={d.issues.some((i) => i.side === k)} onClick={() => openSide(k)} />}
              {k === side && (
                <ul aria-label="Макети" className="m-0 mt-1 flex list-none flex-col p-0 pl-2">
                  {list.map((x, i) => (
                    <li key={x.id} className={cn('flex items-center rounded-md', x === o && 'bg-accent')}>
                      <button type="button" aria-pressed={x === o} title={objectName(x)} onClick={() => setPickedId(x.id)} className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent px-2 text-left text-[13px]">
                        <span className="num text-muted-foreground">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{x.type === 'frame' && !x.file ? 'Без макета' : objectName(x)}</span>
                        <span className="num flex-none text-xs text-muted-foreground">{sizeOf(boundsOf(x))}</span>
                      </button>
                      <IconButton label={`Прибрати: ${objectName(x)}`} className="size-8" onClick={() => remove(x.id)}>
                        <Trash2 />
                      </IconButton>
                    </li>
                  ))}
                  {frame?.file && (
                    <li>
                      <Button variant="ghost" size="sm" className="text-primary hover:text-primary" disabled={uploading} onClick={() => pickFile(frame.id)}>
                        {uploading ? <LoaderCircle className="animate-spin" /> : <Upload />}
                        Замінити макет
                      </Button>
                    </li>
                  )}
                  {canAdd && (
                    <li>
                      <Button variant="ghost" size="sm" className="text-primary hover:text-primary" disabled={uploading} onClick={() => pickFile(null)}>
                        {uploading ? <LoaderCircle className="animate-spin" /> : <Plus />}
                        {objects.some((x) => x.type !== 'frame' || x.file) ? 'Ще нанесення' : 'Додати макет'}
                      </Button>
                    </li>
                  )}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex min-h-0 min-w-0 flex-col bg-muted pb-3 phone:h-[60dvh] phone:flex-none">
        <div className="flex h-[52px] flex-none items-center gap-1 px-4">
          {sizes.length > 0 && <Segmented ariaLabel="Розмір футболки" className="bg-background [&>[aria-checked=true]]:bg-muted" value={size} onChange={onSize} options={sizes.map((value) => ({ value, label: crowdedSizes.has(value) ? `${value} !` : value }))} />}
          <span className="flex-1" />
          {g.blank && <TemplateButton scene={g.blank} />}
          <DimsButton on={dims} onChange={setDims} />
        </div>
        {view?.solid || (g.cup && view && view.x !== 0) ? (
          <Solid3D className="min-h-0 flex-1" g={g} sheet={sheet} turnTo={view} onGrab={() => undefined} label={g.cup ? 'Чашка з макетом у 3D' : 'Полотно на стіні у 3D'} />
        ) : (
          <Stage
            className="flex-1"
            g={g}
            objects={objects}
            settings={settings}
            edges={d.edges}
            label={`${SIDE_NAME[side]}: ${printSize(objects, g, settings.joinMm, LAYOUTS) ?? 'без друку'}`}
            dims={dims}
            dimFont={19}
            selectedId={o?.id ?? null}
            onSelect={(id) => id && setPickedId(id)}
            onChange={change}
            issues={d.issues}
            onDropFiles={uploading ? undefined : (l) => void upload(l)}
          />
        )}
        {g.blank && <BlankLegend scene={g.blank} />}
      </div>

      <div className="flex min-h-0 min-w-0 flex-col phone:flex-none">
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 pb-2 phone:flex-none phone:overflow-visible">
          {o && b && off ? (
            <>
              <SizeFields w={o.w} h={o.h} locked={!free} onChange={(p) => change(resizeObject(o, p), 'size')} />
              <div className="grid grid-cols-2 gap-2">
                {g.kind === 'sleeve' ? (
                  <NumField label="Від низу рукава" value={off.bottom} onChange={(v) => change(placeBounds(o, { top: g.bottomMm - v - b.h }), 'top')} />
                ) : (
                  <NumField label={topLabel(g)} value={off.top} onChange={(top) => change(placeBounds(o, { top }), 'top')} />
                )}
                {g.measured && <NumField label="Від лівого краю" value={off.left} onChange={(v) => change(placeBounds(o, { left: v - g.widthMm / 2 }), 'left')} />}
              </div>
              {formats.length > 0 && (
                <QuickButtons
                  label="Готовий формат"
                  items={formats.map((p) => ({ value: `${p.width}x${p.height}`, label: p.name || `${p.width} × ${p.height}` }))}
                  on={`${Math.round(b.w)}x${Math.round(b.h)}`}
                  onPick={(v) => {
                    const [w, h] = v.split('x').map(Number)
                    // a ready layout keeps its proportions and is put inside the format
                    change(fitSide([o], free ? { w, h } : { w: b.w * Math.min(w / b.w, h / b.h) })[0])
                  }}
                />
              )}
              <Snaps objects={[o]} g={g} onChange={([next]) => change(next)} />
              {Boolean(g.canvas?.wrapMm) && <EdgesField value={d.edges} colors={settings.colors} any={settings.anyColor} onChange={d.setEdges} />}
              {frame?.file && <FileCard o={frame} minDpi={goodDpi(g, settings)} lowDpi={settings.lowDpi} uploading={uploading} onReplace={() => pickFile(frame.id)} onRemove={() => (g.sheet ? remove(frame.id) : change({ ...frame, file: null }))} onShrink={g.sheet ? undefined : () => change(shrinkToDpi(frame, settings.minDpi))} />}
              <Issues
                issues={issues.filter((i) => !(frame && i.kind === 'dpi'))}
                fixes={{
                  inside: () => change(bringInside(o, g)),
                  shrink: () => d.setSide(side, (all) => shrinkToLimit(all, o.id, g, settings.joinMm)),
                  cover: () => change(snapTo([o], 'cover', g)[0]),
                  mirror: () => d.setEdges({ mode: 'mirror' }),
                }}
              />
              {free && (
                <Button variant="outline" className="h-10 flex-none" disabled={uploading} onClick={() => pickFile(o.id)}>
                  {uploading ? <LoaderCircle className="animate-spin" /> : <Upload />}
                  Завантажити макет
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="outline" className="h-10" disabled={uploading} onClick={() => pickFile(null)}>
                {uploading ? <LoaderCircle className="animate-spin" /> : <Upload />}
                Додати макет
              </Button>
              {!g.sheet && (
                <Button variant="outline" className="h-10" onClick={addFrame}>
                  Друк без макета
                </Button>
              )}
            </>
          )}
          {g.limit && <span className="num text-[13px] text-muted-foreground">Одне нанесення до {limitText(g.limit)}</span>}
        </div>
        <input
          ref={input}
          type="file"
          hidden
          multiple={!g.sheet}
          aria-label="Файл макета"
          accept={settings.files.formats.map((f) => `.${f}`).join(',')}
          onChange={(e) => {
            void upload(e.target.files, replacing.current).then(() => input.current && (input.current.value = ''))
          }}
        />
        <div className="flex flex-none flex-col gap-2.5 p-4 pt-1">
          <Price calc={d.calc} perItem />
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-10" disabled={busy || d.issues.some((i) => i.blocking)} onClick={onDone}>
              <Check />
              Готово
            </Button>
            <Button variant="outline" className="h-10" onClick={onClose}>
              Скасувати
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
