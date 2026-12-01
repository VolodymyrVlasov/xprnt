import { addDays, addMinutes, differenceInCalendarDays, format, isBefore, isSameDay, isSameMonth, isWeekend, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { uk } from 'date-fns/locale'
import { CalendarClock, ChevronLeft, ChevronRight, CircleAlert, Clock4, Info, Send } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { now } from '@/lib/clock'
import { formatMinutes, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import type { OrderItem } from '../types'
import { leftText } from './helpers'
import { MegaTop } from './MegaMenu'
import { IcoTile } from './parts'

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]
const QUEUE_MIN = 60 // production queue in the schedule before our items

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
  statusLabel,
  editable,
}: {
  value: string | null
  onChange: (iso: string) => void
  items: OrderItem[]
  /** current order state for the overdue line («стан «Друк»»), null for a new order */
  statusLabel: string | null
  editable: boolean
}) {
  const at = now()
  const sel = value ? new Date(value) : null
  const [month, setMonth] = useState(() => startOfMonth(sel ?? at))
  const [editingTime, setEditingTime] = useState(false)
  const overdue = Boolean(sel && sel.getTime() <= at.getTime())
  const hour = sel ? sel.getHours() : 16

  const setDate = (d: Date) => {
    const next = new Date(d)
    next.setHours(sel?.getHours() ?? 16, sel?.getMinutes() ?? 0, 0, 0)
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

  const totalMin = items.reduce((s, i) => s + i.minutes, 0)
  const readyAt = addMinutes(at, totalMin + QUEUE_MIN)
  const nextWindow = new Date(at)
  nextWindow.setHours(Math.min(18, at.getHours() + 2), 0, 0, 0)
  const tooEarly = sel && totalMin > 0 && sel.getTime() < readyAt.getTime()
  const ringPct = sel && !overdue ? Math.min(1, (sel.getTime() - at.getTime()) / (3 * 86_400_000)) : 1
  const moveTo = addDays(startOfDay(at), 1)
  moveTo.setHours(18, 0, 0, 0)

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
      <div className="grid grid-cols-[300px_240px_minmax(0,1fr)] items-start gap-7">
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
                  defaultValue={sel ? format(sel, 'HH:mm') : '16:00'}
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
          {overdue ? (
            <>
              <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-destructive">
                <Info className="mt-0.5 size-4 flex-none" />
                <span>Найближче вільне вікно — сьогодні після {format(nextWindow, 'HH:mm')}. Перенесіть дедлайн і повідомте клієнта.</span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" disabled={!editable} onClick={() => onChange(moveTo.toISOString())}>
                  <CalendarClock />
                  Перенести на {format(moveTo, 'dd.MM · HH:mm')}
                </Button>
                <Button variant="outline" size="sm" onClick={() => notImplemented('Повідомлення клієнту «Перенесення терміну»')}>
                  <Send />
                  Повідомити клієнта
                </Button>
              </div>
            </>
          ) : (
            <div className="flex items-start gap-2.5 rounded-lg bg-info-soft px-4 py-3 text-info">
              <Info className="mt-0.5 size-4 flex-none" />
              <span>
                Найближче вільне вікно в графіку — сьогодні після {format(nextWindow, 'HH:mm')}.{' '}
                <button type="button" disabled={!editable} onClick={() => onChange(nextWindow.toISOString())} className="cursor-pointer border-none bg-transparent p-0 text-primary underline">
                  Встановити
                </button>
              </span>
            </div>
          )}
          <div className="mt-2.5 flex flex-col gap-2 border-t pt-3">
            <div className="flex items-center gap-2.5">
              <IcoTile tone="primary">
                <Clock4 />
              </IcoTile>
              <span className="flex flex-col">
                <span className="text-xs leading-4 text-muted-foreground">Орієнтовний час виготовлення всіх виробів</span>
                <span className="text-[22px] leading-7 font-bold">{totalMin ? `≈ ${formatMinutes(Math.round(totalMin / 10) * 10)}` : '—'}</span>
              </span>
            </div>
            {totalMin > 0 && (
              <>
                <div className="flex h-2.5 gap-[3px]">
                  {items.map((it, i) => (
                    <span key={it.id} title={`${it.name} — ${formatMinutes(it.minutes)}`} className={cn('rounded-full', i % 2 ? 'bg-primary/45' : 'bg-primary')} style={{ flex: it.minutes }} />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {items.map((it, i) => (
                    <span key={it.id} className="inline-flex items-center gap-1.5">
                      <i className={cn('size-2 rounded-full', i % 2 ? 'bg-primary/45' : 'bg-primary')} />
                      {it.name.split(',')[0]} · {formatMinutes(it.minutes)}
                    </span>
                  ))}
                </div>
                <span className={cn('text-xs', tooEarly ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                  Готово не раніше ніж {isSameDay(readyAt, at) ? 'сьогодні' : format(readyAt, 'dd.MM')} о {format(readyAt, 'HH:mm')} (з урахуванням черги)
                  {tooEarly && ' — дедлайн раніше!'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
