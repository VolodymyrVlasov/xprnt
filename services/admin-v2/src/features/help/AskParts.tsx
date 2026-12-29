import { BookOpen, CircleHelp, LoaderCircle, RotateCw, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import type { Asked, useAsk } from './ask'
import { Rich } from './TopicBody'
import { helpPath } from './topic'

/** «Запитати» (Help-Ask, Help-Panel-Ask): one question, the answer comes under it or on the page of answers */
export function AskField({ busy, onAsk, className }: { busy: boolean; onAsk: (q: string) => void; className?: string }) {
  const [q, setQ] = useState('')
  const text = q.trim()
  return (
    <form
      className={cn('flex items-end gap-2', className)}
      onSubmit={(e) => {
        e.preventDefault()
        if (text.length < 3 || busy) return
        onAsk(text)
        setQ('')
      }}
    >
      <Field label="Запитати" htmlFor="help-ask" className="flex-1">
        <Input id="help-ask" value={q} maxLength={500} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      </Field>
      <Button type="submit" size="icon" className="size-10" aria-label="Надіслати питання" title="Запитати" disabled={text.length < 3 || busy}>
        {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
      </Button>
    </form>
  )
}

const source = 'inline-flex min-h-7 items-center gap-1.5 rounded-sm border-none bg-muted px-2 py-1 text-left text-xs text-foreground no-underline hover:bg-accent hover:no-underline phone:min-h-11'

/** A question and its answer with the topics it is taken from. The panel opens a topic in itself (`onOpen`), the section goes to it. */
export function AnswerCard({ x, again, onOpen }: { x: Asked; again: ReturnType<typeof useAsk>['again']; onOpen?: (key: string) => void }) {
  const a = x.answer
  const List = a?.kind === 'answer' && a.steps ? 'ol' : 'ul'
  return (
    <article aria-label={x.question} aria-busy={!a && !x.error} className="flex-none overflow-hidden rounded-lg border bg-card text-sm">
      <h3 className="m-0 border-b bg-muted px-4 py-2.5 text-sm leading-5 font-semibold break-words">{x.question}</h3>
      <div className="flex flex-col gap-3 p-4" aria-live="polite">
        {x.error ? (
          <>
            <span className="text-destructive">{x.error}</span>
            <Button variant="outline" size="sm" className="self-start" onClick={() => again(x)}>
              <RotateCw />
              Повторити
            </Button>
          </>
        ) : !a ? (
          <span className="flex items-center gap-2 text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            Шукаю відповідь
          </span>
        ) : a.kind === 'answer' ? (
          <>
            {a.lines.length === 1 ? (
              <p className="m-0 leading-5">
                <Rich text={a.lines[0]} />
              </p>
            ) : (
              <List className={cn('m-0 flex flex-col gap-1.5 pl-5 leading-5', a.steps ? 'list-decimal' : 'list-disc')}>
                {a.lines.map((l) => (
                  <li key={l}>
                    <Rich text={l} />
                  </li>
                ))}
              </List>
            )}
            <div className="flex flex-wrap gap-2">
              {a.sources.map((s) => {
                const label = (
                  <>
                    <BookOpen className="size-3.5 flex-none text-muted-foreground" />
                    {s.title} · {s.h}
                  </>
                )
                return onOpen ? (
                  <button key={s.key + s.h} type="button" onClick={() => onOpen(s.key)} className={cn(source, 'cursor-pointer')}>
                    {label}
                  </button>
                ) : (
                  <Link key={s.key + s.h} to={helpPath(s.key)} className={source}>
                    {label}
                  </Link>
                )
              })}
            </div>
          </>
        ) : (
          <span className="flex items-start gap-2 leading-5">
            <CircleHelp className="mt-0.5 size-4 flex-none text-muted-foreground" />
            {a.kind === 'none' ? 'У довідці немає відповіді. Питання передано адміністратору.' : 'Я не бачу замовлень, клієнтів і цін. Можу пояснити, де їх знайти або що натиснути.'}
          </span>
        )}
      </div>
    </article>
  )
}
