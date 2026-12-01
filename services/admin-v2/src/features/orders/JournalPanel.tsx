import { Globe, GripVertical, Lock, Mail, MessageCircle, Search, Send, Store, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { api } from '@/lib/api'
import { formatInt, plural } from '@/lib/format'
import { ORDER_STATUSES } from '@/lib/status'
import { cn } from '@/lib/utils'
import type { OrderColumnId, ParticipantHit, SalesChannel, TableSettings } from '@/types'

import { useOrderFacets, useParticipantSearch, useSaveTableSettings } from './api'
import { COLUMN_META } from './columns'
import {
  type JournalFilters,
  type PaymentFilter,
  participantRole,
  participantsSummary,
  periodLabel,
  presetRange,
  saleSummary,
  useJournalStore,
} from './filters'

const CHANNELS: Array<{ id: SalesChannel; label: string; icon: typeof Globe }> = [
  { id: 'viber', label: 'Viber', icon: MessageCircle },
  { id: 'telegram', label: 'Telegram', icon: Send },
  { id: 'email', label: 'E-mail', icon: Mail },
  { id: 'site', label: 'Сайт', icon: Globe },
  { id: 'offline', label: 'Офлайн', icon: Store },
]

function SectionHead({ title, summary, changed }: { title: string; summary: string; changed: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex items-center gap-1.5">
        <span className="text-sm leading-5 font-medium">{title}</span>
        {changed && <span className="size-1.5 flex-none rounded-full bg-primary" aria-label="змінено" />}
      </span>
      <span className="num truncate text-xs leading-4 font-normal text-muted-foreground group-data-[state=open]:hidden">{summary}</span>
    </span>
  )
}

const triggerClass = 'group min-h-14 items-center rounded-none px-5 py-2.5 hover:bg-accent hover:no-underline'
const contentClass = 'flex flex-col gap-3 px-5 pb-[18px]'

/** Right panel «Фільтри й інструменти» of the orders journal (Orders-Panel, OPanel-1…5). */
export function JournalPanel({
  open,
  onOpenChange,
  defaults,
  settings,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  defaults: JournalFilters
  settings: TableSettings | undefined
}) {
  const filters = useJournalStore((s) => s.filters)
  const setFilters = useJournalStore((s) => s.setFilters)
  const resetFilters = useJournalStore((s) => s.resetFilters)
  const facets = useOrderFacets(filters)
  const total = facets.data?.total

  const visibleCols = settings?.columns.filter((c) => c.visible).length ?? 7
  const sameArr = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i])

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" showCloseButton={false} className="w-[380px] gap-0 p-0 sm:max-w-[380px]">
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <SheetDescription className="text-xs leading-[14px]">Журнал замовлень</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">Фільтри й інструменти</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={() => onOpenChange(false)}>
            <X />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <Accordion type="single" collapsible defaultValue="period">
            <AccordionItem value="period" className="border-b">
              <AccordionTrigger className={triggerClass}>
                <SectionHead
                  title="Період"
                  summary={periodLabel(filters)}
                  changed={filters.from !== defaults.from || filters.to !== defaults.to}
                />
              </AccordionTrigger>
              <AccordionContent className={contentClass}>
                <PeriodSection filters={filters} setFilters={setFilters} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="status" className="border-b">
              <AccordionTrigger className={triggerClass}>
                <SectionHead
                  title="Статус"
                  summary={filters.statuses.length ? `${filters.statuses.length} вибрано` : 'Усі'}
                  changed={!sameArr(filters.statuses, defaults.statuses)}
                />
              </AccordionTrigger>
              <AccordionContent className={contentClass}>
                <div className="flex items-center gap-3">
                  <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary hover:underline" onClick={() => setFilters({ statuses: [...ORDER_STATUSES] })}>
                    Вибрати всі
                  </button>
                  <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary hover:underline" onClick={() => setFilters({ statuses: [] })}>
                    Жодного
                  </button>
                  <span className="ml-auto text-xs text-muted-foreground">к-сть за іншими фільтрами</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  {ORDER_STATUSES.map((s) => {
                    const on = filters.statuses.includes(s)
                    return (
                      <label key={s} className="flex min-h-7 cursor-pointer items-center gap-2.5">
                        <Checkbox
                          checked={on}
                          onCheckedChange={(v) =>
                            setFilters({ statuses: v ? ORDER_STATUSES.filter((x) => x === s || filters.statuses.includes(x)) : filters.statuses.filter((x) => x !== s) })
                          }
                        />
                        <StatusBadge status={s} />
                        <span className="num ml-auto text-xs text-muted-foreground">{facets.data ? formatInt(facets.data.status[s] ?? 0) : '…'}</span>
                      </label>
                    )
                  })}
                </div>
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="people" className="border-b">
              <AccordionTrigger className={triggerClass}>
                <SectionHead
                  title="Учасники"
                  summary={participantsSummary(filters)}
                  changed={JSON.stringify(filters.participants) !== JSON.stringify(defaults.participants) || filters.noExecutor}
                />
              </AccordionTrigger>
              <AccordionContent className={contentClass}>
                <PeopleSection filters={filters} setFilters={setFilters} />
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="sale" className="border-b">
              <AccordionTrigger className={triggerClass}>
                <SectionHead title="Продаж" summary={saleSummary(filters)} changed={filters.channels.length > 0 || filters.payment !== 'all'} />
              </AccordionTrigger>
              <AccordionContent className={contentClass}>
                <div className="flex flex-col gap-2">
                  <span className="anno">Канал звернення</span>
                  <div className="grid grid-cols-5 gap-1.5">
                    {CHANNELS.map((c) => {
                      const on = filters.channels.includes(c.id)
                      const Icon = c.icon
                      return (
                        <button
                          key={c.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setFilters({ channels: on ? filters.channels.filter((x) => x !== c.id) : [...filters.channels, c.id] })}
                          className={cn(
                            'flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-input bg-background px-0.5 pt-2.5 pb-2 text-[11px] leading-[14px] font-medium',
                            on && 'border-primary text-primary shadow-[inset_0_0_0_1px_var(--primary)]',
                          )}
                        >
                          <Icon className="size-4" />
                          {c.label}
                        </button>
                      )
                    })}
                  </div>
                  <span className="text-[13px] leading-[18px] text-muted-foreground">Можна вибрати кілька. Нічого не вибрано — усі канали.</span>
                </div>
                <div className="flex flex-col gap-2 border-t pt-3">
                  <span className="anno">Стан оплати</span>
                  <Segmented<PaymentFilter>
                    ariaLabel="Стан оплати"
                    value={filters.payment}
                    onChange={(payment) => setFilters({ payment })}
                    className="w-full [&>button]:flex-1 [&>button]:justify-center"
                    options={[
                      { value: 'all', label: 'Усі' },
                      { value: 'paid', label: 'Оплачено' },
                      { value: 'unpaid', label: 'Не оплачено' },
                      { value: 'refunded', label: 'Повернено' },
                    ]}
                  />
                </div>
              </AccordionContent>
            </AccordionItem>

            <AccordionItem value="settings" className="border-b">
              <AccordionTrigger className={triggerClass}>
                <SectionHead title="Налаштування" summary={`Колонки: ${visibleCols} з ${settings?.columns.length ?? 10}`} changed={false} />
              </AccordionTrigger>
              <AccordionContent className={contentClass}>{settings && <ColumnsSection settings={settings} />}</AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>

        <div className="flex flex-none items-center justify-end gap-2 border-t px-6 py-4">
          <Button variant="ghost" onClick={() => resetFilters(defaults)}>
            Скинути всі
          </Button>
          <Button onClick={() => onOpenChange(false)}>
            Показати {total === undefined ? '…' : `${formatInt(total)} ${plural(total, ['замовлення', 'замовлення', 'замовлень'])}`}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ---------------------------------------------------------------- Період

