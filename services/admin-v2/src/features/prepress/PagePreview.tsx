import { ChevronLeft, ChevronRight, CircleX, ImageOff, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { PreflightPageView, PreflightReport } from '@/types/orderDoc'

import { placePage, type Size } from './frame'

const LINES = [
  { key: 'bleed', label: 'Вильоти', className: 'border-dashed border-destructive' },
  { key: 'trim', label: 'Лінія різу', className: 'border-solid border-foreground' },
  { key: 'safe', label: 'Безпечна зона', className: 'border-dashed border-success' },
] as const

const worst = (p: PreflightPageView) => (p.problems.some((c) => c.status === 'error') ? 'error' : p.problems.length ? 'warn' : null)
const titleOf = (p: PreflightPageView) => p.problems.map((c) => `${c.name}: ${c.actual}`).join('\n')

function ProblemIcon({ page, className }: { page: PreflightPageView; className?: string }) {
  const state = worst(page)
  if (!state) return null
  const Icon = state === 'error' ? CircleX : TriangleAlert
  return <Icon role="img" aria-label={state === 'error' ? 'Є помилки' : 'Є попередження'} className={cn('size-4 flex-none rounded-full bg-card', state === 'error' ? 'text-destructive' : 'text-warning', className)} />
}

const Empty = ({ text }: { text: string }) => (
  <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
    <ImageOff className="size-6" />
    {text}
  </div>
)

/** the big picture of one page with the lines of the print over it */
function Sheet({ page, frame }: { page: PreflightPageView; frame: PreflightReport['frame'] }) {
  const [natural, setNatural] = useState<Size | null>(null)
  const [broken, setBroken] = useState(false)
  if (!page.preview || broken) return <Empty text="Превʼю цього файлу немає" />
  const ratio = page.mm ? page.mm.w / page.mm.h : natural && natural.w / natural.h
  const placed = frame && ratio ? placePage(frame, page.mm, ratio) : null
  const stage = placed?.stage ?? (ratio ? { w: ratio, h: 1 } : null)
  const part = (s: Size) => ({ width: `${(s.w / stage!.w) * 100}%`, height: `${(s.h / stage!.h) * 100}%` })
  const middle = 'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
  return (
    <div className="relative" style={stage ? { width: `min(100cqw, calc(100cqh * ${stage.w / stage.h}))`, aspectRatio: `${stage.w} / ${stage.h}` } : { visibility: 'hidden' }}>
      <img
        src={page.preview}
        alt={page.label}
        className={cn(middle, 'max-w-none bg-white shadow-sm')}
        style={placed ? part(placed.page) : { width: '100%', height: '100%' }}
        onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
        onError={() => setBroken(true)}
      />
      {placed && LINES.map((l) => <span key={l.key} data-line={l.key} className={cn(middle, 'pointer-events-none border', l.className)} style={part(placed[l.key])} />)}
    </div>
  )
}

/** «Превʼю» of the preflight report: one page big with the lines, all pages small under it. */
export function PagePreview({ pages, frame }: { pages: PreflightPageView[]; frame: PreflightReport['frame'] }) {
  const [at, setAt] = useState(0)
  const touch = useRef<number | null>(null)
  const page = pages[Math.min(at, pages.length - 1)]
  const go = (n: number) => setAt(Math.max(0, Math.min(pages.length - 1, n)))
  return (
    <section aria-label="Превʼю" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div
        className="relative flex min-h-0 flex-1 bg-muted p-4 phone:h-[44dvh] phone:flex-none"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') go(at - 1)
          if (e.key === 'ArrowRight') go(at + 1)
        }}
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const moved = touch.current === null ? 0 : e.changedTouches[0].clientX - touch.current
          if (Math.abs(moved) > 40) go(at + (moved < 0 ? 1 : -1))
        }}
      >
        <div className={cn('grid min-h-0 flex-1 place-items-center [container-type:size]', pages.length > 1 && 'mx-10 phone:mx-6')}>
          {page ? <Sheet key={`${at} ${page.preview}`} page={page} frame={frame} /> : <Empty text="Файлу для превʼю немає" />}
        </div>
        {pages.length > 1 && (
          <>
            <Button variant="outline" size="icon" className="absolute top-1/2 left-2 -translate-y-1/2" aria-label="Попередня сторінка" disabled={at === 0} onClick={() => go(at - 1)}>
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon" className="absolute top-1/2 right-2 -translate-y-1/2" aria-label="Наступна сторінка" disabled={at >= pages.length - 1} onClick={() => go(at + 1)}>
              <ChevronRight />
            </Button>
          </>
        )}
      </div>
      {page && (
        <div className="flex flex-none flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-2 text-xs">
          <span className="flex min-w-0 items-center gap-1.5">
            <ProblemIcon page={page} />
            <span className="truncate" title={titleOf(page) || page.label}>
              {page.label}
              {page.mm && <span className="num text-muted-foreground"> · {`${page.mm.w} × ${page.mm.h}`.replace(/\./g, ',')} мм</span>}
            </span>
          </span>
          {frame ? (
            <span className="flex flex-wrap gap-x-3 text-muted-foreground">
              {LINES.map((l) => (
                <span key={l.key} className="flex items-center gap-1.5">
                  <span className={cn('w-5 border-t-2', l.className)} />
                  {l.label}
                </span>
              ))}
            </span>
          ) : (
            <span className="text-muted-foreground">Без ліній: розмір друку цього файлу невідомий</span>
          )}
        </div>
      )}
      {pages.length > 1 && (
        <div className="flex flex-none gap-2 overflow-x-auto border-t p-2">
          {pages.map((p, i) => (
            <button
              key={`${i} ${p.label}`}
              type="button"
              aria-label={`${p.label}${worst(p) ? ', є зауваження' : ''}`}
              aria-current={i === at}
              title={[p.label, titleOf(p)].filter(Boolean).join('\n')}
              onClick={() => go(i)}
              className={cn('relative grid size-16 flex-none cursor-pointer place-items-center rounded-md border bg-muted p-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', i === at && 'border-primary ring-1 ring-primary')}
            >
              {p.preview ? <img src={p.preview} alt="" loading="lazy" className="max-h-full max-w-full bg-white" /> : <ImageOff className="size-5 text-muted-foreground" />}
              <ProblemIcon page={p} className="absolute top-0.5 right-0.5" />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
