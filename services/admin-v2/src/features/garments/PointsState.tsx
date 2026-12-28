import { Check, CircleAlert } from 'lucide-react'

import { cn } from '@/lib/utils'

import { MAIN_MARKS, placedCount } from './model/photo'
import type { GarmentTemplate, ShirtSide } from './types'

export const SIDE_LABEL: Record<ShirtSide, string> = { front: 'Перед', back: 'Спина' }

/** «Перед 9 з 9», «Спина — без фото»: how many points of every side are in their place */
export function PointsState({ template }: { template: Pick<GarmentTemplate, 'photos' | 'points'> }) {
  return (
    <div className="num flex flex-col text-[13px] leading-5">
      {(['front', 'back'] as const).map((side) => {
        const photo = template.photos?.[side]
        const waiting = Object.keys(template.points?.[side] ?? {}).length
        if (!photo)
          return (
            <span key={side} className="text-muted-foreground">
              {waiting ? `${SIDE_LABEL[side]} ${waiting} з ${MAIN_MARKS.length}, без фото` : `${SIDE_LABEL[side]} — без фото`}
            </span>
          )
        const n = placedCount(photo)
        const all = n === MAIN_MARKS.length
        return (
          <span key={side} className={cn('inline-flex items-center gap-1', all ? 'text-success' : 'text-warning')}>
            {all ? <Check className="size-3.5" /> : <CircleAlert className="size-3.5" />}
            {SIDE_LABEL[side]} {n} з {MAIN_MARKS.length}
          </span>
        )
      })}
    </div>
  )
}
/** the side to go on with: a photo with points that are only a guess, then a side without a photo */
export function nextSide(t: Pick<GarmentTemplate, 'photos'>): { side: ShirtSide; photo: boolean } | null {
  const sides = ['front', 'back'] as const
  const open = sides.find((s) => t.photos?.[s] && placedCount(t.photos[s]!) < MAIN_MARKS.length)
  if (open) return { side: open, photo: true }
  const empty = sides.find((s) => !t.photos?.[s])
  return empty ? { side: empty, photo: false } : null
}
