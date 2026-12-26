import type { Category } from '@/features/constructor/types'

/** product categories of the site; flat (rule of 12.2026) */
export const CATEGORIES: Category[] = [
  { id: 'cat-sheet', name: 'Поліграфія листова', templateKey: 'sheet' },
  { id: 'cat-multi', name: 'Багатосторінкова', templateKey: 'booklet' },
  { id: 'cat-sticker', name: 'Наліпки', templateKey: 'sticker' },
  { id: 'cat-wide', name: 'Широкоформат', templateKey: 'wide' },
  { id: 'cat-textile', name: 'Текстиль', templateKey: 'tshirt' },
  { id: 'cat-souvenir', name: 'Сувенірка', templateKey: 'cup' },
]
