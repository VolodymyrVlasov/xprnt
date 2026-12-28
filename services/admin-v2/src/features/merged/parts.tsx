import { format } from 'date-fns'
import { FileText, Receipt } from 'lucide-react'

import { HistorySheet } from '@/components/shared/HistorySheet'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { openPrint } from '@/features/print-forms/api'
import { FORM_LABEL } from '@/features/print-forms/model'
import { formatMoney } from '@/lib/format'
import { ORDER_STATUS_CLASS } from '@/lib/status'
import { cn } from '@/lib/utils'

import { useMergedHistory } from './api'
import { MERGED_STATE_LABEL } from './model'
import type { MergedState } from './types'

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

/** «Друковані форми» of the document: one invoice and one waybill for all its orders */
export function PrintForms({ number, hasInvoice }: { number: string; hasInvoice: boolean }) {
  return (
    <>
      <DropdownMenuItem disabled={!hasInvoice} onSelect={() => openPrint({ type: 'merged', form: 'invoice', ref: number })}>
        <Receipt />
        {FORM_LABEL.invoice}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => openPrint({ type: 'merged', form: 'waybill', ref: number })}>
        <FileText />
        {FORM_LABEL.waybill}
      </DropdownMenuItem>
    </>
  )
}

/** «Хронологія змін» (Merged-History) */
export function MergedHistory({ doc, onClose }: { doc: { number: string; payerName: string } | null; onClose: () => void }) {
  const q = useMergedHistory(doc?.number ?? null)
  return <HistorySheet open={doc !== null} context={doc && `${doc.number} · ${doc.payerName}`} events={q.data} failed={q.isError} onClose={onClose} />
}
