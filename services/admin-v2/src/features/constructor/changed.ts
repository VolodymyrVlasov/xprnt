import { differenceInCalendarDays, format } from 'date-fns'

import { now } from '@/lib/clock'

/** «сьогодні · О. Литвин», «вчора», «щойно», «24.11» */
export function changedText(iso: string, by: string) {
  const d = new Date(iso)
  const at = now()
  const mins = (at.getTime() - d.getTime()) / 60_000
  const days = differenceInCalendarDays(at, d)
  const when = mins < 30 && mins >= -5 ? 'щойно' : days === 0 ? 'сьогодні' : days === 1 ? 'вчора' : format(d, d.getFullYear() === at.getFullYear() ? 'dd.MM' : 'dd.MM.yyyy')
  return `${when} · ${by}`
}
