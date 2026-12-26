import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCategories } from '@/features/constructor/api'
import { productIcon, TEMPLATE_ICON } from '@/features/constructor/labels'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useCalcProducts } from './api'

const RECENT_KEY = 'xprnt-calc-recent'
const loadRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}
export const rememberRecent = (id: string) => localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...loadRecent().filter((x) => x !== id)].slice(0, 4)))

/** ① «Виріб» (Calc-Pick): categories, search, recent products, tiles */
export function StepPick({ onPick, current, showPrices }: { onPick: (id: string) => void; current: string | null; showPrices: boolean }) {
  const products = useCalcProducts()
  const categories = useCategories()
  const [cat, setCat] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const recent = useMemo(() => loadRecent(), [])
  if (products.isError || categories.isError) return <p className="m-0 text-destructive">Не вдалося завантажити вироби</p>
  if (!products.data || !categories.data)
    return (
      <div className="grid grid-cols-[240px_minmax(0,1fr)] gap-5">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    )
  const all = products.data
  if (!all.length) return <p className="m-0 text-muted-foreground">Немає виробів з увімкненим калькулятором. Увімкніть калькулятор у «Конструкторі виробів».</p>
  const count = (id: string) => all.filter((p) => p.categoryId === id).length
  const active = cat ?? categories.data.find((c) => count(c.id) > 0)?.id ?? null
  const s = search.trim().toLowerCase()
  const items = all.filter((p) => (s ? p.name.toLowerCase().includes(s) : p.categoryId === active))
  // «Недавні»: recently picked, or the first products until there is a history (Calc-Pick)
  const known = recent.flatMap((id) => all.find((p) => p.id === id) ?? [])
  const recentItems = known.length ? known : all.slice(0, 4)

  return (
    <div className="grid grid-cols-[240px_minmax(0,1fr)] gap-5">
      <div className="flex flex-col gap-0.5">
        {categories.data.map((c) => {
          const Icon = TEMPLATE_ICON[c.templateKey]
          const n = count(c.id)
          return (
            <button
              key={c.id}
              type="button"
              disabled={!n}
              onClick={() => {
                setCat(c.id)
                setSearch('')
              }}
              className={cn(
                'flex h-[38px] cursor-pointer items-center gap-2.5 rounded-md border-none bg-transparent px-2.5 text-left text-foreground disabled:cursor-default disabled:opacity-50',
                !s && active === c.id && 'bg-primary/10 font-semibold text-primary',
              )}
            >
              <Icon className="size-4 flex-none" />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="num text-xs text-muted-foreground">{n}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-col gap-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Пошук виробу" aria-label="Пошук виробу" className="pl-8" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Недавні:</span>
          {recentItems.map((p) => (
            <button key={p.id} type="button" onClick={() => onPick(p.id)} className="inline-flex h-8 cursor-pointer items-center rounded-md border border-dashed border-input bg-background px-2.5 text-[13px] font-medium">
              {p.name}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {items.map((p) => {
            const Icon = productIcon(p.icon, p.templateKey)
            return (
              <button key={p.id} type="button" onClick={() => onPick(p.id)} className={cn('flex min-h-[108px] cursor-pointer flex-col items-start gap-2 rounded-md border bg-background p-3.5 text-left hover:border-primary', current === p.id && 'border-primary')}>
                <span className="grid size-7 place-items-center overflow-hidden rounded-md bg-primary/12 text-primary">{p.imageUrl ? <img src={p.imageUrl} alt="" className="size-full object-cover" /> : <Icon className="size-4" />}</span>
                <span className="font-medium">{p.name}</span>
                {showPrices && p.fromPrice != null && <span className="num text-xs text-muted-foreground">від {formatMoney(p.fromPrice).replace(/\s₴$/u, '')} ₴/шт</span>}
              </button>
            )
          })}
          {!items.length && <span className="col-span-4 text-[13px] text-muted-foreground">Нічого не знайдено</span>}
        </div>
      </div>
    </div>
  )
}