function PeriodSection({ filters, setFilters }: { filters: JournalFilters; setFilters: (p: Partial<JournalFilters>) => void }) {
  const [draft, setDraft] = useState<{ from: string | null; to: string | null } | null>(null)
  const from = draft?.from ?? filters.from
  const to = draft?.to ?? filters.to
  const invalid = Boolean(from && to && from > to)

  const apply = (f: string | null, t: string | null) => {
    if (f && t && f > t) {
      setDraft({ from: f, to: t })
      toast.error('Дата початку пізніша за дату кінця', { id: 'period-invalid' })
      return
    }
    setDraft(null)
    setFilters({ from: f, to: t, preset: null })
  }

  return (
    <>
      <Segmented
        ariaLabel="Період"
        value={draft ? null : filters.preset}
        onChange={(p) => {
          setDraft(null)
          setFilters({ preset: p, ...presetRange(p) })
        }}
        className="w-full [&>button]:flex-1 [&>button]:justify-center"
        options={[
          { value: 'today', label: 'Сьогодні' },
          { value: 'week', label: 'Тиждень' },
          { value: 'month', label: 'Місяць' },
          { value: 'year', label: 'Рік' },
        ]}
      />
      <div className="grid grid-cols-2 gap-3">
        <DateInput ariaLabel="Від" value={from} invalid={invalid} onChange={(v) => apply(v, to)} />
        <DateInput ariaLabel="До" value={to} invalid={invalid} onChange={(v) => apply(from, v)} />
      </div>
    </>
  )
}

