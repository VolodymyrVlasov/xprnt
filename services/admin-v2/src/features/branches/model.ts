import { weekText } from '@/features/employees/view'
import { toHHMM, toMin } from '@/features/production/model/calendar'
import type { BranchHours } from '@/features/production/types'
import { phoneValid } from '@/lib/phone'

import type { Branch } from './types'

/** «Пн–пт 10:00–19:00» */
export function hoursText(h: BranchHours): string {
  const s = weekText(Object.fromEntries(h.days.map((d) => [d, { start: h.start, end: h.end }])))
  return s.charAt(0).toUpperCase() + s.slice(1)
}
/** «13:00–13:40»; empty without a lunch */
export const lunchText = (h: BranchHours) => (h.lunchMinutes ? `${h.lunchStart}–${toHHMM(toMin(h.lunchStart) + h.lunchMinutes)}` : '')
export const fullAddress = (b: Pick<Branch, 'city' | 'address'>) => [b.city, b.address].filter(Boolean).join(', ')

export function hoursError(h: BranchHours): string | null {
  if (!h.days.length) return 'Виберіть робочі дні'
  if (toMin(h.end) <= toMin(h.start)) return 'Кінець дня має бути пізніше за початок'
  if (h.lunchMinutes && (toMin(h.lunchStart) < toMin(h.start) || toMin(h.lunchStart) + h.lunchMinutes > toMin(h.end))) return 'Обід має бути в межах робочого дня'
  return null
}

export function branchError(b: Branch, all: Branch[]): string | null {
  const others = all.filter((x) => x.id !== b.id)
  if (!b.name.trim()) return 'Вкажіть назву'
  if (others.some((x) => x.name.trim().toLowerCase() === b.name.trim().toLowerCase())) return 'Філія з такою назвою вже є'
  if (!b.address.trim()) return 'Вкажіть адресу'
  if ([b.phone, b.messengerPhone].some((p) => p && !phoneValid(p))) return 'Перевірте номер телефону'
  if (b.workshop && others.some((x) => x.workshop)) return `Цех уже в філії «${others.find((x) => x.workshop)!.name}»`
  if (!b.workshop && !others.some((x) => x.workshop)) return 'Цех має бути в одній із філій'
  if (!b.pickup && !others.some((x) => x.pickup)) return 'Видавати замовлення має хоча б одна філія'
  return hoursError(b.hours)
}
