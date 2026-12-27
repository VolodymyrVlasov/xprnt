import { useCallback, useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

import type { SideGeometry } from './model/garment'
import { drawCup, drawStretched, MAX_CANVAS_TURN, type Sheet } from './solids'

const TURN_MS = 400
const STEP = 0.15
const PER_PX = 0.008
/** 3D of a cup or a canvas (Pd-Cup-3D): only to look at, turned with the mouse, a finger or the arrow keys */
export function Solid3D({ g, sheet, turnTo, zoom = 1, onGrab, label, className }: { g: SideGeometry; sheet: Sheet | null; turnTo: { yaw: number } | null; zoom?: number; onGrab: () => void; label: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const yaw = useRef(turnTo?.yaw ?? 0.45)
  const frame = useRef(0)
  const grab = useRef<number | null>(null)
  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const k = window.devicePixelRatio || 1
    const [w, h] = [Math.round(el.clientWidth * k), Math.round(el.clientHeight * k)]
    if (el.width !== w) el.width = w
    if (el.height !== h) el.height = h
    if (g.cup) drawCup(ctx, g, sheet, yaw.current)
    else drawStretched(ctx, g, sheet, yaw.current)
  }, [g, sheet])

  useEffect(() => {
    draw()
    const size = new ResizeObserver(draw)
    size.observe(canvas.current!)
    return () => size.disconnect()
  }, [draw])
  useEffect(() => {
    if (!turnTo) return
    const from = yaw.current
    let way = turnTo.yaw - from
    if (g.cup) way -= Math.round(way / (2 * Math.PI)) * 2 * Math.PI
    const start = performance.now()
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const step = (now: number) => {
      const t = calm ? 1 : Math.min(1, (now - start) / TURN_MS)
      yaw.current = from + way * (1 - (1 - t) ** 3)
      draw()
      if (t < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame.current)
    // a new picture must not turn the product again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnTo])

  const turn = (by: number) => {
    cancelAnimationFrame(frame.current)
    onGrab()
    const next = yaw.current + by
    yaw.current = g.cup ? next : Math.max(-MAX_CANVAS_TURN, Math.min(MAX_CANVAS_TURN, next))
    draw()
  }
  return (
    <div className={cn('overflow-auto p-6', className)}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        tabIndex={0}
        className="block cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          grab.current = e.clientX
        }}
        onPointerMove={(e) => {
          if (grab.current === null) return
          turn((grab.current - e.clientX) * PER_PX)
          grab.current = e.clientX
        }}
        onPointerUp={() => (grab.current = null)}
        onPointerCancel={() => (grab.current = null)}
        onKeyDown={(e) => {
          const by = e.key === 'ArrowLeft' ? STEP : e.key === 'ArrowRight' ? -STEP : 0
          if (!by) return
          e.preventDefault()
          turn(by)
        }}
      />
    </div>
  )
}
