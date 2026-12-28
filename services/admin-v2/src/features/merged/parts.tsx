import { format } from 'date-fns'
import { FileText, Receipt, Scale, Tag, Truck } from 'lucide-react'

import { Avatar } from '@/components/order/requisites/parts'
import { HistoryPanel } from '@/components/shared/HistoryPanel'
import { ContextMenuItem, ContextMenuLabel, ContextMenuSeparator } from '@/components/ui/context-menu'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { openPrint } from '@/features/print-forms/api'
import { FORM_LABEL } from '@/features/print-forms/model'
import { formatInt, formatMoney } from '@/lib/format'
import { ORDER_STATUS_CLASS } from '@/lib/status'
import { cn } from '@/lib/utils'

import { useMergedHistory } from './api'
import { MERGED_STATE_LABEL } from './model'
import type { MergedRow, MergedState } from './types'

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

const PRIMS = {
  dropdown: { Item: DropdownMenuItem, Label: DropdownMenuLabel, Separator: DropdownMenuSeparator },
  context: { Item: ContextMenuItem, Label: ContextMenuLabel, Separator: ContextMenuSeparator },
}

/** «Друковані форми»: one invoice and one waybill for all; the orders are delivered apart, so each has its own 1-ТН and labels */
export function PrintForms({ kind, doc }: { kind: keyof typeof PRIMS; doc: Pick<MergedRow, 'number' | 'payerId' | 'payerName' | 'invoice' | 'orderNumbers'> }) {
  const P = PRIMS[kind]
  const refs = doc.orderNumbers
  const n = refs.length
  const label = 'text-xs font-medium text-muted-foreground'
  const count = <span className="num ml-auto text-xs text-muted-foreground">{formatInt(n)}</span>
  return (
    <>
      <P.Label className={label}>Для {doc.number}</P.Label>
      <P.Item disabled={!doc.invoice} onSelect={() => openPrint({ type: 'merged', form: 'invoice', ref: doc.number })}>
        <Receipt />
        <span className="flex flex-col">
          {FORM_LABEL.invoice}
          {!doc.invoice && <span className="text-xs text-muted-foreground">рахунок ще не виставлено</span>}
        </span>
      </P.Item>
      <P.Item disabled={!n} onSelect={() => openPrint({ type: 'merged', form: 'waybill', ref: doc.number })}>
        <FileText />
        {FORM_LABEL.waybill}
      </P.Item>
      <P.Item onSelect={() => openPrint({ type: 'client', clientId: doc.payerId, name: doc.payerName })}>
        <Scale />
        {FORM_LABEL.reconciliation}
      </P.Item>
      <P.Separator />
      <P.Label className={label}>Для кожного замовлення</P.Label>
      <P.Item disabled={!n} onSelect={() => openPrint({ type: 'orders', form: 'ttn', refs })}>
        <Truck />
        {FORM_LABEL.ttn}
        {count}
      </P.Item>
      <P.Item disabled={!n} onSelect={() => openPrint({ type: 'orders', form: 'label', refs })}>
        <Tag />
        {FORM_LABEL.label}
        {count}
      </P.Item>
    </>
  )
}

/** «Хронологія змін» (Merged-History): days, time · author · event */
export function MergedHistory({ doc, onClose }: { doc: { number: string; payerName: string } | null; onClose: () => void }) {
  const q = useMergedHistory(doc?.number ?? null)
  return (
    <HistoryPanel open={doc !== null} onClose={onClose} name={doc ? `${doc.number} · ${doc.payerName}` : undefined} events={q.data} failed={q.isError}>
      {(e) => (
        <div className="flex items-start gap-3 border-b py-3 last:border-b-0">
          <span className="num w-11 flex-none pt-1.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
          <Avatar name={e.author} />
          <div className="flex min-w-0 flex-1 flex-col text-[13px]" title={e.author}>
            <span className="num pt-1.5">{e.text}</span>
            {e.sub && <span className="num text-xs text-muted-foreground">{e.sub}</span>}
          </div>
        </div>
      )}
    </HistoryPanel>
  )
}
