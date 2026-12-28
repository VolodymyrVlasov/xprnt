import { format } from 'date-fns'
import { useState } from 'react'

import { now } from '@/lib/clock'

/** date and time of a document that has already happened */
export function useWhen(start?: string) {
  const [init] = useState(() => (start ? new Date(start) : now()))
  const [date, setDate] = useState<string | null>(format(init, 'yyyy-MM-dd'))
  const [time, setTime] = useState(format(init, 'HH:mm'))
  // «now» keeps its seconds, so a document of this minute is never in the future
  const same = date === format(init, 'yyyy-MM-dd') && time === format(init, 'HH:mm')
  const at = date ? (same ? init : new Date(`${date}T${time}:00`)) : null
  return { date, setDate, time, setTime, future: Boolean(at && at > now()), iso: at?.toISOString() ?? null }
}
