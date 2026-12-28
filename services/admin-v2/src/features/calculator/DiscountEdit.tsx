import { Pencil } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useDiscountLimits } from '@/features/settings/api'
import { maxDiscount } from '@/features/settings/model'
import { formatMoney } from '@/lib/format'

/** manual discount of an order position: a sum and a reason */
export function DiscountEdit({ price, value, reason, onApply }: { /** of the whole line, ₴ */ price: number; value: number; reason: string; onApply: (v: number, reason: string) => void }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(value ? String(value) : '')
  const [why, setWhy] = useState(reason)
  const n = Number(amount.replace(',', '.')) || 0
  const { managerItemPct: pct } = useDiscountLimits()
  const over = n > maxDiscount(price, pct)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger aria-label="Ручна знижка" className="grid size-[22px] cursor-pointer place-items-center rounded-sm border-none bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground">
        <Pencil className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-2.5">
        <span className="font-medium">Ручна знижка позиції</span>
        <Field label="Сума знижки" error={over ? `До ${pct} % (${formatMoney(maxDiscount(price, pct))})` : undefined}>
          <InputWithUnit unit="₴" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Сума знижки" aria-invalid={over || undefined} />
        </Field>
        <Field label="Причина">
          <Input value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Причина знижки" />
        </Field>
        <div className="flex justify-end gap-2">
          {value > 0 && (
            <Button size="sm" variant="ghost" onClick={() => (onApply(0, ''), setOpen(false))}>
              Прибрати
            </Button>
          )}
          <Button size="sm" disabled={n <= 0 || over || why.trim().length < 3} onClick={() => (onApply(n, why.trim()), setOpen(false))}>
            Застосувати
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
