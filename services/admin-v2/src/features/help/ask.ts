import { create } from 'zustand'

import { useAuthStore } from '@/features/auth/authStore'
import { useModuleOn } from '@/features/modules/api'

import { useAskHelp } from './api'
import type { AskAnswer } from './types'

export interface Asked {
  id: number
  userId: string
  question: string
  page: string
  /** null — waiting */
  answer: AskAnswer | null
  error?: string
}
/** the questions of this visit, the newest first; shared by the panel «?» and the section, gone after a reload */
const useAsked = create<{ items: Asked[] }>(() => ({ items: [] }))
let last = 0

export function useAsk() {
  const userId = useAuthStore((s) => s.user?.id) ?? ''
  const send = useAskHelp().mutateAsync
  const items = useAsked((s) => s.items).filter((x) => x.userId === userId)
  const change = (id: number, p: Partial<Asked>) => useAsked.setState((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, ...p } : x)) }))
  const run = async (id: number, question: string, page: string) => {
    try {
      change(id, { answer: await send({ question, page }), error: undefined })
    } catch (e) {
      change(id, { error: (e as Error).message })
    }
  }
  return {
    items,
    busy: items.some((x) => !x.answer && !x.error),
    ask(question: string, page: string) {
      const id = ++last
      useAsked.setState((s) => ({ items: [{ id, userId, question, page, answer: null }, ...s.items] }))
      void run(id, question, page)
    },
    again(x: Asked) {
      change(x.id, { error: undefined })
      void run(x.id, x.question, x.page)
    },
  }
}

/** the AI module is on, with its function «Відповіді в «Довідці»» */
export function useAskOn(): boolean {
  const on = useModuleOn()
  const signedIn = useAuthStore((s) => Boolean(s.user))
  return signedIn && on('ai.help')
}
