import { Copy, CopyPlus, Pencil, Plus, ShoppingCart, Trash2, X } from 'lucide-react'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { RailStack, type RailTab } from '@/components/shared/RightRail'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useCurrentUser } from '@/features/auth/authStore'
import { startOrderWith } from '@/features/order-new/draft'
import { formatInt, formatMoney } from '@/lib/format'
import { CAPABILITIES } from '@/lib/permissions'

import { cartTotal, useCart, useCartItems } from './cart'
import { copyForClient } from './copy'

/** «Кошик»: the tab at the right edge and its panel (Products-Cart) */
export function CartRail({ tabs = [] }: { tabs?: RailTab[] }) {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const items = useCartItems(user.id)
  const { open, setOpen, duplicate, remove } = useCart()
  // «Додано в кошик» would cover the total and the buttons of the panel
  useEffect(() => {
    if (open) toast.dismiss()
  }, [open])
  const go = (path: string) => {
    setOpen(false)
    navigate(path)
  }
  return (
    <>
      <RailStack tabs={[{ label: 'Кошик', icon: ShoppingCart, badge: items.length || undefined, onClick: () => setOpen(true) }, ...tabs]} />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" showCloseButton={false} className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
          <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
            <div className="flex min-w-0 flex-1 flex-col">
              <SheetDescription className="text-xs leading-[14px]">Вироби</SheetDescription>
              <SheetTitle className="text-[15px] leading-5">Кошик</SheetTitle>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Закрити кошик" onClick={() => setOpen(false)}>
              <X />
            </Button>
          </div>
          {!items.length ? (
            <StateBlock className="flex-1" icon={<ShoppingCart />} title="Кошик порожній" text="Порахуйте виріб і натисніть «Додати в кошик»." />
          ) : (
            <>
              <ul className="m-0 min-h-0 flex-1 list-none overflow-auto p-0">
                {items.map((i) => (
                  <li key={i.id} className="flex flex-col gap-1 border-b px-5 py-3">
                    <div className="flex items-start gap-3">
                      <span className="min-w-0 flex-1 font-medium">{i.name}</span>
                      <span className="num flex-none font-semibold">{formatMoney(i.price - i.discount)}</span>
                    </div>
                    {i.params && <span className="text-xs leading-4 text-muted-foreground">{i.params}</span>}
                    <div className="flex items-center gap-0.5">
                      <span className="num flex-1 text-[13px]">
                        {formatInt(i.qty)} {i.unit}
                      </span>
                      <Button variant="ghost" size="icon-sm" aria-label={`Змінити розрахунок: ${i.name}`} title="Змінити" onClick={() => go(`/catalog/products/${i.productId}?line=${i.id}`)}>
                        <Pencil />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Дублювати: ${i.name}`} title="Дублювати" onClick={() => duplicate(user.id, i.id)}>
                        <CopyPlus />
                      </Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Видалити: ${i.name}`} title="Видалити" onClick={() => remove(user.id, [i.id])}>
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex flex-none flex-col gap-3 border-t px-5 py-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground">Разом</span>
                  <span className="num text-[22px] leading-[30px] font-semibold">{formatMoney(cartTotal(items))}</span>
                </div>
                <div className="flex items-center gap-2">
                  {CAPABILITIES[user.role.role].canCreateOrder && (
                    <Button
                      onClick={() => {
                        startOrderWith(items)
                        go('/orders/new')
                      }}
                    >
                      <Plus />
                      Створити замовлення
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => void copyForClient(items)}>
                    <Copy />
                    Скопіювати
                  </Button>
                  <Button variant="ghost" className="-mr-2 ml-auto px-2" onClick={() => remove(user.id, items.map((i) => i.id))}>
                    Очистити
                  </Button>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  )
}
