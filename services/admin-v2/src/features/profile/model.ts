import { normalizePhone, phoneValid } from '@/lib/phone'

import type { ProfileInput } from './types'

export const MIN_PASSWORD = 8
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const emailValid = (s: string) => EMAIL.test(s.trim())
export function profileError(p: ProfileInput): string | null {
  if (!p.name.trim() || !p.lastname.trim()) return 'Вкажіть імʼя й прізвище'
  if (p.phone.trim() && !phoneValid(normalizePhone(p.phone))) return 'Перевірте номер телефону'
  return emailValid(p.email) ? null : 'Перевірте e-mail'
}
export function passwordError(current: string, next: string): string | null {
  if (next.length < MIN_PASSWORD) return `Щонайменше ${MIN_PASSWORD} знаків`
  return next === current ? 'Новий пароль збігається з поточним' : null
}
