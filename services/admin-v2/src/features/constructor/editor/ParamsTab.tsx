import { Pencil, Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DefaultMark } from '@/components/ui/field'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { PARAM_ICON } from '../labels'
import { paramLabel } from '../model/params'
import type { SourceIndex } from '../model/sources'
import type { Param, ParamType, Product } from '../types'
import { DragHandle } from './panels/chrome'
import { ADDABLE_ORDER, paramSummary } from './summary'

/**
 * «Параметри» (Cnst-Params*): one row per parameter with what is selected; ⋮⋮ = field order in the
 * calculator; a click or the pencil opens the right panel; the bin removes; «+ Додати параметр» offers the missing ones.
 */
export function ParamsTab({
  product,
  ix,
  onChange,
  onOpen,
  blank,
  highlight,
  errorTypes,
}: {
  product: Product
  ix: SourceIndex
  onChange: (params: Param[]) => void
  onOpen: (type: ParamType) => void
  blank: (type: ParamType) => Param | null
  highlight: ParamType | null
  errorTypes: ParamType[]
}) {
  const sortable = useSortableList<ParamType>({
    ids: product.params.map((p) => p.type),
    label: (t) => paramLabel(t, product.templateKey),
    onMove: (t, to) => onChange(moveItem(product.params, (p) => p.type === t, to)),
  })
  const missing = ADDABLE_ORDER.filter((t) => !product.params.some((p) => p.type === t) && blank(t))
  return (
    <section className="shrink-0 overflow-hidden rounded-lg border bg-card">
      {product.params.map((p) => {
        const s = paramSummary(p, product, ix)
        const Icon = PARAM_ICON[p.type]
        return (
          <div
            key={p.type}
            {...sortable.itemProps(p.type)}
            data-param={p.type}
            onClick={() => onOpen(p.type)}
            className={cn(
              'group flex min-h-[58px] cursor-pointer items-center gap-3 border-b py-2.5 pr-4 pl-2 text-[13px] hover:bg-accent/50 phone:flex-wrap phone:gap-x-2 phone:pr-2',
              highlight === p.type && 'bg-primary/6 shadow-[inset_3px_0_0_var(--primary)]',
              errorTypes.includes(p.type) && 'bg-destructive/6 shadow-[inset_3px_0_0_var(--destructive)]',
              sortable.isDragging(p.type) && 'opacity-50',
              sortable.isOver(p.type) && 'shadow-[inset_0_2px_0_var(--primary)]',
              sortable.isGrabbed(p.type) && 'ring-2 ring-primary ring-inset',
            )}
          >
            <span onClick={(e) => e.stopPropagation()}>
              <DragHandle {...sortable.handleProps(p.type)} />
            </span>
            <span className="grid size-7 flex-none place-items-center rounded-md bg-muted text-muted-foreground">
              <Icon className="size-4" />
            </span>
            <div className="flex w-[190px] flex-none flex-col phone:w-0 phone:flex-1">
              <span className="text-sm font-medium">{s.title}</span>
              <span className="text-xs leading-4 text-muted-foreground">{s.subtitle}</span>
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 phone:order-last phone:basis-full phone:pl-8 phone:empty:hidden">
              {s.chips.map((c, i) =>
                c.text ? (
                  <span key={i} className="text-xs text-muted-foreground">
                    {c.label}
                  </span>
                ) : (
                  <span key={i} className={cn('inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs whitespace-nowrap', c.dflt ? 'border bg-background' : 'bg-muted')}>
                    {c.label}
                    {c.dflt && <DefaultMark />}
                  </span>
                ),
              )}
            </div>
            <div className="flex flex-none items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
              <Button variant="ghost" size="icon-sm" aria-label={`Редагувати «${s.title}»`} title="Редагувати" onClick={() => onOpen(p.type)}>
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Прибрати «${s.title}»`} title="Прибрати з виробу" onClick={() => onChange(product.params.filter((x) => x.type !== p.type))}>
                <Trash2 />
              </Button>
            </div>
          </div>
        )
      })}
      <div className="flex items-center py-2 pr-4 pl-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild disabled={!missing.length}>
            <Button variant="ghost" className="text-primary hover:text-primary">
              <Plus />
              Додати параметр
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            {missing.map((t) => {
              const Icon = PARAM_ICON[t]
              return (
                <DropdownMenuItem
                  key={t}
                  onSelect={() => {
                    onChange([...product.params, blank(t)!])
                    onOpen(t)
                  }}
                >
                  <Icon />
                  {paramLabel(t, product.templateKey)}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <span className="sr-only" aria-live="polite">
        {sortable.announce}
      </span>
    </section>
  )
}
