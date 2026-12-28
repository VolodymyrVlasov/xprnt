import { ArrowDownToLine, ArrowUpFromLine, Lock, Plus } from 'lucide-react'
import { useState } from 'react'

import { JournalFooter } from '@/components/shared/JournalFooter'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { KeyValue } from '@/features/merged/parts'
import { useBranchScope } from '@/features/branches/scope'
import { useClosedShifts, useShifts } from '@/features/money/api'
import { useOne } from '@/features/money/form'
import { registerKey } from '@/features/money/model'
import { Chip, type Column, JournalTable } from '@/features/money/parts'
import { ReceiptDialog } from '@/features/money/ReceiptDialog'
import type { CompanyShift, ShiftView } from '@/features/money/types'
import { formatDate, formatInt, formatMoney } from '@/lib/format'

import { CashTabs } from './CashPage'
import { CashDialog, CloseShiftDialog } from './dialogs'

type Col = 'date' | 'company' | 'branch' | 'number' | 'count' | 'cash' | 'card' | 'returned' | 'closed'
const time = (iso: string) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
const COLS: Column<ShiftView, Col>[] = [
  { id: 'date', label: 'Дата', width: 112, cell: (s) => formatDate(s.closed!.at) },
  { id: 'company', label: 'Компанія', cell: (s) => <span className="block truncate">{s.companyName}</span> },
  { id: 'branch', label: 'Філія', width: 128, cell: (s) => <span className="block truncate">{s.branchName}</span> },
  { id: 'number', label: 'Зміна', width: 84, cell: (s) => `№${s.number}` },
  { id: 'count', label: 'Чеків', width: 76, right: true, cell: (s) => formatInt(s.count) },
  { id: 'cash', label: 'Готівка', width: 128, right: true, cell: (s) => formatMoney(s.cash) },
  { id: 'card', label: 'Картка', width: 128, right: true, cell: (s) => formatMoney(s.card) },
  { id: 'returned', label: 'Повернення', width: 128, right: true, cell: (s) => formatMoney(0 - s.returned) },
  {
    id: 'closed',
    label: 'Закрито',
    width: 190,
    cell: (s) => (
      <span className="block truncate">
        {time(s.closed!.at)} <span className="text-muted-foreground">{s.closed!.manual ? s.closed!.author : 'автоматично'}</span>
      </span>
    ),
  },
]

type Action = { kind: 'cashIn' | 'cashOut' | 'close'; company: CompanyShift }

/** «Каса» → «Зміни» (/cash/shifts, Cash-Shifts, Cash-Withdraw, Cash-Close) */
export function ShiftsPage() {
  const { showBranch } = useBranchScope()
  const open = useShifts()
  const closed = useClosedShifts()
  const rows = closed.data?.pages.flatMap((p) => p.items) ?? []
  const { row, select } = useOne(rows, 'shifts')
  const [issuing, setIssuing] = useState(false)
  const [action, setAction] = useState<Action | null>(null)
  const close = () => setAction(null)
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        <Button onClick={() => setIssuing(true)}>
          <Plus />
          Фіскалізувати чек
        </Button>
        <CashTabs value="shifts" />
      </div>
      <div className="grid flex-none grid-cols-2 gap-4">
        {open.data ? open.data.map((c) => <ShiftCard key={registerKey(c)} c={c} showBranch={showBranch} onAction={(kind) => setAction({ kind, company: c })} />) : [0, 1].map((i) => <Skeleton key={i} className="h-[316px] rounded-lg" />)}
      </div>
      <JournalTable cols={COLS.filter((c) => showBranch || c.id !== 'branch')} rows={rows} selected={row?.id ?? null} onSelect={select} onOpen={() => undefined} loading={!closed.data} more={{ can: closed.hasNextPage && !closed.isFetchingNextPage, run: closed.fetchNextPage }} empty={{ icon: <Lock />, title: 'Закритих змін ще немає' }}>
        <JournalFooter total={closed.data?.pages[0].total ?? 0} forms={['закрита зміна', 'закриті зміни', 'закритих змін']} loading={!closed.data} hasMore={Boolean(closed.hasNextPage)} fetchingMore={closed.isFetchingNextPage} onMore={() => void closed.fetchNextPage()} />
      </JournalTable>
      {issuing && <ReceiptDialog onClose={() => setIssuing(false)} />}
      {action?.kind === 'close' && action.company.shift && <CloseShiftDialog shift={action.company.shift} onClose={close} />}
      {(action?.kind === 'cashIn' || action?.kind === 'cashOut') && <CashDialog shift={action.company} kind={action.kind} onClose={close} />}
    </>
  )
}

function ShiftCard({ c, showBranch, onAction }: { c: CompanyShift; showBranch: boolean; onAction: (k: Action['kind']) => void }) {
  const s = c.shift
  return (
    <section className="flex flex-col rounded-lg border bg-card" aria-label={showBranch ? `${c.companyName}, ${c.branchName}` : c.companyName}>
      <div className="flex h-10 flex-none items-center justify-between rounded-t-[7px] border-b bg-muted px-4">
        <h2 className="m-0 truncate text-sm font-semibold">{c.companyName}</h2>
        <span className="text-[13px] whitespace-nowrap text-muted-foreground">{[showBranch && c.branchName, c.register || 'не підключено'].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 px-4 py-3 text-sm">
        <div className="flex items-end justify-between gap-2">
          <span className="flex flex-col">
            <span className="text-xs leading-4 text-muted-foreground">Готівка в касі</span>
            <span className="num text-[22px] leading-7 font-semibold">{formatMoney(c.drawer)}</span>
          </span>
          {s ? <Chip className="bg-success-soft text-success">Відкрита з {time(s.openedAt)}</Chip> : <Chip className="bg-muted text-muted-foreground">Закрита</Chip>}
        </div>
        {s && (
          <>
            <KeyValue label="Внесено">{formatMoney(s.cashIn)}</KeyValue>
            <KeyValue label="Продажі готівкою">{formatMoney(s.cash)}</KeyValue>
            <KeyValue label="Продажі карткою">{formatMoney(s.card)}</KeyValue>
            <KeyValue label="Повернення">{formatMoney(0 - s.returned)}</KeyValue>
          </>
        )}
        {c.limitLeft != null && <KeyValue label="До ліміту доходу за рік">{formatMoney(c.limitLeft)}</KeyValue>}
      </div>
      <div className="flex h-[52px] flex-none items-center justify-between border-t px-3">
        <Button variant="outline" size="sm" disabled={!s} onClick={() => onAction('close')}>
          <Lock />
          Закрити зміну
        </Button>
        <span className="flex gap-1">
          <Button variant="ghost" size="icon-sm" disabled={!c.register} aria-label="Внести готівку" title="Внести готівку" onClick={() => onAction('cashIn')}>
            <ArrowDownToLine />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!c.register || c.drawer <= 0} aria-label="Видати готівку" title="Видати готівку" onClick={() => onAction('cashOut')}>
            <ArrowUpFromLine />
          </Button>
        </span>
      </div>
    </section>
  )
}
