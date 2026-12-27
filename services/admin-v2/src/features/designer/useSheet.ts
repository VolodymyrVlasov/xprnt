import { useEffect, useState } from 'react'

import type { SideGeometry } from './model/garment'
import { drawField } from './render'
import type { Sheet } from './solids'
import type { CanvasEdges, DesignObject, DesignSettings } from './types'

const SHEET_PX = 320
const SETTLE_MS = 80

/** the design of a cup or a canvas as one picture; the last one stays while the next is drawn */
export function useSheet(g: SideGeometry | undefined, objects: DesignObject[], edges: CanvasEdges | undefined, settings: DesignSettings, maxPx = SHEET_PX): Sheet | null {
  const [sheet, setSheet] = useState<Sheet | null>(null)
  useEffect(() => {
    if (!g?.sheet) return
    let on = true
    const t = window.setTimeout(() => void drawField(objects, g, edges, settings, maxPx).then((c) => on && setSheet(c)), SETTLE_MS)
    return () => {
      on = false
      window.clearTimeout(t)
    }
  }, [g, objects, edges, settings, maxPx])
  return sheet
}
