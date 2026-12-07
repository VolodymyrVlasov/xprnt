import { addDays, format, isWeekend, startOfWeek } from 'date-fns'
import { http, HttpResponse } from 'msw'

import { DEMO_NOW } from '@/lib/clock'
import type { ScheduleJob, Workday } from '@/types'

import { SCHEDULE_DAY_JOBS, SCHEDULE_WEEK_LOAD } from '../data/artboard'
import { ymd } from '../data/series'
import { db } from '../db'
import { API, dateParam, handle } from './utils'

/** Налаштування → Філії → «Графік роботи» (Widget-Schedule note) */
const WORKDAY: Workday = { start: '10:00', end: '19:00', lunch_start: '13:00', lunch_minutes: 40, step: 10 }

const OPERATIONS = [
  'Друк наліпок',
  'Ламінація',
  'Порізка',
  'Друк візиток',
  'Вирубка наліпок',
  'Друк листівок А6',
  'Фальцювання буклетів',
  'Друк постерів',
]

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** Jobs for one day: hand-written for 25.11, from the artboard week load for 23–27.11, generated otherwise. */
function jobsFor(day: Date): ScheduleJob[] {
  const date = ymd(day)
  if (isWeekend(day)) return []
  if (date === ymd(DEMO_NOW)) {
    return SCHEDULE_DAY_JOBS.map((j) => ({ ...j, start: `${date}T${j.start}` }))
  }
  const load =
    SCHEDULE_WEEK_LOAD[date] ?? Array.from({ length: 9 }, (_, i) => (i === 4 ? 0 : [0, 30, 50, 80, 100][hash(date + i) % 5]))
  const numbers = db.orders.filter((o) => ['paid', 'execution', 'printing'].includes(o.status))
  return load.flatMap((pct, i) => {
    const hour = 10 + i
    const lunch = hour === 13
    const minutes = Math.min(lunch ? 20 : 60, Math.round((pct * 0.6) / 10) * 10)
    if (!minutes) return []
    const o = numbers[hash(date + hour) % numbers.length]
    return [
      {
        order_number: o ? `${o.source}-${String(o.order_number_id).padStart(4, '0')}` : 'W-0000',
        operation: OPERATIONS[hash(date + 'op' + hour) % OPERATIONS.length],
        start: `${date}T${String(hour).padStart(2, '0')}:${lunch ? '40' : '00'}`,
        duration: minutes,
      },
    ]
  })
}

export const productionHandlers = [
  http.get(
    `${API}/production/schedule`,
    handle(({ url }) => {
      const date = dateParam(url, 'date', DEMO_NOW)
      const scope = url.searchParams.get('scope') === 'week' ? 'week' : 'day'
      const days = scope === 'day' ? [date] : Array.from({ length: 5 }, (_, i) => addDays(startOfWeek(date, { weekStartsOn: 1 }), i))
      return HttpResponse.json({
        workday: WORKDAY,
        date: format(date, 'yyyy-MM-dd'),
        jobs: days.flatMap(jobsFor),
      })
    }),
  ),
]
