/** A design as the calculator and the order see it: files by sides, and back. Plain TS. */
import type { DesignLayout, DesignRef, PlaceItem, PlaceValue } from '@/features/constructor/types'

import type { DesignSides, FrameObject } from '../types'
import { isSleeve, ZONE_TOP_MM } from './garment'
import { dpiOf, objectName, PLACE_ORDER } from './objects'

export function layoutsOf(sides: DesignSides): DesignLayout[] {
  return PLACE_ORDER.flatMap((key) => {
    const objects = sides[key]
    if (!objects?.length) return []
    const files = new Map<string, DesignLayout['files'][number]>()
    for (const o of objects) {
      const f = o.type === 'image' ? { id: o.fileId, name: o.name, size: o.size, preflight: o.preflight ?? null } : o.type === 'frame' && o.file ? { id: o.file.id, name: o.file.name, size: o.file.size, preflight: o.file.preflight } : null
      if (!f) continue
      // a file used twice is one original; the larger copy decides about the quality
      const dpi = dpiOf(o)
      const was = files.get(f.id)
      files.set(f.id, { ...f, dpi: was && was.dpi !== null && dpi !== null ? Math.min(was.dpi, dpi) : dpi })
    }
    const extras = [
      ...objects.flatMap((o) => (o.type === 'text' ? [`текст «${objectName(o)}»`] : [])),
      ...(objects.some((o) => o.type === 'image' && o.cutUrl) ? ['без фону'] : []),
      ...(objects.some((o) => o.type === 'image' && o.halftone) ? ['растр'] : []),
    ]
    return [{ key, files: [...files.values()], extras, composed: objects.length > 1 || objects[0].type !== 'frame' }]
  })
}

/** nothing more is needed from the customer: there is a file, or the side is made in the editor */
export const layoutReady = (l: DesignLayout | undefined) => Boolean(l && (l.files.length || l.composed))
export const layoutOk = (l: DesignLayout | undefined) => layoutReady(l) && l!.files.every((f) => f.preflight?.ok)

/**
 * Rectangles from the numbers of the order. Files are restored from its previews: enough to look at them and to move
 * them when the design itself is gone.
 */
export function framesOf(places: PlaceValue[], items: PlaceItem[], design?: DesignRef | null): DesignSides {
  return Object.fromEntries(
    places.map((p) => {
      const item = items.find((i) => i.key === p.key)
      const max = item?.maxHeight ?? p.height
      // a print that has no place yet hangs like a new one: 60 mm under the neck, in the middle of a sleeve
      const top = p.top ?? (isSleeve(p.key) ? (max - p.height) / 2 : (item?.zoneTop ?? ZONE_TOP_MM) + Math.max(0, Math.min(38, max - p.height)))
      const url = design?.previews[p.key]
      const f = design?.layouts?.find((l) => l.key === p.key)?.files[0]
      const px = f?.dpi ? { pxW: Math.round((p.width / 25.4) * f.dpi), pxH: Math.round((p.height / 25.4) * f.dpi) } : { pxW: null, pxH: null }
      const file: FrameObject['file'] = url && f ? { ...px, id: f.id, name: f.name, size: f.size, preflight: f.preflight, url, wMm: p.width, hMm: p.height } : null
      return [p.key, [{ id: crypto.randomUUID(), type: 'frame', file, x: p.dx ?? 0, y: top + p.height / 2, w: p.width, h: p.height, rot: 0 } satisfies FrameObject]]
    }),
  )
}
