import { Check, LoaderCircle, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { getParam } from '@/features/constructor/model/params'
import { cn } from '@/lib/utils'

import { preflightFile, uploadDesignFile } from './api'
import { FileCard } from './FileCard'
import { IconButton, NumField, QuickButtons, SizeFields } from './fields'
import type { SideGeometry } from './model/garment'
import { printSize, SIDE_NAME } from './model/labels'
import { fitSide, offsets, placeImage, putFile, shrinkToDpi, sideBounds } from './model/objects'
import { Issues, Snaps } from './panels'
import { SideButton } from './SideButton'
import { DimsButton } from './SiteDesigner'
import { Stage } from './Stage'
import { Price } from './Summary'
import type { DesignObject, DesignSettings, FrameObject, PlaceKey } from './types'
import type { DesignerProduct, DesignerState } from './useDesigner'

/** Pd-Admin-Shirt: the position and the size of the print, one layout on a side; no texts, layers and effects */
export function AdminDesigner({ d, settings, target, sizes, size, onSize, onClose, onDone, busy }: { d: DesignerState; settings: DesignSettings; target: DesignerProduct; sizes: string[]; size: string | null; onSize: (s: string) => void; onClose: () => void; onDone: () => void; busy: boolean }) {
  const [side, setSide] = useState<PlaceKey>(() => d.places[0]?.key ?? d.keys[0])
  const [dims, setDims] = useState(true)
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const g = d.geometry.get(side)!
  const objects = d.sides[side] ?? []
  const b = sideBounds(objects)
  const frame = objects.length === 1 && objects[0].type === 'frame' ? objects[0] : null
  /** the designs of the site keep their layers: the manager only moves them */
  const canUpload = !objects.length || Boolean(frame)
  const free = Boolean(frame && !frame.file)
  const prm = getParam(target.product, 'places')
  const fits = (p: { width: number; height: number }, at: SideGeometry) => p.width <= at.zone.w && p.height <= at.zone.h
  const formats = (prm?.presets ?? []).filter((p) => fits(p, g))

  // the first Esc closes the editor, not the calculator around it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const put = (next: DesignObject[], key?: string) => d.setSide(side, () => next, key && `${side}:${key}`)
  const open = (k: PlaceKey) => {
    setSide(k)
    if (d.sides[k]?.length) return
    // a new side starts with the default format, or the largest one that fits
    const at = d.geometry.get(k)!
    const def = prm?.defaultPreset != null ? prm.presets[prm.defaultPreset] : undefined
    const start = def && fits(def, at) ? def : (prm?.presets.filter((p) => fits(p, at)).sort((x, y) => y.width * y.height - x.width * x.height)[0] ?? { width: at.zone.w * 0.8, height: at.zone.h * 0.8 })
    const box = placeImage({ w: (start.width / 25.4) * settings.minDpi, h: (start.height / 25.4) * settings.minDpi }, at, settings.minDpi)
    d.setSide(k, () => [{ id: crypto.randomUUID(), type: 'frame', file: null, ...box } satisfies FrameObject])
  }
  const upload = async (file: File | undefined) => {
    if (!file || !canUpload) return
    const at = side
    setUploading(true)
    try {
      const f = await uploadDesignFile(file, () => undefined)
      d.setSide(at, (now) => [putFile(now[0]?.type === 'frame' ? now[0] : null, { ...f, preflight: null }, d.geometry.get(at)!, settings.minDpi)])
      const preflight = await preflightFile(f.id)
      d.setSide(at, (now) => now.map((o) => (o.type === 'frame' && o.file?.id === f.id ? { ...o, file: { ...o.file, preflight } } : o)))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(false)
    }
  }
  const sideIssues = d.issues.filter((i) => i.side === side)
  const off = b && offsets(b, g)
  const addFile = (
    <Button variant="outline" className="h-10 flex-none" disabled={uploading} onClick={() => input.current?.click()}>
      {uploading ? <LoaderCircle className="animate-spin" /> : <Upload />}
      Додати макет
    </Button>
  )

  return (
    <div className="grid h-full min-h-0 grid-cols-[236px_minmax(0,1fr)_292px] bg-card">
      <div role="group" aria-label="Сторона виробу" className="flex flex-col gap-1.5 overflow-y-auto py-4 pr-2 pl-3">
        {d.keys.map((k) => (
          <div key={k} className="flex items-center gap-0.5">
            <SideButton className={cn('w-auto min-w-0 flex-1', k === side && 'bg-primary/6 hover:bg-primary/6')} k={k} g={d.geometry.get(k)!} objects={d.sides[k] ?? []} settings={settings} fill={target.fill} on={k === side} warn={d.issues.some((i) => i.side === k)} onClick={() => open(k)} />
            {Boolean(d.sides[k]?.length) && (
              <IconButton label={`Прибрати друк: ${SIDE_NAME[k].toLowerCase()}`} onClick={() => d.setSide(k, () => [])}>
                <Trash2 />
              </IconButton>
            )}
          </div>
        ))}
      </div>

      <div className="flex min-h-0 min-w-0 flex-col bg-muted pb-3">
        <div className="flex h-[52px] flex-none items-center gap-1 px-4">
          {sizes.length > 0 && <Segmented ariaLabel="Розмір футболки" className="bg-background [&>[aria-checked=true]]:bg-muted" value={size} onChange={onSize} options={sizes.map((value) => ({ value, label: value }))} />}
          <span className="flex-1" />
          <DimsButton on={dims} onChange={setDims} />
        </div>
        <Stage
          whole
          className="flex-1"
          g={g}
          objects={objects}
          settings={settings}
          fill={target.fill}
          label={`${SIDE_NAME[side]}: ${printSize(objects) ?? 'без друку'}`}
          dims={dims}
          dimFont={19}
          selectedId={null}
          onSelect={() => undefined}
          onChange={() => undefined}
          onChangeAll={put}
          onDropFiles={canUpload && !uploading ? (l) => void upload(l[0]) : undefined}
        />
      </div>

      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 pb-2">
          {b && off ? (
            <>
              <SizeFields w={b.w} h={b.h} locked={!free} onChange={(p) => put(fitSide(objects, p), 'size')} />
              <div className="grid grid-cols-2 gap-2">
                {g.sleeve ? (
                  <NumField label="Від низу рукава" value={off.bottom} onChange={(v) => put(fitSide(objects, { y: g.bottomMm - v - b.h }), 'top')} />
                ) : (
                  <NumField label="Від горла" value={off.top} onChange={(y) => put(fitSide(objects, { y }), 'top')} />
                )}
                {g.measured && <NumField label="Від лівого краю" value={off.left} onChange={(v) => put(fitSide(objects, { x: v - g.widthMm / 2 }), 'left')} />}
              </div>
              {frame?.file && (
                <FileCard o={frame} minDpi={settings.minDpi} uploading={uploading} onReplace={() => input.current?.click()} onRemove={() => put([{ ...frame, file: null }])} onShrink={() => put([shrinkToDpi(frame, settings.minDpi)])} />
              )}
              {formats.length > 0 && (
                <QuickButtons
                  label="Готовий формат"
                  items={formats.map((p) => ({ value: `${p.width}x${p.height}`, label: p.name || `${p.width} × ${p.height}` }))}
                  on={`${Math.round(b.w)}x${Math.round(b.h)}`}
                  onPick={(v) => {
                    const [w, h] = v.split('x').map(Number)
                    // a ready design keeps its proportions and is put inside the format
                    put(fitSide(objects, free ? { w, h } : { w: b.w * Math.min(w / b.w, h / b.h) }))
                  }}
                />
              )}
              <Snaps objects={objects} g={g} onChange={(next) => put(next)} />
              <Issues issues={sideIssues.filter((i, n, all) => !(frame && i.kind === 'dpi') && all.findIndex((x) => x.kind === i.kind) === n)} />
              {free && addFile}
            </>
          ) : (
            <>
              <Button variant="outline" className="h-10" onClick={() => open(side)}>
                Додати друк
              </Button>
              {addFile}
            </>
          )}
        </div>
        <input
          ref={input}
          type="file"
          hidden
          aria-label="Файл макета"
          accept={settings.files.formats.map((f) => `.${f}`).join(',')}
          onChange={(e) => {
            void upload(e.target.files?.[0])
            e.target.value = ''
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
