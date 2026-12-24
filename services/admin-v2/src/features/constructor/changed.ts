import { differenceInCalendarDays, format } from 'date-fns'

/** «сьогодні · О. Литвин», «вчора», «щойно», «24.11» — products are stamped with the real clock */
export function changedText(iso: string, by: string, at = new Date()) {
  const d = new Date(iso)
  const mins = (at.getTime() - d.getTime()) / 60_000
  const days = differenceInCalendarDays(at, d)
  const when = mins < 30 && mins >= -5 ? 'щойно' : days === 0 ? 'сьогодні' : days === 1 ? 'вчора' : format(d, d.getFullYear() === at.getFullYear() ? 'dd.MM' : 'dd.MM.yyyy')
  return `${when} · ${by}`
}
