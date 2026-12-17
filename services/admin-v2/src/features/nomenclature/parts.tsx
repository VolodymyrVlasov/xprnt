import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, X } from 'lucide-react'

import { DefaultMark } from '@/components/ui/field'
import { cn } from '@/lib/utils'

/** Card of the section: grey header row (full width) + body (Nom-Material «Назва і облік», «Ціна», «Оздоблення»). */
export function NomCard({ title, actions, children, className, bodyClassName }: { title: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card', className)}>
      <header className="flex min-h-[34px] flex-none items-center gap-2 border-b bg-muted px-4 py-1.5">
        <h2 className="m-0 flex min-w-0 flex-1 items-center gap-2 truncate text-sm leading-5 font-semibold">{title}</h2>
        {actions}
      </header>
      <div className={cn('flex flex-col gap-2.5 px-4 pt-3 pb-4', bodyClassName)}>{children}</div>
    </section>
  )
}

/** Full-width divider inside a card body with 16 px padding. */
export function CardRule({ className }: { className?: string }) {
  return <div role="separator" className={cn('-mx-4 border-t', className)} />
}

/** Short machine name chip of the journal (`.eq-short`). */
export function EqShort({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex h-5 flex-none items-center rounded-[4px] border bg-background px-1.5 text-[11px] leading-none font-semibold whitespace-nowrap">{children}</span>
}

/** «+N» bubble. */
export function CountBubble({ n }: { n: number }) {
  return <span className="num inline-flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-foreground/10 px-[5px] text-[11px] font-semibold text-muted-foreground">+{n}</span>
}

/** Toggle chip (`.chip-t`): rounded, primary when on. */
export function ToggleChip({ on, onClick, children, isDefault, disabled }: { on: boolean; onClick?: () => void; children: React.ReactNode; isDefault?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs leading-none font-medium whitespace-nowrap disabled:cursor-default',
        on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground hover:bg-accent',
      )}
    >
      {children}
      {isDefault && <DefaultMark className="text-current opacity-85" />}
    </button>
  )
}

/** Read-only value chip (view mode): grey, default mode with a grey ✓. */
export function ValueChip({ children, isDefault }: { children: React.ReactNode; isDefault?: boolean }) {
  return (
    <span className="inline-flex h-[26px] max-w-full items-center gap-1 truncate rounded-[5px] bg-muted px-2 text-xs leading-none font-medium whitespace-nowrap">
      {children}
      {isDefault && <DefaultMark />}
    </span>
  )
}

/** Chip with a remove ✕ (coatings). */
export function RemovableChip({ children, onRemove, label }: { children: React.ReactNode; onRemove: () => void; label: string }) {
  return (
    <span className="inline-flex h-[26px] items-center gap-1 rounded-[5px] bg-muted pr-1 pl-2 text-xs leading-none font-medium whitespace-nowrap">
      {children}
      <button type="button" aria-label={label} onClick={onRemove} className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm border-none bg-transparent p-0 text-muted-foreground hover:text-foreground">
        <X className="size-3.5" />
      </button>
    </span>
  )
}

/** Label | value row of the view mode (label column 150 px). */
export function KV({ label, children, block }: { label: string; children: React.ReactNode; block?: boolean }) {
  return (
    <div className={cn('grid gap-3 py-0.5 text-sm leading-5', block ? 'grid-cols-1 gap-1' : 'grid-cols-[150px_minmax(0,1fr)]')}>
      <span className="pt-0.5 text-xs leading-4 text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  )
}

// ---------------------------------------------------------------- sortable rows (dnd-kit) — priority order

export interface SortableHandle {
  attributes: Record<string, unknown>
  listeners: Record<string, unknown> | undefined
}

function SortableRow({ id, children, className }: { id: string; children: (h: SortableHandle) => React.ReactNode; className?: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(className, isDragging && 'relative z-10 bg-background opacity-90 shadow-md')}
    >
      {children({ attributes: attributes as unknown as Record<string, unknown>, listeners: listeners as Record<string, unknown> | undefined })}
    </div>
  )
}

/** Vertical list reordered by dragging the ⋮⋮ handle (mouse or keyboard: Space, ↑/↓, Space). */
export function SortableRows({ ids, onReorder, children, rowClassName }: { ids: string[]; onReorder: (ids: string[]) => void; children: (id: string, h: SortableHandle) => React.ReactNode; rowClassName?: string }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    onReorder(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {ids.map((id) => (
          <SortableRow key={id} id={id} className={rowClassName}>
            {(h) => children(id, h)}
          </SortableRow>
        ))}
      </SortableContext>
    </DndContext>
  )
}

export function Grip({ h, label }: { h: SortableHandle; label: string }) {
  return (
    <button type="button" aria-label={label} className="inline-flex cursor-grab touch-none items-center border-none bg-transparent p-0 text-muted-foreground active:cursor-grabbing" {...h.attributes} {...h.listeners}>
      <GripVertical className="size-4" />
    </button>
  )
}
