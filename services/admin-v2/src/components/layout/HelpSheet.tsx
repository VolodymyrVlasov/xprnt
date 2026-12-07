import { BookOpen, ChevronLeft, LifeBuoy, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'

import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { HELP, type HelpTopic } from '@/features/help/content'
import { helpKeyFor } from '@/features/help/topic'
import { notImplemented } from '@/lib/notImplemented'
import { useUiStore } from '@/lib/uiStore'

/** «⟦Ctrl⟧ + клік» → text with <kbd> */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(⟦[^⟧]+⟧)/u).map((p, i) =>
        p.startsWith('⟦') ? (
          <kbd key={i} className="mx-0.5 inline-flex h-5 items-center rounded-sm border bg-muted px-1.5 font-mono text-[11px]">
            {p.slice(1, -1)}
          </kbd>
        ) : (
          p
        ),
      )}
    </>
  )
}

function Topic({ t }: { t: HelpTopic }) {
  return (
    <div className="flex flex-col gap-5">
      {t.intro && <p className="m-0 text-muted-foreground">{t.intro}</p>}
      {t.sections.map((s) => (
        <section key={s.h} className="flex flex-col gap-2">
          <h3 className="m-0 text-[15px] font-semibold">{s.h}</h3>
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-5">
            {s.items.map((x, i) => (
              <li key={i}>
                <Rich text={x} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/**
 * «Довідка» (Help-*, SPEC «Довідка»): header «?» or F1 → 480 px Sheet with the help of the CURRENT page;
 * search over all help (≥ 3 chars), «Уся довідка» (contents of all sections), «Написати в підтримку».
 */
export function HelpSheet({ pageTitle }: { pageTitle?: string }) {
  const open = useUiStore((s) => s.helpOpen)
  const setOpen = useUiStore((s) => s.setHelpOpen)
  const { pathname } = useLocation()
  const [q, setQ] = useState('')
  const [all, setAll] = useState<string | null>(null)
  const key = all ?? helpKeyFor(pathname)
  const topic = HELP[key] ?? HELP.Layout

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

  const hits = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 3) return null
    return Object.entries(HELP).flatMap(([k, t]) => t.sections.flatMap((sec) => sec.items.filter((x) => x.toLowerCase().includes(s) || sec.h.toLowerCase().includes(s)).map((x) => ({ k, title: t.title, h: sec.h, x }))))
  }, [q])

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        if (!v) {
          setQ('')
          setAll(null)
        }
      }}
    >
      <SheetContent side="right" className="flex w-[480px] flex-col gap-0 p-0 sm:max-w-[480px]">
        <SheetHeader className="h-14 flex-row items-center gap-2 border-b px-5 py-0">
          {all !== null && (
            <Button variant="ghost" size="icon-sm" aria-label="До довідки сторінки" onClick={() => setAll(null)}>
              <ChevronLeft />
            </Button>
          )}
          <div className="flex flex-col">
            <SheetDescription className="text-xs leading-[14px]">Довідка</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">{all === '' ? 'Уся довідка' : (topic.title ?? pageTitle)}</SheetTitle>
          </div>
        </SheetHeader>
        <div className="border-b px-5 py-3">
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
                <button key={i} type="button" onClick={() => (setQ(''), setAll(h.k))} className="flex cursor-pointer flex-col gap-0.5 rounded-md border-none bg-transparent p-2 text-left hover:bg-accent">
                  <span className="text-xs text-muted-foreground">
                    {h.title} · {h.h}
                  </span>
                  <span className="text-[13px]">
                    <Rich text={h.x} />
                  </span>
                </button>
              ))}
            </div>
          ) : all === '' ? (
            <div className="flex flex-col gap-1">
              {Object.entries(HELP).map(([k, t]) => (
                <button key={k} type="button" onClick={() => setAll(k)} className="flex cursor-pointer flex-col rounded-md border-none bg-transparent p-2 text-left hover:bg-accent">
                  <span className="font-medium">{t.title}</span>
                  <span className="text-xs text-muted-foreground">{t.sections.map((s) => s.h).join(' · ')}</span>
                </button>
              ))}
            </div>
          ) : (
            <Topic t={topic} />
          )}
        </div>
        <div className="flex items-center justify-between border-t px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => setAll('')}>
            <BookOpen />
            Уся довідка
          </Button>
          <Button variant="outline" size="sm" onClick={() => notImplemented('Написати в підтримку')}>
            <LifeBuoy />
            Написати в підтримку
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
