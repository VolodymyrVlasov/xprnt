import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

import { useTour } from './store'

const WIDTH = 340
const GAP = 12

/** the element of a step, if it is on the screen */
export function findTarget(target: string): HTMLElement | null {
  const seen = (e: HTMLElement) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden'
  if (!target.startsWith('text=')) return [...document.querySelectorAll<HTMLElement>(target)].find(seen) ?? null
  const text = target.slice(5)
  // only the page itself: the menu has the same words
  const all = [...document.querySelectorAll<HTMLElement>('main button, main a, main [role="tab"]')].filter(seen)
  return all.find((e) => e.textContent?.trim().startsWith(text)) ?? all.find((e) => e.textContent?.includes(text)) ?? null
}

type Box = { top: number; left: number; width: number; height: number }

/** The popover of a step and the frame around its element. The page under it takes no clicks, so nothing gets done. */
export function Tour() {
  const { steps, at, go, stop } = useTour()
  const step = steps[at]
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const phone = usePhone()
  const [box, setBox] = useState<Box | null>(null)
  const [height, setHeight] = useState(180)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (step?.path && step.path !== pathname) navigate(step.path)
    // only a new step leads elsewhere
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!step) return
    let brought: HTMLElement | null = null
    // the page may still be loading, and it may move
    const look = () => {
      const e = step.target ? findTarget(step.target) : null
      if (e && e !== brought && e.tagName !== 'MAIN') e.scrollIntoView({ block: 'center', inline: 'nearest' })
      brought = e
      const r = e?.getBoundingClientRect()
      const next = r ? { top: Math.max(r.top - 4, 2), left: Math.max(r.left - 4, 2), width: Math.min(r.width + 8, window.innerWidth - 4), height: Math.min(r.height + 8, window.innerHeight - 4) } : null
      setBox((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
    }
    look()
    const t = window.setInterval(look, 200)
    return () => window.clearInterval(t)
  }, [step, pathname])

  useLayoutEffect(() => {
    if (card.current) setHeight(card.current.offsetHeight)
  })

  useEffect(() => {
    if (!step) return
    const onKey = (e: KeyboardEvent) => {
      // the keys of the page under the tour stay silent
      e.stopPropagation()
      if (e.key === 'Escape') stop()
      else if (e.key === 'ArrowRight') go(Math.min(at + 1, steps.length - 1))
      else if (e.key === 'ArrowLeft') go(Math.max(at - 1, 0))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [step, at, steps.length, go, stop])

  if (!step) return null
  const last = at === steps.length - 1
  const vw = window.innerWidth
  const vh = window.innerHeight
  const clamp = (v: number, max: number) => Math.min(Math.max(v, GAP), Math.max(max, GAP))
  let place: React.CSSProperties | undefined
  if (phone) {
    // at the bottom, unless the element is there
    place = box && box.top + box.height / 2 > vh * 0.55 ? { top: 64, left: 8, right: 8 } : { bottom: 72, left: 8, right: 8 }
  } else if (box) {
    const x = clamp(box.left, vw - WIDTH - GAP)
    if (box.top + box.height + GAP + height < vh) place = { top: box.top + box.height + GAP, left: x }
    else if (box.top - GAP - height > 0) place = { top: box.top - GAP - height, left: x }
    else if (box.left + box.width + GAP + WIDTH < vw) place = { top: clamp(box.top, vh - height - GAP), left: box.left + box.width + GAP }
    // a large element: the card stands in its lower corner
    else place = { bottom: GAP * 2, right: GAP * 2 }
  } else place = { top: clamp(vh / 2 - height / 2, vh), left: clamp(vw / 2 - WIDTH / 2, vw) }

  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[100]">
      {box ? <div aria-hidden className="pointer-events-none fixed rounded-lg border-2 border-primary shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]" style={box} /> : <div aria-hidden className="fixed inset-0 bg-black/45" />}
      <div ref={card} role="dialog" aria-modal="true" aria-label={step.title} className={cn('fixed flex flex-col gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg', !phone && 'w-[340px]')} style={place}>
        <div className="flex items-start gap-2">
          <h2 className="m-0 min-w-0 flex-1 text-[15px] font-semibold">{step.title}</h2>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити навчання" title="Закрити · Esc" className="-mt-1 -mr-1" onClick={stop}>
            <X />
          </Button>
        </div>
        <p className="m-0 text-[13px] leading-5">{step.text}</p>
        <div className="flex items-center gap-2">
          <Button size="sm" className="phone:h-11" autoFocus key={at} onClick={() => (last ? stop() : go(at + 1))}>
            {last ? 'Готово' : 'Далі'}
          </Button>
          {at > 0 && (
            <Button size="sm" variant="ghost" className="phone:h-11" onClick={() => go(at - 1)}>
              Назад
            </Button>
          )}
          <span className="num ml-auto text-xs text-muted-foreground">
            {at + 1} з {steps.length}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