// ---------------------------------------------------------------- Учасники

function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (!q || i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[2px] bg-warning-soft px-px text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

const GROUP_TITLE: Record<ParticipantHit['role'], string> = { client: 'Клієнти', manager: 'Менеджери', exec: 'Виконавці' }

function PeopleSection({ filters, setFilters }: { filters: JournalFilters; setFilters: (p: Partial<JournalFilters>) => void }) {
  const [scope, setScope] = useState<'all' | 'client' | 'manager' | 'exec'>('all')
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q), 200)
    return () => window.clearTimeout(t)
  }, [q])
  const search = useParticipantSearch(debounced, scope)
  const has = (h: ParticipantHit) => filters.participants.some((p) => p.id === h.id && p.role === h.role)
  const toggle = (h: ParticipantHit) =>
    setFilters({
      participants: has(h) ? filters.participants.filter((p) => !(p.id === h.id && p.role === h.role)) : [...filters.participants, { id: h.id, role: h.role, name: h.name }],
    })
  const groups = (['client', 'manager', 'exec'] as const).map((r) => ({ role: r, hits: (search.data ?? []).filter((h) => h.role === r) })).filter((g) => g.hits.length)

  return (
    <>
      {filters.participants.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {filters.participants.map((p) => (
            <span key={`${p.role}:${p.id}`} className="inline-flex h-[26px] items-center gap-1 rounded-sm bg-secondary pr-1 pl-2 text-xs font-medium text-secondary-foreground">
              <span className="text-muted-foreground">{participantRole(p.role)} ·</span>&nbsp;{p.name}
              <button
                type="button"
                aria-label="Прибрати"
                onClick={() => setFilters({ participants: filters.participants.filter((x) => x !== p) })}
                className="grid size-[18px] cursor-pointer place-items-center rounded-[3px] border-none bg-transparent p-0 text-muted-foreground hover:bg-accent"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Segmented
        ariaLabel="Шукати серед"
        value={scope}
        onChange={setScope}
        className="w-full [&>button]:flex-1 [&>button]:justify-center"
        options={[
          { value: 'all', label: 'Усі' },
          { value: 'client', label: 'Клієнти' },
          { value: 'manager', label: 'Менеджери' },
          { value: 'exec', label: 'Виконавці' },
        ]}
      />
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Пошук учасника: клієнт, контакт, менеджер, виконавець"
          placeholder="Клієнт, контакт, менеджер, виконавець"
          className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      </div>
      {debounced.trim().length >= 2 && (
        <div className="flex max-h-60 flex-col gap-0.5 overflow-auto" aria-multiselectable="true">
          {groups.length === 0 && !search.isFetching && <span className="text-[13px] text-muted-foreground">Нікого не знайдено</span>}
          {groups.map((g) => (
            <div key={g.role} className="flex flex-col">
              <span className="px-0 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{GROUP_TITLE[g.role]}</span>
              {g.hits.map((h) => (
                <label key={h.id} className="flex min-h-7 cursor-pointer items-center gap-2.5 py-1">
                  <Checkbox checked={has(h)} onCheckedChange={() => toggle(h)} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">
                      <Highlight text={h.name} q={debounced} />
                    </span>
                    <span className="truncate text-xs leading-4 text-muted-foreground">
                      <Highlight text={h.sub} q={debounced} />
                    </span>
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
      <label className="flex min-h-7 cursor-pointer items-center gap-2.5 text-muted-foreground">
        <Checkbox checked={filters.noExecutor} onCheckedChange={(v) => setFilters({ noExecutor: Boolean(v) })} />
        Без виконавця
      </label>
    </>
  )
}

// ---------------------------------------------------------------- Налаштування → Колонки

function ColumnsSection({ settings }: { settings: TableSettings }) {
  const save = useSaveTableSettings()
  const cols = [...settings.columns].sort((a, b) => a.order - b.order)
  const [dragId, setDragId] = useState<OrderColumnId | null>(null)
  const [overId, setOverId] = useState<OrderColumnId | null>(null)
  const [grabbed, setGrabbed] = useState<OrderColumnId | null>(null)
  const [announce, setAnnounce] = useState('')
  const original = useRef<typeof cols | null>(null)

  const commit = (list: typeof cols) => save.mutate({ columns: list.map((c, order) => ({ ...c, order })) })
  const move = (id: OrderColumnId, to: number) => {
    const list = cols.filter((c) => c.id !== id)
    list.splice(Math.max(0, Math.min(list.length, to)), 0, cols.find((c) => c.id === id)!)
    commit(list)
    setAnnounce(`«${COLUMN_META[id].label}» — позиція ${to + 1} з ${cols.length}`)
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <span className="anno">Колонки</span>
        <button
          type="button"
          className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary hover:underline"
          onClick={async () => {
            const d = await api.delete<TableSettings>('/users/me/table-settings/orders')
            save.mutate(d)
          }}
        >
          Скинути порядок
        </button>
      </div>
      <div className="flex flex-col">
        {cols.map((c, idx) => {
          const meta = COLUMN_META[c.id]
          return (
            <div key={c.id}>
              {overId === c.id && dragId && dragId !== c.id && <div className="my-px ml-7 h-0.5 rounded-[1px] bg-primary" />}
              <div
                draggable
                onDragStart={() => setDragId(c.id)}
                onDragOver={(e) => {
                  e.preventDefault()
                  setOverId(c.id)
                }}
                onDrop={() => {
                  if (dragId && dragId !== c.id) move(dragId, cols.findIndex((x) => x.id === c.id))
                  setDragId(null)
                  setOverId(null)
                }}
                onDragEnd={() => {
                  setDragId(null)
                  setOverId(null)
                }}
                className={cn('flex min-h-8 items-center gap-1 pr-1', dragId === c.id && 'rounded-md bg-background opacity-80 shadow-md', grabbed === c.id && 'rounded-md ring-2 ring-primary')}
              >
                <button
                  type="button"
                  aria-label={`Перемістити «${meta.label}»`}
                  aria-roledescription="перетягуваний елемент"
                  aria-pressed={grabbed === c.id}
                  onKeyDown={(e) => {
                    if (e.key === ' ') {
                      e.preventDefault()
                      if (grabbed) {
                        setGrabbed(null)
                        setAnnounce(`«${meta.label}» покладено на позицію ${idx + 1}`)
                      } else {
                        original.current = cols
                        setGrabbed(c.id)
                        setAnnounce(`«${meta.label}» взято. ↑ / ↓ — перемістити, Пробіл — покласти, Esc — скасувати`)
                      }
                    } else if (grabbed === c.id && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                      e.preventDefault()
                      move(c.id, idx + (e.key === 'ArrowUp' ? -1 : 1))
                      requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.focus())
                    } else if (e.key === 'Escape' && grabbed) {
                      e.preventDefault()
                      e.stopPropagation()
                      if (original.current) commit(original.current)
                      setGrabbed(null)
                      setAnnounce('Переміщення скасовано')
                    }
                  }}
                  className="grid h-7 w-6 flex-none cursor-grab place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <GripVertical className="size-4" />
                </button>
                <label className="flex min-h-7 flex-1 cursor-pointer items-center gap-2.5">
                  <Checkbox
                    checked={c.visible}
                    disabled={meta.locked}
                    onCheckedChange={(v) => commit(cols.map((x) => (x.id === c.id ? { ...x, visible: Boolean(v) } : x)))}
                  />
                  {meta.label}
                  {meta.locked && (
                    <span className="ml-auto text-muted-foreground" title="Обовʼязкова колонка">
                      <Lock className="size-3.5" />
                    </span>
                  )}
                </label>
              </div>
            </div>
          )
        })}
      </div>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
      <span className="text-[13px] leading-[18px] text-muted-foreground">
        Перетягніть за ⋮⋮, щоб змінити порядок. З клавіатури: Пробіл — взяти, ↑ / ↓ — перемістити, Пробіл — покласти.
      </span>
    </div>
  )
}
