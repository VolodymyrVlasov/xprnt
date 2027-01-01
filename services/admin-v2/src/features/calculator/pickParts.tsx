import type { LucideIcon } from 'lucide-react'

import { ProductGlyph } from '@/features/constructor/editor/ProductGlyph'
import type { ProductRow } from '@/features/constructor/types'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

// Parts of the choice of a product: step ① of the order calculator and the page «Вироби».

export function CategoryButton({ icon: Icon, name, count, active, onClick }: { icon: LucideIcon; name: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={!count}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'flex h-[38px] flex-none cursor-pointer items-center gap-2.5 rounded-md border-none bg-transparent px-2.5 text-left text-foreground disabled:cursor-default disabled:opacity-50',
        active ? 'bg-primary/10 font-semibold text-primary' : 'enabled:hover:bg-accent',
      )}
    >
      <Icon className="size-4 flex-none" />
      <span className="flex-1 truncate">{name}</span>
      <span className="num text-xs text-muted-foreground">{count}</span>
    </button>
  )
}

export function RecentChip({ name, active, onClick }: { name: string; active?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn('inline-flex h-8 flex-none cursor-pointer items-center whitespace-nowrap rounded-md border border-dashed border-input bg-background px-2.5 text-[13px] font-medium hover:bg-accent', active && 'border-solid border-primary text-primary')}>
      {name}
    </button>
  )
}

export function ProductTile({ product: p, active, showPrice, onClick }: { product: ProductRow; active?: boolean; showPrice: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('flex min-h-[108px] cursor-pointer flex-col items-start gap-2 rounded-md border bg-background p-3.5 text-left hover:border-primary', active && 'border-primary')}>
      <span className="grid size-7 place-items-center overflow-hidden rounded-md bg-primary/12 text-primary">{p.imageUrl ? <img src={p.imageUrl} alt="" className="size-full object-cover" /> : <ProductGlyph icon={p.icon} template={p.templateKey} className="size-4" />}</span>
      <span className="font-medium">{p.name}</span>
      {showPrice && p.fromPrice != null && <span className="num text-xs text-muted-foreground">від {formatMoney(p.fromPrice).replace(/\s₴$/u, '')} ₴/шт</span>}
    </button>
  )
}
