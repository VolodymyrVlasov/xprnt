import { useEffect, useMemo, useRef, useState } from 'react'

import { useCalculation } from '@/features/constructor/api'
import type { Audience, CalcValues, DesignScene, Product } from '@/features/constructor/types'
import type { GarmentTemplate } from '@/features/garments/types'

import { saveDesign } from './api'
import { sidesOf } from './model/garment'
import { useHistory } from './model/history'
import { allPrints, sideIssues, toPlaces } from './model/objects'
import type { CanvasEdges, DesignBody, DesignObject, DesignSettings, PlaceKey } from './types'

export interface DesignerProduct {
  product: Product
  values: CalcValues
  audience: Audience
  /** «Футболка класична біла M» */
  title: string
  /** what is drawn under the design */
  scene: DesignScene
  /** «Модель · Класична», … for the check before the order */
  facts: [string, string][]
}

const SAVE_AFTER = 700
export type SaveState = 'saved' | 'saving' | 'failed'

/** the design being edited: sides, undo, geometry, price and the draft on the server */
export function useDesigner({ id, initial, settings, templates, target, size, autosave = true }: { id: string; initial: DesignBody; settings: DesignSettings; templates: GarmentTemplate[]; target: DesignerProduct; size?: string | null; autosave?: boolean }) {
  const h = useHistory<DesignBody>(initial)
  const body = h.now
  const { sides, edges } = body
  const { product, values, audience, scene } = target

  const geometry = useMemo(() => sidesOf(scene, templates, size), [scene, templates, size])
  const keys = useMemo(() => [...geometry.keys()], [geometry])

  const prints = useMemo(() => allPrints(sides, geometry, settings.joinMm), [sides, geometry, settings.joinMm])
  const places = useMemo(() => toPlaces(prints), [prints])
  const issues = useMemo(() => keys.flatMap((k) => sideIssues(k, sides[k], geometry.get(k)!, settings, edges)), [keys, sides, geometry, settings, edges])
  // the price depends on the sizes only: moving an object asks nothing
  const signature = JSON.stringify(places.map(({ key, part, width, height }) => ({ key, part, width, height })))
  const priced = useMemo(() => ({ ...values, places: JSON.parse(signature) as CalcValues['places'] }), [values, signature])
  const calc = useCalculation(product.id || 'new', priced, audience, product)

  // ---- the draft saves itself
  const [state, setState] = useState<SaveState>('saved')
  const saved = useRef(initial)
  const latest = useRef(body)
  useEffect(() => {
    latest.current = body
  }, [body])
  useEffect(() => {
    if (!autosave || body === saved.current) return
    setState('saving')
    const t = window.setTimeout(() => {
      saveDesign(id, body)
        .then(() => {
          saved.current = body
          if (latest.current === body) setState('saved')
        })
        .catch(() => latest.current === body && setState('failed'))
    }, SAVE_AFTER)
    return () => window.clearTimeout(t)
  }, [id, body, autosave])
  useEffect(
    () => () => {
      if (autosave && latest.current !== saved.current) void saveDesign(id, latest.current).catch(() => undefined)
    },
    [id, autosave],
  )

  const setSide = (key: PlaceKey, update: (o: DesignObject[]) => DesignObject[], step?: string) => h.set((now) => ({ ...now, sides: { ...now.sides, [key]: update(now.sides[key] ?? []) } }), step)
  const setEdges = (next: CanvasEdges) => h.set((now) => ({ ...now, edges: next }), 'edges')

  return { ...h, body, sides, edges, setSide, setEdges, geometry, keys, prints, places, issues, calc, state }
}
export type DesignerState = ReturnType<typeof useDesigner>
