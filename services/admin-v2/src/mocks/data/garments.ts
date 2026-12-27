/** «Лекала» of the board Tpl-List. PROVISIONAL: every measurement waits for the real shirts of the shop. */
import { subDays } from 'date-fns'

import { MEASURES } from '@/features/garments/model/template'
import type { GarmentSize, GarmentTemplate, Measurements } from '@/features/garments/types'

import { PRODUCT_AUTHOR } from './products'

/** difference from M, in the order of MEASURES */
const STEPS: Record<string, number[]> = {
  XS: [-60, -40, -40, -10, -5, -14, -14],
  S: [-30, -20, -20, -5, -3, -7, -7],
  M: [0, 0, 0, 0, 0, 0, 0],
  L: [30, 20, 20, 5, 3, 7, 7],
  XL: [60, 40, 40, 10, 5, 14, 14],
  XXL: [90, 60, 60, 15, 8, 21, 21],
  '3XL': [120, 80, 80, 20, 11, 28, 28],
}
const M: Measurements = { width: 520, length: 720, shoulder: 460, neckWidth: 180, neckDepth: 103, sleeveLength: 210, sleeveWidth: 180 }
const grade = (sizes: string[], m: Measurements): GarmentSize[] => sizes.map((size) => ({ size, ...(Object.fromEntries(MEASURES.map((c, i) => [c.key, m[c.key] + STEPS[size][i]])) as unknown as Measurements) }))

export function seedGarments(now: Date): GarmentTemplate[] {
  const template = (n: number, name: string, model: string, sex: string, sizes: string[], m: Partial<Measurements>, more: Partial<GarmentTemplate>, daysAgo: number): GarmentTemplate => ({
    id: `gt-${n}`,
    name,
    groupId: 'g-tshirts',
    attributes: { Модель: model, Стать: sex },
    neck: 'round',
    fit: 'straight',
    sizes: grade(sizes, { ...M, ...m }),
    updatedAt: subDays(now, daysAgo).toISOString(),
    updatedBy: PRODUCT_AUTHOR,
    ...more,
  })
  const adult = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
  return [
    template(1, 'Футболка класична', 'Класична', 'Чоловіча', adult, {}, {}, 0),
    template(2, 'Футболка жіноча', 'Класична', 'Жіноча', adult, { width: 470, length: 640, shoulder: 400, neckDepth: 150, sleeveLength: 150, sleeveWidth: 160 }, { neck: 'v', fit: 'waist' }, 0),
    template(3, 'Футболка дитяча', 'Класична', 'Дитяча', ['XS', 'S', 'M', 'L'], { width: 380, length: 500, shoulder: 330, neckWidth: 150, neckDepth: 80, sleeveLength: 140, sleeveWidth: 140 }, {}, 1),
    template(4, 'Футболка оверсайз', 'Оверсайз', 'Унісекс', ['S', 'M', 'L', 'XL', 'XXL', '3XL'], { width: 600, length: 740, shoulder: 600, neckWidth: 190, sleeveLength: 220, sleeveWidth: 210 }, {}, 1),
  ]
}
