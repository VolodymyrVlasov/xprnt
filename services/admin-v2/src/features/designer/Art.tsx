/** What is drawn inside the SVG of a side: the shirt, the objects of the design, the sizes. */
import { useEffect, useId, useState } from 'react'

import { FabricShade, ShirtView } from '@/features/garments/ShirtView'

import { isDark, mmTransform, type SideGeometry, SLEEVE_PATH, SLEEVE_STITCH } from './model/garment'
import { mm } from './model/labels'
import { offsets, type Rect } from './model/objects'
import { fontOf, layoutText } from './model/text'
import { halftoneUrl, pictureUrl } from './render'
import type { DesignObject, DesignSettings, ImageObject } from './types'

/** `thumb` — a picture of 48 px: thick outlines, no fabric */
export function Garment({ g, fill, thumb }: { g: SideGeometry; fill: string; thumb?: boolean }) {
  if (!g.sleeve) return <ShirtView garment={g.garment} side={g.key === 'back' ? 'back' : 'front'} hex={fill} thumb={thumb} plain={thumb} />
  const strokeWidth = thumb ? 10 : 1.6
  return (
    <g strokeLinejoin="round" strokeLinecap="round" strokeWidth={strokeWidth}>
      <path d={SLEEVE_PATH} fill={fill} stroke="#8e8e98" />
      <path d={SLEEVE_STITCH} fill="none" stroke="#a1a1aa" strokeOpacity={0.55} />
    </g>
  )
}

function Picture({ o, minDotMm }: { o: ImageObject; minDotMm: number }) {
  const url = pictureUrl(o)
  const [dots, setDots] = useState<string | null>(null)
  const { halftone, w, h } = o
  useEffect(() => {
    if (!halftone) return
    let on = true
    // the last picture stays while the next one is counted
    const t = window.setTimeout(() => void halftoneUrl({ w, h }, url, halftone, minDotMm).then((u) => on && setDots(u)), 60)
    return () => {
      on = false
      window.clearTimeout(t)
    }
  }, [url, w, h, halftone, minDotMm])
  return <image href={halftone ? (dots ?? undefined) : url} x={-w / 2} y={-h / 2} width={w} height={h} preserveAspectRatio="none" />
}

/** one object around its own centre, mm */
export function ObjectArt({ o, settings }: { o: DesignObject; settings: DesignSettings }) {
  if (o.type === 'image') return <Picture o={o} minDotMm={settings.halftone.minDotMm} />
  if (o.type === 'text') {
    const font = fontOf(settings.fonts, o.fontId)
    const l = layoutText(o, font)
    return (
      <g fill={o.color} fontFamily={`"${font.family}"`} fontWeight={font.weight} fontSize={l.fontSize} style={{ whiteSpace: 'pre' }}>
        {l.lines.map((x, i) => (
          <text key={i} x={x.x} y={x.y} xmlSpace="preserve">
            {x.text}
          </text>
        ))}
      </g>
    )
  }
  return (
    <>
      <rect x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} fill="var(--primary)" fillOpacity={o.file ? 0.06 : 0.14} />
      {o.file && <image href={o.file.url} x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} preserveAspectRatio="xMidYMid meet" />}
    </>
  )
}

export function Objects({ objects, settings }: { objects: DesignObject[]; settings: DesignSettings }) {
  return objects.map((o) => (
    <g key={o.id} transform={`translate(${o.x} ${o.y}) rotate(${o.rot})`}>
      <ObjectArt o={o} settings={settings} />
    </g>
  ))
}

/** seams and folds of a photographed shirt seen through the print, only inside the frames of the objects */
export function PrintShade({ g, objects }: { g: SideGeometry; objects: DesignObject[] }) {
  const id = useId()
  if (g.sleeve) return null
  return (
    <>
      <clipPath id={id}>
        {objects.map((o) => (
          <rect key={o.id} x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} transform={`${mmTransform(g)} translate(${o.x} ${o.y}) rotate(${o.rot})`} />
        ))}
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <FabricShade garment={g.garment} side={g.key === 'back' ? 'back' : 'front'} />
      </g>
    </>
  )
}

