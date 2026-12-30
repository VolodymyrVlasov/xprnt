import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import { BlankFrame, CanvasFrame, Dimensions, FieldDimensions, PrintedArt, PrintTag } from './Art'
import { GarmentLayer } from './GarmentLayer'
import { isSticker, squared } from './model/blank'
import { mmTransform, pathOf, type SideGeometry } from './model/garment'
import { sizeOf } from './model/labels'
import { type DesignIssue, isFree, isOutside, printsOf, scaleObject } from './model/objects'
import { fontOf, layoutText, MAX_BEND, retext } from './model/text'
import type { CanvasEdges, DesignObject, DesignSettings, TextObject } from './types'

/** closer than this the object sticks to the axis */
const STICK_MM = 3
const STICK_DEG = 3
let gesture = 0

interface Props {
  g: SideGeometry
  objects: DesignObject[]
  settings: DesignSettings
  edges?: CanvasEdges
  label: string
  dims: boolean
  zoom?: number
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** `key` is the same during one gesture */
  onChange: (o: DesignObject, key: string) => void
  /** handles are hidden while an effect is being set up */
  frozen?: boolean
  onDropFiles?: (f: FileList) => void
  /** of a flat product: contours that are too close turn red */
  issues?: DesignIssue[]
  /** drawn above the objects, mm around the axis */
  overlay?: React.ReactNode
  /** above everything, units of the drawing */
  guides?: React.ReactNode
  empty?: React.ReactNode
  dimFont?: number
  className?: string
}

type Corner = readonly [-1 | 1, -1 | 1]
const CORNERS: Corner[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]

