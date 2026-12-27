import { useEffect, useRef } from 'react'

import { Garment, PrintedArt } from './Art'
import { mmTransform, type SideGeometry } from './model/garment'
import { drawCup, drawStretched, type Sheet } from './solids'
import type { CanvasEdges, DesignObject, DesignSettings } from './types'

/** a cup or a canvas on the wall as a small picture */
export function SolidThumb({ g, sheet, yaw, size = 48 }: { g: SideGeometry; sheet: Sheet | null; yaw: number; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    if (g.cup) drawCup(ctx, g, sheet, yaw, true)
    else drawStretched(ctx, g, sheet, yaw, true)
  }, [g, sheet, yaw])
  return <canvas ref={ref} width={size * 2} height={size * 2} aria-hidden="true" className="flex-none" style={{ width: size, height: size }} />
}

/** a small picture of the side for the buttons and lists */
export function SideThumb({ g, objects, settings, edges, size = 48 }: { g: SideGeometry; objects: DesignObject[]; settings: DesignSettings; edges?: CanvasEdges; size?: number }) {
  const { x, y, w, h } = g.view
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} width={size} height={size} aria-hidden="true" className="flex-none">
      <Garment g={g} thumb />
      <g transform={mmTransform(g)}>
        <PrintedArt g={g} objects={objects} settings={settings} edges={edges} />
      </g>
    </svg>
  )
}
