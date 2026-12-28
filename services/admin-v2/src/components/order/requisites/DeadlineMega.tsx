import { addDays, differenceInCalendarDays, format, isBefore, isSameDay, isSameMonth, isWeekend, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { uk } from 'date-fns/locale'
import { CalendarClock, ChevronLeft, ChevronRight, CircleAlert, Clock4, Info, Send, TriangleAlert } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { useReady } from '@/features/production/api'
import { ymd } from '@/features/production/model/calendar'
import type { OrderBranches } from '@/features/production/types'
import { whenLabel } from '@/features/production/view'
import { now } from '@/lib/clock'
import { formatMinutes, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import type { OrderItem } from '../types'
import { leftText, planItems } from './helpers'
import { MegaTop } from './MegaMenu'
import { IcoTile } from './parts'

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]
/** the hour of a hand-picked day until the ready time is known */
const DEFAULT_HOUR = 18

function bigWord(d: Date, at: Date) {
  if (d.getTime() <= at.getTime()) return 'Прострочено'
  const days = differenceInCalendarDays(d, at)
  if (days === 0) return 'Сьогодні'
  if (days === 1) return 'Завтра'
  return `Через ${days} ${plural(days, ['день', 'дні', 'днів'])}`
}

/** «Дедлайн» mega-menu (Order-New-Mega-Deadline, Order-Detail-Deadline-Overdue). */
export function DeadlineMega({
  value,
  onChange,
  items,
  order,
  branches,
  statusLabel,
  editable,
}: {
  value: string | null
  onChange: (iso: string) => void
  items: OrderItem[]
  /** number of a saved order: it may already have its place in the plan of the workshop */
  order?: string
  /** the time of the branch that makes it, with the way to the one that hands it over */
  branches?: OrderBranches
  /** current order state for the overdue line («стан «Друк»»), null for a new order */
  statusLabel: string | null
  editable: boolean
}) {
  const at = now()
  const sel = value ? new Date(value) : null
  const [month, setMonth] = useState(() => startOfMonth(sel ?? at))
  const [editingTime, setEditingTime] = useState(false)
  const overdue = Boolean(sel && sel.getTime() <= at.getTime())
  const hour = sel ? sel.getHours() : DEFAULT_HOUR

  const setDate = (d: Date) => {
    const next = new Date(d)
    next.setHours(sel?.getHours() ?? DEFAULT_HOUR, sel?.getMinutes() ?? 0, 0, 0)
    onChange(next.toISOString())
  }
  const setTime = (h: number, m = 0) => {
    const base = sel ?? addDays(startOfDay(at), 1)
    const next = new Date(base)
    next.setHours(h, m, 0, 0)
    onChange(next.toISOString())
  }

  const gridStart = startOfWeek(month, { weekStartsOn: 1 })
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)).filter((d, i) => i < 35 || isSameMonth(d, month))

  const ready = useReady(planItems(items), order, branches).data
  const today = ymd(at)
  const readyAt = ready?.readyAt ? new Date(ready.readyAt) : null
  const early = sel && readyAt && sel < readyAt
  // the shop does not finish by then at all, or finishes, but without the reserve
  const impossible = early && ready?.workEnd && sel < new Date(ready.workEnd)
  const moved = ready?.readyAt && ready.readyAt > ready.standardAt
  const ringPct = sel && !overdue ? Math.min(1, (sel.getTime() - at.getTime()) / (3 * 86_400_000)) : 1

  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone={overdue ? 'bad' : 'primary'}>
              <CalendarClock />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Дедлайн</span>
            {overdue && (
              <span className="inline-flex h-[22px] items-center gap-1 rounded-sm bg-destructive/12 px-2 text-xs font-medium text-destructive">
                <CircleAlert className="size-3" />
                Прострочено
              </span>
            )}
          </>
        }
      />
      <div className="grid grid-cols-[300px_240px_minmax(0,1fr)] phone:grid-cols-1 items-start gap-7">
        {/* calendar */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon-sm" aria-label="Попередній місяць" onClick={() => setMonth(addDays(month, -1))}>
              <ChevronLeft />
            </Button>
            <span className="font-medium capitalize">{format(month, 'LLLL yyyy', { locale: uk })}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Наступний місяць" onClick={() => setMonth(addDays(month, 32))}>
              <ChevronRight />
            </Button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[13px]">
            {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map((d) => (
              <span key={d} className="py-1 text-[11px] text-muted-foreground">
                {d}
              </span>
            ))}
            {days.map((d) => {
              const inMonth = isSameMonth(d, month)
              const past = isBefore(d, startOfDay(at))
              const isSel = sel && isSameDay(d, sel)
              return (
                <button
                  key={d.toISOString()}
                  type="button"
                  disabled={!editable || !inMonth}
                  onClick={() => setDate(d)}
                  className={cn(
                    'grid h-8 cursor-pointer place-items-center rounded-lg border-none bg-transparent text-[13px] hover:bg-accent disabled:cursor-default',
                    !inMonth && 'invisible',
                    isWeekend(d) && 'text-muted-foreground',
                    past && 'text-muted-foreground opacity-50',
                    isSameDay(d, at) && 'font-semibold text-primary shadow-[inset_0_0_0_1.5px_var(--primary)]',
                    isSel && (overdue ? 'bg-destructive font-semibold text-white opacity-100' : 'bg-primary font-semibold text-primary-foreground opacity-100'),
                  )}
                >
                  {format(d, 'd')}
                </button>
              )
            })}
          </div>
        </div>

        {/* watch + hour chips */}
        <div className="flex flex-col gap-4">
          <div className="relative self-start rounded-[34px] bg-gradient-to-br from-zinc-200 to-zinc-400 p-1.5 shadow-[0_8px_20px_rgb(0_0_0/0.18)] dark:from-zinc-700 dark:to-zinc-900">
            <div className="flex h-[170px] w-[150px] flex-col justify-between rounded-[28px] bg-white px-3.5 py-4 text-zinc-900 dark:bg-black dark:text-white" aria-label={sel ? `Час ${format(sel, 'HH:mm')}` : 'Час не вибрано'}>
              <div className="flex items-center justify-between text-xs font-semibold tracking-[0.04em] text-[#ff9f0a] uppercase">
                <span>{sel ? format(sel, 'EEEEEE d', { locale: uk }) : '—'}</span>
                <span className={cn('size-1.5 rounded-full', overdue ? 'bg-destructive' : 'bg-[#30d158]')} />
              </div>
              {editingTime && editable ? (
                <input
                  type="time"
                  autoFocus
                  defaultValue={sel ? format(sel, 'HH:mm') : `${DEFAULT_HOUR}:00`}
                  onBlur={(e) => {
                    const [h, m] = e.target.value.split(':').map(Number)
                    if (!Number.isNaN(h)) setTime(h, m || 0)
                    setEditingTime(false)
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  className="num w-full rounded-md border bg-transparent text-center text-2xl"
                />
              ) : (
                <button
                  type="button"
                  title="Ввести час з клавіатури"
                  onClick={() => setEditingTime(true)}
                  className={cn('num flex cursor-text items-baseline border-none bg-transparent p-0 text-[44px] leading-none font-semibold tracking-[-0.03em] text-inherit', overdue && 'text-destructive')}
                >
                  {sel ? format(sel, 'HH') : '--'}
                  <span className="mx-px text-zinc-400">:</span>
                  {sel ? format(sel, 'mm') : '--'}
                </button>
              )}
              <div className="flex items-center gap-2">
                <svg viewBox="0 0 36 36" className="size-8 -rotate-90">
                  <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity=".15" strokeWidth="4" />
                  <circle cx="18" cy="18" r="15" fill="none" stroke={overdue ? 'var(--destructive)' : '#30d158'} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${ringPct * 94.2} 94.2`} />
                </svg>
                <span className="text-[10px] leading-3 text-zinc-500">
                  {overdue ? 'прострочено' : 'залишилось'}
                  <br />
                  <b className={cn('text-xs text-inherit', overdue ? 'text-destructive' : 'text-zinc-900 dark:text-white')}>{sel ? leftText(sel.getTime() - at.getTime()) : '—'}</b>
                </span>
              </div>
            </div>
            <span className="absolute top-[46px] -right-[5px] h-[26px] w-1.5 rounded-[3px] bg-gradient-to-r from-zinc-400 to-zinc-500" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {HOURS.map((h) => (
              <button
                key={h}
                type="button"
                disabled={!editable}
                onClick={() => setTime(h)}
                className={cn(
                  'num h-7 min-w-[54px] cursor-pointer rounded-full border bg-background px-2.5 text-xs font-medium',
                  sel && hour === h && sel.getMinutes() === 0 && (overdue ? 'border-destructive bg-destructive text-white' : 'border-primary bg-primary text-primary-foreground'),
                )}
              >
                {h}:00
              </button>
            ))}
          </div>
        </div>

        {/* quick understanding */}
        <div className="flex flex-col gap-1.5">
          {sel ? (
            <>
              <span className={cn('text-[32px] leading-[38px] font-bold tracking-[-0.01em]', overdue ? 'text-destructive' : 'text-primary')}>{bigWord(sel, at)}</span>
              <span className="text-muted-foreground">{format(sel, "EEEE, d MMMM · HH:mm", { locale: uk })}</span>
              {overdue ? (
                <span className="flex items-center gap-1 text-destructive">
                  <CircleAlert className="size-4" />
                  прострочено на <b className="num">{leftText(at.getTime() - sel.getTime())}</b>
                  {statusLabel && ` · стан «${statusLabel}»`}
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <Clock4 className="size-4 text-muted-foreground" />
                  лишилось <b className="num">{leftText(sel.getTime() - at.getTime())}</b>
                </span>
              )}
            </>
          ) : (
            <span className="text-[32px] leading-[38px] font-bold text-muted-foreground">Не вказано</span>
          )}
          {ready && ready.blocked.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-warning">
              <TriangleAlert className="mt-0.5 size-4 flex-none" />
              <span>
                Час готовності не пораховано: {ready.blocked.map((b) => `${b.opName} — ${b.reason.charAt(0).toLowerCase()}${b.reason.slice(1)}`).join('; ')}
              </span>
            </div>
          )}
          {ready?.readyAt && readyAt && (
            <div className="mt-1.5 flex flex-col gap-2.5 rounded-lg border p-3">
              <div className="flex items-center gap-2.5">
                <IcoTile tone="primary">
                  <CalendarClock />
                </IcoTile>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs leading-4 text-muted-foreground">Найближчий час готовності</span>
                  <span className="num text-xl leading-7 font-bold first-letter:uppercase">{whenLabel(ready.readyAt, today)}</span>
                </span>
                {sel?.getTime() !== readyAt.getTime() && (
                  <Button size="sm" variant={overdue || !sel ? 'default' : 'outline'} disabled={!editable} onClick={() => onChange(readyAt.toISOString())}>
                    {overdue ? 'Перенести' : 'Встановити'}
                  </Button>
                )}
              </div>
              <dl className="num m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t pt-2.5 text-[13px] leading-[18px]">
                {[
                  ['Робота над замовленням', formatMinutes(ready.workMin)],
                  ...(ready.dryHours ? [['Відлежування перед постобробкою', formatMinutes(ready.dryHours * 60)]] : []),
                  ['Цех закінчить', whenLabel(ready.workEnd!, today)],
                  ...(moved ? [['Стандартний термін', whenLabel(ready.standardAt, today)]] : []),
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="m-0 text-right font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              {early && !overdue && (
                <span className={cn('flex items-center gap-1.5 text-[13px] font-medium', impossible ? 'text-destructive' : 'text-warning')}>
                  <CircleAlert className="size-4 flex-none" />
                  {impossible ? 'Дедлайн раніше, ніж цех закінчить' : 'До дедлайну менше часу, ніж треба із запасом'}
                </span>
              )}
            </div>
          )}
          {overdue && (
            <Button variant="outline" size="sm" className="mt-1.5 self-start" onClick={() => notImplemented('Повідомлення клієнту «Перенесення терміну»')}>
              <Send />
              Повідомити клієнта
            </Button>
          )}
          {!items.length && (
            <div className="mt-1.5 flex items-start gap-2.5 rounded-lg bg-info-soft px-4 py-3 text-info">
              <Info className="mt-0.5 size-4 flex-none" />
              <span>Час готовності порахуємо, коли в замовленні буде виріб.</span>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
