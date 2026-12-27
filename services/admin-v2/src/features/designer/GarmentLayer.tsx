import { useLayoutEffect, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import { Garment } from './Art'
import type { SideGeometry } from './model/garment'

const SETTLE_MS = 150
const MAX_PX = 3000

/**
 * The shirt under the objects being dragged. The browser counts the shadows of the drawing again on every frame, so
 * a moment after the last change the drawing is replaced with its own picture.
 */
export function GarmentLayer({ g }: { g: SideGeometry }) {
  const svg = useRef<SVGSVGElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState<string | null>(null)
  const [box, setBox] = useState('')
  const { x, y, w, h } = g.view
  const viewBox = `${x} ${y} ${w} ${h}`
  const key = JSON.stringify([g.key, g.garment?.shape, g.cup, g.canvas, g.fill, box])
  // a photo is a picture already, the others have no shadows
  const photo = g.kind !== 'body' || Boolean(g.garment?.photos?.[g.key === 'back' ? 'back' : 'front'])

  useLayoutEffect(() => {
    const seen = new ResizeObserver(([e]) => setBox(`${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`))
    seen.observe(svg.current!)
    return () => seen.disconnect()
  }, [])
  useLayoutEffect(() => {
    const [cw, ch] = box.split('x').map(Number)
    if (!cw || !ch || photo) return
    let on = true
    const draw = async () => {
      const k = Math.min(window.devicePixelRatio || 1, MAX_PX / Math.max(cw, ch))
      const copy = svg.current!.cloneNode(true) as SVGSVGElement
      copy.removeAttribute('class')
      copy.setAttribute('width', String(Math.round(cw * k)))
      copy.setAttribute('height', String(Math.round(ch * k)))
      const img = new Image()
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
      await img.decode()
      if (!on || !canvas.current) return
      canvas.current.width = Math.round(cw * k)
      canvas.current.height = Math.round(ch * k)
      canvas.current.getContext('2d')?.drawImage(img, 0, 0)
      setReady(key)
    }
    // without the picture the drawing itself stays
    const t = window.setTimeout(() => void draw().catch(() => undefined), SETTLE_MS)
    return () => {
      on = false
      window.clearTimeout(t)
    }
  }, [key, box, photo])

  const picture = !photo && ready === key
  return (
    <div aria-hidden="true" className="absolute inset-0">
      <svg ref={svg} viewBox={viewBox} className={cn('absolute inset-0 size-full', picture && 'invisible')}>
        <Garment g={g} />
      </svg>
      <canvas ref={canvas} className={cn('absolute inset-0 size-full', !picture && 'invisible')} />
    </div>
  )
}
