import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'

import { usePhone } from '@/lib/usePhone'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCategories } from '@/features/constructor/api'
import { TEMPLATE_ICON } from '@/features/constructor/labels'

import { useCalcProducts } from './api'
import { CategoryButton, ProductTile, RecentChip } from './pickParts'
import { loadRecent } from './recent'

/** ① «Виріб» (Calc-Pick): categories, search, recent products, tiles */
export function StepPick({ onPick, current, showPrices }: { onPick: (id: string) => void; current: string | null; showPrices: boolean }) {
  const phone = usePhone()
  const products = useCalcProducts()
  const categories = useCategories()
  const [cat, setCat] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const recent = useMemo(() => loadRecent(), [])
  if (products.isError || categories.isError) return <p className="m-0 text-destructive">Не вдалося завантажити вироби</p>
  if (!products.data || !categories.data)
    return (
      <div className="grid grid-cols-[240px_minmax(0,1fr)] phone:grid-cols-1 gap-5">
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
    <div className="grid grid-cols-[240px_minmax(0,1fr)] phone:grid-cols-1 gap-5 phone:gap-3">
      <div className="flex flex-col gap-0.5 border-r pr-3 phone:-mx-3 phone:flex-row phone:overflow-x-auto phone:border-r-0 phone:px-3 phone:*:w-auto phone:*:flex-none">
        {categories.data.map((c) => {
          const n = count(c.id)
          return (
            <CategoryButton
              key={c.id}
              icon={TEMPLATE_ICON[c.templateKey]}
              name={c.name}
              count={n}
              active={!s && active === c.id}
              onClick={() => {
                setCat(c.id)
                setSearch('')
              }}
            />
          )
        })}
      </div>
      <div className="flex flex-col gap-3">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <Input autoFocus={!phone} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Пошук виробу" aria-label="Пошук виробу" className="pl-8" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Недавні:</span>
          {recentItems.map((p) => (
            <RecentChip key={p.id} name={p.name} onClick={() => onPick(p.id)} />
          ))}
        </div>
        <div className="grid grid-cols-4 phone:grid-cols-2 gap-2.5">
          {items.map((p) => (
            <ProductTile key={p.id} product={p} active={current === p.id} showPrice={showPrices} onClick={() => onPick(p.id)} />
          ))}
          {!items.length && <span className="col-span-4 text-[13px] text-muted-foreground">Нічого не знайдено</span>}
        </div>
      </div>
    </div>
  )
}
