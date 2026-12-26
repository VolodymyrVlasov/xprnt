import { useEffect, useMemo, useRef, useState } from 'react'

import { useCalculation } from '@/features/constructor/api'
import { getParam } from '@/features/constructor/model/params'
import type { Audience, CalcValues, Product } from '@/features/constructor/types'

import { saveDesign } from './api'
import { shirtSize, sideGeometry, type SideGeometry } from './model/garment'
import { useHistory } from './model/history'
import { PLACE_ORDER, type PrintPlace, sideIssues, toPlaces } from './model/objects'
import type { DesignObject, DesignSettings, DesignSides, PlaceKey } from './types'

export interface DesignerProduct {
  product: Product
  values: CalcValues
  audience: Audience
  /** «Футболка класична біла M» */
  title: string
  size: string | null
  /** «Модель · Класична», … for the check before the order */
  facts: [string, string][]
  color: string | null
  /** the same colour, hex */
  fill: string
}

const SAVE_AFTER = 700
export type SaveState = 'saved' | 'saving' | 'failed'

/** the design being edited: sides, undo, geometry, price and the draft on the server */
export function useDesigner({ id, initial, settings, target, size, autosave = true }: { id: string; initial: DesignSides; settings: DesignSettings; target: DesignerProduct; size?: string | null; autosave?: boolean }) {
  const h = useHistory(initial)
  const sides = h.now
  const { product, values, audience } = target

  const geometry = useMemo(() => {
    const mm = shirtSize(settings.shirt, size ?? target.size)
    const items = getParam(product, 'places')?.items.filter((i) => i.enabled) ?? []
    return new Map<PlaceKey, SideGeometry>(PLACE_ORDER.flatMap((k) => items.filter((i) => i.key === k).map((i) => [k, sideGeometry(i, mm, target.color, shirtSize(settings.shirt, null))] as const)))
  }, [product, settings, size, target.size, target.color])
  const keys = useMemo(() => [...geometry.keys()], [geometry])

  const places: PrintPlace[] = useMemo(() => toPlaces(sides).filter((p) => geometry.has(p.key)), [sides, geometry])
  const issues = useMemo(() => keys.flatMap((k) => sideIssues(k, sides[k], geometry.get(k)!, settings, target.fill)), [keys, sides, geometry, settings, target.fill])
  // the price depends on the sizes only: moving an object asks nothing
  const signature = JSON.stringify(places.map(({ key, width, height }) => ({ key, width, height })))
  const priced = useMemo(() => ({ ...values, places: JSON.parse(signature) as CalcValues['places'] }), [values, signature])
  const calc = useCalculation(product.id || 'new', priced, audience, product)

  // ---- the draft saves itself
  const [state, setState] = useState<SaveState>('saved')
  const saved = useRef(initial)
  const latest = useRef(sides)
  useEffect(() => {
    latest.current = sides
  }, [sides])
  useEffect(() => {
    if (!autosave || sides === saved.current) return
    setState('saving')
    const t = window.setTimeout(() => {
      saveDesign(id, sides)
        .then(() => {
          saved.current = sides
          if (latest.current === sides) setState('saved')
        })
        .catch(() => latest.current === sides && setState('failed'))
    }, SAVE_AFTER)
    return () => window.clearTimeout(t)
  }, [id, sides, autosave])
  useEffect(
    () => () => {
      if (autosave && latest.current !== saved.current) void saveDesign(id, latest.current).catch(() => undefined)
    },
    [id, autosave],
  )

  const setSide = (key: PlaceKey, update: (o: DesignObject[]) => DesignObject[], step?: string) => h.set((now) => ({ ...now, [key]: update(now[key] ?? []) }), step)

  return { ...h, sides, setSide, geometry, keys, places, issues, calc, state }
}
export type DesignerState = ReturnType<typeof useDesigner>
