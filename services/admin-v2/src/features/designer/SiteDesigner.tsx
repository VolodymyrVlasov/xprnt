import { ArrowLeft, Box, Check, CircleAlert, GripVertical, Image as ImageIcon, LoaderCircle, Minus, MoveHorizontal, Plus, Redo2, Ruler, Type, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { limitScale } from '@/features/constructor/model/places'
import type { ShirtTurn } from '@/features/garments/Shirt3D'
import { has3d } from '@/features/garments/viewer'
import { BACKGROUND_ID, type DesignEffect, type ModuleValues } from '@/features/modules/types'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { removeBackground, runModule, uploadDesignFile } from './api'
import { ObjectArt } from './Art'
import { BlankLegend, TemplateButton } from './BlankParts'
import { freeSpot, STICKER_RADIUS, stickerName } from './model/blank'
import { Caption, IconButton } from './fields'
import { CheckScreen } from './CheckScreen'
import { DesignView3D } from './DesignView3D'
import { FileDialog } from './FileDialog'
import { isDark, SIDE_YAW } from './model/garment'
import { printSize, SIDE_NAME } from './model/labels'
import { boundsOf, bringInside, dropEmpty, objectName, placeImage, placeUnder, shrinkToLimit, snapTo } from './model/objects'
import { fontOf, layoutText } from './model/text'
import { CutPanel, EdgesField, type Fixes, HalftonePanel, ImagePanel, ModulePanel, ObjectHead, TextPanel } from './panels'
import { SideButton, ViewButton } from './SideButton'
import { SideThumb, SolidThumb } from './SideThumb'
import { Solid3D } from './Solid3D'
import { Stage } from './Stage'
import { Price, PrintList } from './Summary'
import type { DesignFile, DesignObject, DesignSettings, Halftone, ImageObject, PlaceKey, TextObject } from './types'
import type { DesignerProduct, DesignerState, SaveState } from './useDesigner'
import { type ProductView, viewsOf } from './views'
import { useSheet } from './useSheet'

const ZOOM = [1, 1.25, 1.5, 2, 3]
const COPY_SHIFT = 10
const SOLID_PX = 1600
/** new letters are lower on a small field: a cup, a sleeve */
const CAP_SHARE = 0.13

/** an effect being set up: drawn at once, saved with «Застосувати» */
type Effect = { kind: 'cut'; id: string; cutUrl: string; at: number } | { kind: 'dots'; id: string; value: Halftone } | { kind: 'module'; id: string; effect: DesignEffect; values: ModuleValues }

export function SaveMark({ state }: { state: SaveState }) {
  return (
    <span role="status" className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
      {state === 'saved' ? <Check className="size-3.5" /> : state === 'saving' ? <LoaderCircle className="size-3.5 animate-spin" /> : <CircleAlert className="size-3.5 text-destructive" />}
      {state === 'saved' ? 'Чернетку збережено' : state === 'saving' ? 'Зберігаємо…' : 'Чернетку не збережено'}
    </span>
  )
}

/** Boards Pd-Shirt, -Empty, -File, -Text-Add, -Text, -Arc, -Circle, -Multi, -Bg, -Half, -Sleeve, -Check, Pd-Cup, -3D, Pd-Canvas */
export function SiteDesigner({ d, settings, target, productMenu, onClose, onDone }: { d: DesignerState; settings: DesignSettings; target: DesignerProduct; productMenu?: React.ReactNode; onClose: () => void; onDone: () => void }) {
  const [side, setSide] = useState<PlaceKey>(d.keys[0])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dims, setDims] = useState(true)
  const [zoom, setZoom] = useState(0)
  const [filesOpen, setFilesOpen] = useState(false)
  const [effect, setEffect] = useState<Effect | null>(null)
  /** the module at work and the object it works on */
  const [work, setWork] = useState<{ id: string; moduleId: string } | null>(null)
  const [newText, setNewText] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [solidOn, setSolidOn] = useState(false)
  const [turnTo, setTurnTo] = useState<ShirtTurn | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  // an effect is set up on the flat drawing
  const solid = solidOn && !effect
  const g = d.geometry.get(side)!
  const objects = d.sides[side] ?? []
  const selected = objects.find((o) => o.id === selectedId) ?? null
  const { fill } = g
  const views = useMemo(() => viewsOf(g), [g])
  const [viewId, setViewId] = useState(() => views.find((v) => v.x === 0)?.id)
  const view = views.find((v) => v.id === viewId) ?? views[0]
  const focusX = view?.x ?? 0
  const sheet = useSheet(g, objects, d.edges, settings, solid ? SOLID_PX : undefined)

  const change = (o: DesignObject, key?: string) => d.setSide(side, (all) => all.map((x) => (x.id === o.id ? o : x)), key && `${o.id}:${key}`)
  const select = (id: string | null) => {
    if (id === selectedId || effect) return
    if (objects.some((o) => o.type === 'text' && o.id !== id && !o.text.trim())) d.setSide(side, (all) => dropEmpty(all, id))
    setSelectedId(id)
    setNewText(null)
  }
  const openSide = (k: PlaceKey) => {
    select(null)
    setEffect(null)
    setSelectedId(null)
    setSide(k)
    if (solid) setTurnTo({ yaw: SIDE_YAW[k] ?? 0 })
  }
  /** the design is only looked at in 3D; the shirt starts from the side being edited */
  const openSolid = (on: boolean) => {
    if (view) {
      // the views of a canvas are the drawing and the wall, of a cup — the sides it is turned to
      if (g.canvas) setViewId(views.find((v) => Boolean(v.solid) === on)?.id)
      else setTurnTo(on ? { yaw: view.yaw } : null)
    } else setTurnTo(on && side !== 'front' ? { yaw: SIDE_YAW[side] ?? 0 } : null)
    setSolidOn(on)
  }
  const openView = (v: ProductView) => {
    if (effect) return
    setViewId(v.id)
    if (g.canvas) setSolidOn(Boolean(v.solid))
    else if (solid) setTurnTo({ yaw: v.yaw })
  }
  const add = (o: DesignObject) => {
    setSolidOn(false)
    d.setSide(side, (all) => [...all, o])
    setSelectedId(o.id)
  }

  const addImage = (f: DesignFile) => {
    setFilesOpen(false)
    const o: ImageObject = { id: crypto.randomUUID(), type: 'image', name: f.name, fileId: f.id, size: f.size, url: f.url, pxW: f.pxW, pxH: f.pxH, keepRatio: true, cutUrl: null, halftone: null, ...placeImage(f.pxW && f.pxH ? { w: f.pxW, h: f.pxH } : null, g, settings.minDpi) }
    // every picture of a sticker pack is a sticker of its own
    if (g.blank?.cut === 'pack') {
      const max = Math.min(40, (g.widthMm - 2 * g.blank.safeMm) / 2)
      const k = f.pxW && f.pxH ? max / Math.max(f.pxW, f.pxH) : 0
      const [w, h] = k ? [Math.round(f.pxW! * k), Math.round(f.pxH! * k)] : [max, max]
      return add({ ...o, w, h, rot: 0, keepRatio: false, cut: { shape: 'rect', radius: STICKER_RADIUS }, ...freeSpot(g.blank, objects, w, h) })
    }
    // the first picture of a canvas and a picture made for the whole cup take the field
    const near = g.sheet && Math.abs((o.w / o.h) * (g.zone.h / g.zone.w) - 1) < 0.02
    const first = !objects.some((x) => x.type === 'image')
    if (first && (g.canvas || near)) return add(snapTo([o], 'cover', g)[0])
    add({ ...o, x: Math.max(g.zone.x + o.w / 2, Math.min(focusX, g.zone.x + g.zone.w - o.w / 2)) })
  }
  const dropFiles = async (list: FileList) => {
    for (const file of list) {
      const id = toast.loading(`Завантажуємо ${file.name}`)
      try {
        const f = await uploadDesignFile(file, () => undefined)
        toast.dismiss(id)
        if (alive.current) addImage(f)
      } catch (e) {
        toast.error((e as Error).message, { id })
      }
    }
  }
  const addText = () => {
    const font = fontOf(settings.fonts, settings.defaultFontId)
    const base = { text: 'Ваш текст', align: 'center' as const, capMm: Math.min(settings.defaultCapMm, Math.round(g.zone.h * CAP_SHARE)) }
    let l = layoutText(base, font)
    const k = Math.min(1, Math.min(g.zone.w, g.widthMm) / l.w, (g.zone.h * 0.6) / l.h, limitScale(l.w, l.h, g.limit))
    l = layoutText({ ...base, capMm: base.capMm * k }, font)
    const o: TextObject = { id: crypto.randomUUID(), type: 'text', ...base, capMm: base.capMm * k, fontId: font.id, color: isDark(fill) ? '#ffffff' : settings.colors[0], x: Math.max(g.zone.x + l.w / 2, Math.min(focusX, g.zone.x + g.zone.w - l.w / 2)), y: placeUnder(objects, l.h, g), w: l.w, h: l.h, rot: 0 }
    add(o)
    setNewText(o.id)
  }
  // a copy of a sticker goes to a free place: a shifted one would cross its original
  const copy = (o: DesignObject) => add({ ...o, id: crypto.randomUUID(), ...(g.blank && o.type === 'image' && o.cut ? freeSpot(g.blank, objects, o.w, o.h) : { x: o.x + COPY_SHIFT, y: o.y + COPY_SHIFT }) })
  const remove = (id: string) => {
    d.setSide(side, (all) => all.filter((o) => o.id !== id))
    setSelectedId(null)
    setEffect(null)
  }

  const run = async (o: ImageObject, moduleId: string, job: () => Promise<void>) => {
    setWork({ id: o.id, moduleId })
    try {
      await job()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      if (alive.current) setWork(null)
    }
  }
  const cut = (o: ImageObject) =>
    run(o, BACKGROUND_ID, async () => {
      const { url } = await removeBackground(o.fileId)
      if (alive.current) setEffect({ kind: 'cut', id: o.id, cutUrl: url, at: 0 })
    })
  /** a connected module works on the original file, its answer replaces the picture */
  const apply = (o: ImageObject, e: DesignEffect, values: ModuleValues) =>
    run(o, e.id, async () => {
      const { url } = await runModule(e.id, o.fileId, values)
      if (!alive.current) return
      d.setSide(side, (all) => all.map((x) => (x.id === o.id && x.type === 'image' ? { ...x, made: { moduleId: e.id, name: e.name, url, values } } : x)))
      setEffect(null)
    })
  const openModule = (o: ImageObject, e: DesignEffect) => {
    if (e.params.length) setEffect({ kind: 'module', id: o.id, effect: e, values: o.made?.moduleId === e.id ? o.made.values : e.values })
    else void apply(o, e, {})
  }
  const applyEffect = () => {
    if (!effect) return
    if (effect.kind === 'module') {
      const o = objects.find((x) => x.id === effect.id)
      return o?.type === 'image' ? void apply(o, effect.effect, effect.values) : setEffect(null)
    }
    d.setSide(side, (all) => all.map((o) => (o.id !== effect.id || o.type !== 'image' ? o : effect.kind === 'cut' ? { ...o, cutUrl: effect.cutUrl } : { ...o, halftone: effect.value })))
    setEffect(null)
  }
  const fixes: Fixes = selected
    ? {
        inside: () => change(bringInside(selected, g)),
        shrink: () => d.setSide(side, (all) => shrinkToLimit(all, selected.id, g, settings.joinMm)),
        cover: () => change(snapTo([selected], 'cover', g)[0]),
        mirror: () => d.setEdges({ mode: 'mirror' }),
      }
    : {}

  // ---- keyboard
  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement
    if (checking || filesOpen || effect || el.closest('input, textarea, [role="listbox"], [contenteditable]')) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.code === 'KeyZ') {
      e.preventDefault()
      if (e.shiftKey) d.redo()
      else d.undo()
      return
    }
    if (!selected || solid) return
    if (e.key === 'Escape') {
      e.preventDefault()
      select(null)
    } else if (mod && e.code === 'KeyD') {
      e.preventDefault()
      copy(selected)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      remove(selected.id)
    } else if (e.key.startsWith('Arrow') && !el.closest('ul')) {
      e.preventDefault()
      const n = e.shiftKey ? 10 : 1
      change({ ...selected, x: selected.x + (e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0), y: selected.y + (e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0) }, 'arrows')
    }
  }
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // the top layer is the first row
  const layers = [...objects].reverse()
  const sortable = useSortableList<string>({
    ids: layers.map((o) => o.id),
    label: (id) => stickerName(objects.find((o) => o.id === id)!, objects) ?? objectName(objects.find((o) => o.id === id)!),
    onMove: (id, to) => d.setSide(side, () => moveItem(layers, (o) => o.id === id, to).reverse()),
  })

  if (checking)
    return (
      <CheckScreen
        d={d}
        settings={settings}
        target={target}
        onBack={() => setChecking(false)}
        onEdit={(k, id) => {
          setChecking(false)
          setSolidOn(false)
          setSide(k)
          setSelectedId(id ?? null)
        }}
        onDone={onDone}
      />
    )

  // the object as the effect being set up shows it
  const shown = effect ? objects.map((o) => (o.id !== effect.id || o.type !== 'image' || effect.kind === 'module' ? o : effect.kind === 'cut' ? { ...o, cutUrl: effect.cutUrl, made: null, halftone: null } : { ...o, halftone: effect.value })) : objects
  const cutObject = effect?.kind === 'cut' ? (objects.find((o) => o.id === effect.id) as ImageObject | undefined) : undefined
  const objectIssues = d.issues.filter((i) => i.objectId === selectedId)
  const addButton = 'flex h-[84px] cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-input-soft bg-background font-medium hover:bg-accent [&_svg]:size-5'

  return (
    <div className="grid h-full grid-rows-[64px_minmax(0,1fr)] bg-background phone:flex phone:flex-col phone:overflow-y-auto" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
      <header className="flex items-center gap-3 border-b pr-6 pl-4 phone:min-h-16 phone:flex-none phone:gap-2 phone:pr-3 phone:pl-2">
        <IconButton label="Назад до калькулятора" onClick={onClose}>
          <ArrowLeft />
        </IconButton>
        <h1 className="m-0 truncate text-lg leading-6 font-semibold phone:min-w-0 phone:flex-1 phone:text-base">{target.title}</h1>
        {productMenu}
        {g.blank && (
          <Button variant="ghost" className="phone:hidden" onClick={onClose}>
            Змінити параметри
          </Button>
        )}
        <span className="contents phone:hidden">
          <SaveMark state={d.state} />
        </span>
        {g.blank && <TemplateButton scene={g.blank} variant="outline" className="phone:hidden" />}
      </header>
      <div className="grid min-h-0 grid-cols-[256px_minmax(0,1fr)_320px] phone:flex phone:flex-none phone:flex-col">
        <aside className="flex min-h-0 flex-col gap-6 overflow-y-auto border-r px-4 py-5 phone:order-2 phone:gap-4 phone:overflow-visible phone:border-r-0 phone:border-b phone:py-3">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={addButton} disabled={Boolean(effect)} onClick={() => setFilesOpen(true)}>
              <ImageIcon />
              Зображення
            </button>
            <button type="button" className={addButton} disabled={Boolean(effect)} onClick={addText}>
              <Type />
              Текст
            </button>
          </div>
          {layers.length > 0 && (
            <div>
              <Caption>Шари</Caption>
              <ul className="-mx-2 my-0 flex list-none flex-col gap-0.5 p-0">
                {layers.map((o) => {
                  const b = boundsOf(o)
                  const m = Math.max(b.w, b.h) * 1.08
                  return (
                    <li key={o.id} {...sortable.itemProps(o.id)} className={cn('flex h-12 items-center gap-2.5 rounded-md px-2', o.id === selectedId && 'bg-accent', sortable.isDragging(o.id) && 'opacity-50', sortable.isOver(o.id) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
                      <button type="button" aria-pressed={o.id === selectedId} onClick={() => select(o.id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-none bg-transparent p-0 text-left">
                        <span className="grid size-9 flex-none place-items-center overflow-hidden rounded-sm border" style={{ background: o.type === 'text' ? undefined : fill }}>
                          {o.type === 'text' ? (
                            <Type className="size-4" />
                          ) : (
                            <svg viewBox={`${-m / 2} ${-m / 2} ${m} ${m}`} width={34} height={34} aria-hidden="true">
                              <g transform={`rotate(${o.rot})`}>
                                <ObjectArt o={o} settings={settings} />
                              </g>
                            </svg>
                          )}
                        </span>
                        <span className="truncate">{stickerName(o, objects) ?? objectName(o)}</span>
                      </button>
                      <button type="button" {...sortable.handleProps(o.id)} className="cursor-grab border-none bg-transparent p-0 text-muted-foreground">
                        <GripVertical className="size-4" />
                      </button>
                    </li>
                  )
                })}
              </ul>
              <span className="sr-only" aria-live="polite">
                {sortable.announce}
              </span>
            </div>
          )}
        </aside>

        <main className="flex min-h-0 min-w-0 flex-col bg-muted phone:order-1 phone:h-[68dvh] phone:flex-none">
          <div className="flex h-[52px] flex-none items-center gap-1 px-4">
            <IconButton label="Скасувати дію" disabled={!d.canUndo || Boolean(effect)} onClick={d.undo}>
              <Undo2 />
            </IconButton>
            <IconButton label="Повернути дію" disabled={!d.canRedo || Boolean(effect)} onClick={d.redo}>
              <Redo2 />
            </IconButton>
            <span className="flex-1" />
            <DimsButton
              on={dims && !solid}
              onChange={(on) => {
                setSolidOn(false)
                setDims(on)
              }}
            />
            {!g.blank && (g.sheet || has3d()) && <ToolButton icon={Box} label="3D" on={solid} disabled={Boolean(effect)} onChange={openSolid} />}
            <span className="flex-1" />
            <IconButton label="Зменшити" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
              <Minus />
            </IconButton>
            <span className="num min-w-12 text-center">{Math.round(ZOOM[zoom] * 100)} %</span>
            <IconButton label="Збільшити" disabled={zoom === ZOOM.length - 1} onClick={() => setZoom(zoom + 1)}>
              <Plus />
            </IconButton>
          </div>
          {solid && g.sheet ? (
            <Solid3D className="min-h-0 flex-1" g={g} sheet={sheet} zoom={ZOOM[zoom]} turnTo={turnTo} onGrab={() => setTurnTo(null)} label={g.cup ? 'Чашка з дизайном у 3D' : 'Полотно на стіні у 3D'} />
          ) : solid ? (
            <DesignView3D d={d} settings={settings} fill={fill} zoom={ZOOM[zoom]} turnTo={turnTo} onGrab={() => setTurnTo(null)} />
          ) : (
            <Stage
              className="flex-1"
              g={g}
              objects={shown}
              settings={settings}
              edges={d.edges}
              label={`${SIDE_NAME[side]}: ${printSize(objects, g, settings.joinMm) ?? 'без друку'}`}
              dims={dims && !effect}
              zoom={ZOOM[zoom]}
              selectedId={effect ? effect.id : selectedId}
              onSelect={select}
              onChange={change}
              frozen={Boolean(effect)}
              issues={d.issues}
              onDropFiles={effect ? undefined : (f) => void dropFiles(f)}
              overlay={cutObject && effect?.kind === 'cut' && <Compare o={cutObject} at={effect.at} u={g.ui / g.scale} onMove={(at) => setEffect({ ...effect, at })} />}
              empty={<EmptyHint dark={isDark(fill)} />}
            />
          )}
          {g.blank && <BlankLegend scene={g.blank} />}
          {g.blank && <TemplateButton scene={g.blank} className="hidden flex-none self-center phone:flex" />}
          <div role="group" aria-label={views.length ? 'Вид виробу' : 'Сторона виробу'} className="flex flex-none justify-center gap-2 px-4 pt-2 pb-4">
            {views.map((v) => (
              <ViewButton key={v.id} thumb={g.canvas && !v.solid ? <SideThumb g={g} objects={objects} edges={d.edges} settings={settings} /> : <SolidThumb g={g} sheet={sheet} yaw={v.yaw} />} title={v.title} note={v.note} on={v.id === view?.id && !(solid && g.cup && !turnTo)} onClick={() => openView(v)} />
            ))}
            {!views.length && !(g.blank && d.keys.length === 1) && d.keys.map((k) => (
              <SideButton key={k} g={d.geometry.get(k)!} objects={d.sides[k] ?? []} settings={settings} on={solid ? k === side && Boolean(turnTo) : k === side} onClick={() => openSide(k)} />
            ))}
          </div>
        </main>

        <aside className="flex min-h-0 min-w-0 flex-col border-l phone:order-3 phone:border-l-0">
          <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pt-5 pb-3 phone:flex-none phone:overflow-visible">
          {selected && <ObjectHead o={selected} title={stickerName(selected, objects)} onCopy={effect ? undefined : () => copy(selected)} onRemove={() => remove(selected.id)} />}
          {effect?.kind === 'cut' && <CutPanel onApply={applyEffect} onCancel={() => setEffect(null)} />}
          {effect?.kind === 'dots' && <HalftonePanel value={effect.value} settings={settings} onChange={(value) => setEffect({ ...effect, value })} onApply={applyEffect} onCancel={() => setEffect(null)} />}
          {effect?.kind === 'module' && <ModulePanel effect={effect.effect} values={effect.values} settings={settings} busy={work !== null} onChange={(values) => setEffect({ ...effect, values })} onApply={applyEffect} onCancel={() => setEffect(null)} />}
          {!effect && selected?.type === 'image' && (
            <ImagePanel key={selected.id} o={selected} g={g} settings={settings} onChange={change} issues={objectIssues} fixes={fixes} busy={work?.id === selected.id ? work.moduleId : null} onModule={(e) => openModule(selected, e)} onCut={() => void cut(selected)} onDots={() => setEffect({ kind: 'dots', id: selected.id, value: selected.halftone ?? { shape: settings.halftone.shape, stepMm: settings.halftone.stepMm, angle: settings.halftone.angle, color: settings.halftone.color } })} />
          )}
          {!effect && selected?.type === 'text' && <TextPanel key={selected.id} o={selected} g={g} settings={settings} onChange={change} issues={objectIssues} fixes={fixes} focus={newText === selected.id} />}
          {!effect && Boolean(g.canvas?.wrapMm) && selected?.type !== 'text' && objects.length > 0 && <EdgesField value={d.edges} colors={settings.colors} any={settings.anyColor} onChange={d.setEdges} />}
          </div>
          <div className="flex flex-none flex-col gap-3 px-4 pt-3 pb-5">
            <PrintList d={d} />
            <Price calc={d.calc} />
            <Button
              className="h-11 w-full"
              disabled={!d.places.length || Boolean(effect)}
              onClick={() => {
                select(null)
                setChecking(true)
              }}
            >
              <Check />
              Готово
            </Button>
          </div>
        </aside>
      </div>
      {filesOpen && <FileDialog settings={settings} onClose={() => setFilesOpen(false)} onAdd={addImage} />}
    </div>
  )
}

function ToolButton({ icon: Icon, label, on, disabled, onChange }: { icon: typeof Ruler; label: string; on: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <Button type="button" variant="ghost" aria-pressed={on} disabled={disabled} onClick={() => onChange(!on)} className={cn(on && 'bg-primary/12 text-primary hover:bg-primary/16 hover:text-primary')}>
      <Icon />
      {label}
    </Button>
  )
}

export const DimsButton = (p: { on: boolean; onChange: (v: boolean) => void }) => <ToolButton icon={Ruler} label="Розміри" {...p} />

function EmptyHint({ dark }: { dark: boolean }) {
  return (
    <g textAnchor="middle" pointerEvents="none" color={dark ? '#e4e4e7' : '#52525b'}>
      <ImageIcon x={-22} y={-62} width={44} height={44} strokeWidth={1.6} />
      <text y={14} fontSize={17} fontWeight={500} fill="currentColor">
        Перетягніть файл сюди
      </text>
    </g>
  )
}

/** «Було» on the left of the line, «Стало» on the right; the line is dragged. mm around the axis */
function Compare({ o, at, u, onMove }: { o: ImageObject; at: number; u: number; onMove: (at: number) => void }) {
  const ref = useRef<SVGGElement>(null)
  const { w, h } = o
  const x = (at * w) / 2
  const move = (e: React.PointerEvent) => {
    const m = ref.current?.getScreenCTM()
    if (!m) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    onMove(Math.max(-1, Math.min(1, (2 * p.x) / w)))
  }
  const tag = (text: string, tx: number, wide: number) => (
    <g transform={`translate(${tx} ${-h / 2 + 6 * u}) scale(${u})`}>
      <rect width={wide} height={21} rx={4} fill="#18181b" fillOpacity={0.78} />
      <text x={wide / 2} y={15} fontSize={13} fontWeight={500} textAnchor="middle" fill="#fff">
        {text}
      </text>
    </g>
  )
  return (
    <g ref={ref} transform={`translate(${o.x} ${o.y}) rotate(${o.rot})`}>
      <clipPath id="designer-before">
        <rect x={-w / 2} y={-h / 2} width={w / 2 + x} height={h} />
      </clipPath>
      <image href={o.url} x={-w / 2} y={-h / 2} width={w} height={h} preserveAspectRatio="none" clipPath="url(#designer-before)" />
      {tag('Було', -w / 2 + 6 * u, 46)}
      {tag('Стало', w / 2 - 58 * u, 52)}
      <g
        role="slider"
        tabIndex={0}
        aria-label="Порівняти до і після"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((at + 1) * 50)}
        className="cursor-ew-resize"
        onKeyDown={(e) => {
          const step = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0
          if (step) onMove(Math.max(-1, Math.min(1, at + step)))
        }}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(e)}
      >
        <path d={`M${x} ${-h / 2}V${h / 2}`} stroke="transparent" strokeWidth={20 * u} />
        <path d={`M${x} ${-h / 2}V${h / 2}`} stroke="#fff" strokeWidth={5 * u} />
        <path d={`M${x} ${-h / 2}V${h / 2}`} stroke="var(--primary)" strokeWidth={2.5 * u} />
        <g transform={`translate(${x} 0) scale(${u})`}>
          <circle r={14} fill="#fff" stroke="var(--primary)" strokeWidth={2.5} />
          <MoveHorizontal x={-9} y={-9} width={18} height={18} color="var(--primary)" />
        </g>
      </g>
    </g>
  )
}
