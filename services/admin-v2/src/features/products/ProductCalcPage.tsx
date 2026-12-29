import { ArrowLeft, Check, CircleAlert, Copy, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import type { OrderItem } from '@/components/order/types'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { useCalcProducts } from '@/features/calculator/api'
import { MultiRunDialog } from '@/features/calculator/MultiRunDialog'
import { makeItem, storedConfig } from '@/features/calculator/orderItem'
import { RecentChip } from '@/features/calculator/pickParts'
import { loadRecent, rememberRecent } from '@/features/calculator/recent'
import { isSampleProduct, useCalculation, useProduct, useSources } from '@/features/constructor/api'
import { defaultValues } from '@/features/constructor/model/inputs'
import type { CalcValues } from '@/features/constructor/types'
import { CalcView } from '@/features/constructor/view/CalcView'
import { ApiError } from '@/lib/api'
import { formatInt, formatMoney } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'
import { usePageTitle } from '@/lib/usePageTitle'

import { useCart, useCartItems } from './cart'
import { CartRail } from './CartRail'
import { copyForClient } from './copy'

/** «Вироби» → one calculator (Products-Calc): the calculator of the constructor without layouts and without an order. */
export function ProductCalcPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const user = useCurrentUser()
  const lineId = params.get('line')
  const line = useCartItems(user.id).find((i) => i.id === lineId && i.productId === id)
  const products = useCalcProducts()
  const product = useProduct(id)
  const found = Boolean(product.data)
  usePageTitle(product.data?.id === id ? `Вироби · ${product.data.name}` : null)

  // the chips keep their places while the page is open
  const [recent] = useState(loadRecent)
  useEffect(() => {
    if (found) rememberRecent(id)
  }, [found, id])
  const chips = [id, ...recent.filter((x) => x !== id)].slice(0, 5).flatMap((x) => products.data?.find((p) => p.id === x) ?? [])

  return (
    <>
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => navigate('/catalog/products')}>
          <ArrowLeft />
          Усі вироби
        </Button>
        {chips.length > 1 && <span className="ml-2 text-xs text-muted-foreground">Недавні:</span>}
        {chips.length > 1 && chips.map((p) => <RecentChip key={p.id} name={p.name} active={p.id === id} onClick={() => p.id !== id && navigate(`/catalog/products/${p.id}`)} />)}
      </div>
      {product.isError ? (
        <StateBlock className="flex-1 rounded-lg border bg-card" tone="error" icon={<CircleAlert />} title="Виріб не знайдено" text="Калькулятор вимкнено або виріб прибрано." />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto phone:flex-none phone:overflow-visible">
          <section aria-label="Калькулятор" className="overflow-hidden rounded-lg phone:overflow-visible border bg-card">
            <QuickCalc key={`${id}:${line?.id ?? ''}`} id={id} line={line} />
          </section>
        </div>
      )}
      <CartRail />
    </>
  )
}

function QuickCalc({ id, line }: { id: string; line: OrderItem | undefined }) {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const { put, setOpen } = useCart()
  const { data: product } = useProduct(id)
  const sources = useSources(isSampleProduct(id))
  const ix = sources.ix
  const [edited, setEdited] = useState<CalcValues | null>(() => storedConfig(line)?.values ?? null)
  const [runsOpen, setRunsOpen] = useState(false)
  const defaults = useMemo(() => (product && ix ? defaultValues(product, ix) : null), [product, ix])
  const values = edited ?? defaults
  const calc = useCalculation(id, values, 'admin')
  const failed = calc.isError ? (calc.error instanceof ApiError ? calc.error.detail : 'Не вдалося порахувати') : null

  if (sources.isError) return <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити номенклатуру" />
  if (!product || !ix || !values)
    return (
      <div className="grid grid-cols-[35fr_65fr] phone:grid-cols-1 gap-6 p-4">
        <Skeleton className="h-[320px]" />
        <Skeleton className="h-[320px]" />
      </div>
    )

  const ready = calc.data?.total != null && !calc.pending && !failed
  const item = () => makeItem({ product, ix, values, calc: calc.data!, id: line?.id })
  const add = () => {
    const x = item()
    put(user.id, x)
    if (line) {
      // back to the cart the line was opened from; the next click here adds a new calculation
      navigate(`/catalog/products/${id}`, { replace: true })
      return setOpen(true)
    }
    toast.success('Додано в кошик', {
      description: `${product.name} · ${formatInt(x.qty)} шт · ${formatMoney(x.price)}`,
      action: { label: 'Кошик', onClick: () => setOpen(true) },
    })
  }

  return (
    <>
      <CalcView
        product={product}
        ix={ix}
        values={values}
        onChange={setEdited}
        calc={calc.data}
        pending={calc.pending}
        error={failed}
        audience="admin"
        showPrices={CAPABILITIES[user.role.role].canSeePrices}
        onMultiRun={() => setRunsOpen(true)}
        before={
          <Button variant="outline" className="bg-background" disabled={!ready} onClick={() => void copyForClient([item()])}>
            <Copy />
            Скопіювати
          </Button>
        }
        actions={
          <Button disabled={!ready} onClick={add}>
            {line ? <Check /> : <Plus />}
            {line ? 'Зберегти зміни' : 'Додати в кошик'}
          </Button>
        }
      />
      <MultiRunDialog open={runsOpen} onOpenChange={setRunsOpen} product={product} ix={ix} values={values} onPick={setEdited} />
    </>
  )
}
