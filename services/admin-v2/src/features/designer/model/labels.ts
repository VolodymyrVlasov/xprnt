import { showNum } from '@/features/constructor/editor/panels/num'
import { PLACE_LABEL } from '@/features/constructor/model/params'
import { plural } from '@/lib/format'

import type { DesignObject } from '../types'
import type { SideGeometry } from './garment'
import { printsOf, sideBounds } from './objects'

export const SIDE_NAME = { ...PLACE_LABEL, wrap: 'Поле друку', face: 'Полотно' }
export const mm = (n: number) => showNum(Math.round(n))
export const sizeOf = (b: { w: number; h: number }) => `${mm(b.w)} × ${mm(b.h)}`
/** «210 × 260 мм», «3 нанесення»; null — nothing is printed on the side */
export function printSize(objects: DesignObject[] | undefined, g: SideGeometry, joinMm: number, word: [string, string, string] = ['нанесення', 'нанесення', 'нанесень']): string | null {
  const prints = printsOf(g.key, objects, g, joinMm)
  if (prints.length > 1) return `${prints.length} ${plural(prints.length, word)}`
  return prints.length ? `${sizeOf(g.blank ? { w: g.widthMm, h: g.bottomMm } : g.sheet ? g.zone : sideBounds(objects)!)} мм` : null
}
export const topLabel = (g: SideGeometry) => (g.sheet ? 'Від верху' : 'Від горла')
