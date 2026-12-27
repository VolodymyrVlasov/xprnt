import { format } from 'date-fns'
import { uk } from 'date-fns/locale'
import { CircleAlert, FileText, History, ListOrdered, Receipt, X } from 'lucide-react'

import { Avatar } from '@/components/order/requisites/parts'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { ORDER_STATUS_CLASS } from '@/lib/status'
import { cn } from '@/lib/utils'

import { useMergedHistory } from './api'
import { MERGED_STATE_LABEL } from './model'
import type { MergedEvent, MergedState } from './types'

const STATE_CLASS: Record<MergedState, string> = {
  open: ORDER_STATUS_CLASS.execution,
  invoiced: ORDER_STATUS_CLASS.pending,
  partial: ORDER_STATUS_CLASS.printed,
  paid: 'bg-success-soft text-success',
}

export function MergedBadge({ state }: { state: MergedState }) {
  return (
    <span className={cn('inline-flex h-[22px] flex-none items-center gap-1.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap', STATE_CLASS[state])}>
      <span className="size-1.5 flex-none rounded-full bg-current" />
      {MERGED_STATE_LABEL[state]}
    </span>
  )
}

/** how much is collected towards the sum of the invoice; yellow: time to issue it */
export function SumBar({ value, of, ready, className }: { value: number; of: number; ready: boolean; className?: string }) {
  const pct = Math.min(100, Math.floor((value / of) * 100))
  return (
    <span role="progressbar" aria-label="Набігло" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} title={`Набігло ${pct} %`} className={cn('block h-1.5 overflow-hidden rounded-full bg-muted', className)}>
      <span className={cn('block h-full rounded-full', ready ? 'bg-warning' : 'bg-primary')} style={{ width: `${pct}%` }} />
    </span>
  )
}

export function KeyValue({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="flex-none text-muted-foreground">{label}</span>
      <span className={cn('num min-w-0 truncate', strong && 'font-semibold')}>{children}</span>
    </div>
  )
}

/** «Набігло 32 650 з 40 000», or when the period ends */
export function Collected({ total, rule, ruleEndsAt, ready }: { total: number; rule: { kind: string; amount?: number }; ruleEndsAt: string | null; ready: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <KeyValue label="Набігло">
        <b className="font-semibold">{formatMoney(total)}</b>
        {rule.kind === 'sum' && <span className="text-muted-foreground"> з {formatMoney(rule.amount!, 0)}</span>}
      </KeyValue>
      {rule.kind === 'sum' && <SumBar value={total} of={rule.amount!} ready={ready} />}
      {ruleEndsAt && (
        <KeyValue label="Період до">
          <span className={cn(ready && 'text-warning')}>{format(new Date(ruleEndsAt), 'dd.MM.yyyy')}</span>
        </KeyValue>
      )}
    </div>
  )
}

const FORMS = [
  { icon: Receipt, title: 'Рахунок-фактура', invoice: true },
  { icon: FileText, title: 'Видаткова накладна', invoice: false },
  { icon: FileText, title: 'Акт виконаних робіт', invoice: false },
  { icon: ListOrdered, title: 'Реєстр замовлень', invoice: false },
]

/** «Друковані форми» of the document; the forms themselves are a separate section */
export function PrintForms({ hasInvoice }: { hasInvoice: boolean }) {
  return FORMS.map(({ icon: Icon, title, invoice }) => (
    <DropdownMenuItem key={title} disabled={invoice && !hasInvoice} onSelect={() => notImplemented(`Друк «${title}»`)}>
      <Icon />
      {title}
    </DropdownMenuItem>
  ))
}

/** «Хронологія змін» (Merged-History): days, time · author · event */
export function MergedHistory({ doc, onClose }: { doc: { number: string; payerName: string } | null; onClose: () => void }) {
  const q = useMergedHistory(doc?.number ?? null)
  const days = new Map<string, MergedEvent[]>()
  for (const e of q.data ?? []) {
    const k = format(new Date(e.at), 'yyyy-MM-dd')
    days.set(k, [...(days.get(k) ?? []), e])
  }
  return (
    <Sheet open={doc !== null} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" showCloseButton={false} className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <SheetDescription className="truncate text-xs leading-[14px]">{doc && `${doc.number} · ${doc.payerName}`}</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">Хронологія змін</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5">
          {q.isLoading && <Skeleton className="my-4 h-14 w-full" />}
          {q.isError && <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити хронологію" />}
          {q.data?.length === 0 && <StateBlock icon={<History />} title="Подій ще немає" />}
          {[...days].map(([day, events]) => (
            <section key={day}>
              <h3 className="sticky top-0 z-[1] -mx-5 m-0 bg-background px-5 pt-4 pb-2 text-xs font-semibold text-muted-foreground">{format(new Date(day), 'd MMMM yyyy', { locale: uk })}</h3>
              {events.map((e) => (
                <div key={e.id} className="flex items-start gap-3 border-b py-3 last:border-b-0">
                  <span className="num w-11 flex-none pt-1.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
                  <Avatar name={e.author} />
                  <div className="flex min-w-0 flex-1 flex-col text-[13px]" title={e.author}>
                    <span className="num pt-1.5">{e.text}</span>
                    {e.sub && <span className="num text-xs text-muted-foreground">{e.sub}</span>}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
