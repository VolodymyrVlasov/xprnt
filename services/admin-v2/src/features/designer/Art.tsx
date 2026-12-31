/** What is drawn inside the SVG of a side: the shirt, the objects of the design, the sizes. */
import { useEffect, useId, useState } from 'react'

import { FabricShade, ShirtView } from '@/features/garments/ShirtView'

import { blankShape, isSticker, shapePath, STICKER_BLEED, stickerShape } from './model/blank'
import { circumference, isDark, mmTransform, type Rect, type SideGeometry, SLEEVE_PATH, SLEEVE_STITCH } from './model/garment'
import { mm } from './model/labels'
import { type DesignIssue, offsets } from './model/objects'
import { fontOf, layoutText } from './model/text'
import { halftoneUrl, pictureUrl } from './render'
import type { CanvasEdges, DesignObject, DesignSettings, ImageObject } from './types'

/** the product itself; `thumb` — a picture of 48 px: thick outlines, no fabric */
export function Garment({ g, thumb }: { g: SideGeometry; thumb?: boolean }) {
  if (g.cup) return <CupWall g={g} />
  if (g.blank) return <path d={shapePath(blankShape(g.blank, g.blank.bleedMm))} fill="#fff" stroke="#a1a1aa" strokeWidth={g.ui} />
  if (g.canvas) return <rect x={g.zone.x} y={g.zone.y} width={g.zone.w} height={g.zone.h} fill="#fff" stroke="#a1a1aa" strokeWidth={g.ui} />
  if (g.kind === 'body') return <ShirtView garment={g.garment!} side={g.key === 'back' ? 'back' : 'front'} hex={g.fill} thumb={thumb} plain={thumb} />
  const strokeWidth = thumb ? 10 : 1.6
  return (
    <g strokeLinejoin="round" strokeLinecap="round" strokeWidth={strokeWidth}>
      <path d={SLEEVE_PATH} fill={g.fill} stroke="#8e8e98" />
      <path d={SLEEVE_STITCH} fill="none" stroke="#a1a1aa" strokeOpacity={0.55} />
    </g>
  )
}

