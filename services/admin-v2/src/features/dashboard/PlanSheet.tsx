import { addMonths, format, startOfMonth } from 'date-fns'
import { X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useBranchScope } from '@/features/branches/scope'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatInt, formatMoney } from '@/lib/format'
import type { RevenuePlan } from '@/types'

import { useRevenuePlan, useSavePlan } from './api'
import { DISTRIBUTION, monthName } from './plan'
import { WidgetError } from './widgets/WidgetCard'

/** «План доходу» (specs/05): the sum of a month, how it is spread over the days, the history. No board. */
export function PlanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [month, setMonth] = useState(() => format(now(), 'yyyy-MM'))
  const { multi, branchId, nameOf } = useBranchScope()
  const q = useRevenuePlan(month, open)
  // the last year and two months ahead
  const months = Array.from({ length: 14 }, (_, i) => format(addMonths(startOfMonth(now()), 2 - i), 'yyyy-MM'))
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[380px] gap-0 p-0 sm:max-w-[380px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <SheetDescription className="truncate text-xs leading-[14px]">{multi ? (branchId ? nameOf(branchId) : 'Усі філії') : 'Аналітика'}</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">План доходу</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
          <Field label="Місяць">
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger className="w-full" aria-label="Місяць">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {months.map((m) => (
                  <SelectItem key={m} value={m}>
                    {monthName(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {q.isError ? <WidgetError error={q.error} onRetry={() => q.refetch()} /> : q.data?.month === month ? <Form key={`${month}:${branchId}:${q.dataUpdatedAt}`} plan={q.data} onDone={onClose} /> : <Skeleton className="h-[180px]" />}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Form({ plan, onDone }: { plan: RevenuePlan; onDone: () => void }) {
  const [digits, setDigits] = useState(plan.amount ? String(Math.round(plan.amount)) : '')
  const [distribution, setDistribution] = useState(plan.distribution)
  const save = useSavePlan()
  const amount = Number(digits) || null
  const same = amount === (plan.amount && Math.round(plan.amount)) && (distribution === plan.distribution || !amount)
  const onSave = async () => {
    try {
      // not the callbacks of mutate: the new plan replaces this form before they are called
      await save.mutateAsync({ month: plan.month, amount, distribution })
      toast.success(amount ? 'План доходу збережено' : 'План доходу прибрано')
      onDone()
    } catch (e) {
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }
  return (
    <>
      <Field label="План на місяць" htmlFor="plan-amount">
        <InputWithUnit id="plan-amount" unit="₴" inputMode="numeric" value={digits && formatInt(Number(digits))} onChange={(e) => setDigits(e.target.value.replace(/\D/g, '').slice(0, 9))} />
      </Field>
      <Field label="Розподіл" plain>
        <Segmented ariaLabel="Розподіл" value={distribution} onChange={setDistribution} options={[{ value: 'even', label: 'Рівномірно' }, { value: 'workdays', label: 'За робочими днями' }]} />
      </Field>
      <div className="flex gap-2">
        <Button disabled={same || save.isPending} onClick={() => void onSave()}>
          Зберегти
        </Button>
        <Button variant="outline" onClick={onDone}>
          Скасувати
        </Button>
      </div>
      {plan.history.length > 0 && (
        <section className="-mx-5 flex flex-col border-t px-5 pt-4">
          <h3 className="m-0 pb-1 text-xs font-semibold text-muted-foreground">Історія змін</h3>
          {plan.history.map((h) => (
            <div key={h.id} className="flex items-baseline justify-between gap-3 border-b py-2.5 text-[13px] last:border-b-0">
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{h.author}</span>
                <span className="num text-xs text-muted-foreground">{format(new Date(h.at), 'dd.MM.yyyy HH:mm')}</span>
              </span>
              <span className="flex flex-none flex-col text-right">
                <b className="num font-semibold">{h.amount === null ? 'прибрано' : formatMoney(h.amount, 0)}</b>
                {h.amount !== null && <span className="text-xs text-muted-foreground">{DISTRIBUTION[h.distribution]}</span>}
              </span>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
