import { CircleAlert, LayoutGrid, Package, Search, SearchX } from 'lucide-react'
import { useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { usePhone } from '@/lib/usePhone'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useRole } from '@/features/auth/authStore'
import { useCalcProducts } from '@/features/calculator/api'
import { CategoryButton, ProductTile, RecentChip } from '@/features/calculator/pickParts'
import { loadRecent } from '@/features/calculator/recent'
import { useCategories } from '@/features/constructor/api'
import { TEMPLATE_ICON } from '@/features/constructor/labels'
import { CAPABILITIES } from '@/lib/permissions'

import { CartRail } from './CartRail'

/** «Вироби»: the calculators switched on in the constructor, for a quick calculation without an order (Products-List). */
export function ProductsPage() {
  const navigate = useNavigate()
  const caps = CAPABILITIES[useRole()]
  const phone = usePhone()
  const [params, setParams] = useSearchParams()
  const products = useCalcProducts()
  const categories = useCategories()
  const recent = useMemo(() => loadRecent(), [])
  const search = params.get('q') ?? ''
  const category = params.get('category')

  const all = products.data ?? []
  const s = search.trim().toLowerCase()
  const groups = (categories.data ?? []).map((c) => ({ ...c, items: all.filter((p) => p.categoryId === c.id && (!s || c.name.toLowerCase().includes(s) || p.name.toLowerCase().includes(s))) }))
  const shown = groups.filter((g) => g.items.length && (s || !category || g.id === category))
  const known = recent.flatMap((id) => all.find((p) => p.id === id) ?? [])
  const open = (id: string) => navigate(`/catalog/products/${id}`)
  const show = (next: { q?: string; category?: string }) => setParams(Object.fromEntries(Object.entries(next).filter(([, v]) => v)) as Record<string, string>, { replace: true })
  const ready = Boolean(products.data && categories.data)

  if (products.isError || categories.isError)
    return (
      <StateBlock className="flex-1 rounded-lg border bg-card" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити вироби">
        <Button variant="outline" onClick={() => void Promise.all([products.refetch(), categories.refetch()])}>
          Спробувати ще раз
        </Button>
      </StateBlock>
    )
  if (ready && !all.length)
    return (
      <>
        <StateBlock className="flex-1 rounded-lg border bg-card" icon={<Package />} title="Немає увімкнених калькуляторів" text="Тут зʼявляються вироби зі станом «Увімкнено» в конструкторі.">
          {caps.canUseConstructor && <Button onClick={() => navigate('/catalog/constructor')}>Відкрити конструктор</Button>}
        </StateBlock>
        <CartRail />
      </>
    )

  return (
    <>
      <div className="flex min-h-10 flex-none flex-wrap items-center gap-2">
        <div className="relative flex w-[360px] items-center phone:w-full">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <Input
            autoFocus={!phone}
            value={search}
            onChange={(e) => show({ q: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && s && shown[0] && open(shown[0].items[0].id)}
            placeholder="Пошук виробу"
            aria-label="Пошук виробу"
            className="bg-card pl-8"
          />
        </div>
        {known.length > 0 && <span className="ml-2 text-xs text-muted-foreground">Недавні:</span>}
        {known.map((p) => (
          <RecentChip key={p.id} name={p.name} onClick={() => open(p.id)} />
        ))}
      </div>
      <section className="grid min-h-0 flex-1 grid-cols-[264px_minmax(0,1fr)] phone:grid-cols-1 phone:flex-none overflow-hidden rounded-lg border bg-card" aria-busy={!ready || undefined}>
        <nav aria-label="Категорії" className="flex flex-col gap-0.5 overflow-auto border-r p-3 phone:flex-row phone:border-r-0 phone:border-b phone:p-2 phone:*:w-auto phone:*:flex-none">
          {!ready ? (
            <Skeleton className="h-64" />
          ) : (
            <>
              <CategoryButton icon={LayoutGrid} name="Усі вироби" count={all.length} active={!s && !category} onClick={() => show({})} />
              {groups.map((c) => (
                <CategoryButton key={c.id} icon={TEMPLATE_ICON[c.templateKey]} name={c.name} count={all.filter((p) => p.categoryId === c.id).length} active={!s && category === c.id} onClick={() => show({ category: c.id })} />
              ))}
            </>
          )}
        </nav>
        <div className="flex min-h-0 flex-col gap-5 overflow-auto p-4">
          {!ready ? (
            <Skeleton className="h-64" />
          ) : shown.length ? (
            shown.map((g) => (
              <section key={g.id} aria-label={g.name} className="flex flex-col gap-2.5">
                <h2 className="m-0 text-sm leading-5 font-semibold">{g.name}</h2>
                <div className="grid grid-cols-4 phone:grid-cols-2 gap-2.5">
                  {g.items.map((p) => (
                    <ProductTile key={p.id} product={p} showPrice={caps.canSeePrices} onClick={() => open(p.id)} />
                  ))}
                </div>
              </section>
            ))
          ) : (
            <StateBlock className="flex-1" icon={<SearchX />} title="Нічого не знайдено">
              <Button variant="outline" onClick={() => show({})}>
                Показати всі вироби
              </Button>
            </StateBlock>
          )}
        </div>
      </section>
      <CartRail />
    </>
  )
}