export function Stage({ g, objects, settings, edges, label, dims, zoom = 1, selectedId, onSelect, onChange, frozen, onDropFiles, overlay, guides, empty, dimFont, className, issues }: Props) {
  const mmRef = useRef<SVGGElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const lastZoom = useRef(zoom)
  // the middle of the view stays in the middle
  useLayoutEffect(() => {
    const el = box.current
    const k = zoom / lastZoom.current
    lastZoom.current = zoom
    if (!el || k === 1) return
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * k - el.clientWidth / 2
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * k - el.clientHeight / 2
  }, [zoom])
  const [axis, setAxis] = useState(false)
  const [over, setOver] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const prints = printsOf(g.key, objects, g, settings.joinMm)
  // the distances are shown for one print: the selected one, or the only one
  const measured = prints.find((p) => p.objects.some((o) => o.id === selectedId)) ?? (prints.length === 1 ? prints[0] : null)
  const frame = objects.find((o) => o.id === selectedId) ?? null
  const px = 1 / g.scale // one unit of the drawing in mm
  const u = g.ui * px

  const toMm = useCallback((e: { clientX: number; clientY: number }) => {
    const m = mmRef.current?.getScreenCTM()
    if (!m) return { x: 0, y: 0 }
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }, [])

  /** follows the pointer until it is released, also outside the drawing */
  const follow = (e: React.PointerEvent, move: (p: { x: number; y: number }, ev: PointerEvent, key: string) => void) => {
    if (e.button !== 0) return
    e.stopPropagation()
    stop.current?.()
    const key = `gesture-${++gesture}`
    const id = e.pointerId
    const onMove = (ev: PointerEvent) => ev.pointerId === id && move(toMm(ev), ev, key)
    const end = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== id) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = null
      setAxis(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    stop.current = () => end()
  }
  const drag = (e: React.PointerEvent, o: DesignObject) => {
    onSelect(o.id)
    if (frozen) return
    const from = toMm(e)
    follow(e, (p, _ev, key) => {
      let x = o.x + p.x - from.x
      const stuck = Math.abs(x) < STICK_MM
      if (stuck) x = 0
      setAxis(stuck)
      onChange({ ...o, x, y: o.y + p.y - from.y }, key)
    })
  }
  const resize = (e: React.PointerEvent, o: DesignObject, [cx, cy]: Corner) => {
    const a = (o.rot * Math.PI) / 180
    const [cos, sin] = [Math.cos(a), Math.sin(a)]
    // the opposite corner does not move
    const fx = o.x - (cx * o.w * cos - cy * o.h * sin) / 2
    const fy = o.y - (cx * o.w * sin + cy * o.h * cos) / 2
    const free = isFree(o)
    follow(e, (p, _ev, key) => {
      const lx = Math.max(1, ((p.x - fx) * cos + (p.y - fy) * sin) * cx)
      const ly = Math.max(1, (-(p.x - fx) * sin + (p.y - fy) * cos) * cy)
      const next = free ? squared({ ...o, w: lx, h: ly }, o) : scaleObject(o, (lx * o.w + ly * o.h) / (o.w * o.w + o.h * o.h))
      onChange({ ...next, x: fx + (cx * next.w * cos - cy * next.h * sin) / 2, y: fy + (cx * next.w * sin + cy * next.h * cos) / 2 }, key)
    })
  }
  const rotate = (e: React.PointerEvent, o: DesignObject) =>
    follow(e, (p, ev, key) => {
      let deg = (Math.atan2(p.x - o.x, o.y - p.y) * 180) / Math.PI
      const near = Math.round(deg / 90) * 90
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15
      else if (Math.abs(deg - near) < STICK_DEG) deg = near
      onChange({ ...o, rot: Math.round(deg) }, key)
    })

  /** the round handle on the line of the letters: how much it is bent, or the diameter of the circle */
  const bend = (e: React.PointerEvent, o: TextObject) => {
    const start = toMm(e)
    const a = (-o.rot * Math.PI) / 180
    follow(e, (p, _ev, key) => {
      const [dx, dy] = [p.x - start.x, p.y - start.y]
      if (o.curve?.kind === 'circle') {
        const wide = dx * Math.cos(a) - dy * Math.sin(a)
        return onChange(retext(o, { curve: { kind: 'circle', diameterMm: Math.max(10, Math.round(o.curve.diameterMm + 2 * wide)) } }, settings.fonts), key)
      }
      // an arc of the width w is w × angle / 8 high
      const up = -(dx * Math.sin(a) + dy * Math.cos(a))
      const deg = (o.curve?.kind === 'arc' ? o.curve.bend : 0) + ((8 * up) / o.w) * (180 / Math.PI)
      onChange(retext(o, { curve: { kind: 'arc', bend: Math.round(Math.max(-MAX_BEND, Math.min(MAX_BEND, deg))) } }, settings.fonts), key)
    })
  }

  const outside = objects.some((o) => isOutside(o, g))
  const curved = frame?.type === 'text' && frame.curve && frame.text.trim() ? frame : null
  const ring = curved && layoutText(curved, fontOf(settings.fonts, curved.fontId)).ring
  const out = frame && isSticker(frame) ? 3 * u : 0
  const { x, y, w, h } = g.view
  return (
    <div
      ref={box}
      className={cn('min-h-0 min-w-0 overflow-auto', className)}
      onDragOver={
        onDropFiles &&
        ((e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setOver(true)
        })
      }
      onDragLeave={() => setOver(false)}
      onDrop={
        onDropFiles &&
        ((e) => {
          e.preventDefault()
          setOver(false)
          if (e.dataTransfer.files.length) onDropFiles(e.dataTransfer.files)
        })
      }
    >
      <div className="relative" style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
        <GarmentLayer g={g} />
        <svg viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={label} className="absolute inset-0 size-full touch-none select-none" onPointerDown={() => onSelect(null)}>
          <g ref={mmRef} transform={mmTransform(g)}>
            {!objects.length && empty && <g transform={`translate(0 ${g.zone.y + g.zone.h * 0.45}) scale(${u})`}>{empty}</g>}
            <g pointerEvents="none">
              <PrintedArt g={g} objects={objects} settings={settings} edges={edges} ghost />
            </g>
            {(!g.blank || over) && <path
              d={pathOf(g.field)}
              fill={over ? 'var(--primary)' : 'none'}
              fillOpacity={0.08}
              stroke={outside ? 'var(--destructive)' : over ? 'var(--primary)' : '#71717a'}
              strokeWidth={(outside || over ? 2 : 1.3) * u}
              strokeDasharray={`${7 * u} ${6 * u}`}
              pointerEvents="none"
            />}
            {g.blank && <BlankFrame g={g} objects={objects} issues={issues} />}
            {objects.map((o) => (
              <rect key={o.id} data-object={o.id} x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} transform={`translate(${o.x} ${o.y}) rotate(${o.rot})`} fill="transparent" onPointerDown={(e) => drag(e, o)} className={frozen ? undefined : 'cursor-move'} />
            ))}
            {overlay}
            {g.canvas && <CanvasFrame g={g} />}
            {axis && <path d={`M0 ${g.zone.y}v${g.zone.h}`} stroke="var(--primary)" strokeWidth={1.2 * u} strokeDasharray={`${4 * u} ${4 * u}`} />}
          </g>
          {guides}
          {dims && (g.sheet ? <FieldDimensions g={g} font={dimFont} /> : measured && <Dimensions g={g} b={measured.rect} font={dimFont} />)}
          {!g.sheet && prints.length > 1 && prints.map((p, i) => <PrintTag key={i} g={g} rect={p.rect} text={`${i + 1} · ${sizeOf(p.rect)}`} />)}
          {frame && (
            <g transform={`${mmTransform(g)} translate(${frame.x} ${frame.y}) rotate(${frame.rot})`} stroke="var(--primary)" strokeWidth={2 * u}>
              {/* of a sticker the frame goes around the contour, which turns red when it is too close */}
              <rect x={-frame.w / 2 - out} y={-frame.h / 2 - out} width={frame.w + 2 * out} height={frame.h + 2 * out} fill="none" pointerEvents="none" />
              {!frozen && !isSticker(frame) && (
                <>
                  <path d={`M0 ${-frame.h / 2}v${-22 * u}`} />
                  <circle cy={-frame.h / 2 - 28 * u} r={7 * u} fill="#fff" className="cursor-grab" data-handle="rotate" onPointerDown={(e) => rotate(e, frame)} />
                </>
              )}
              {!frozen &&
                CORNERS.map((c) => (
                  <rect
                    key={c.join()}
                    data-handle={c.join()}
                    x={c[0] * (frame.w / 2 + out) - 6 * u}
                    y={c[1] * (frame.h / 2 + out) - 6 * u}
                    width={12 * u}
                    height={12 * u}
                    rx={2 * u}
                    fill="#fff"
                    className={c[0] === c[1] ? 'cursor-nwse-resize' : 'cursor-nesw-resize'}
                    onPointerDown={(e) => resize(e, frame, c)}
                  />
                ))}
              {!frozen && curved && ring && (
                <circle
                  cx={curved.curve!.kind === 'circle' ? ring.x + ring.r : ring.x}
                  cy={curved.curve!.kind === 'circle' ? ring.y : ring.y - ring.r}
                  r={7 * u}
                  fill="var(--primary)"
                  stroke="#fff"
                  className={curved.curve!.kind === 'circle' ? 'cursor-ew-resize' : 'cursor-ns-resize'}
                  data-handle="curve"
                  onPointerDown={(e) => bend(e, curved)}
                />
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  )
}

