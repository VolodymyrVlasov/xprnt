import { ArrowLeft, GripVertical, Plus, Search, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { DefaultMark, Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import type { SourceIndex } from '../../model/sources'
import type { Range } from '../../types'
import { parseNum, showNum } from './num'

/**
 * Right panel of a parameter (Cnst-P-*): «Параметр · {виріб}» + title, sections in caps,
 * «Скасувати» / «Застосувати». Esc, ✕ and the overlay discard the changes.
 */
export function PanelShell({
  open,
  product,
  title,
  onCancel,
  onBack,
  onApply,
  applyDisabled,
  kicker = 'Параметр',
  width = 560,
  children,
}: {
  open: boolean
  product: string
  title: string
  onCancel: () => void
  /** a panel of the second level returns to the first one, the changes stay */
  onBack?: () => void
  onApply: () => void
  applyDisabled?: boolean
  /** the grey line above the title: «{kicker} · {виріб}» */
  kicker?: string
  width?: number
  children: React.ReactNode
}) {
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onCancel()}>
      <SheetContent side="right" showCloseButton={false} className="gap-0 p-0 sm:max-w-none" style={{ '--field-bg': 'var(--background)', width } as React.CSSProperties}>
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          {onBack && (
            <Button variant="ghost" size="icon-sm" className="-ml-2" aria-label="Назад до положень" onClick={onBack}>
              <ArrowLeft />
            </Button>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-xs leading-4 text-muted-foreground">{kicker} · {product || 'новий виріб'}</span>
            <SheetTitle className="truncate text-[15px] leading-5">{title}</SheetTitle>
          </div>
          <SheetDescription className="sr-only">{kicker} · {title}</SheetDescription>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onCancel}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        <div className="flex flex-none items-center justify-end gap-2 border-t px-6 py-4">
          <Button variant="ghost" onClick={onCancel}>
            Скасувати
          </Button>
          <Button onClick={onApply} disabled={applyDisabled}>
            Застосувати
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** «ПОЛЯ», «У КАЛЬКУЛЯТОРІ»… — caps title of a section, optional action on the right */
export function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('border-b last:border-b-0', className)}>
      <div className="flex min-h-11 items-center justify-between border-b px-5 py-2.5">
        <h3 className="m-0 text-xs font-medium tracking-wider text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** a plain section body with padding */
export function Pad({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-3 px-5 py-4', className)}>{children}</div>
}

export function SwitchRow({ label, checked, onChange, disabled }: { label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn('flex min-h-9 items-center gap-3 text-sm', disabled ? 'opacity-60' : 'cursor-pointer')}>
      <span className="min-w-0 flex-1">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={typeof label === 'string' ? label : undefined} />
    </label>
  )
}

/** numeric input keeping what is typed («0,5») while the value is a number */
export function NumInput({ value, onChange, unit, label, min, className, invalid, disabled }: { value: number; onChange: (v: number) => void; unit?: string; label: string; min?: number; className?: string; invalid?: boolean; disabled?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  const shown = text !== null && parseNum(text) === value ? text : showNum(value)
  const props = {
    value: shown,
    'aria-label': label,
    'aria-invalid': invalid || undefined,
    disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setText(e.target.value)
      const v = parseNum(e.target.value)
      if (v !== null && (min === undefined || v >= min)) onChange(v)
    },
    onBlur: () => setText(null),
  }
  return (
    <Field label={label} className={className}>
      {unit ? <InputWithUnit unit={unit} {...props} /> : <Input inputMode="decimal" className="num" {...props} />}
    </Field>
  )
}

/** Мін · Макс · Крок */
export function RangeFields({ value, onChange, unit, minLabel = 'Мін', invalid }: { value: Range; onChange: (v: Range) => void; unit?: string; minLabel?: string; invalid?: boolean }) {
  const bad = invalid || value.min > value.max || value.step <= 0
  return (
    <div className="grid grid-cols-3 gap-3">
      <NumInput label={minLabel} unit={unit} value={value.min} onChange={(min) => onChange({ ...value, min })} invalid={bad} />
      <NumInput label="Макс" unit={unit} value={value.max} onChange={(max) => onChange({ ...value, max })} invalid={bad} />
      <NumInput label="Крок" unit={unit} value={value.step} onChange={(step) => onChange({ ...value, step })} invalid={value.step <= 0} />
    </div>
  )
}

export function VarTag({ name }: { name: string }) {
  return <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{name}</code>
}

/** «9 з 9» */
export function CountOf({ on, total }: { on: number; total: number }) {
  return <span className="num rounded-sm bg-muted px-1.5 text-[11px] leading-[18px] text-muted-foreground">{`${on} з ${total}`}</span>
}

export function DragHandle(props: React.ComponentProps<'button'>) {
  return (
    <button type="button" {...props} className="grid h-7 w-5 flex-none cursor-grab place-items-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:bg-accent">
      <GripVertical className="size-4" />
    </button>
  )
}

/** the name of a variant with ✓ next to it; a click makes it the default */
export function DefaultName({ name, on, enabled, onClick, className }: { name: string; on: boolean; enabled: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!enabled}
      aria-pressed={on}
      title={enabled ? 'Клік — за замовчуванням' : undefined}
      className={cn('flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 py-2 text-left disabled:cursor-default', enabled ? 'font-medium' : 'text-muted-foreground', className)}
    >
      <span className="truncate">{name}</span>
      {on && <DefaultMark />}
    </button>
  )
}

/** «+ Позиція»: single items of the nomenclature, by group, with search */
export function ItemPicker({ ix, taken, accept, onPick }: { ix: SourceIndex; taken: number[]; accept?: (groupId: string) => boolean; onPick: (itemId: number) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const groups = ix.src.groups
    .filter((g) => accept?.(g.id) ?? true)
    .map((g) => ({ id: g.id, name: g.name, items: (ix.byGroup.get(g.id) ?? []).filter((i) => !taken.includes(i.id) && `${g.name} ${i.name}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.items.length > 0)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm">
          <Plus />
          Позиція
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="relative border-b p-2">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук у номенклатурі" aria-label="Пошук позиції" className="h-8 pl-8" autoFocus />
        </div>
        <div className="max-h-80 overflow-y-auto py-1">
          {groups.length === 0 && <p className="m-0 px-3 py-2 text-sm text-muted-foreground">Нічого не знайдено</p>}
          {groups.map((g) => (
            <div key={g.id}>
              <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">{g.name}</div>
              {g.items.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => {
                    onPick(i.id)
                    setOpen(false)
                    setQ('')
                  }}
                  className="flex w-full cursor-pointer border-none bg-transparent px-3 py-1.5 text-left text-sm hover:bg-accent"
                >
                  {i.name}
                </button>
              ))}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/**
 * «+ Група»: the nomenclature tree with search; a group joins with all its items enabled.
 * `accept` filters the groups that make sense for the parameter.
 */
export function GroupPicker({ ix, taken, accept, onPick }: { ix: SourceIndex; taken: string[]; accept?: (groupId: string) => boolean; onPick: (groupId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const groups = ix.src.groups.filter((g) => !taken.includes(g.id) && (accept?.(g.id) ?? true) && `${g.path} ${g.name}`.toLowerCase().includes(q.trim().toLowerCase()))
  const paths = [...new Set(groups.map((g) => g.path))]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm">
          <Plus />
          Група
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="relative border-b p-2">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук у номенклатурі" aria-label="Пошук групи" className="h-8 pl-8" autoFocus />
        </div>
        <div className="max-h-80 overflow-y-auto py-1">
          {paths.length === 0 && <p className="m-0 px-3 py-2 text-sm text-muted-foreground">Нічого не знайдено</p>}
          {paths.map((path) => (
            <div key={path}>
              <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground">{path}</div>
              {groups
                .filter((g) => g.path === path)
                .map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      onPick(g.id)
                      setOpen(false)
                      setQ('')
                    }}
                    className="flex w-full cursor-pointer items-center justify-between border-none bg-transparent px-3 py-1.5 text-left text-sm hover:bg-accent"
                  >
                    {g.name}
                    <span className="num text-xs text-muted-foreground">{ix.byGroup.get(g.id)?.length ?? 0}</span>
                  </button>
                ))}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
