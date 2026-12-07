import { differenceInCalendarDays, isSameDay } from 'date-fns'

import { isFinal } from '@/lib/status'
import type { Order } from '@/types'

export type DeadlineKind = 'normal' | 'urgent' | 'today' | 'overdue' | 'final'

export interface DeadlineInfo {
  kind: DeadlineKind
  /** «ТЕРМІНОВО · через 1 год 40 хв», «на сьогодні», «прострочено 1 дн.» */
  sub: string | null
}

const URGENT_MS = 3 * 3600_000

/**
 * logic/05: 1–3 h to the deadline and a non-final state → slow red blink + «ТЕРМІНОВО · через N год M хв».
 * Deadline today or passed, non-final → whole row destructive-soft; «на сьогодні» / «прострочено N дн.».
 */
export function deadlineInfo(o: Order, at: Date): DeadlineInfo {
  if (!o.finish_at) return { kind: 'normal', sub: null }
  if (isFinal(o.status)) return { kind: 'final', sub: null }
  const d = new Date(o.finish_at)
  const left = d.getTime() - at.getTime()
  if (left > 0 && left <= URGENT_MS && o.deadline_has_time) {
    const min = Math.ceil(left / 60_000)
    const h = Math.floor(min / 60)
    const m = min % 60
    return { kind: 'urgent', sub: `Терміново · через ${h ? `${h} год ` : ''}${m} хв` }
  }
  if (isSameDay(d, at) && left > 0) return { kind: 'today', sub: 'на сьогодні' }
  if (left <= 0) {
    const days = Math.max(isSameDay(d, at) ? 0 : 1, differenceInCalendarDays(at, d))
    return { kind: 'overdue', sub: days ? `прострочено ${days} дн.` : 'прострочено' }
  }
  return { kind: 'normal', sub: null }
}
