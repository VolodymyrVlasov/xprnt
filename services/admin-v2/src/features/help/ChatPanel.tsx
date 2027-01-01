import { Sparkles } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { StateBlock } from '@/components/shared/StateBlock'
import { cn } from '@/lib/utils'

import { useAsk } from './ask'
import { AnswerCard, AskField } from './AskParts'

/** the chat with the AI of «Довідка»: the questions of the visit, the newest at the bottom, the field under them */
export function ChatPanel({ page, className }: { page: string; className?: string }) {
  const { items, busy, ask, again } = useAsk()
  const end = useRef<HTMLDivElement>(null)
  const last = items[0]
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [items.length, last?.answer, last?.error])
  return (
    <section aria-label="Чат з ШІ" className={cn('flex min-h-0 flex-col rounded-lg border bg-card [--field-bg:var(--card)]', className)}>
      <h2 className="card-head m-0 flex-none text-sm leading-5 font-semibold">
        <Sparkles className="size-4" />
        Чат з ШІ
      </h2>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 phone:overflow-visible">
        {items.length ? (
          [...items].reverse().map((x) => <AnswerCard key={x.id} x={x} again={again} />)
        ) : (
          <StateBlock className="flex-1 py-8" icon={<Sparkles />} title="Запитайте про роботу з програмою" />
        )}
        <div ref={end} />
      </div>
      <AskField className="flex-none border-t p-3 phone:sticky phone:bottom-0 phone:bg-card" busy={busy} onAsk={(text) => ask(text, page)} />
    </section>
  )
}
