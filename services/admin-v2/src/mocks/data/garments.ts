/**
 * «Лекала» of the board Tpl-List: the shirts of the shop with the size tables of the brand. The tables have no
 * shoulders and no depth of the neck: on Legacy both come from the photo, on Imperial they are ESTIMATED.
 */
import { subDays } from 'date-fns'

import { SAMPLE_MARKS, SAMPLE_PHOTO } from '@/features/garments/model/photo'
import { syncWithPhoto } from '@/features/garments/model/template'
import type { GarmentSize, GarmentTemplate } from '@/features/garments/types'

import legacyFront from '../assets/legacy-front.webp'
import { PRODUCT_AUTHOR } from './products'

/** a row of the brand, centimetres: size, length, width, sleeve along the top, neck, sleeve at the hem, waist, hem */
type Row = [size: string, a: number, b: number, c: number, d: number, e: number, f?: number, g?: number]
const LEGACY: Row[] = [
  ['XS', 64, 53, 20, 15, 19],
  ['S', 65, 55, 20, 15, 21],
  ['M', 67, 57, 20, 16, 22],
  ['L', 71, 61, 21, 17, 23],
  ['XL', 74, 63, 21, 17, 23],
  ['XXL', 76, 67, 21, 17, 24],
]
const IMPERIAL_MEN: Row[] = [
  ['XS', 64, 47, 15, 13, 15],
  ['S', 69, 52, 16, 14, 16],
  ['M', 70, 54, 17, 16, 16],
  ['L', 72, 58, 17, 16, 18],
  ['XL', 77, 61, 18, 17, 18],
  ['XXL', 77, 62, 19, 17, 19],
]
const IMPERIAL_WOMEN: Row[] = [
  ['S', 61, 40, 16, 15, 15, 38, 41],
  ['M', 64, 42, 17, 16, 15, 40, 43],
  ['L', 64, 47, 16, 17, 16, 44, 46],
  ['XL', 67, 49, 19, 16, 18, 46, 49],
]
/** shoulders of a shirt with sewn-in sleeves against its width */
const SHOULDERS = 0.86
const sizes = (rows: Row[], neckDepth: number): GarmentSize[] =>
  rows.map(([size, a, b, c, d, e, f, g]) => ({ size, width: b * 10, length: a * 10, shoulder: Math.round(b * SHOULDERS) * 10, neckWidth: d * 10, neckDepth, sleeveLength: c * 10, sleeveWidth: e * 10, ...(f && g ? { waist: f * 10, hem: g * 10 } : {}) }))

export function seedGarments(now: Date): GarmentTemplate[] {
  const template = (n: number, name: string, model: string, sex: string, rows: GarmentSize[], more: Partial<GarmentTemplate> = {}): GarmentTemplate =>
    syncWithPhoto({
      id: `gt-${n}`,
      name,
      groupId: 'g-tshirts',
      attributes: { Модель: model, Стать: sex },
      neck: 'round',
      fit: 'straight',
      sizes: rows,
      updatedAt: subDays(now, n > 1 ? 1 : 0).toISOString(),
      updatedBy: PRODUCT_AUTHOR,
      ...more,
    })
  return [
    template(1, 'Sol’s Legacy', 'Legacy', 'Унісекс', sizes(LEGACY, 113), { photos: { front: { url: legacyFront, name: 'Sols Legacy front.png', ...SAMPLE_PHOTO, size: 'L', marks: SAMPLE_MARKS, label: [939, 57, 58, 63] } } }),
    template(2, 'Sol’s Imperial чоловіча', 'Imperial', 'Чоловіча', sizes(IMPERIAL_MEN, 100)),
    template(3, 'Sol’s Imperial жіноча', 'Imperial', 'Жіноча', sizes(IMPERIAL_WOMEN, 105), { fit: 'waist' }),
  ]
}
