import { Check, ChevronsRight, CircleAlert, LoaderCircle } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { type BusyItem, useBusyStore } from '@/lib/busy'
import { cn } from '@/lib/utils'

/** Bottom-right stack of long-action plates + side tray for collapsed ones (Orders-Busy, Orders-Busy-Tray). */
export function BusyStack() {
  const items = useBusyStore((s) => s.items)
  const expandAll = useBusyStore((s) => s.expandAll)
  const visible = items.filter((i) => !i.collapsed)
  const tray = items.filter((i) => i.collapsed)
  const running = tray.some((i) => i.state === 'running')

  return (
    <>
      {visible.length > 0 && (
        <div aria-live="polite" className="fixed right-12 bottom-6 z-[55] flex w-[380px] phone:inset-x-3 phone:bottom-18 phone:w-auto flex-col gap-2">
          {visible.map((i) => (
            <Plate key={i.id} item={i} />
          ))}
        </div>
      )}
      {tray.length > 0 && (
        <button
          type="button"
          aria-label={`Фонові дії: ${tray.length}`}
          title="Фонові дії"
          onClick={expandAll}
          className="fixed right-0 bottom-6 phone:bottom-18 z-[55] flex w-[30px] cursor-pointer flex-col items-center gap-2 rounded-l-lg border border-r-0 border-primary bg-card py-2.5 text-xs font-medium text-primary shadow-xs"
        >
          {running ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4 text-success" />}
          <span className="rotate-180 whitespace-nowrap text-foreground [writing-mode:vertical-rl]">Фонові дії</span>
          <span className="num inline-flex h-[18px] items-center rounded-sm bg-primary px-[5px] text-primary-foreground">{tray.length}</span>
        </button>
      )}
    </>
  )
}

/** Swipe right (> 80 px or > 0.5 px/ms) or the «Згорнути» button sends the plate to the tray. */
function Plate({ item }: { item: BusyItem }) {
  const collapse = useBusyStore((s) => s.collapse)
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; t: number } | null>(null)
  const [leaving, setLeaving] = useState(false)
  /** «Згорнути»: two pulses and a swipe right (toast-out), then into the tray. */
  const leave = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) collapse(item.id)
    else setLeaving(true)
  }

  const Icon = item.state === 'running' ? LoaderCircle : item.state === 'ok' ? Check : CircleAlert
  return (
    <div
      onPointerDown={(e) => {
        start.current = { x: e.clientX, t: performance.now() }
        ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
      }}
      onPointerMove={(e) => start.current && setDx(Math.max(0, e.clientX - start.current.x))}
      onPointerUp={(e) => {
        if (!start.current) return
        const dist = e.clientX - start.current.x
        const v = dist / Math.max(1, performance.now() - start.current.t)
        start.current = null
        if (dist > 80 || v > 0.5) collapse(item.id)
        setDx(0)
      }}
      onAnimationEnd={(e) => e.animationName === 'toast-out' && collapse(item.id)}
      data-type={item.state === 'ok' ? 'success' : item.state === 'error' ? 'error' : undefined}
      style={{ transform: `translateX(${dx}px)`, opacity: dx ? Math.max(0.3, 1 - dx / 300) : undefined }}
      className={cn('xp-toast flex touch-pan-y items-start gap-3 rounded-lg border px-4 py-3 text-sm text-popover-foreground select-none', leaving && 'leaving')}
    >
      <span className={cn('mt-0.5 flex', item.state === 'ok' && 'text-success', item.state === 'error' && 'text-destructive', item.state === 'running' && 'text-primary')}>
        <Icon className={cn('size-4', item.state === 'running' && 'animate-spin')} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {item.to ? (
          <Link to={item.to} onPointerDown={(e) => e.stopPropagation()} className="font-medium text-inherit hover:text-primary">
            {item.title}
          </Link>
        ) : (
          <span className="font-medium">{item.title}</span>
        )}
        {item.sub && <span className="num text-xs leading-4 text-muted-foreground">{item.sub}</span>}
      </div>
      <Button variant="ghost" size="icon-sm" aria-label="Згорнути в трей" onClick={leave} onPointerDown={(e) => e.stopPropagation()}>
        <ChevronsRight />
      </Button>
    </div>
  )
}