const HANDLE_MM = 9
/** the wall of a cup cut along the handle and unrolled */
function CupWall({ g }: { g: SideGeometry }) {
  const cup = g.cup!
  const c = circumference(cup)
  const h = cup.heightMm
  const gap = (c - cup.printWidthMm) / 2
  const line = { stroke: '#a1a1aa', strokeWidth: g.ui }
  return (
    <>
      <rect x={-c / 2} width={c} height={h} fill="#fff" {...line} />
      {[-1, 1].map((s) => (
        <g key={s}>
          <rect x={s < 0 ? -c / 2 : c / 2 - HANDLE_MM} y={h * 0.18} width={HANDLE_MM} height={h * 0.6} fill={cup.handle} {...line} />
          <text transform={`translate(${s * (c / 2 - (gap + HANDLE_MM) / 2) + 1.5} ${h / 2}) rotate(-90)`} textAnchor="middle" fontSize={13 * g.ui} fill="#52525b">
            Ручка
          </text>
        </g>
      ))}
    </>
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

/** the picture fills the contour of its sticker and goes a little over it */
function StickerArt({ o }: { o: Extract<DesignObject, { type: 'image' }> & { cut: NonNullable<ImageObject['cut']> } }) {
  const id = useId()
  const at = { ...o, x: 0, y: 0 }
  const s = stickerShape(at, STICKER_BLEED)
  return (
    <>
      <clipPath id={id}>
        <path d={shapePath(s)} />
      </clipPath>
      <image href={pictureUrl(o)} x={s.x} y={s.y} width={s.w} height={s.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
    </>
  )
}

/** one object around its own centre, mm */
export function ObjectArt({ o, settings }: { o: DesignObject; settings: DesignSettings }) {
  if (isSticker(o)) return <StickerArt o={o} />
  if (o.type === 'image') return <Picture o={o} minDotMm={settings.halftone.minDotMm} />
  if (o.type === 'text') {
    const font = fontOf(settings.fonts, o.fontId)
    const l = layoutText(o, font)
    return (
      <g fill={o.color} fontFamily={`"${font.family}"`} fontWeight={font.weight} fontSize={l.fontSize} style={{ whiteSpace: 'pre' }}>
        {l.runs.map((r, i) => (
          <text key={i} transform={`translate(${r.x} ${r.y})${r.rot ? ` rotate(${r.rot})` : ''}`} xmlSpace="preserve">
            {r.text}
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

/** the face mirrored over its edges and corners: left −1, right 1, up −1, down 1 */
const FOLDS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]
/** the design where it is printed: on a cup and a canvas it is cut by the field, the folded edges are made as it was chosen */
export function PrintedArt({ g, objects, settings, edges, ghost }: { g: SideGeometry; objects: DesignObject[]; settings: DesignSettings; edges?: CanvasEdges; /** what will be cut off is still seen */ ghost?: boolean }) {
  const id = useId()
  const art = <Objects objects={objects} settings={settings} />
  if (!g.sheet) return art
  const { x, y, w, h } = g.zone
  const [fw, fh] = [g.widthMm, g.bottomMm]
  const made = Boolean(g.canvas?.wrapMm) && edges && edges.mode !== 'image'
  return (
    <>
      <clipPath id={`${id}-zone`}>{g.blank ? <path d={shapePath(blankShape(g.blank, g.blank.bleedMm))} /> : <rect x={x} y={y} width={w} height={h} />}</clipPath>
      <clipPath id={`${id}-face`}>
        <rect x={-fw / 2} width={fw} height={fh} />
      </clipPath>
      {ghost && <g opacity={0.22}>{art}</g>}
      <g clipPath={`url(#${id}-zone)`}>
        {made && edges.mode === 'color' && <rect x={x} y={y} width={w} height={h} fill={edges.color} />}
        {made && <rect x={-fw / 2} width={fw} height={fh} fill="#fff" />}
        <g id={`${id}-art`} clipPath={made ? `url(#${id}-face)` : undefined}>
          {art}
        </g>
        {made && edges.mode === 'mirror' && FOLDS.map(([i, j]) => <use key={`${i}${j}`} href={`#${id}-art`} transform={`matrix(${i ? -1 : 1} 0 0 ${j ? -1 : 1} ${i * fw} ${j > 0 ? 2 * fh : 0})`} />)}
      </g>
    </>
  )
}

/** the folded edges are paler than the face, its frame and the safe field are over the picture */
export function CanvasFrame({ g }: { g: SideGeometry }) {
  const { width: w, height: h, wrapMm, safeMm } = g.canvas!
  const z = g.zone
  return (
    <g pointerEvents="none" fill="none">
      {wrapMm > 0 && <path d={`M${z.x} ${z.y}h${z.w}v${z.h}h${-z.w}ZM${-w / 2} 0v${h}h${w}v${-h}Z`} fill="#fff" fillOpacity={0.4} />}
      <rect x={-w / 2} width={w} height={h} stroke="#3f3f46" strokeWidth={1.3 * g.ui} />
      {safeMm > 0 && <rect x={-w / 2 + safeMm} y={safeMm} width={w - 2 * safeMm} height={h - 2 * safeMm} stroke="#3f3f46" strokeOpacity={0.75} strokeWidth={g.ui} strokeDasharray={`${6 * g.ui} ${5 * g.ui}`} />}
    </g>
  )
}

/** the lines of a flat product, the colours of the scheme of the calculator */
export const LINE = { bleed: '#f87171', cut: '#18181b', backing: '#db2777', safe: '#15803d' }
const BACKING_MM = 1

/** bleed, cut line, backing of a die-cut, safe field and the contours of stickers over the picture */
export function BlankFrame({ g, objects, issues = [] }: { g: SideGeometry; objects: DesignObject[]; issues?: DesignIssue[] }) {
  const blank = g.blank!
  const u = g.ui
  const bad = new Set(issues.filter((i) => i.side === g.key && (i.kind === 'gap' || i.kind === 'margin')).map((i) => i.objectId))
  const line = (d: string, color: string, more?: React.SVGProps<SVGPathElement>) => <path d={d} stroke={color} strokeWidth={1.5 * u} {...more} />
  return (
    <g pointerEvents="none" fill="none">
      {blank.bleedMm > 0 && <path d={`${shapePath(blankShape(blank, blank.bleedMm))}${shapePath(blankShape(blank))}`} fill={LINE.bleed} fillOpacity={0.18} fillRule="evenodd" />}
      {blank.cut === 'die' && line(shapePath(blankShape(blank, BACKING_MM)), LINE.backing)}
      {line(shapePath(blankShape(blank)), LINE.cut)}
      {blank.safeMm > 0 && line(shapePath(blankShape(blank, -blank.safeMm)), LINE.safe, { strokeDasharray: `${6 * u} ${5 * u}` })}
      {objects.filter(isSticker).map((o) => (
        <path key={o.id} d={shapePath(stickerShape(o))} stroke={bad.has(o.id) ? 'var(--destructive)' : LINE.backing} strokeWidth={(bad.has(o.id) ? 2.4 : 1.5) * u} />
      ))}
    </g>
  )
}

/** «Розміри» of a cup and a canvas: they belong to the product, the place of an object is in its fields */
export function FieldDimensions({ g, font = 14.5 }: { g: SideGeometry; font?: number }) {
  const u = g.ui
  const z = g.zone
  const cup = g.cup
  if (g.blank) return <BlankDimensions g={g} font={font} />
  const half = cup ? circumference(cup) / 2 : g.widthMm / 2
  const bottom = cup ? cup.heightMm : z.y + z.h
  const right = cup ? half : z.x + z.w
  const hy = bottom + 18 * u
  const vx = right + 18 * u
  const top = g.originY
  const wrap = g.canvas?.wrapMm ?? 0
  const xs = cup ? [-half, z.x, z.x + z.w, half] : [-half, half]
  const ys = cup ? [top, top + z.h] : wrap ? [-wrap, 0, g.bottomMm, g.bottomMm + wrap] : [0, g.bottomMm]
  /** the middle number is the print or the face */
  const isMain = (i: number, all: number[]) => i === Math.floor((all.length - 2) / 2)
  const color = (main: boolean) => (main ? 'var(--primary)' : 'var(--muted-foreground)')
  return (
    <g className="num" pointerEvents="none" fontSize={font * u} fontWeight={500} fill="none">
      {xs.slice(1).map((x, i) => (
        <g key={i} stroke={color(isMain(i, xs))} strokeWidth={(isMain(i, xs) ? 1.8 : 1.2) * u}>
          <path d={`M${xs[i]} ${hy}H${x}M${xs[i]} ${hy - 6 * u}v${12 * u}M${x} ${hy - 6 * u}v${12 * u}`} />
          <text x={(xs[i] + x) / 2} y={hy + 20 * u} textAnchor="middle" stroke="none" fill={isMain(i, xs) ? 'var(--primary)' : 'var(--foreground)'}>
            {mm(x - xs[i])}
          </text>
        </g>
      ))}
      {ys.slice(1).map((y, i) => (
        <g key={i} stroke={color(isMain(i, ys))} strokeWidth={(isMain(i, ys) ? 1.8 : 1.2) * u}>
          <path d={`M${vx} ${ys[i]}V${y}M${vx - 6 * u} ${ys[i]}h${12 * u}M${vx - 6 * u} ${y}h${12 * u}`} />
          <text x={vx + 10 * u} y={(ys[i] + y) / 2 + font * 0.35 * u} stroke="none" fill={isMain(i, ys) ? 'var(--primary)' : 'var(--foreground)'}>
            {mm(y - ys[i])}
          </text>
        </g>
      ))}
    </g>
  )
}

/** the size after cutting: under the product and beside it */
function BlankDimensions({ g, font }: { g: SideGeometry; font: number }) {
  const u = g.ui
  const z = g.zone
  const half = g.widthMm / 2
  const hy = z.y + z.h + 18 * u
  const vx = z.x + z.w + 18 * u
  const name = (n: number) => (g.blank!.round ? `Ø ${mm(n)}` : mm(n))
  return (
    <g className="num" pointerEvents="none" fontSize={font * u} fontWeight={500} fill="none" stroke="var(--muted-foreground)" strokeWidth={1.2 * u}>
      <path d={`M${-half} ${hy}H${half}M${-half} ${hy - 6 * u}v${12 * u}M${half} ${hy - 6 * u}v${12 * u}M${vx} 0V${g.bottomMm}M${vx - 6 * u} 0h${12 * u}M${vx - 6 * u} ${g.bottomMm}h${12 * u}`} />
      <text x={0} y={hy + 20 * u} textAnchor="middle" stroke="none" fill="var(--foreground)">
        {name(g.widthMm)}
      </text>
      <text x={vx + 10 * u} y={g.bottomMm / 2 + font * 0.35 * u} stroke="none" fill="var(--foreground)">
        {name(g.bottomMm)}
      </text>
    </g>
  )
}

/** «2 · 50 × 50» over a print when the side has several of them */
export function PrintTag({ g, rect, text }: { g: SideGeometry; rect: Rect; text: string }) {
  const u = g.ui
  const wide = text.length * 7 + 12
  return (
    <g transform={`translate(${rect.x * g.scale} ${g.originY + rect.y * g.scale - 22 * u}) scale(${u})`} pointerEvents="none" className="num">
      <rect width={wide} height={18} rx={4} fill="#18181b" fillOpacity={0.82} />
      <text x={wide / 2} y={13.2} fontSize={12} fontWeight={500} textAnchor="middle" fill="#fff">
        {text}
      </text>
    </g>
  )
}

/** seams and folds of a photographed shirt seen through the print, only inside the frames of the objects */
export function PrintShade({ g, objects }: { g: SideGeometry; objects: DesignObject[] }) {
  const id = useId()
  if (g.kind !== 'body') return null
  return (
    <>
      <clipPath id={id}>
        {objects.map((o) => (
          <rect key={o.id} x={-o.w / 2} y={-o.h / 2} width={o.w} height={o.h} transform={`${mmTransform(g)} translate(${o.x} ${o.y}) rotate(${o.rot})`} />
        ))}
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <FabricShade garment={g.garment!} side={g.key === 'back' ? 'back' : 'front'} />
      </g>
    </>
  )
}

/** «Розміри»: the print in the primary colour, the distances to the edges in grey. Units of the drawing. */
export function Dimensions({ g, b, font = 14.5 }: { g: SideGeometry; b: Rect; font?: number }) {
  const { fill } = g
  const sleeve = g.kind === 'sleeve'
  const o = offsets(b, g)
  const u = g.ui
  const X = (x: number) => x * g.scale
  const Y = (y: number) => g.originY + y * g.scale
  const [x1, x2, y1, y2] = [X(b.x), X(b.x + b.w), Y(b.y), Y(b.y + b.h)]
  const [l, r] = [X(-g.widthMm / 2), X(g.widthMm / 2)]
  const bottom = Y(g.bottomMm)
  const hy = sleeve ? bottom + 51 * u : Math.max(Math.min(Y(g.zone.y + g.zone.h), bottom - 60 * u) + 30 * u, y2 + 24 * u)
  const vx = Math.max(X(g.zone.x + g.zone.w) + 36 * u, x2 + 30 * u)
  // the numbers lie on the fabric, only the bottom row of a sleeve is beside it
  const dark = isDark(fill)
  const fabric = { grey: dark ? '#a1a1aa' : '#71717a', ink: dark ? '#fafafa' : '#27272a', main: dark ? 'color-mix(in oklab, var(--primary) 50%, white)' : 'oklch(0.511 0.230 277.0)', halo: fill }
  const table = { grey: 'var(--muted-foreground)', ink: 'var(--foreground)', main: 'var(--primary)', halo: 'var(--muted)' }
  const row = sleeve ? table : fabric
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
        d={`M${x1} ${y2 + 4 * u}V${hy + 7 * u}M${x2} ${y2 + 4 * u}V${hy + 7 * u}M${x2 + 4 * u} ${y1}H${vx + 6 * u}M${x2 + 4 * u} ${y2}H${vx + 6 * u}${sleeve ? `M${l} ${bottom + 4 * u}V${hy + 7 * u}M${r} ${bottom + 4 * u}V${hy + 7 * u}` : `M0 ${g.originY}H${vx + 6 * u}`}`}
      />
      {h(l, x1, o.left)}
      {h(x1, x2, b.w, true)}
      {h(x2, r, o.right)}
      {!sleeve && v(g.originY, y1, o.top)}
      {v(y1, y2, b.h, true)}
      {g.measured && v(y2, bottom, o.bottom)}
    </g>
  )
}
