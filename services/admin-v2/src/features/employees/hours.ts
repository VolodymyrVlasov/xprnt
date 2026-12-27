import { addDays, parseISO } from 'date-fns'

import { type Calendar, daysBetween, isoDay, length, workIntervals, ymd } from '@/features/production/model/calendar'
import type { Employee, Ymd } from '@/features/production/types'

export const plusDays = (day: Ymd, n: number): Ymd => ymd(addDays(parseISO(day), n))
export const mondayOf = (day: Ymd): Ymd => plusDays(day, 1 - isoDay(day))
export const weekDays = (day: Ymd, weeks = 1): Ymd[] => daysBetween(mondayOf(day), plusDays(mondayOf(day), weeks * 7 - 1))
/** working minutes of a day without lunch */
export const hoursOf = (e: Employee, day: Ymd, c: Calendar) => length(workIntervals(e, day, c))
