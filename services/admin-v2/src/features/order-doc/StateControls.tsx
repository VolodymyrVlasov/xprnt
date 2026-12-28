import { Check, ChevronDown, ChevronLeft, ChevronRight, CircleX } from 'lucide-react'

import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { LIFECYCLE, ORDER_STATUS_LABEL, stageIndex, type StateOption } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { OrderStatus } from '@/types'

/**
 * «‹ попередній» / «наступний ›» split buttons (Order-Detail-State): click — one step, ▾ — any earlier /
 * later stage; fixed width so the action row never jumps. Back always goes through the reason dialog.
 */
export function StateButtons({
  back,
  forward,
  onPick,
  onCancel,
  canCancel,
  pulse,
  busy,
}: {
  back: StateOption[]
  forward: StateOption[]
  onPick: (s: OrderStatus, dir: 'back' | 'forward') => void
  onCancel: () => void
  canCancel: boolean
  /** all items ready → the forward button pulses */
  pulse?: boolean
  busy?: boolean
}) {
  const prev = back[0]
  const next = forward[0]
  return (
    <div className="flex items-center gap-2 phone:w-full phone:*:min-w-0 phone:*:flex-1">
      {prev && (
        <div className="flex">
          <StepButton option={prev} variant="outline" busy={busy} onClick={() => onPick(prev.status, 'back')} icon="left" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="rounded-l-none border-l-0" aria-label="Усі попередні стани" disabled={busy}>
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {back.map((o, i) => (
                <StateItem key={o.status} option={o} first={i === 0} onSelect={() => onPick(o.status, 'back')} />
              ))}
              {canCancel && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={onCancel}>
                    <CircleX />
                    Скасувати замовлення…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {next && (
        <div className={cn('flex rounded-md', pulse && 'animate-pulse shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_25%,transparent)]')} title={pulse ? 'Усі вироби готові' : undefined}>
          <StepButton option={next} variant="default" busy={busy} onClick={() => onPick(next.status, 'forward')} icon="right" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" className="rounded-l-none border-l border-l-primary-foreground/25" aria-label="Усі наступні стани" disabled={busy}>
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {forward.map((o, i) => (
                <StateItem key={o.status} option={o} first={i === 0} onSelect={() => onPick(o.status, 'forward')} />
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  )
}

function StepButton({ option, variant, onClick, icon, busy }: { option: StateOption; variant: 'outline' | 'default'; onClick: () => void; icon: 'left' | 'right'; busy?: boolean }) {
  const label = ORDER_STATUS_LABEL[option.status]
  const btn = (
    <Button variant={variant} className="w-[160px] justify-between rounded-r-none phone:w-auto phone:min-w-0 phone:flex-1 phone:px-3" disabled={Boolean(option.disabled) || busy} onClick={onClick} title={option.disabled ? undefined : label}>
      {icon === 'left' && <ChevronLeft />}
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {icon === 'right' && <ChevronRight />}
    </Button>
  )
  return option.disabled ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="phone:flex phone:min-w-0 phone:flex-1">{btn}</span>
      </TooltipTrigger>
      <TooltipContent>{option.disabled}</TooltipContent>
    </Tooltip>
  ) : (
    btn
  )
}

function StateItem({ option, first, onSelect }: { option: StateOption; first: boolean; onSelect: () => void }) {
  const item = (
    <DropdownMenuItem disabled={Boolean(option.disabled)} onSelect={onSelect} className={cn(first && 'bg-accent')}>
      <StatusBadge status={option.status} />
    </DropdownMenuItem>
  )
  return option.disabled ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <div>{item}</div>
      </TooltipTrigger>
      <TooltipContent side="right">{option.disabled}</TooltipContent>
    </Tooltip>
  ) : (
    item
  )
}

/** Compact chain of the 9 stages: passed ✓, current primary with a halo, future grey numbers. */
export function StateStepper({ status, times }: { status: OrderStatus; times?: Partial<Record<OrderStatus, string>> }) {
  const cur = stageIndex(status)
  const canceled = status === 'canceled' || status === 'returned'
  return (
    <ol aria-label="Етапи замовлення" className="flex min-w-0 flex-1 items-start phone:order-last phone:basis-full">
      {LIFECYCLE.map((s, i) => {
        const done = !canceled && i < cur
        const now = !canceled && i === cur
        return (
          <li key={s} className="relative flex min-w-0 flex-1 flex-col items-center gap-1" title={`${ORDER_STATUS_LABEL[s]}${times?.[s] ? ` · ${times[s]}` : ''}`}>
            {i > 0 && <span className={cn('absolute top-[9px] right-1/2 left-[-50%] h-px', done || now ? 'bg-primary' : 'bg-border')} />}
            <span
              className={cn(
                'num relative z-[1] grid size-[18px] place-items-center rounded-full text-[10px] font-semibold',
                done && 'bg-primary text-primary-foreground',
                now && 'bg-background text-primary shadow-[0_0_0_2px_var(--primary),0_0_0_5px_color-mix(in_oklab,var(--primary)_18%,transparent)]',
                !done && !now && 'border bg-background text-muted-foreground',
              )}
            >
              {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn('w-full truncate text-center text-[11px] leading-[14px]', now ? 'phone:w-max phone:overflow-visible' : 'phone:invisible', now ? 'font-semibold text-primary' : done ? 'text-foreground' : 'text-muted-foreground')}>
              {s === 'successful' ? 'Видано' : ORDER_STATUS_LABEL[s]}
            </span>
          </li>
        )
      })}
      {canceled && (
        <li className="flex flex-none items-center pl-2">
          <StatusBadge status={status} />
        </li>
      )}
    </ol>
  )
}
