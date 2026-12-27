import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

import type { ShirtShape } from './types'
import { createViewer, REST_PITCH, type ShirtArtwork, type ShirtViewer } from './viewer'

const TURN_MS = 450
const STEP = 0.15

/** where the shirt should look; a new object turns it again, even to the same side */
export interface ShirtTurn {
  yaw: number
}

interface Props {
  shape: ShirtShape
  /** #rrggbb */
  hex: string
  art?: ShirtArtwork
  label: string
  startYaw?: number
  turnTo?: ShirtTurn | null
  zoom?: number
  /** the person took the shirt with the mouse, a finger or the arrow keys */
  onGrab?: () => void
  className?: string
}

/** A shirt that can be turned. The canvas is made here: a lost WebGL context cannot be used twice. */
export function Shirt3D({ shape, hex, art, label, startYaw = 0.55, turnTo, zoom = 1, onGrab, className }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const viewer = useRef<ShirtViewer | null>(null)
  const frame = useRef(0)
  const grab = useRef<{ x: number; y: number } | null>(null)
  const yaw = useRef(startYaw)

  useEffect(() => {
    const el = box.current!
    const canvas = document.createElement('canvas')
    canvas.className = 'block size-full'
    el.append(canvas)
    const v = createViewer(canvas)
    viewer.current = v
    if (v) v.yaw = yaw.current
    const size = new ResizeObserver(() => v?.draw())
    size.observe(el)
    return () => {
      if (v) yaw.current = v.yaw
      cancelAnimationFrame(frame.current)
      size.disconnect()
      v?.destroy()
      viewer.current = null
      canvas.remove()
    }
  }, [])

  useEffect(() => {
    viewer.current?.setShape(shape)
    viewer.current?.draw()
  }, [shape])
  useEffect(() => {
    viewer.current?.setColor(hex)
    viewer.current?.draw()
  }, [hex])
  useEffect(() => {
    viewer.current?.setArt(art ?? {})
    viewer.current?.draw()
  }, [art])
  useEffect(() => {
    if (!viewer.current) return
    viewer.current.zoom = zoom
    viewer.current.draw()
  }, [zoom])

  useEffect(() => {
    const v = viewer.current
    if (!v || !turnTo) return
    const full = 2 * Math.PI
    const from = { yaw: v.yaw, pitch: v.pitch }
    // the shorter way around
    let way = (turnTo.yaw - from.yaw) % full
    if (way > Math.PI) way -= full
    if (way < -Math.PI) way += full
    const at = (k: number) => {
      const e = 1 - (1 - k) ** 3
      v.yaw = from.yaw + way * e
      v.pitch = from.pitch + (REST_PITCH - from.pitch) * e
      v.draw()
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return at(1)
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - start) / TURN_MS))
      at(k)
      if (k < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame.current)
  }, [turnTo])

  const take = () => {
    cancelAnimationFrame(frame.current)
    onGrab?.()
  }
  return (
    <div
      ref={box}
      role="img"
      aria-label={`${label}, можна крутити`}
      tabIndex={0}
      className={cn('cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing', className)}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        grab.current = { x: e.clientX, y: e.clientY }
        take()
      }}
      onPointerMove={(e) => {
        const g = grab.current
        if (!g || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        viewer.current?.turn((e.clientX - g.x) * 0.01, (e.clientY - g.y) * 0.006)
        grab.current = { x: e.clientX, y: e.clientY }
      }}
      onPointerUp={() => (grab.current = null)}
      onPointerCancel={() => (grab.current = null)}
      onKeyDown={(e) => {
        const dx = e.key === 'ArrowLeft' ? -STEP : e.key === 'ArrowRight' ? STEP : 0
        const dy = e.key === 'ArrowUp' ? -STEP : e.key === 'ArrowDown' ? STEP : 0
        if (!dx && !dy) return
        e.preventDefault()
        take()
        viewer.current?.turn(dx, dy)
      }}
    />
  )
}
