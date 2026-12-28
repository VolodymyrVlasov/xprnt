import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

import type { ReqKey } from './types'

export interface ReqCell {
  key: ReqKey
  label: string
  /** short value; null → red «не вказано» */
  value: React.ReactNode | null
  /** width ratio (Клієнт 2 : 1 : 1 : 1 : 1) */
  flex: number
  /** red value/label even when filled (overdue deadline) */
  danger?: boolean
  disabled?: boolean
}

/**
 * Requisites row + mega-menu (logic/09): a click (Enter / ↓) on a field opens, under the row, a panel
 * across the whole card, on top of the items. Only the clicked field's content; the field is highlighted.
 * Closes on Esc, a click outside the card, a second click on the field. Shared with the order document.
 */
export function MegaMenu({
  cells,
  open,
  onOpenChange,
  right,
  children,
}: {
  cells: ReqCell[]
  open: ReqKey | null
  onOpenChange: (k: ReqKey | null) => void
  right?: React.ReactNode
  /** content of the open panel */
  children?: React.ReactNode
}) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      // portals of selects / popovers / dialogs opened from the panel are not "outside"
      if (ref.current?.contains(t) || t.closest('[data-radix-popper-content-wrapper], [role="dialog"], [role="listbox"], [data-sonner-toaster]')) return
      onOpenChange(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"][data-state="open"]')) {
        e.stopPropagation()
        onOpenChange(null)
      }
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, onOpenChange])

  return (
    <section
      ref={ref}
      aria-label="Реквізити замовлення"
      className={cn('relative z-20 flex-none rounded-lg border bg-card', open && 'rounded-b-none shadow-md phone:z-50')}
    >
      <div className="flex items-center gap-3 px-4 py-2 phone:flex-col phone:items-stretch phone:gap-0 phone:px-0 phone:py-0">
        <div className="flex min-w-0 flex-1 phone:grid phone:grid-cols-2">
          {cells.map((c, i) => {
            const isOpen = open === c.key
            return (
              <button
                key={c.key}
                type="button"
                data-req={c.key}
                disabled={c.disabled}
                aria-haspopup="true"
                aria-expanded={isOpen}
                onClick={() => onOpenChange(isOpen ? null : c.key)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    onOpenChange(c.key)
                  }
                }}
                style={{ flex: `${c.flex} 1 0` }}
                className={cn(
                  'flex min-w-0 cursor-pointer flex-col items-start rounded-none border-0 border-l bg-transparent px-4 py-1 text-left hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent',
                  i === 0 && 'border-l-0 pl-1',
                  'phone:border-b phone:px-3 phone:py-2 phone:even:border-l-0',
                  i === 0 && 'phone:col-span-2',
                  isOpen && 'rounded-md border border-ring bg-background px-3 shadow-[0_0_0_3px_color-mix(in_oklab,var(--ring)_25%,transparent)]',
                )}
              >
                <span className={cn('text-xs leading-4 whitespace-nowrap text-muted-foreground', (c.value === null || c.danger) && 'text-destructive')}>{c.label}</span>
                <span className={cn('max-w-full truncate text-[13px] leading-[18px]', c.danger && 'text-destructive')}>
                  {c.value ?? <span className="text-destructive">не вказано</span>}
                </span>
              </button>
            )
          })}
        </div>
        {right && (
          <>
            <span className="w-px self-stretch bg-border phone:hidden" />
            <div className="phone:flex phone:min-h-11 phone:items-center phone:px-3 phone:*:w-full phone:[&_button]:ml-auto">{right}</div>
          </>
        )}
      </div>
      {open && (
        <div
          aria-label="Реквізити — деталі"
          className="absolute top-full -right-px -left-px z-20 max-h-[calc(100dvh-250px)] overflow-auto rounded-b-[10px] border bg-card px-5 pt-4 pb-5 shadow-lg phone:fixed phone:inset-0 phone:z-50 phone:max-h-none phone:rounded-none phone:border-0 phone:px-3 phone:pt-0 phone:pb-[calc(20px+env(safe-area-inset-bottom))]"
        >
          {/* on a phone the panel takes the whole screen */}
          <div className="sticky top-0 z-10 -mx-3 mb-3 hidden h-14 items-center justify-between border-b bg-card pr-2 pl-3 phone:flex">
            <span className="text-[17px] font-semibold">{cells.find((c) => c.key === open)?.label}</span>
            <button type="button" aria-label="Закрити" onClick={() => onOpenChange(null)} className="grid size-10 cursor-pointer place-items-center rounded-md border-none bg-transparent">
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </section>
  )
}

/** Panel header row: icon tile + title (+ extra) on the left, actions on the right (mega-top). */
export function MegaTop({ left, right }: { left: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-3.5 flex items-center justify-between gap-4 border-b pb-3.5 phone:flex-wrap phone:gap-2 phone:[&:not(:has(>:nth-child(2))):not(:has(>:first-child>:nth-child(3)))]:hidden">
      {/* on a phone the icon and the title are in the bar of the panel */}
      <div className="flex min-w-0 items-center gap-2.5 phone:max-w-full phone:overflow-x-auto phone:[&>:nth-child(-n+2)]:hidden">{left}</div>
      {right && <div className="flex items-center gap-1">{right}</div>}
    </div>
  )
}

/** Three columns separated by vertical rules (mega-grid3). */
export function MegaGrid3({ children, cols = 'grid-cols-3' }: { children: React.ReactNode; cols?: string }) {
  return <div className={cn('grid gap-0 [&>*]:min-w-0 [&>*]:border-l [&>*]:px-5 [&>*:first-child]:border-l-0 [&>*:first-child]:pl-0 phone:gap-4 phone:[&>*]:border-l-0 phone:[&>*]:px-0', cols)}>{children}</div>
}
