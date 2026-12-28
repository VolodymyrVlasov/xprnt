import { ArrowLeft, ArrowRight, ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { formatInt, plural } from '@/lib/format'
import { useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'
import type { OrderStatus, OrderTab, OrderTabKey } from '@/types'

import { useOrderTabs, useSaveOrderTabs, useStatusesCount, useTabCounts } from './api'
import { type JournalFilters, STATUS_GROUPS } from './filters'

const MAX_CUSTOM = 6
const ALL_STATUSES = STATUS_GROUPS.flatMap((g) => g.statuses)

/**
 * Journal tabs (Orders-Tab-Pending, Orders-Tab-Add): «Очікують» · «Усі» · user tabs · «+».
 * Right click on a user tab — rename / change states / move / delete; drag to reorder;
 * ←/→ inside the tablist, Ctrl/⌘ + 1…9 from the page.
 */
export function OrderTabs({ value, onChange, filters }: { value: OrderTabKey; onChange: (t: OrderTabKey) => void; filters: JournalFilters }) {
  const tabsQ = useOrderTabs()
  const save = useSaveOrderTabs()
  const custom = tabsQ.data ?? []
  const keys: OrderTabKey[] = ['pending', 'all', ...custom.map((t) => t.id)]
  const counts = useTabCounts(keys, filters)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ id: string; mode: 'rename' | 'states' } | null>(null)
  const [deleting, setDeleting] = useState<OrderTab | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const persist = (next: OrderTab[]) =>
    save.mutateAsync(next.map((t, i) => ({ ...t, order: i }))).catch((e: Error) => {
      toast.error('Не вдалося зберегти вкладки', { description: e.message })
    })
  const sortable = useSortableList<string>({
    ids: custom.map((t) => t.id),
    label: (id) => custom.find((t) => t.id === id)?.name ?? '',
    onMove: (id, to) => {
      const rest = custom.filter((t) => t.id !== id)
      rest.splice(to, 0, custom.find((t) => t.id === id)!)
      void persist(rest)
    },
  })

  const move = (id: string, dir: -1 | 1) => {
    const i = custom.findIndex((t) => t.id === id)
    const j = i + dir
    if (j < 0 || j >= custom.length) return
    const next = [...custom]
    ;[next[i], next[j]] = [next[j], next[i]]
    void persist(next)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const i = keys.indexOf(value)
    const next = keys[(i + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length]
    onChange(next)
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus())
  }

  const tabButton = (key: OrderTabKey, label: string, opts: { count?: number; showCount: boolean; tab?: OrderTab }) => {
    const on = value === key
    const pending = key === 'pending'
    const live = pending && (opts.count ?? 0) > 0
    return (
      <button
        type="button"
        role="tab"
        data-tab={key}
        aria-selected={on}
        tabIndex={on ? 0 : -1}
        onClick={() => onChange(key)}
        {...(opts.tab ? sortable.itemProps(opts.tab.id) : {})}
        className={cn(
          'relative inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none px-2.5 text-[13px] font-medium whitespace-nowrap text-muted-foreground',
          on ? 'bg-background text-foreground shadow-xs' : 'bg-transparent hover:text-foreground',
          opts.tab && sortable.isOver(opts.tab.id) && 'shadow-[inset_2px_0_0_var(--primary)]',
        )}
      >
        {pending && (live ? <span className="dot-live" /> : null)}
        {label}
        {opts.showCount && (
          <span
            className={cn(
              'num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-medium',
              live ? 'bg-primary text-primary-foreground' : 'bg-foreground/8 text-muted-foreground',
            )}
          >
            {opts.count === undefined ? '…' : formatInt(opts.count)}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className="flex min-w-0 max-w-full items-center">
      <div ref={listRef} role="tablist" aria-label="Вкладки журналу" onKeyDown={onKeyDown} className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
        {tabButton('pending', 'Очікують', { count: counts.pending, showCount: true })}
        {tabButton('all', 'Усі', { count: counts.all, showCount: true })}
        {custom.map((t) => {
          const btn = tabButton(t.id, t.name, { count: counts[t.id], showCount: t.show_count, tab: t })
          const isEditing = editing?.id === t.id
          return (
            <Popover key={t.id} open={isEditing} onOpenChange={(v) => !v && setEditing(null)}>
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <PopoverAnchor asChild>{btn}</PopoverAnchor>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-60">
                  <ContextMenuItem onSelect={() => setEditing({ id: t.id, mode: 'rename' })}>
                    <Pencil />
                    Перейменувати
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => setEditing({ id: t.id, mode: 'states' })}>
                    <ListChecks />
                    Змінити стани
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem disabled={custom[0]?.id === t.id} onSelect={() => move(t.id, -1)}>
                    <ArrowLeft />
                    Перемістити ліворуч
                  </ContextMenuItem>
                  <ContextMenuItem disabled={custom.at(-1)?.id === t.id} onSelect={() => move(t.id, 1)}>
                    <ArrowRight />
                    Перемістити праворуч
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem variant="destructive" onSelect={() => setDeleting(t)}>
                    <Trash2 />
                    Видалити
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
              {isEditing && (
                <PopoverContent align="start" className="w-[360px] p-4">
                  <TabEditor
                    title={editing.mode === 'rename' ? 'Перейменувати вкладку' : 'Стани вкладки'}
                    initial={t}
                    filters={filters}
                    submitLabel="Зберегти"
                    onCancel={() => setEditing(null)}
                    onSubmit={(v) => {
                      void persist(custom.map((x) => (x.id === t.id ? { ...x, ...v } : x)))
                      setEditing(null)
                    }}
                  />
                </PopoverContent>
              )}
            </Popover>
          )
        })}
        <Popover open={adding} onOpenChange={setAdding}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Нова вкладка"
              title={custom.length >= MAX_CUSTOM ? `Не більше ${MAX_CUSTOM} вкладок` : 'Нова вкладка'}
              disabled={custom.length >= MAX_CUSTOM}
              className={cn(
                'grid size-[30px] cursor-pointer place-items-center rounded-md border-none bg-transparent text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-40',
                adding && 'bg-background text-primary shadow-xs',
              )}
            >
              <Plus className="size-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[360px] p-4">
            <TabEditor
              title="Нова вкладка"
              filters={filters}
              submitLabel="Створити"
              onCancel={() => setAdding(false)}
              onSubmit={(v) => {
                const id = `tab-${Date.now().toString(36)}`
                void persist([...custom, { id, order: custom.length, ...v }])
                setAdding(false)
                onChange(id)
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>

      <Dialog open={deleting !== null} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Видалити вкладку «{deleting?.name}»?</DialogTitle>
            <DialogDescription>Замовлення залишаться в журналі — зникне лише вкладка.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Скасувати
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const t = deleting!
                void persist(custom.filter((x) => x.id !== t.id))
                if (value === t.id) onChange('all')
                setDeleting(null)
              }}
            >
              Видалити
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** «Нова вкладка» popover body: name (≤ 24), states in 5 groups, «Лічильник на вкладці». */
function TabEditor({
  title,
  initial,
  filters,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  title: string
  initial?: OrderTab
  filters: JournalFilters
  submitLabel: string
  onCancel: () => void
  onSubmit: (v: { name: string; statuses: OrderStatus[]; show_count: boolean }) => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [statuses, setStatuses] = useState<OrderStatus[]>(initial?.statuses ?? [])
  const [showCount, setShowCount] = useState(initial?.show_count ?? true)
  const preview = useStatusesCount(statuses, filters, statuses.length > 0)
  const valid = name.trim().length > 0 && statuses.length > 0
  const toggle = (s: OrderStatus, on: boolean) => setStatuses((prev) => (on ? ALL_STATUSES.filter((x) => x === s || prev.includes(x)) : prev.filter((x) => x !== s)))

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onSubmit({ name: name.trim(), statuses, show_count: showCount })
      }}
    >
      <div className="flex items-center justify-between">
        <span className="text-base leading-6 font-semibold">{title}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Закрити" onClick={onCancel}>
          <X />
        </Button>
      </div>
      <Field label="Назва" plain>
        <Input autoFocus value={name} maxLength={24} onChange={(e) => setName(e.target.value)} aria-label="Назва вкладки" />
      </Field>
      <div className="flex items-center justify-between">
        <span className="text-xs leading-4 font-medium text-field-label">Стани замовлень</span>
        <span className="flex gap-3 text-[13px]">
          <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-primary hover:underline" onClick={() => setStatuses([...ALL_STATUSES])}>
            Усі
          </button>
          <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-primary hover:underline" onClick={() => setStatuses([])}>
            Жодного
          </button>
        </span>
      </div>
      <div className="grid max-h-[300px] grid-cols-2 gap-x-3 gap-y-2.5 overflow-auto rounded-md border p-3">
        {STATUS_GROUPS.map((g) => (
          <div key={g.title} className="flex flex-col gap-1.5">
            <span className="anno">{g.title}</span>
            {g.statuses.map((s) => (
              <label key={s} className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={statuses.includes(s)} onCheckedChange={(v) => toggle(s, v === true)} />
                <StatusBadge status={s} />
              </label>
            ))}
          </div>
        ))}
      </div>
      <label className="flex items-center justify-between gap-3 text-[13px]">
        Лічильник на вкладці
        <Switch checked={showCount} onCheckedChange={setShowCount} />
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={!valid}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Скасувати
        </Button>
        <span className="num ml-auto text-right text-xs leading-4 text-muted-foreground">
          {statuses.length ? `${statuses.length} ${plural(statuses.length, ['стан', 'стани', 'станів'])}` : 'Стани не вибрано'}
          {statuses.length > 0 && preview.data && (
            <>
              {' · '}
              {formatInt(preview.data.count)} {plural(preview.data.count, ['замовлення', 'замовлення', 'замовлень'])}
            </>
          )}
        </span>
      </div>
    </form>
  )
}
