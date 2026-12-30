/** The product of the calculator with its design: a shirt with the print field and the prints, a cup from two sides, an unfolded canvas. */
import { useEffect, useId, useMemo, useState } from 'react'

import { BlankFrame, CanvasFrame, Garment } from '@/features/designer/Art'
import { mmTransform, pathOf, type SideGeometry, sidesOf } from '@/features/designer/model/garment'
import { framesOf } from '@/features/designer/model/layouts'
import { SolidThumb } from '@/features/designer/SideThumb'
import type { Sheet } from '@/features/designer/solids'
import { viewsOf } from '@/features/designer/views'
import { useGarmentTemplates } from '@/features/garments/api'

import { placeId } from '../model/places'
import { PLACE_LABEL } from '../model/params'
import type { CalcValues, DesignScene, PlaceKey } from '../types'

const FIELD = { fill: 'none', stroke: '#71717a', strokeDasharray: '12 9' }

function Figure({ g, values, field, width }: { g: SideGeometry; values: CalcValues; field: boolean; width: number }) {
  const { x, y, w, h } = g.view
  const places = useMemo(() => (values.places ?? []).filter((p) => p.key === g.key), [values.places, g.key])
  const frames = useMemo(() => framesOf(places, new Map([[g.key, g]]))[g.key] ?? [], [places, g])
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} width={width} role="img" aria-label={PLACE_LABEL[g.key]} className="block h-auto max-w-full overflow-visible">
      <Garment g={g} />
      <g transform={mmTransform(g)}>
        {field && <path d={pathOf(g.field)} {...FIELD} strokeWidth={(3 * g.ui) / g.scale} />}
        {frames.map((o, i) => {
          const src = values.design?.previews[placeId(places[i])]
          const box = { x: o.x - o.w / 2, y: o.y - o.h / 2, width: o.w, height: o.h }
          return src ? <image key={i} href={src} {...box} preserveAspectRatio="none" /> : <rect key={i} {...box} fill="var(--primary)" fillOpacity={0.16} stroke="var(--primary)" strokeWidth={4 / g.scale} />
        })}
      </g>
    </svg>
  )
}

/** the sides of a shirt: both on the site, only the printed ones in the small picture of the manager */
export function ShirtSides({ scene, values, small }: { scene: DesignScene | null; values: CalcValues; small?: boolean }) {
  const templates = useGarmentTemplates().data
  const geometry = useMemo(() => (templates ? sidesOf(scene, templates) : null), [scene, templates])
  if (!geometry?.size || scene?.kind !== 'shirt') return null
  const used = new Set<PlaceKey>(values.places?.map((p) => p.key))
  const always: PlaceKey[] = small ? (used.size ? [] : ['front']) : ['front', 'back']
  const shown = [...geometry.values()].filter((g) => used.has(g.key) || always.includes(g.key))
  if (small)
    return (
      <div className="flex max-w-[190px] flex-wrap justify-center gap-1.5">
        {shown.map((g) => (
          <Figure key={g.key} g={g} values={values} field width={shown.length > 1 ? 90 : 176} />
        ))}
      </div>
    )
  return (
    <div className="flex flex-col items-center gap-2.5 pt-2">
      <div className="flex items-end justify-center gap-6">
        {shown.map((g) => (
          <figure key={g.key} className="m-0 flex min-w-0 flex-col items-center gap-1">
            <Figure g={g} values={values} field={!used.size} width={shown.length > 2 ? 150 : 236} />
            <figcaption className="text-xs leading-4 text-muted-foreground">{PLACE_LABEL[g.key]}</figcaption>
          </figure>
        ))}
      </div>
      {!used.size && (
        <span className="inline-flex items-center gap-1.5 text-xs leading-4">
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
            <rect x={1} y={1} width={12} height={12} fill="none" stroke="var(--muted-foreground)" strokeWidth={0.75} strokeDasharray="3 2.5" />
          </svg>
          Поле друку, {scene.seamGapMm} мм від швів
        </span>
      )}
    </div>
  )
}

function usePicture(src: string | undefined): Sheet | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    if (!src) return
    let on = true
    const i = new Image()
    i.onload = () => on && setImg(i)
    i.src = src
    return () => {
      on = false
    }
  }, [src])
  return src ? img : null
}

/** a cup or a canvas with the ready design; the scene is the one the design was made for */
export function SheetPicture({ values, small }: { values: CalcValues; small?: boolean }) {
  const scene = values.design?.scene
  const g = useMemo(() => [...sidesOf(scene, []).values()][0], [scene])
  const src = g && values.design?.previews[g.key]
  const sheet = usePicture(src)
  const id = useId()
  if (!g || !src) return null
  if (g.cup)
    return (
      <div className="flex justify-center gap-6 pt-2">
        {viewsOf(g)
          .filter((v) => (small ? v.id === 'right' : v.x !== 0))
          .map((v) => (
            <SolidThumb key={v.id} g={g} sheet={sheet} yaw={v.yaw} size={small ? 170 : 210} />
          ))}
      </div>
    )
  const { zone: z } = g
  const pad = 4 * g.ui
  return (
    <svg viewBox={`${z.x - pad} ${z.y - pad} ${z.w + 2 * pad} ${z.h + 2 * pad}`} role="img" aria-labelledby={id} className="mx-auto block w-auto max-w-full pt-2" style={{ height: small ? 170 : 290 }}>
      <title id={id}>{g.blank ? 'Виріб з макетом' : 'Полотно з дизайном'}</title>
      <Garment g={g} />
      <image href={src} x={z.x} y={z.y} width={z.w} height={z.h} preserveAspectRatio="none" />
      {g.blank ? <BlankFrame g={g} objects={[]} /> : <CanvasFrame g={g} />}
    </svg>
  )
}