/** «Розміри»: the print in the primary colour, the distances to the edges in grey. Units of the drawing. */
export function Dimensions({ g, b, fill, font = 14.5 }: { g: SideGeometry; b: Rect; fill: string; font?: number }) {
  const o = offsets(b, g)
  const u = g.ui
  const X = (x: number) => x * g.scale
  const Y = (y: number) => g.originY + y * g.scale
  const [x1, x2, y1, y2] = [X(b.x), X(b.x + b.w), Y(b.y), Y(b.y + b.h)]
  const [l, r] = [X(-g.widthMm / 2), X(g.widthMm / 2)]
  const bottom = Y(g.bottomMm)
  const hy = g.sleeve ? bottom + 51 * u : Math.max(Math.min(Y(g.zone.y + g.zone.h), bottom - 60 * u) + 30 * u, y2 + 24 * u)
  const vx = Math.max(X(g.zone.x + g.zone.w) + 36 * u, x2 + 30 * u)
  // the numbers lie on the fabric, only the bottom row of a sleeve is beside it
  const dark = isDark(fill)
  const fabric = { grey: dark ? '#a1a1aa' : '#71717a', ink: dark ? '#fafafa' : '#27272a', main: dark ? 'color-mix(in oklab, var(--primary) 50%, white)' : 'oklch(0.511 0.230 277.0)', halo: fill }
  const table = { grey: 'var(--muted-foreground)', ink: 'var(--foreground)', main: 'var(--primary)', halo: 'var(--muted)' }
  const row = g.sleeve ? table : fabric
  const ext = { stroke: 'var(--muted-foreground)', strokeOpacity: 0.6, strokeWidth: u, fill: 'none' }
  const text = { fontSize: font * u, fontWeight: 500, paintOrder: 'stroke', strokeWidth: 3 * u, strokeLinejoin: 'round' as const }
  const h = (a: number, z: number, value: number, main?: boolean) =>
    value > 0.5 && (main || g.measured) && (
      <g>
        <path d={`M${a} ${hy}H${z}M${a} ${hy - 6 * u}v${12 * u}M${z} ${hy - 6 * u}v${12 * u}`} fill="none" stroke={main ? row.main : row.grey} strokeWidth={(main ? 1.8 : 1.2) * u} />
        <text x={(a + z) / 2} y={hy - 8 * u} textAnchor="middle" {...text} stroke={row.halo} fontWeight={main ? 600 : 500} fill={main ? row.main : row.ink}>
          {mm(value)}
        </text>
      </g>
    )
  const v = (a: number, z: number, value: number, main?: boolean) =>
    value > 0.5 && (
      <g>
        <path d={`M${vx} ${a}V${z}M${vx - 6 * u} ${a}h${12 * u}M${vx - 6 * u} ${z}h${12 * u}`} fill="none" stroke={main ? fabric.main : fabric.grey} strokeWidth={(main ? 1.8 : 1.2) * u} />
        <text x={vx + 9 * u} y={(a + z) / 2 + font * 0.35 * u} {...text} stroke={fabric.halo} fontWeight={main ? 600 : 500} fill={main ? fabric.main : fabric.ink}>
          {mm(value)}
        </text>
      </g>
    )
  return (
    <g className="num" pointerEvents="none">
      <path
        {...ext}
        d={`M${x1} ${y2 + 4 * u}V${hy + 7 * u}M${x2} ${y2 + 4 * u}V${hy + 7 * u}M${x2 + 4 * u} ${y1}H${vx + 6 * u}M${x2 + 4 * u} ${y2}H${vx + 6 * u}${g.sleeve ? `M${l} ${bottom + 4 * u}V${hy + 7 * u}M${r} ${bottom + 4 * u}V${hy + 7 * u}` : `M0 ${g.originY}H${vx + 6 * u}`}`}
      />
      {h(l, x1, o.left)}
      {h(x1, x2, b.w, true)}
      {h(x2, r, o.right)}
      {!g.sleeve && v(g.originY, y1, o.top)}
      {v(y1, y2, b.h, true)}
      {g.measured && v(y2, bottom, o.bottom)}
    </g>
  )
}
