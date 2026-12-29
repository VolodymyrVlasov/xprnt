/** «Процеси» and the questions without an answer. */
import type { OpenQuestion, Process } from '@/features/help/types'

import { seedProcesses } from './data/helpProcesses'

const KEY = 'xprnt-mock-help'
const VERSION = 1
interface Stored {
  version: number
  processes: Process[]
  questions: OpenQuestion[]
}
const seed = (): Stored => ({
  version: VERSION,
  processes: seedProcesses(),
  // examples
  questions: [
    { id: 'q1', text: 'Чи даємо знижку постійним клієнтам?', page: 'Нове замовлення і розрахунок', author: 'Менеджер', at: '2026-12-29T09:12:00.000Z', count: 3 },
    { id: 'q2', text: 'Скільки зберігаємо макети клієнтів?', page: 'Деталі замовлення', author: 'Допечатка', at: '2026-12-28T14:40:00.000Z', count: 1 },
  ],
})
function load(): Stored {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null
    if (was?.version === VERSION) return was
  } catch {
    // corrupted storage: start again
  }
  return seed()
}
let state = load()
export const helpStore = {
  get: () => state,
  set(p: Partial<Pick<Stored, 'processes' | 'questions'>>) {
    state = { ...state, ...p }
    localStorage.setItem(KEY, JSON.stringify(state))
  },
  reset() {
    state = seed()
    localStorage.removeItem(KEY)
  },
}
