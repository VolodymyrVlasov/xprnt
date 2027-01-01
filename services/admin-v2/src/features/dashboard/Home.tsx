import { CircleAlert, Package, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRole } from '@/features/auth/authStore'
import { useCalcProducts } from '@/features/calculator/api'
import { ProductTile, RecentChip } from '@/features/calculator/pickParts'
import { useCategories } from '@/features/constructor/api'
import { MIN_CHARS, type SearchFrom } from '@/features/search/types'
import { CAPABILITIES, canAccessPath } from '@/lib/permissions'
import { usePhone } from '@/lib/usePhone'

import { useReadyOrders } from './api'
import { AttentionWidget } from './widgets/AttentionWidget'
import { widgetAllowed } from './widgetRegistry'
import { WidgetCard } from './widgets/WidgetCard'

/** the top of the dashboard: search in the middle, «Створити замовлення», then «Вироби» and «Потребують уваги» */
export function Home() {
  const role = useRole()
  const products = canAccessPath(role, '/catalog/products')
  const attention = widgetAllowed('attention', role)
  return (
    <>
      <section aria-label="Пошук" className="flex flex-col items-center gap-3 py-6 phone:py-1">
        <HomeSearch />
        {CAPABILITIES[role].canCreateOrder && (
          <Button size="main" asChild>
            <Link to="/orders/new" className="text-primary-foreground no-underline">
              <Plus />
              Створити замовлення
            </Link>
          </Button>
        )}
        {widgetAllowed('orders', role) && <ReadyLine />}
      </section>
      {(products || attention) && (
        <div className="grid grid-cols-2 gap-4 *:h-[440px] phone:grid-cols-1 phone:gap-3 phone:*:h-auto">
          {products && <ProductsColumn wide={!attention} />}
          {attention && <AttentionWidget w={products ? 1 : 2} edit={{ editing: false }} />}
        </div>
      )}
    </>
  )
}

function HomeSearch() {
  const navigate = useNavigate()
  const phone = usePhone()
  const [q, setQ] = useState('')
  return (
    <form
      role="search"
      className="flex h-12 w-full max-w-[640px] items-center gap-3 rounded-full border border-input-soft bg-card pr-1.5 pl-4 shadow-sm focus-within:border-ring"
      onSubmit={(e) => {
        e.preventDefault()
        const text = q.trim()
        if (text.length < MIN_CHARS) return void toast.info(`Введіть щонайменше ${MIN_CHARS} символи`, { id: 'home-search' })
        navigate(`/search?q=${encodeURIComponent(text)}`, { state: { title: 'Дашборд' } satisfies SearchFrom })
      }}
    >
      <Search className="size-5 flex-none text-muted-foreground" />
      <input
        autoFocus={!phone}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Пошук на дашборді"
        placeholder={phone ? 'Пошук' : 'Номер замовлення, клієнт, телефон, ТТН, виріб'}
        className="min-w-0 flex-1 border-none bg-transparent text-base outline-none placeholder:text-muted-foreground"
      />
      <Button type="submit" variant="ghost" className="rounded-full">
        Знайти
      </Button>
    </form>
  )
}

/** «Готові до видачі»: what the former widget «Замовлення» showed, in one line */
function ReadyLine() {
  const q = useReadyOrders()
  if (!q.data?.total) return null
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] leading-[18px] text-muted-foreground">
      <span>
        Готові до видачі: <span className="num">{q.data.total}</span>
      </span>
      {q.data.items.slice(0, 3).map((o) => (
        <Link key={o.order_id} to={`/orders/${o.order_number}`} title={o.customer_name} className="mono no-underline hover:underline phone:inline-flex phone:min-h-11 phone:items-center">
          {o.order_number}
        </Link>
      ))}
    </div>
  )
}

function ProductsColumn({ wide }: { wide: boolean }) {
  const navigate = useNavigate()
  const showPrice = CAPABILITIES[useRole()].canSeePrices
  const products = useCalcProducts()
  const categories = useCategories()
  const [category, setCategory] = useState<string | null>(null)
  const all = products.data ?? []
  const used = (categories.data ?? []).filter((c) => all.some((p) => p.categoryId === c.id))
  const shown = category ? all.filter((p) => p.categoryId === category) : all
  return (
    <WidgetCard w={wide ? 2 : 1} edit={{ editing: false }} icon={Package} title="Вироби" titleId="w-products" action="Усі вироби" onAction={() => navigate('/catalog/products')} bodyClassName="min-h-0">
      {products.isError ? (
        <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити вироби">
          <Button variant="outline" size="sm" onClick={() => void products.refetch()}>
            Повторити
          </Button>
        </StateBlock>
      ) : !products.data ? (
        <Skeleton className="h-64" />
      ) : !all.length ? (
        <StateBlock icon={<Package />} title="Немає увімкнених калькуляторів" />
      ) : (
        <>
          {used.length > 1 && (
            <div className="flex flex-none gap-2 overflow-x-auto">
              <RecentChip name="Усі" active={!category} onClick={() => setCategory(null)} />
              {used.map((c) => (
                <RecentChip key={c.id} name={c.name} active={category === c.id} onClick={() => setCategory(c.id)} />
              ))}
            </div>
          )}
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-2.5 overflow-auto phone:max-h-[360px] phone:grid-cols-2">
            {shown.map((p) => (
              <ProductTile key={p.id} product={p} showPrice={showPrice} onClick={() => navigate(`/catalog/products/${p.id}`)} />
            ))}
          </div>
        </>
      )}
    </WidgetCard>
  )
}
