/** The marks of a photo: nine points of the left half are dragged, the right half mirrors them. */
import { type KeyboardEvent, type PointerEvent, useRef } from 'react'

import { fillMarks, MAIN_MARKS, type MainMark, MARK_LABEL } from './model/photo'
import type { GarmentPhoto, Marks } from './types'

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
/** these two lie on the middle line: moving `ob` aside moves the line itself */
const ON_AXIS: MainMark[] = ['ob', 'hb']

export function PhotoMarks({ photo, onChange, className }: { photo: GarmentPhoto; onChange: (marks: Marks) => void; className?: string }) {
  const svg = useRef<SVGSVGElement>(null)
  const { marks, pxW, pxH } = photo
  const axis = marks.ob[0]
  // sizes on the screen do not depend on the resolution of the photo
  const u = pxW / 1000
  const pad = 30 * u

  const move = (key: MainMark, x: number, y: number) => {
    const at = [Math.round(Math.max(0, Math.min(pxW, x))), Math.round(Math.max(0, Math.min(pxH, y)))] as const
    // the left half stays to the left of the middle line
    const next = { ...marks, [key]: ON_AXIS.includes(key) ? at : ([Math.min(at[0], axis - 2), at[1]] as const) }
    if (key === 'hb') next.ob = [at[0], marks.ob[1]]
    onChange(fillMarks(next))
  }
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
    <svg ref={svg} viewBox={`${-pad} ${-pad} ${pxW + 2 * pad} ${pxH + 2 * pad}`} role="group" aria-label="Мітки на фото" className={className}>
      <image href={photo.url} width={pxW} height={pxH} />
      <path d={`M${axis} 0V${pxH}`} stroke="var(--primary)" strokeOpacity={0.6} strokeWidth={1.2 * u} strokeDasharray={`${6 * u} ${6 * u}`} />
      {MAIN_MARKS.filter((k) => !ON_AXIS.includes(k)).map((k) => (
        <circle key={k} cx={2 * axis - marks[k][0]} cy={marks[k][1]} r={4 * u} fill="var(--primary)" fillOpacity={0.45} />
      ))}
      {MAIN_MARKS.map((k) => (
        <g key={k} role="button" tabIndex={0} aria-label={MARK_LABEL[k]} data-mark={k} transform={`translate(${at(k)[0]} ${at(k)[1]})`} className="group cursor-grab touch-none outline-none active:cursor-grabbing" onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag(k)} onKeyDown={nudge(k)}>
          <title>{MARK_LABEL[k]}</title>
          <circle r={18 * u} fill="transparent" />
          <circle r={8 * u} fill="#fff" stroke="var(--primary)" strokeWidth={3 * u} className="group-hover:fill-primary group-focus-visible:fill-primary" />
        </g>
      ))}
    </svg>
  )
}
