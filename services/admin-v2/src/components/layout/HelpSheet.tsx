import { BookOpen, ChevronLeft, LifeBuoy, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { HELP } from '@/features/help/content'
import { useProcesses } from '@/features/help/api'
import { useAsk, useAskOn } from '@/features/help/ask'
import { AnswerCard, AskField } from '@/features/help/AskParts'
import { searchHelp } from '@/features/help/search'
import { Rich, Topic } from '@/features/help/TopicBody'
import { helpKeyFor, helpPath, processKey } from '@/features/help/topic'
import { notImplemented } from '@/lib/notImplemented'
import { useUiStore } from '@/lib/uiStore'

/**
 * «Довідка» (Help-*, SPEC «Довідка»): header «?» or F1 → 480 px Sheet with the help of the CURRENT page;
 * search over all help (≥ 3 chars), «Уся довідка» (the same topic in the section /help), «Написати в підтримку».
 */
export function HelpSheet({ pageTitle }: { pageTitle?: string }) {
  const open = useUiStore((s) => s.helpOpen)
  const setOpen = useUiStore((s) => s.setHelpOpen)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [all, setAll] = useState<string | null>(null)
  const key = all ?? helpKeyFor(pathname)
  const processes = useProcesses().data
  const process = processes?.find((p) => processKey(p.id) === key)
  const topic = process ? { ...process, intro: '' } : (HELP[key] ?? HELP.Layout)
  const askOn = useAskOn()
  const { items, busy, ask, again } = useAsk()
  const [answers, setAnswers] = useState(false)

  const close = () => {
    setOpen(false)
    setQ('')
    setAll(null)
    setAnswers(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  const hits = useMemo(() => searchHelp(q, processes), [q, processes])

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => (v ? setOpen(true) : close())}
    >
      <SheetContent side="right" className="flex w-[480px] flex-col gap-0 p-0 sm:max-w-[480px]">
        <SheetHeader className="h-14 flex-row items-center gap-2 border-b px-5 py-0">
          {(all !== null || answers) && (
            <Button variant="ghost" size="icon-sm" aria-label="До довідки сторінки" onClick={() => (setAll(null), setAnswers(false))}>
              <ChevronLeft />
            </Button>
          )}
          <div className="flex flex-col">
            <SheetDescription className="text-xs leading-[14px]">Довідка</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">{answers ? 'Відповіді' : (topic.title ?? pageTitle)}</SheetTitle>
          </div>
        </SheetHeader>
        <div className="flex flex-col gap-3 border-b px-5 py-3">
          {askOn && <AskField busy={busy} className="[--field-bg:var(--popover)]" onAsk={(text) => (ask(text, helpKeyFor(pathname)), setQ(''), setAnswers(true))} />}
          <label className="flex h-10 items-center gap-2 rounded-md border border-input-soft px-3">
            <Search className="size-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук у довідці" aria-label="Пошук у довідці" className="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" />
            {q && (
              <button type="button" aria-label="Очистити пошук" onClick={() => setQ('')} className="grid cursor-pointer place-items-center border-none bg-transparent p-0 text-muted-foreground">
                <X className="size-4" />
              </button>
            )}
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-5">
          {hits ? (
            <div className="flex flex-col gap-3">
              {hits.length === 0 && <span className="text-[13px] text-muted-foreground">Нічого не знайдено</span>}
              {hits.slice(0, 30).map((h, i) => (
                <button key={i} type="button" onClick={() => (setQ(''), setAnswers(false), setAll(h.k))} className="flex cursor-pointer flex-col gap-0.5 rounded-md border-none bg-transparent p-2 text-left hover:bg-accent">
                  <span className="text-xs text-muted-foreground">
                    {h.title} · {h.h}
                  </span>
                  <span className="text-[13px]">
                    <Rich text={h.x} />
                  </span>
                </button>
              ))}
            </div>
          ) : answers ? (
            <div className="flex flex-col gap-4">
              {items.map((x) => (
                <AnswerCard key={x.id} x={x} again={again} onOpen={(k) => (setAnswers(false), setAll(k))} />
              ))}
            </div>
          ) : (
            <Topic t={topic} />
          )}
        </div>
        <div className="flex items-center justify-between border-t px-5 py-3">
          {/* the section is behind the login */}
          {!pathname.startsWith('/login') && (
            <Button variant="ghost" size="sm" onClick={() => (close(), void navigate(answers ? '/help/ask' : helpPath(key)))}>
              <BookOpen />
              Уся довідка
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => notImplemented('Написати в підтримку')}>
            <LifeBuoy />
            Написати в підтримку
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
