import { showNum } from '@/features/constructor/editor/panels/num'

import type { DesignObject, PlaceKey } from '../types'
import { sideBounds } from './objects'

export const SIDE_NAME: Record<PlaceKey, string> = { front: 'Перед', back: 'Спина', sleeveLeft: 'Рукав лівий', sleeveRight: 'Рукав правий' }
export const mm = (n: number) => showNum(Math.round(n))
export function printSize(objects: DesignObject[] | undefined): string | null {
  const b = sideBounds(objects)
  return b && `${mm(b.w)} × ${mm(b.h)} мм`
}
