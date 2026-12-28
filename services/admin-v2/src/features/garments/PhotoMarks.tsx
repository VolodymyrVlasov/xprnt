/** The marks of a photo: nine points of the left half are dragged, the right half mirrors them. */
import { type KeyboardEvent, type PointerEvent, useRef } from 'react'

import { cn } from '@/lib/utils'

import { fillMarks, isPlaced, MAIN_MARKS, type MainMark, MARK_LABEL, ON_AXIS, withMark } from './model/photo'
import type { GarmentPhoto, Marks } from './types'

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export function PhotoMarks({ photo, active, onActive, onChange, className }: { photo: GarmentPhoto; active: MainMark | null; onActive: (key: MainMark) => void; onChange: (key: MainMark, marks: Marks) => void; className?: string }) {
  const svg = useRef<SVGSVGElement>(null)
  const { marks, pxW, pxH } = photo
  const axis = marks.ob[0]
  // sizes on the screen do not depend on the resolution of the photo
  const u = pxW / 1000
  const pad = 30 * u

  const move = (key: MainMark, x: number, y: number) => onChange(key, fillMarks(withMark(photo, key, x, y)))
  const drag = (key: MainMark) => (e: PointerEvent<SVGGElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    move(key, p.x, p.y)
  }
  const nudge = (key: MainMark) => (e: KeyboardEvent) => {
    const by = ARROWS[e.key]
    if (!by) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    move(key, marks[key][0] + by[0] * step, marks[key][1] + by[1] * step)
  }

  const at = (k: MainMark) => (k === 'hb' ? ([axis, marks.hb[1]] as const) : marks[k])
  return (
    <svg ref={svg} viewBox={`${-pad} ${-pad} ${pxW + 2 * pad} ${pxH + 2 * pad}`} role="group" aria-label="Точки на фото" className={className}>
      <image href={photo.url} width={pxW} height={pxH} />
      <path d={`M${axis} 0V${pxH}`} stroke="var(--primary)" strokeOpacity={0.6} strokeWidth={1.2 * u} strokeDasharray={`${6 * u} ${6 * u}`} />
      {MAIN_MARKS.filter((k) => !ON_AXIS.includes(k)).map((k) => (
        <circle key={k} cx={2 * axis - marks[k][0]} cy={marks[k][1]} r={4 * u} fill="var(--primary)" fillOpacity={0.45} />
      ))}
      {MAIN_MARKS.map((k) => (
        <g key={k} role="button" tabIndex={0} aria-label={isPlaced(photo, k) ? MARK_LABEL[k] : `${MARK_LABEL[k]}, не розставлено`} data-mark={k} onPointerEnter={() => onActive(k)} onFocus={() => onActive(k)} transform={`translate(${at(k)[0]} ${at(k)[1]})`} className="group cursor-grab touch-none outline-none active:cursor-grabbing" onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag(k)} onKeyDown={nudge(k)}>
          <title>{MARK_LABEL[k]}</title>
          <circle r={18 * u} fill={k === active ? 'var(--primary)' : 'transparent'} fillOpacity={0.18} />
          <circle r={8 * u} stroke={isPlaced(photo, k) ? '#fff' : 'var(--primary)'} strokeWidth={(isPlaced(photo, k) ? 2 : 3) * u} className={cn(isPlaced(photo, k) ? 'fill-primary' : 'fill-white', 'group-focus-visible:stroke-foreground')} />
        </g>
      ))}
    </svg>
  )
}
